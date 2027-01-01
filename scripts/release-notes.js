const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

const tagPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const files = ['package.json', 'manifest.json', 'package-lock.json'];

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function readVersions() {
  const documents = files.map(path => {
    const text = fs.readFileSync(path, 'utf8');
    return { path, text, data: JSON.parse(text) };
  });
  const [pkg, manifest, lock] = documents.map(file => file.data);
  const versions = [pkg, manifest, lock, lock.packages['']];
  const version = pkg.version;
  if (!tagPattern.test(`v${version}`) || versions.some(item => item.version !== version)) {
    throw new Error('package.json、manifest.json 和锁文件的版本必须一致，格式为 X.Y.Z。');
  }
  return { version, versions, documents };
}

function latestTag(ref) {
  const tags = git('tag', '--merged', ref, '--sort=-version:refname', '--list', 'v*');
  const tag = tags.split('\n').find(name => tagPattern.test(name));
  if (!tag) throw new Error('找不到上一个正式版本，请先拉取完整历史和标签。');
  return tag;
}

const change = /^(feat|fix|perf|revert)(?:\(([^)]+)\))?!?[:：]\s*(.+)$/i;

function parseCommit(id, subject, body) {
  const prefix = change.exec(subject);
  const quoted = /^Revert "(.+)"$/i.exec(subject);
  const target = /^This reverts commit ([0-9a-f]{40}|[0-9a-f]{64})\b/m.exec(body)?.[1];
  const revert = Boolean(quoted || target || prefix?.[1].toLowerCase() === 'revert');
  const raw = quoted?.[1] ?? prefix?.[3] ?? subject;
  const nested = revert ? change.exec(raw) : null;
  const text = (nested?.[3] ?? raw).trim();
  const key = text.replace(/[。.]$/, '');
  return { id, target, revert, text, key, scope: nested?.[2] ?? prefix?.[2], visible: !!prefix || revert };
}

function autoNotes(previous, ref = 'HEAD') {
  // 即使标题是 fix，也不把只涉及锁文件、文档或 CI 的提交发到频道。
  const log = git('log', '--no-merges', '--topo-order', '-z', '--format=%H%x00%s%x00%b', `${previous}..${ref}`,
    '--', '.', ':(exclude)package-lock.json', ':(exclude)*.md', ':(exclude).github/**');
  const fields = log.split('\0');
  const commits = [];
  for (let i = 0; i + 2 < fields.length; i += 3) {
    commits.push(parseCommit(fields[i], fields[i + 1], fields[i + 2]));
  }

  // 从新到旧抵消，撤销一次回退时，原改动仍会保留。最后才按文案去重。
  const canceled = new Set();
  const lines = [];
  for (const [i, commit] of commits.entries()) {
    if (canceled.has(commit.id) || !commit.visible || !commit.text) continue;
    if (commit.revert) {
      const original = commits.find((item, j) => {
        if (j <= i) return false;
        // 有明确 ID 时，即使原提交在上个版本，也不能抵消本版同名条目。
        if (commit.target) return item.id === commit.target;
        return !item.revert && !canceled.has(item.id) && item.key === commit.key &&
          (!commit.scope || commit.scope === item.scope);
      });
      if (original) {
        canceled.add(original.id);
        continue;
      }
    }
    const text = (commit.revert ? '已回退：' : '') + commit.text;
    lines.push(/[。！？!?.…]$/.test(text) ? text : text + '。');
  }
  return [...new Set(lines.reverse())].join('\n') || '本次为维护更新。';
}

function tagNotes(tag) {
  const { version } = readVersions();
  if (tag !== `v${version}`) throw new Error(`标签 ${tag} 与清单版本 ${version} 不一致。`);
  const ref = `refs/tags/${tag}`;
  if (git('rev-parse', `${ref}^{commit}`) !== git('rev-parse', 'HEAD')) {
    throw new Error('标签未指向当前构建的提交。');
  }
  if (git('cat-file', '-t', ref) === 'tag') {
    const body = git('for-each-ref', '--format=%(contents:body)', ref);
    if (body) return body;
  }
  return autoNotes(latestTag(`${ref}^`), ref);
}

if (require.main === module) {
  // GitHub Markdown 用行尾的两个空格保留手写换行。
  console.log(tagNotes(process.env.GITHUB_REF_NAME).replace(/\r?\n/g, '  \n'));
}

module.exports = { git, files, readVersions, latestTag, autoNotes };
