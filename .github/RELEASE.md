# 发布 MSpring Theme

## 首次配置

- 本地使用 Node.js 24、npm 和 Git。确保 `origin` 指向发布仓库，有推送 `v5` 和版本标签的权限，且本地有完整的 Git 历史及标签。
- 仓库启用 GitHub Actions，允许 `Release` 工作流使用 `contents: write` 创建 Release。工作流使用内置 `GITHUB_TOKEN`，无需另配 GitHub 令牌。
- 在 Telegram 通过 [@BotFather](https://t.me/BotFather) 创建机器人，将它加入目标频道的管理员，授予发布消息权限。
- 打开 GitHub 仓库 **Settings → Secrets and variables → Actions**：
  - **Secrets**：新增 `TELEGRAM_BOT_TOKEN`，填写机器人的令牌。不要写入仓库或更新日志。
  - **Variables**：新增 `TELEGRAM_CHAT_ID`，填写公开频道用户名（如 `@MUKAPP_Personal`）或数字频道 ID。

## 只测试 Telegram 推送

将[手动工作流](workflows/telegram-test.yml)和推送脚本推送到默认分支 `v5` 后，即可单独试发。复用上面的 Bot 和正式频道变量，不需要新建版本或修改 `TELEGRAM_CHAT_ID`。

1. 确保 Bot 在目标频道有发布消息权限。建议优先使用独立测试频道。
2. 在 GitHub **Actions → Telegram 推送测试 → Run workflow**，运行分支保留默认的 `v5`，不要切到旧标签。
3. `release_tag` 填已有正式 Release 的标签，例如 `v2.1.3`；该版本需有非空更新日志和 `mspring-theme.zip` 附件。
4. `test_chat_id` 填目标频道的 `@用户名` 或数字 ID，不填邀请链接。输入会出现在 Actions 运行信息中，请勿填写 Bot Token。
5. **允许发送到正式频道**（`allow_production`）默认关闭。仅在有意向正式频道试发时，填入正式频道并勾选此项。勾选不会替换目标，留空也不会自动使用正式频道。
6. 点击 **Run workflow** 会真实发送一条消息，正式频道的订阅者也能看到。重跑会沿用原输入，可能重复发送，请先核对频道和历史消息。

工作流仅有仓库读取权限：读取该版本的原始正文和安装包，检查 ZIP 完整性及包内两个清单的版本后，用与正式发布相同的样式发送。不会构建、打标签或创建 Release。通过 Telegram [getChat](https://core.telegram.org/bots/api#getchat) 核对两个频道的数字 ID；无法核对、目标不是频道或未经确认指定正式频道时停止。

## 在本地发布

先将待发布的改动提交到 `v5`，保持工作树干净。普通分支推送只构建，不对外发布。以下命令均从仓库根目录执行。

```sh
# 仅预览：不会改动版本、创建提交或推送；自动日志只读取已提交的内容
npm run release -- patch --dry-run

# 任选一个正式入口；输入预览中的完整标签确认发布，直接回车取消
npm run release -- patch
npm run release -- patch --edit
npm run release -- patch --notes-file ../notes.txt
```

将 `patch` 换为 `minor` 或 `major` 可升级次版本或主版本，例如从 `2.1.3` 分别升至 `2.2.0`、`3.0.0`。`--edit` 和 `--notes-file` 二选一，均可搭配 `--dry-run`。

- **手写优先**：使用 UTF-8，可写普通文本，也可用 Markdown 标题、列表、引用、加粗和链接。主题名及版本号自动添加。`--edit` 依次使用 `VISUAL`、`EDITOR`，默认用 Windows 记事本或 `vi`；请使用会等待编辑完成的命令（如 `code --wait`）。`--notes-file` 推荐使用仓库外的文本，避免产生未跟踪文件。
- **未写或仅空白**：从上个正式标签之后的非合并提交中提取 `feat`、`fix`、`perf` 的标题，去前缀、补标点、去重。只修改锁文件、Markdown 或 `.github/` 的提交不参与；没有剩余条目时显示「本次为维护更新。」。
- **回退**：识别 Git 的 `Revert "…"` 和 `revert:`。优先按正文里的 `This reverts commit …` 匹配原提交，没有 ID 时才按标题和指定的作用域匹配。同一版本内被撤销的改动与回退一起抵消；找不到本版原提交时保留「已回退：…」。
- **确认后**：脚本同步 `package.json`、`manifest.json` 及 `package-lock.json` 中的版本，创建版本提交，将预览的日志写入附注标签正文，再把 `v5` 和 `vX.Y.Z` 标签原子推送到 `origin`。推送包含该分支所有尚未推送的提交。

## 发布与补发

新建正式版本标签触发 [Release](workflows/release.yml)。`publish` 校验版本与标签，执行 `npm ci`、`npm run build` 并检查 ZIP。[GitHub CLI](https://cli.github.com/manual/gh_release_create) 先创建草稿并上传 `mspring-theme.zip`，再公开 Release。手动推送匹配的标签也会触发发布：附注标签首段为标题，空一行后为更新日志；无正文时自动提取。

`Telegram` 任务从该版本的 Release 取回正文和安装包。正式发布与手动试发都使用 [Rich Markdown](https://core.telegram.org/bots/api/rich-messages.md#rich-markdown-style) 在默认收起的「Release 说明」中排版日志；历史版本末尾的 `Full Changelog` 比较链接显示为「完整更新记录」。版本标题、[ZIP 附件](https://core.telegram.org/bots/api#inputrichmessagemedia) 和 GitHub 按钮在折叠区外，不必展开就能下载或查看该版本。

- **本地命令失败**：先用 `git status`、`git log -1` 和 `git tag --points-at HEAD` 确认停在哪一步。推送结果不明时先到 GitHub 核对分支和标签，不要再次递增版本。
- **发布任务中断**：在该次运行中重跑失败任务。没有同名发布时正常构建；已有同标签正式版时会下载原 ZIP，检查完整性、两个清单的版本及构建资源，通过后跳过创建，继续 Telegram 任务。遇到同名草稿、预发布、无效附件或查询失败会停止，请人工核对，不会覆盖已有发布。
- **仅 Telegram 失败**：GitHub Release 不受影响。先确认频道没有收到消息，再修正配置或日志，在该次 Actions 运行中选择 **Re-run failed jobs**。任务会重新读取同一版本的 ZIP 和正文，已记录成功的 Telegram 任务在同次运行重跑时会跳过。网络超时不自动重发，以免重复。
