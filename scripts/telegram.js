const fs = require('node:fs');

const filename = 'mspring-theme.zip';

function createPost(release, chatId, archive) {
  const { tagName, body, url, isDraft, isPrerelease } = release;
  const notes = body.trim().replace(/\r\n?/g, '\n')
    // 将历史 Release 末尾的 GitHub 对比长链接收成一行。
    .replace(/(?:^|\n)\*\*Full Changelog\*\*:[ \t]+(https:\/\/github\.com\/[^\s()]+\/compare\/[^\s()]+)$/, '\n[完整更新记录]($1)')
    .replace(/<(?=\/?(?:details|summary|tg-[\w-]+)\b)/gi, '&lt;');
  if (isDraft || isPrerelease || !notes) {
    throw new Error('仅推送已发布且包含更新日志的正式版本。');
  }
  const title = `MSpring Theme ${tagName.slice(1)}`;
  const summary = 'Release 说明';
  if (Array.from(title + summary + notes + 'GitHub').length > 32768) {
    throw new Error('富消息超过 32768 字符，请精简 GitHub Release 正文后再补发。');
  }
  if (!archive.length || archive.length > 50 * 1024 * 1024) {
    throw new Error('Telegram 附件为空或超过 50 MB。');
  }

  // 普通 paragraph 不解析 Markdown。Rich Markdown 在 details 内也能渲染标题、列表和链接。
  const message = {
    markdown: [
      `### ${title}`,
      `<details><summary>${summary}</summary>`,
      notes,
      '</details>',
      '<tg-document src="tg://document?id=archive"></tg-document>',
      `<tg-button-row><tg-button type="url" style="primary" url="${url}">GitHub</tg-button></tg-button-row>`
    ].join('\n\n'),
    media: [{ id: 'archive', media: { type: 'document', media: 'attach://archive' } }]
  };
  const form = new FormData();
  form.set('chat_id', chatId);
  form.set('rich_message', JSON.stringify(message));
  form.set('archive', new Blob([archive], { type: 'application/zip' }), filename);
  return form;
}

async function telegram(method, body) {
  // 请求地址包含令牌，不输出底层错误，网络结果不明时也不要自动重发。
  let result;
  try {
    const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(90000)
    });
    result = await response.json();
  } catch {
    if (method === 'getChat') throw new Error('无法核对频道，已取消测试推送。');
    throw new Error('Telegram 发送结果未知。请先查看频道，确认没有消息后再重跑。');
  }
  if (!result.ok) {
    throw new Error(`Telegram ${method} 失败：${result.error_code} ${result.description}`);
  }
  return result.result;
}

async function testChannel(production, target, allowProduction) {
  if (!target?.trim()) throw new Error('请指定目标频道，不会回退到正式频道。');
  // 用户名和数字 ID 可以指向同一频道，必须比较 Telegram 返回的 ID。
  const [official, test] = await Promise.all([production, target].map(chat =>
    telegram('getChat', new URLSearchParams({ chat_id: chat.trim() }))
  ));
  if (official.type !== 'channel' || test.type !== 'channel' ||
      !Number.isSafeInteger(official.id) || !Number.isSafeInteger(test.id)) {
    throw new Error('无法确认目标为 Telegram 频道，已取消发送。');
  }
  if (official.id === test.id && !allowProduction) {
    throw new Error('目标是正式频道，未勾选允许发送到正式频道，已取消发送。');
  }
  return String(test.id);
}

async function main() {
  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, GITHUB_REF_NAME } = process.env;
  const testing = process.argv.includes('--test');
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID?.trim()) {
    throw new Error('请配置 TELEGRAM_BOT_TOKEN 密钥和 TELEGRAM_CHAT_ID 变量。');
  }
  const release = JSON.parse(fs.readFileSync(0, 'utf8'));
  const tag = testing ? process.env.RELEASE_TAG : GITHUB_REF_NAME;
  if (!tag || release.tagName !== tag) {
    throw new Error('GitHub Release 与本次标签不匹配。');
  }
  const chatId = testing
    ? await testChannel(TELEGRAM_CHAT_ID, process.env.TELEGRAM_TEST_CHAT_ID, process.env.ALLOW_PRODUCTION === 'true')
    : TELEGRAM_CHAT_ID;
  const body = createPost(release, chatId, fs.readFileSync(filename));
  const message = await telegram('sendRichMessage', body);
  console.log(`已推送 ${release.tagName}，频道消息 ID：${message.message_id}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { createPost };
