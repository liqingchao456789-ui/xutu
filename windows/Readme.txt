叙图 Xutu · Windows x64 测试版 1.14

请完整解压 ZIP 后双击 Xutu.exe，或使用同版本的安装程序。
适用于 64 位 Windows 10 22H2 和 Windows 11。已包含 Node.js。
需要 Microsoft Edge WebView2 运行时和 .NET Framework 4.8。
WebView2 官方下载 https://developer.microsoft.com/microsoft-edge/webview2/
此版本未使用商业代码签名。请从本项目的 GitHub Releases 下载并核对 SHA-256。

使用画布
1. 先打开并登录 Windows 本机的 Codex 桌面端，再启动叙图。
2. 在叙图窗口直接使用画布，或切换到 Codex，点窗口右侧的「画布」。入口可以上下拖动。
3. 选中已关联的块后，点「返回 Codex」或按 Ctrl+W。打开原会话需要系统已注册 codex://。
4. 点顶部的主题名称。默认跟随系统，浅色用松间，深色用夜航。点击主题即可固定使用。
5. 系统托盘提供显示入口、恢复位置和退出功能。关闭独立窗口会退出，返回 Codex 会保留画布。
6. 浏览、主题和连线不消耗额度。点击发送或在输入框按 Enter 确认提问时，会在对应原会话内发起请求。

如果没有自动显示会话
请确认 Windows 本机已安装并登录支持 app-server 的 Codex。仅安装在 WSL 内的 CLI 不在本版读取范围。
如桌面安装包没有提供可用的命令行，请按 https://developers.openai.com/codex/cli/ 安装 Windows 原生 CLI，
先运行 codex 并完成登录，再从通知区域退出并重新启动叙图。可以先在画布上创建本地项目。
多窗口、缺少路由记录或系统未提供会话链接时，请手动选择目标会话。

本机数据与隐私
本程序是独立的社区工具。它不修改 Codex 安装文件，不需要管理员身份，也不会在开机时自动启动。
默认从本机 Codex 目录自动发现项目与会话。可在画布上暂停。自定义图片、视频和布局仅存在本机。
数据目录为 %LOCALAPPDATA%\Xutu\Canvas。便携版和安装版共用该目录，卸载保留数据。
分享问题时请使用虚构内容，不要上传真实聊天备份。更换账号前请注意本地画布不会自动清空。
项目与源码 https://github.com/liqingchao456789-ui/xutu
