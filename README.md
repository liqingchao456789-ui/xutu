# 叙图 Xutu

把一个项目里的对话摊在画布上。单击一张卡片，查看下次提问会引用哪些内容。双击进入独立对话页，按 Esc 回到刚才的位置。

![从项目起点展开的会话和画布](docs/canvas.png)

[下载 1.8 测试版](https://github.com/liqingchao456789-ui/xutu/releases/tag/v1.8.0-beta.1) · [画布操作手册](docs/画布使用说明.md) · [虚构示例](examples/)

## 选一个入口

| 下载包 | 适合的用法 | 画布保存位置 |
| --- | --- | --- |
| `xutu-chrome.zip` | 从 ChatGPT 原地切换画布，选网页或本机 Codex 会话，双击对话块直接提问 | 当前 Chrome 配置下的扩展数据库 |
| `xutu-local.zip` | 在本机直接记笔记、调用 Codex CLI 或兼容 API 继续对话 | 本地服务对应的浏览器数据库 |
| `xutu-chatgpt-mcp.zip` | 在支持 MCP Apps 的客户端测试内嵌画布，需要配置宿主 | 临时内存，关闭前请导出 |

三个入口的存储相互独立。要在它们之间迁移，请先「导出整个画布」，再单独导入该 JSON。备份包含明文对话和记忆，请妥善保管。更新扩展前先备份，保留原目录并重新加载，避免卸载导致本地数据丢失。

## 在 ChatGPT 网页内切换

1. 解压 `xutu-chrome.zip` 到固定目录。打开 `chrome://extensions`，启用「开发者模式」，点「加载已解压的扩展程序」，选中含 `manifest.json` 的目录。允许扩展在 `https://chatgpt.com` 运行，然后刷新已打开的 ChatGPT 标签页。升级旧版时请先导出画布，替换原目录内容并重新加载扩展。
2. 打开 ChatGPT 的项目或会话，点侧栏「画布模式」。侧栏收起或未识别时，可用页面左下角的浮动按钮或 Chrome 工具栏的叙图图标。点画布顶部「← ChatGPT」回到原网页。原网页与输入框会保留。在其他网站点击扩展图标仍可打开独立标签页。
3. 选「添加会话」。只要整理网页链接、摘录文字、连线和准备 ChatGPT 草稿，可以直接用。要从本机选 Codex 会话或在块内提问，先连接下方的本机助手。

![在离线模拟的侧栏中打开画布模式](docs/launcher.png)

截图使用虚构项目和离线测试页。已在隔离的 Chromium 中验证扩展，尚未在登录后的 ChatGPT 网页上实测。网页更新、浏览器权限或工作区策略可能影响入口和编辑器适配。

## 在画布里选择已有会话

### ChatGPT 网页

点「添加会话」→「ChatGPT 网页」，当前页面会预先勾选。可以多选打开的会话和项目页，也可以粘贴原网址。选择「按来源项目分组」时，地址中有明确项目标识的会话会归到对应项目。也可以指定画布上已有的项目。

![选择打开的网页](docs/chatgpt-tabs.png)

网页卡片默认只保存标题和链接，方便定位原会话。仅选中项目页不会列出该项目里未打开的会话，光靠链接也无法让模型读到网页里的消息。要让画布使用某段内容，在 ChatGPT 原会话里选中文字，右键点「将选中文字加入叙图」，核对后点「添加到画布」。已有匹配的卡片时，文字会追加进去。也可以在选择网页时手动补充正文。

![核对网页选区后加入画布](docs/excerpt.png)

### Codex 会话

1. 安装 Node.js 22.13 或更新版本，确保本机有兼容的 Codex CLI。macOS 在扩展目录双击 `启动叙图助手.command`，其他系统在此目录执行 `node server.mjs --helper`。保留终端窗口。
2. 在「添加会话」→「Codex 会话」里点「连接本机」。核对本机授权页后点「允许连接」，返回画布。「模型设置」里可断开连接。助手只监听 `127.0.0.1:43130`，按 Control+C 可停止。浏览器重启、助手停止或连续 24 小时未使用后需重新连接。
3. 项目按工作目录分组。想整组添加时，先点「列出全部项目与会话」，清空搜索条件，然后勾选项目名。也可以只选个别会话，点「添加到画布」。列表来自本机 [Codex App Server](https://developers.openai.com/codex/app-server/) 的非归档会话，确认后才读取所选会话的用户和助手文字，不导入工具输出和附件。

![按工作目录选择已有会话](docs/codex-threads.png)

## 直接在块里问问题

双击对话块，写下问题，按 Enter 或点「提问」。扩展默认使用本机已登录的 Codex，会消耗账号额度。也可以点输入框旁的模型名，改用兼容 API 或「本地笔记」。笔记模式只记文字。两种模型都需要连接本机助手。

提问会带上本段已有文字和启用的上游内容。发送前可点「预览」核对。新问题和回答会保存在这个块里，按 Esc 返回刚才的画布位置。修改连线会改变下次提问的上下文。原始 ChatGPT 和 Codex 会话保持原样。若想用 ChatGPT 网页里的模型，请使用「带回 ChatGPT」。

![在对话块中接着原有内容提问并收到回复，使用模拟模型](docs/answer.png)

## 可选的文件和备份

需要批量补全 ChatGPT 历史时，可以使用「添加会话」→「文件与备份」。将[从 ChatGPT 导出的数据](https://help.openai.com/en/articles/7260999-how-do-i-export-my-chatgpt-history-and-data)解压后选择 `conversations.json` 或多个分卷。如果有 `projects.json`，请一起选择。也可用包内 [ChatGPT-项目导入示例.json](examples/ChatGPT-项目导入示例.json) 试用。

- **匹配当前项目**　进入画布时只按网页地址中的项目或会话标识匹配。导出文件中归属明确的会话可整组勾选。仅有未确认的 `gizmo_id`、重复版本冲突或标识缺失时，界面会提示复核。也能搜索、手动分组，分批导入到不同本地项目。
- **可选的自动匹配**　点「保存副本并自动匹配」后，扩展会在当前浏览器配置内保存这一批文件中解析出的全部对话文字，**包括没有勾选的会话**。默认不保存这份额外副本。共用电脑或切换账号时，请使用独立 Chrome 配置。打开画布后「添加会话」会显示匹配数量，点开可预览并确认导入。「清除副本」保留已经导入画布的卡片。
- **更新会话**　导出文件只反映导出时的历史。新会话和新消息需选择更新的文件。重新导入同一目标时，扩展核对会话标识与已有历史，只追加一致的新消息，保留卡片位置和连线。导入只取当前分支文字，跳过附件。

![从上次保存的副本自动匹配当前项目](docs/project-import.png)

## 把自动继承的上下文填入草稿

1. 在准备继续提问的 ChatGPT 网页进入画布。若能唯一匹配导入过的对话，画布会定位该卡片。也可自己选中其他卡片。
2. 点击「带回 ChatGPT」。扩展按当前连线自动整理上游，合并共同来源，尊重暂停、指定消息、摘要和固定快照等设置。在匹配原会话且存在上游内容时，默认选「仅上游」，省去本段历史。可改选「含上游」「仅本段」或「项目多选」。项目多选只取勾选的块。
3. 需要附带新问题时，双击卡片，在画布输入框中写下问题，直接点「带回 ChatGPT」。在模型模式下按 Enter 会直接向所选模型提问。预览中可取消附带问题。
4. 核对预览、跨项目引用和目标页，点「填入 ChatGPT 草稿」。内容会出现在打开画布的原网页输入框，由你编辑和发送。填入后网页可以读取这份草稿。若已有草稿、页面已切换或编辑器不可用，扩展不会主动覆盖或自动重试。可以改用复制或下载 Markdown。

![核对仅上游内容并填入空白草稿](docs/handoff.png)

### 权限与边界

扩展仅在 `https://chatgpt.com/*` 启用[网页内容脚本](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)，用于放置入口、匹配当前地址和按需填入草稿。扩展在「ChatGPT 网页」页签中使用 [Chrome 标签页接口](https://developer.chrome.com/docs/extensions/reference/api/tabs)列出已打开的 ChatGPT 页面，右键菜单只传递主动选中的文字及来源信息。本机地址权限用于连接助手，连接凭证保存在扩展的会话存储中。扩展不抓取网页聊天记录，不读取 Cookie，不调用未公开的账号接口，不点击发送按钮。当前实现无法直接列出整个 ChatGPT 账号的会话。参见 [OpenAI 使用条款](https://openai.com/policies/terms-of-use/)及 [ChatGPT 项目说明](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)。

连线、分组和继承设置保存在叙图中。送往 ChatGPT 的是你核对的文字，原生项目和记忆设置保持不变。没有发送或附加的内容不会因连线自动进入 ChatGPT。请在发送前检查文字长度和敏感信息。

## 画布操作

- 右键空白位置新建项目、会话或记忆块。项目可以分别折叠，折叠保留上下文关系。
- 从右侧「＋」拖到已有对话即可连线。将对话块拖到另一条连线上，可把它插到前后两段之间。会形成循环的连接会被阻止。
- 在独立对话页中切分长对话，或在单条消息中选中文字，拖到「存为记忆」。新记忆默认独立，连到别的项目时只传递摘录的标题与正文。
- 选中卡片按 **F** 聚焦上游或下游，按 **⌘ K / Ctrl K** 跨项目搜索。修改连线会影响后续提问，已经生成的回复保持原样。

## 本地运行版

安装 Node.js 22.13 或更新版本。解压 `xutu-local.zip`，macOS 可双击 `打开叙图.command`，或在解压目录运行 `node server.mjs`，打开 [本地画布](http://127.0.0.1:43127)。预构建版无需安装 npm 依赖。默认为本地笔记模式。切换模型后，问题和预览中的上下文会发给所选服务。

## 实验性 MCP 插件

解压 `xutu-chatgpt-mcp.zip`，保留隐藏的 `.agents` 目录。需要 Node.js 22.13 或更新版本。

- 支持本地 stdio 的客户端可将命令设为 `node`，参数设为解压后 `plugin/server.mjs` 的绝对路径。工具 `open_xutu` 无参数，仅返回画布界面。客户端需要支持 MCP Apps 才能显示画布。
- 支持[本地插件市场](https://developers.openai.com/plugins/build/plugins)的 Codex 版本，可从解压目录依次运行 `codex plugin marketplace add .` 和 `codex plugin add xutu@xutu-local`。安装成功与宿主能否渲染内嵌画布是两项独立能力。
- 本机 HTTP 测试使用 `node plugin/server.mjs --http`，地址为 `http://127.0.0.1:43128/mcp`。该服务仅监听本机。ChatGPT 网页端不能直接访问此地址。接入真实账号还需符合[官方连接要求](https://developers.openai.com/plugins/deploy/connect-chatgpt)，并由账号或工作区允许。请勿将这个无认证测试服务直接暴露到公网。

本版经过模拟宿主和本地协议测试，尚未在真实 ChatGPT 账号验证内嵌运行。Chrome 扩展可独立使用。

## 修改源码

从 GitHub 下载源代码并解压，在项目根目录运行以下命令。

```sh
npm ci
npm test
npm run build
npm run build:plugins
npm start
```

- 本地应用在 `dist/`，扩展在 `dist-extension/`，内嵌画布在 `plugin/widget.html`。用 `npm run dev` 启动前端开发环境，模型服务由 `npm start` 提供。
- 源码模式用 `npm run helper` 启动助手。会话选择见 `src/Sources.tsx`、`src/TabPicker.tsx` 和 `codex-library.mjs`，块内问答见 `src/model.ts` 和 `server.mjs`。可从 `src/utils/importChats.ts` 查看导入规则，`src/ImportPanel.tsx` 查看选择与更新逻辑，`src/Handoff.tsx` 查看带回内容的预览，`src/host.ts` 和 `plugin/` 查看宿主适配。
- 已构建两个版本后，运行 `python3 scripts/package.py` 生成 `release/` 下的三个 ZIP 包。源码可直接通过 GitHub 的 **Code → Download ZIP** 下载。
- 浏览器测试使用隔离环境与虚构数据。把 `CHROMIUM` 环境变量设为支持加载扩展的 Chromium 或 Chrome for Testing 可执行文件路径，先停止占用 43130 端口的本机助手，依次运行 `node tests/browser/direct.mjs`、`node tests/browser/inline.mjs`、`node tests/browser/extension.mjs`、`node tests/browser/real-extension.mjs` 和 `node tests/browser/widget.mjs`。其他场景见操作手册。

## 来源与许可

叙图在 [CaudalFlow](https://github.com/caudal-labs/caudalflow) 的基础上修改。保留了 Caudal Labs 的 [MIT 许可](LICENSE)。各运行包附带第三方依赖的许可说明。
