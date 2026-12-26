# 叙图 Xutu

把同一批 Codex 会话铺在一张画布上。单击卡片看来源，双击已关联的卡片回到 Codex 原会话。拖动项目之间的连线，可以决定下一次在画布提问时引用哪些会话和记忆。

**[下载 Windows 安装版](https://github.com/liqingchao456789-ui/xutu/releases/download/v1.15.0-beta.1/Xutu-Setup-Windows-x64.exe)**  ·  [Windows 免安装版](https://github.com/liqingchao456789-ui/xutu/releases/download/v1.15.0-beta.1/xutu-codex-windows-x64.zip)  ·  [下载 Mac 版](https://github.com/liqingchao456789-ui/xutu/releases/download/v1.15.0-beta.1/xutu-codex-mac.zip)

[1.15 测试版说明和 SHA-256](https://github.com/liqingchao456789-ui/xutu/releases/tag/v1.15.0-beta.1) · [画布操作手册](docs/画布使用说明.md) · [虚构示例](examples/) · [Chrome、本地和 MCP 旧版](https://github.com/liqingchao456789-ui/xutu/releases/tag/v1.12.0-beta.1)

![叙图夜航主题，虚构的工作室改造项目和会话连线](docs/codex-night.png)

## 开始使用

叙图是社区开发的独立桌面应用，不会修改 Codex 安装文件。先在同一台电脑登录 Codex，再启动叙图。打开画布和浏览项目不会发消息。只有确认发送问题时才会调用模型并消耗额度。

### Windows x64

1. 适用于 Windows 11 或 Windows 10 22H2 的 x64 电脑。安装版双击 **Xutu-Setup-Windows-x64.exe**，按向导安装到当前用户目录。免安装版请先**完整解压**，再双击文件夹里的 **Xutu.exe**。两种版本选一个即可。
2. 首次启动直接显示画布。切回 Codex 后，点窗口右侧可拖动的「画布」入口。点「返回 Codex」或按 Ctrl+W 返回。右下角通知区域的叙图图标可以重新打开窗口、调整入口或退出应用。
3. 包内已有 Node.js。运行需要 .NET Framework 4.8 和 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。Windows 测试包尚未签名。请从本仓库下载并核对校验值。如果系统安全策略阻止运行，可以从源码构建。

**看不到项目时**，请确认 [Codex 桌面端](https://developers.openai.com/codex/app/windows/) 已在 Windows 本机登录。若桌面版未提供可用的命令行，请按 [Codex CLI 指南](https://developers.openai.com/codex/cli/) 安装 Windows 原生 CLI，运行 `codex` 完成登录后，退出并重新打开叙图。只装在 WSL 内的 CLI 和仅保存在 WSL 中的会话暂不支持。返回指定会话需要系统能打开 `codex://` 链接。

### macOS

在 Apple 芯片的 Mac 上解压 **xutu-codex-mac.zip**，双击 **叙图画布.app**，切回 Codex 后点窗口右侧的「画布」。需要 macOS 13 以上、Node.js 22.13 以上和已登录的兼容 Codex 桌面端。测试包采用本机临时签名，未经 Apple 公证。若系统拦截下载包，可以按下文步骤在自己的 Mac 编译。应用菜单在 macOS 菜单栏，支持隐藏入口、恢复位置和退出。

## 主题与背景

点画布顶部的主题名。默认**跟随系统**，浅色用松间，深色用夜航。也可以手动点击任意主题固定使用，再次打开「跟随系统」即可恢复自动切换。切换主题会保留画布位置、缩放、当前选择和连线。

| 松间 · 系统浅色 | 夜航 · 系统深色 |
| --- | --- |
| ![松间主题](docs/codex-pine.png) | ![夜航主题设置](docs/codex-appearance.png) |
| **折光** | **彩印** |
| ![折光主题](docs/codex-prism.png) | ![彩印主题](docs/codex-paper.png) |

- **背景动效**可选关闭、轻柔、标准或生动。鼠标交互可单独关闭。进入对话页后只显示阅读界面。
- **自定义背景**可选择本机图片、动图或视频。文件上限 256 MiB，解码支持取决于系统。视频静音循环。可调背景浓度和模糊程度，点「恢复原图」切回主题插画。
- 自定义文件仅保存到当前设备的叙图数据中，不会发给 Codex 或打进备份。要删除本机副本，点「更换本机图片或视频」旁的垃圾桶。不会删除你的原文件。

## 选一个入口

| 下载包 | 适合的用法 | 画布保存位置 |
| --- | --- | --- |
| `Xutu-Setup-Windows-x64.exe` 或 `xutu-codex-windows-x64.zip` | 在 Windows 本机与 Codex 切换，安装版和免安装版共用同一个画布 | `%LOCALAPPDATA%\Xutu\Canvas` 的本机 WebView2 数据 |
| `xutu-codex-mac.zip` | 在 Codex 窗口上切换画布，自动发现本机项目和会话 | 叙图画布.app 的本机 WebKit 数据库 |
| `xutu-chrome.zip` | 从 ChatGPT 切换画布，绑定并续聊本机 Codex 会话，或把问题带回对应的 ChatGPT 网页 | 当前 Chrome 配置下的扩展数据库 |
| `xutu-local.zip` | 在本机直接记笔记、调用 Codex CLI 或兼容 API 继续对话 | 本地服务对应的浏览器数据库 |
| `xutu-chatgpt-mcp.zip` | 在支持 MCP Apps 的客户端测试内嵌画布，需要配置宿主 | 临时内存，关闭前请导出 |

不同系统和不同入口的存储相互独立。Windows 的安装版与免安装版是同一入口，卸载会保留本机画布。要在它们之间迁移，请先「导出整个画布」，再单独导入该 JSON。备份包含明文对话和记忆，请妥善保管。更新扩展前先备份，保留原目录并重新加载，避免卸载导致本地数据丢失。

## 在 Codex 窗口切换画布

1. 安装并启动对应系统的版本。Windows 首次打开会显示独立画布，Mac 版启动后显示菜单栏图标。
2. 把 Codex 切到前台，点窗口右侧的「画布」。当前对话会在画布居中，所属项目自动展开。浏览其他项目后，点顶部「当前会话」可再定位。窄窗口点左上角显示目录。切到其他应用时入口会隐藏。
3. **单击看关联，双击回原会话。** 叙图按会话 ID 跳转，同名会话也能区分。也可先选中一张卡片，再点「返回 Codex」或按 ⌘W / Ctrl+W。没有选中可用的 Codex 会话时，返回原窗口。跳转依赖系统支持 [Codex 会话链接](https://learn.chatgpt.com/docs/app/commands)，不会发送问题或引用。
4. 在 Codex 新建项目或会话，再回到画布即可刷新。画布可见时约每 15 秒检查一次。点「定位新会话」跳到新增的块，或按 ⌘K 或 Ctrl+K 搜索标题。可单独暂停自动发现或暂停一段对话的同步。删除画布中的自动会话只会在本机隐藏它，点「恢复隐藏项」可以重新发现。
5. 需要带上连线内容时，单击卡片选「画布内聊」。先点「预览」，再点「发送到 Codex」，问题和引用才会写入关联的原会话并消耗额度。在 Codex 原生输入框提问时，叙图不会代加引用。在自动发现的项目下新建空白块并首次发送时，叙图会核对 Codex 项目 ID 和工作目录后新建会话。多目录或归属不明确时，请从 Codex 发起。画布里自行新建的项目、调整过的布局和连线只保存在叙图中。

两个桌面版都在原窗口上方显示画布，跟随它的尺寸变化。入口可沿窗口边缘拖动，位置保存在本机。两个版本都不会添加开机启动项。

Mac 版无需录屏或辅助功能权限，会启动或复用 `127.0.0.1:43127` 的叙图服务。Windows 版启动独立的 `127.0.0.1:43128` 服务，只接受与当前叙图窗口配对的请求。正常退出时，应用会停止自己启动的服务。其他平台可运行本地版，在「…」中开启「自动发现 Codex 项目和会话」，或访问 [自动发现模式](http://127.0.0.1:43127/?codex=1)。

### 连接整个项目

从项目 A 右侧的「＋」拖到项目 B，或右键 B 选择「连接项目」→「接到前面」。确认 A → B 后，B 中沿项目起点继承的会话可以引用 A 的名称和说明。只勾选需要的会话和独立记忆。新加入 A 的会话默认不共享，B 以后新建的会话沿用这条规则。

- 点击连线修改选择或暂停。A → B → C 不会把 A 的共享清单自动转给 C。会话单独连线、历史回答和已经发出的资料仍会保留。
- 把第三张项目卡拖上连线，即可确认插入。调转和插入后，新连线从项目说明开始。勾选「按新顺序整理画布」可看到上下游项目从上到下排列。
- 项目间的连线保存在本机画布。原生 Codex 的目录层级和会话归属保持不变。

导入[项目共享示例](examples/项目共享示例.json)后，单击「林间步道导览」查看它从「城市声景」收到的两项内容。再选「映前步行活动」，可以看到共享范围停在了上一个项目。

![从城市声景向山野手册共享一段会话和一条记忆，使用虚构数据](docs/project-sharing.png)

### 展开项目和查看概况

点击左侧项目名或画布上的项目卡，目录和画布同步展开或折叠。小箭头只控制所在的一侧。聊天时，点击目录中的项目名只浏览列表，保留当前对话和草稿。

右上角显示当前项目、状态和对话与记忆数量。点开查看跨项目连线、Codex 同步数量和项目说明，也可以编辑项目或选「在画布定位」。折叠只影响显示，保留原有连线和上下文。

![右上角项目概况与切换菜单，项目和会话均为虚构](docs/project-status.png)

### 在 Codex 画布上切换工作视图

- **折叠时自动靠拢** 默认开启。在画布上点击项目卡，项目起点留在原位，周围的组随可见内容靠拢或让开。手动摆好的组内位置保持不变。要固定项目间距，从右下角「整理选项」关闭此项。
- **只展开此项目** 可从右上角项目概况或项目右键菜单打开。点「返回上个视图」可以恢复目录、画布和缩放。
- **视图书签** 在画布左上方，也可以按 **B** 打开。常用的项目组合、位置和缩放会保存在本机。缩略图只画卡片轮廓。保存视图不会复制对话或发送请求。
- **减少动效** 可在顶部「主题与背景」开启，也会跟随操作系统的减少动画设置。展开项目时，会话卡从项目起点的方向依次出现，连线随后显现。折叠时，卡片沿原方向收回。从「画布内聊」返回时，原卡片会短暂亮起。

![Codex 画布里的视图书签和项目，内容为虚构示例](docs/codex-views.png)

### 整理画布

点右下角「整理画布」，按项目分组，并把上下游从左往右排列。只想整理一组，可以点旁边的小箭头选「只整理当前项目」，或者右键一个项目选「整理此项目」。整理只改变位置，保留折叠状态、原连线、继承设置和消息。点「查看全图」后，点击项目标签可原地展开或折叠，右键选择「在画布定位」可放大查看。点「撤销」或从整理菜单里选择「撤销上次整理」恢复最近一次布局。关闭或刷新页面后这次撤销记录会消失。

![按项目整理后的全图，使用虚构数据](docs/map-overview.png)

### 自动发现的范围

- 切换进画布时，桌面版只读查询本机 `.codex-global-state.sqlite` 的 `desktop-last-route-v1` 设置，核对本地会话 ID。这个设置会随 Codex 版本变化，可能延迟更新。多个可见主窗口、非本地页面、匹配不唯一或没有记录时，画布保留原视角，不按标题或活动时间猜测。新会话尚未入库时，画布会等待近期的目录刷新，用户开始操作后停止自动定位。

- 优先使用桌面端附带的 [Codex App Server](https://learn.chatgpt.com/docs/app-server)。读取本机可见的项目及非归档会话，排除临时会话和子代理。不包含仅在线的项目。目录使用 ID 去重，包含空项目。同名项目、同名会话可分别保留。
- 优先用原生项目 ID。缺少归属时，尝试核对桌面端本地 SQLite 中的项目分配、无项目列表与旧 ID 对照。旧版没有 SQLite 文件时兼容 JSON 偏好文件。再匹配唯一的工作目录，剩下的放进「最近」。项目接口和桌面偏好格式可能随版本改变，排序和分组可能与侧栏有差异。旧版 CLI 可能只有「最近」且无法保证按当前账号过滤。共用设备请使用独立的系统账号。
- 初次只建立标题、标识、更新时间和连线，正文按需读取。打开会话、在连线中选择消息或创建快照、使用动态全文上游时才载入相应的文字记录。已载入并启用同步的块会继续检查新消息。搜索正文和备份只覆盖已载入的内容。退出或更换 Codex 账号不会自动清除本机画布。
- 如果你已经移动过卡片、改过标题或调整了连线，刷新会保留这些改动。目录中消失的会话保留原卡片并暂停写入。此版本不会随原生项目重分组而搬动已有卡片，也不会把本地删除或改名写回。导入外部备份后需手动重新启用原会话同步。

## 在 ChatGPT 网页内切换

1. 解压 `xutu-chrome.zip` 到固定目录。打开 `chrome://extensions`，启用「开发者模式」，点「加载已解压的扩展程序」，选中含 `manifest.json` 的目录。允许扩展在 `https://chatgpt.com` 运行，然后刷新已打开的 ChatGPT 标签页。升级旧版时请先备份画布、停止旧助手，替换原目录内容并重新加载扩展。刷新 ChatGPT 后连接新版助手。
2. 打开 ChatGPT 的项目或会话，点侧栏「画布模式」。侧栏收起或未识别时，可用页面左下角的浮动按钮或 Chrome 工具栏的叙图图标。点画布顶部「← ChatGPT」回到原网页。原网页与输入框会保留。在其他网站点击扩展图标仍可打开独立标签页。
3. 选「添加会话」。只要整理网页链接、摘录文字、连线和准备 ChatGPT 草稿，可以直接用。要从本机选 Codex 会话或在块内提问，先连接下方的本机助手。

![在离线模拟的侧栏中打开画布模式](docs/launcher.png)

截图使用虚构项目和离线测试页。已在隔离的 Chromium 中验证扩展，尚未在登录后的 ChatGPT 网页上实测。网页更新、浏览器权限或工作区策略可能影响入口和编辑器适配。

## 在画布里选择已有会话

### ChatGPT 网页

点「添加会话」→「ChatGPT 网页」，当前页面会预先勾选。可以多选打开的会话和项目页，也可以粘贴原网址。选择「按来源项目分组」时，地址中有明确项目标识的会话会归到对应项目。也可以指定画布上已有的项目。

![选择打开的网页](docs/chatgpt-tabs.png)

网页卡片默认只保存标题和链接，方便定位原会话。仅选中项目页不会列出该项目里未打开的会话，光靠链接也无法让模型读到网页里的消息。要让画布使用某段内容，在 ChatGPT 原会话里选中文字，右键点「将选中文字加入叙图」，核对后点「添加到画布」。已有匹配的卡片时，文字会追加进去。也可以在选择网页时手动补充正文。摘录时可以区分「ChatGPT 回复」和「我的提问」。如果这个块仍有上一份草稿，可以在核对原网页已发送的问题后，勾选一起保存问题并清空草稿。

![核对网页选区后加入画布](docs/excerpt.png)

### Codex 会话

下面是 Chrome 扩展手动选取会话的步骤。Mac 画布入口已自动连接本机目录，可直接跳过。

1. 安装 Node.js 22.13 或更新版本，确保本机有兼容的 Codex CLI。macOS 在扩展目录双击 `启动叙图助手.command`，其他系统在此目录执行 `node server.mjs --helper`。保留终端窗口。
2. 在「添加会话」→「Codex 会话」里点「连接本机」。核对本机授权页后点「允许连接」，返回画布。「模型设置」里可断开连接。助手只监听 `127.0.0.1:43130`，按 Control+C 可停止。浏览器重启、助手停止或连续 24 小时未使用后需重新连接。
3. 项目按工作目录分组。想整组添加时，先点「列出全部项目与会话」，清空搜索条件，然后勾选项目名。也可以只选个别会话，点「添加到画布」。列表来自本机 [Codex App Server](https://developers.openai.com/codex/app-server/) 的非归档会话，确认后才读取所选会话的用户和助手文字，不导入工具输出和附件。「与 Codex 原会话双向同步」默认勾选。取消勾选可只取本地副本。

![按工作目录选择已有会话](docs/codex-threads.png)

## 在 Codex 和画布里继续同一段会话

- **已有会话**　新添加的同步块显示「⇄ Codex」。原有 1.8 版副本或从备份恢复的块，需要在块内点一次「同步原会话」。同步沿用原始会话 ID，改卡片标题或移动位置不会改变绑定。
- **空白块**　点「绑定已有会话」，选择一段已有 Codex 会话，保留卡片的位置和连线。在扩展中也可以选择一段已打开的 ChatGPT 原会话，按上面的网页流程操作。
- **新对话**　扩展在默认 Codex 模式下打开空白块，首次点「发送到 Codex」即创建一段持久会话。本地版可以点「在 Codex 新建并同步」。未指定原生项目时，新线程使用本机 Codex 目录下的「叙图」工作目录。若在有内容的本地块上新建，旧问答会作为第一问的参考资料，原有消息保留在画布中。
- **临时停用**　点「暂停同步」后，本地笔记、兼容 API 和本地模式的 Codex 回复只保存在画布中。重新启用前会核对双方历史。删除卡片或切分对话不会删除或切分原生会话。

![从画布发出第二问，再从原生会话继续第三问，示例使用模拟模型](docs/native-sync.png)

### 哪些内容会同步

**从 Codex 到画布**　打开已绑定的块或点击「刷新」时读取新问答。画布可见、助手已连接时，约每 15 秒检查一次已绑定会话。相同的历史只追加一次。浏览器暂停或关闭期间，下次打开再更新。工具调用、附件、未发送的草稿、从画布改名和删除操作不会写回 Codex。

**从画布到 Codex**　「发送到 Codex」或按 Enter 会在对应的原生会话中新增一轮文字问答，沿用本机登录并消耗额度。发送前点「预览」核对本轮问题及启用的上游资料。上游引用可能来自其他项目，会一起写进原生会话，断开连线无法撤回已发送的内容。原生历史由 Codex 续用。切回 Codex 输入的问题不会自动带上画布的新连线。涉及工具、文件操作或审批的工作请在 Codex 桌面端继续。

点「打开原会话」使用[桌面端支持的会话链接](https://learn.chatgpt.com/docs/app/commands)回到同一 ID。桌面端已打开的窗口可能要重新进入会话才能看到新消息。建议一次只在一端发送。遇到原会话正在生成、历史不一致或发送超时，请先核对原会话，叙图不会自动重发。若本地已有独立修改，可用「保留本块，另建同步块」保留原卡片和连线。

## 可选的文件和备份

需要批量补全 ChatGPT 历史时，可以使用「添加会话」→「文件与备份」。将[从 ChatGPT 导出的数据](https://help.openai.com/en/articles/7260999-how-do-i-export-my-chatgpt-history-and-data)解压后选择 `conversations.json` 或多个分卷。如果有 `projects.json`，请一起选择。也可用包内 [ChatGPT-项目导入示例.json](examples/ChatGPT-项目导入示例.json) 试用。

- **匹配当前项目**　进入画布时只按网页地址中的项目或会话标识匹配。导出文件中归属明确的会话可整组勾选。仅有未确认的 `gizmo_id`、重复版本冲突或标识缺失时，界面会提示复核。也能搜索、手动分组，分批导入到不同本地项目。
- **可选的自动匹配**　点「保存副本并自动匹配」后，扩展会在当前浏览器配置内保存这一批文件中解析出的全部对话文字，**包括没有勾选的会话**。默认不保存这份额外副本。共用电脑或切换账号时，请使用独立 Chrome 配置。打开画布后「添加会话」会显示匹配数量，点开可预览并确认导入。「清除副本」保留已经导入画布的卡片。
- **更新会话**　导出文件只反映导出时的历史。新会话和新消息需选择更新的文件。重新导入同一目标时，扩展核对会话标识与已有历史，只追加一致的新消息，保留卡片位置和连线。导入只取当前分支文字，跳过附件。

![从上次保存的副本自动匹配当前项目](docs/project-import.png)

## 把自动继承的上下文填入草稿

1. 在准备继续提问的 ChatGPT 网页进入画布。若能唯一匹配导入过的对话，画布会定位该卡片。也可自己选中其他卡片。
2. 点击「带回 ChatGPT」。扩展按当前连线自动整理上游，合并共同来源，尊重暂停、指定消息、摘要和固定快照等设置。已关联的 ChatGPT 会话默认选「仅上游」，省去本段历史。可改选「含上游」「仅本段」或「项目多选」。项目多选只取勾选的块。
3. 在绑定的 ChatGPT 块中输入问题，按 Enter 或点「预览 ChatGPT 草稿」。预览可取消附带问题。只有当前网页和绑定的原会话 ID 完全一致时，才会出现填入草稿的选项。如果你在其他页面，可复制文字并点「打开原会话」。要单独在画布回答，请点「切换到本地问答」。
4. 核对预览、跨项目引用和目标页，点「填入 ChatGPT 草稿」。内容会出现在打开画布的原网页输入框，由你编辑和发送。填入后网页可以读取这份草稿。若已有草稿、页面已切换或编辑器不可用，扩展不会主动覆盖或自动重试。可以改用复制或下载 Markdown。

![核对仅上游内容并填入空白草稿](docs/handoff.png)

### 权限与边界

扩展仅在 `https://chatgpt.com/*` 启用[网页内容脚本](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)，用于放置入口、匹配当前地址和按需填入草稿。扩展在「ChatGPT 网页」页签中使用 [Chrome 标签页接口](https://developer.chrome.com/docs/extensions/reference/api/tabs)列出已打开的 ChatGPT 页面，右键菜单只传递主动选中的文字及来源信息。本机地址权限用于连接助手，连接凭证保存在扩展的会话存储中。扩展不抓取网页聊天记录，不读取 Cookie，不调用未公开的账号接口，不点击发送按钮。当前实现无法直接列出整个 ChatGPT 账号的会话。参见 [OpenAI 使用条款](https://openai.com/policies/terms-of-use/)及 [ChatGPT 项目说明](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)。

连线、分组和继承设置保存在叙图中。送往 ChatGPT 的是你核对的文字，原生项目和记忆设置保持不变。没有发送或附加的内容不会因连线自动进入 ChatGPT。请在发送前检查文字长度和敏感信息。

## 画布操作

- 右键空白位置新建项目、会话或记忆块。项目可以分别折叠，折叠保留上下文关系。
- 从右侧「＋」拖到已有对话即可连线。将对话块拖到另一条连线上，可把它插到前后两段之间。会形成循环的连接会被阻止。
- 通过「画布内聊」打开关联会话后可以切分长对话，或在单条消息中选中文字，拖到「存为记忆」。新记忆默认独立，连到别的项目时只传递摘录的标题与正文。
- 选中卡片按 **F** 聚焦上游或下游，按 **⌘ K / Ctrl K** 跨项目搜索。修改连线会影响后续提问，已经生成的回复保持原样。

## 本地运行版

安装 Node.js 22.13 或更新版本。解压 `xutu-local.zip`，macOS 可双击 `打开叙图.command`，或在解压目录运行 `node server.mjs`，打开 [本地画布](http://127.0.0.1:43127)。预构建版无需安装 npm 依赖。未绑定的对话默认使用本地笔记。绑定的 Codex 对话按块内的发送按钮操作。升级前使用 Control+C 停止旧服务，再启动新版本。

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
- 源码模式用 `npm run helper` 启动助手。会话选择见 `src/Sources.tsx`、`src/TabPicker.tsx` 和 `codex-library.mjs`，块内问答与同步见 `src/model.ts`、`src/nativeThreads.ts` 和 `server.mjs`。可从 `src/utils/importChats.ts` 查看导入规则，`src/ImportPanel.tsx` 查看选择与更新逻辑，`src/Handoff.tsx` 查看带回内容的预览，`src/host.ts` 和 `plugin/` 查看宿主适配。
- 主题、鼠标交互和自定义媒体在 `src/appearance/`。用 `node tests/browser/themes.mjs` 检查跟随系统、手动切换、媒体保存与页面切换。设置 `XUTU_TEST_MP4` 为本地 MP4 文件路径还可测试静音播放和暂停。
- Windows 版使用 .NET Framework 4.8 和 WebView2。安装 Node.js 24、Python 3、.NET SDK 10 和 Inno Setup 6 后，在项目根目录运行 `pwsh -File windows/build.ps1`，生成安装程序和便携 ZIP。只构建便携版可省去 Inno Setup 并加 `-SkipInstaller`。使用 `-SkipInstaller -Smoke` 可在临时窗口检查启动和主题，不读用户会话。[Windows 打包流程](.github/workflows/windows.yml) 另在一次性环境验证安装、卸载和原生 CLI 互通。
- Mac 窗口入口位于 `mac/`，需 Apple Command Line Tools。在 Apple 芯片 Mac 上运行 `npm run build:mac`，会执行窗口规则测试、构建并验证 `dist-mac/叙图画布.app`。打包时用 `ditto --norsrc --noextattr -c -k --keepParent dist-mac/叙图画布.app xutu-codex-mac.zip`。目录发现与增量更新见 `src/catalog.ts` 和 `src/utils/catalogGraph.ts`。
- 已构建网页和扩展后，运行 `python3 scripts/package.py` 生成 `release/` 下的三个 ZIP 包。源码可直接通过 GitHub 的 **Code → Download ZIP** 下载。
- 浏览器测试使用隔离环境与虚构数据。把 `CHROMIUM` 环境变量设为支持加载扩展的 Chromium 或 Chrome for Testing 可执行文件路径，先停止占用 43130 端口的本机助手，依次运行 `node tests/browser/desktop.mjs`、`node tests/browser/catalog.mjs`、`node tests/browser/direct.mjs`、`node tests/browser/inline.mjs`、`node tests/browser/extension.mjs`、`node tests/browser/real-extension.mjs` 和 `node tests/browser/widget.mjs`。其他场景见操作手册。
- 在有图形会话的 Mac 上，构建后运行 `node tests/mac/window.mjs`。它使用临时 WebKit 存储和虚构的同名会话，检查不同窗口大小下的四边覆盖、折叠、项目概况、多次进入画布的定位和返回链接，不会打开真实会话。
- 可选的本机互通测试使用 Codex CLI 和本地模拟模型。在已构建项目内，使用 `node tests/browser/native.mjs --projects-only` 测试新建项目与自动发现，使用 `node tests/browser/native.mjs --cross-only` 测试同一会话的双向读写，使用 `node tests/browser/native.mjs --ui-only` 测试独立版界面。Mac 默认使用 ChatGPT.app 附带的 CLI，可通过 `XUTU_TEST_CLI` 指定其他兼容的可执行文件。Windows 的临时 npm 目录与可执行文件设置见打包流程。测试使用临时 HOME 和 CODEX_HOME。

## 来源与许可

叙图在 [CaudalFlow](https://github.com/caudal-labs/caudalflow) 的基础上修改。保留了 Caudal Labs 的 [MIT 许可](LICENSE)。各运行包附带第三方依赖的许可说明。
