const { execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline/promises');
const { parseArgs } = require('node:util');
const { git, files, readVersions, latestTag, autoNotes } = require('./release-notes');

function editNotes() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mspring-release-'));
  const file = path.join(dir, 'notes.txt');
  fs.writeFileSync(file, '');
  try {
    const editor = process.env.VISUAL || process.env.EDITOR ||
      (process.platform === 'win32' ? 'notepad.exe' : 'vi');
    execSync(`${editor} notes.txt`, { cwd: dir, stdio: 'inherit' });
    return fs.readFileSync(file, 'utf8').trim();
  } finally {
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
}

function checkWorkspace(head) {
  if (git('branch', '--show-current') !== 'v5' || git('rev-parse', 'HEAD') !== head) {
    throw new Error('请在 v5 分支发布，预览后不要切换提交。');
  }
  if (git('status', '--porcelain')) throw new Error('请先提交改动，保持工作树干净。');
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      edit: { type: 'boolean' },
      'notes-file': { type: 'string' },
      'dry-run': { type: 'boolean' }
    }
  });
  const part = ['major', 'minor', 'patch'].indexOf(positionals[0]);
  if (positionals.length !== 1 || part < 0 || (values.edit && values['notes-file'])) {
    throw new Error('用法：npm run release -- patch|minor|major [--edit | --notes-file 路径] [--dry-run]');
  }
  const dryRun = values['dry-run'];
  const head = git('rev-parse', 'HEAD');
  if (!dryRun) checkWorkspace(head);
  const { version, versions, documents } = readVersions();
  const previous = latestTag('HEAD');
  if (previous !== `v${version}`) throw new Error(`当前版本 ${version} 与最近标签 ${previous} 不一致。`);
  if (!dryRun && git('rev-parse', `${previous}^{commit}`) === head) {
    throw new Error('上次发布后没有新提交。');
  }
  const parts = version.split('.').map(Number);
  parts[part]++;
  const next = parts.fill(0, part + 1).join('.');
  const tag = `v${next}`;
  if (git('tag', '--list', tag)) throw new Error(`标签 ${tag} 已存在。`);

  let manual = '';
  if (values['notes-file']) manual = fs.readFileSync(values['notes-file'], 'utf8').trim();
  if (values.edit) manual = editNotes();
  const notes = manual.replace(/\r\n/g, '\n') || autoNotes(previous);
  console.log(`\n${previous} → ${tag} · ${manual ? '手写日志' : '自动生成'}\n`);
  console.log(`MSpring Theme ${next}\n${notes}\n\n附件：mspring-theme.zip  ·  GitHub Release\n`);
  if (dryRun) return console.log('仅预览，自动日志只包含已提交的改动。');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`输入 ${tag} 确认提交并推送 v5 和标签，发布到 GitHub 与 Telegram（回车取消）：`);
    if (answer.trim() !== tag) return console.log('已取消。');
  } finally {
    rl.close();
  }

  checkWorkspace(head);
  for (const item of versions) item.version = next;
  for (const { path, text, data } of documents) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const json = JSON.stringify(data, null, 2).replaceAll('\n', eol);
    fs.writeFileSync(path, json + (text.endsWith('\n') ? eol : ''));
  }
  execFileSync('git', ['commit', '--only', '-m', `chore: release ${tag}`, '--', ...files], { stdio: 'inherit' });
  // 将确认过的文案固定在附注标签中，构建重跑时不重新推断。
  execFileSync('git', ['tag', '-a', tag, '--cleanup=verbatim', '-F', '-'], { input: `${tag}\n\n${notes}\n` });
  execFileSync('git', ['push', '--atomic', 'origin', 'HEAD:refs/heads/v5', `refs/tags/${tag}`], { stdio: 'inherit' });
  console.log(`${tag} 已推送，请在 GitHub Actions 查看发布和频道推送结果。`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
