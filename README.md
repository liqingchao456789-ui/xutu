# 叙图 Xutu

把一个项目里的对话摊在画布上。单击一张卡片，查看下次提问会引用哪些内容。双击进入独立对话页，按 Esc 回到刚才的位置。

![从项目起点展开的会话和画布](docs/canvas.png)

[下载 1.6 测试版](https://github.com/liqingchao456789-ui/xutu/releases/tag/v1.6.0-beta.1) · [画布操作手册](docs/画布使用说明.md) · [虚构示例](examples/)

## 选一个入口

| 下载包 | 适合的用法 | 画布保存位置 |
| --- | --- | --- |
| `xutu-chrome.zip` | 在 ChatGPT 网页与叙图之间切换，整理会话，再带回选中的上下文 | 当前 Chrome 配置下的扩展数据库 |
| `xutu-local.zip` | 在本机直接记笔记、调用 Codex CLI 或兼容 API 继续对话 | 本地服务对应的浏览器数据库 |
| `xutu-chatgpt-mcp.zip` | 在支持 MCP Apps 的客户端测试内嵌画布，需要配置宿主 | 临时内存，关闭前请导出 |

三个入口的存储相互独立。要在它们之间迁移，请先「导出整个画布」，再单独导入该 JSON。备份包含明文对话和记忆，请妥善保管。更新扩展前先备份，保留原目录并重新加载，避免卸载导致本地数据丢失。

## 从 Chrome 开始

1. 解压 `xutu-chrome.zip` 到一个固定文件夹。打开 `chrome://extensions`，启用「开发者模式」，点击「加载已解压的扩展程序」，选中含 `manifest.json` 的目录。建议在工具栏固定「叙图」。
2. 打开 ChatGPT 项目或会话，点击扩展图标。叙图会打开独立标签页，以后会复用它。点左上方的「ChatGPT」可回到原标签页。
3. 试用时点「导入项目」，选择 [ChatGPT-项目导入示例.json](examples/ChatGPT-项目导入示例.json)，选择「社区书展」并导入到一个新项目。两段会话各自从起点出发。将「展览动线」右侧的「＋」拖到「展签文案」，单击后者检查上游内容。
4. 用真实记录时，请先[从 ChatGPT 获取自己的数据导出包](https://help.openai.com/en/articles/7260999-how-do-i-export-my-chatgpt-history-and-data)，解压后选择 `conversations.json` 或多个分卷。若有 `projects.json`，可一起选中。文件在本机解析。

![按来源项目筛选并核对会话](docs/project-import.png)

### 导入会发生什么

- **识别项目**　点击扩展时只用当前 ChatGPT 网址里的项目或会话标识来匹配。导出文件提供明确归属时，自动勾选同项目会话。只有不确定的分组线索时，界面会提示核对。没有项目字段时可搜索并逐条勾选。
- **划分工作**　每次选一个目标项目。可把同一个来源项目分批导入到几个本地项目，再跨项目连接。导入只取当前分支的文字，跳过附件。连线由你决定。
- **更新记录**　再次选择新导出文件并导入同一目标时，根据来源和会话 ID 核对历史。历史一致时追加新消息，保留连线与位置。冲突项跳过，不覆盖本地修改。缺少会话 ID、删除整块后再导入或另选目标时可能产生新卡片。

### 把内容带回 ChatGPT

右键卡片，选「带回 ChatGPT」。可选「仅本段」「含上游」或「项目多选」。含上游可能引用其他项目，多选只带勾选块本身。核对预览后复制文字，回原对话粘贴，或下载 Markdown 作为资料使用。支持附加上下文的 MCP 宿主还可在确认后附加预览文字。

![对照预览选择带回的材料](docs/handoff.png)

**当前范围**　扩展使用 [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)，不读取聊天页面正文、Cookie 或账号会话列表。更新需要再次导入文件。叙图不会自动提交消息、在 ChatGPT 中创建嵌套项目、改写原聊天或同步画布连线。ChatGPT 的[项目记忆与分支](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)由 ChatGPT 管理。把内容作为资料带回去[不会重建原始会话列表](https://help.openai.com/en/articles/9106926-transfer-exported-conversations-between-chatgpt-accounts)。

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
- 可从 `src/utils/importChats.ts` 查看导入规则，`src/ImportPanel.tsx` 查看选择与更新逻辑，`src/Handoff.tsx` 查看带回内容的预览，`src/host.ts` 和 `plugin/` 查看宿主适配。
- 已构建两个版本后，运行 `python3 scripts/package.py` 生成 `release/` 下的三个 ZIP 包。源码可直接通过 GitHub 的 **Code → Download ZIP** 下载。
- 浏览器测试使用隔离环境与虚构数据。把 `CHROMIUM` 环境变量设为支持加载扩展的 Chromium 或 Chrome for Testing 可执行文件路径，依次运行 `node tests/browser/extension.mjs`、`node tests/browser/real-extension.mjs` 和 `node tests/browser/widget.mjs`。其他场景见操作手册。

## 来源与许可

叙图在 [CaudalFlow](https://github.com/caudal-labs/caudalflow) 的基础上修改。保留了 Caudal Labs 的 [MIT 许可](LICENSE)。各运行包附带第三方依赖的许可说明。
