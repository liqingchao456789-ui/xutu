; Build from the verified, freshly expanded portable archive. No installers run on startup.
[Setup]
AppId={{AF7669CC-8920-4F10-88BC-5C32872FEF71}
AppName=叙图画布
AppVersion=1.16.0
AppVerName=叙图画布 1.16 测试版
AppPublisher=Xutu
AppPublisherURL=https://github.com/liqingchao456789-ui/xutu
AppSupportURL=https://github.com/liqingchao456789-ui/xutu/issues
DefaultDirName={localappdata}\Programs\Xutu
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19045
SetupIconFile=app.ico
UninstallDisplayIcon={app}\Xutu.exe
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
OutputDir=..\release
OutputBaseFilename=Xutu-Setup-Windows-x64
CloseApplications=no
RestartApplications=no
AppMutex=Local\Xutu.Codex.Canvas
DisableReadyPage=no

[Tasks]
Name: "desktopicon"; Description: "在桌面创建快捷方式"; GroupDescription: "叙图画布"

[Files]
Source: "{#BuildSource}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\叙图画布"; Filename: "{app}\Xutu.exe"
Name: "{userdesktop}\叙图画布"; Filename: "{app}\Xutu.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Xutu.exe"; Description: "启动叙图画布"; Flags: nowait postinstall skipifsilent

[Messages]
SetupWindowTitle=安装 %1
ButtonBack=上一步(&B)
ButtonNext=下一步(&N)
ButtonCancel=取消
ButtonInstall=安装(&I)
ButtonFinish=完成(&F)
WizardSelectDir=选择安装位置
SelectDirDesc=将 [name] 安装到哪里？
SelectDirLabel3=安装程序将把 [name] 安装到下列文件夹。
SelectDirBrowseLabel=点击“下一步”继续，或者点击“浏览”选择其他文件夹。
ButtonBrowse=浏览(&B)...
DiskSpaceMBLabel=安装至少需要 [mb] MB 可用磁盘空间。
WizardSelectTasks=选择附加任务
SelectTasksDesc=还要执行哪些附加任务？
SelectTasksLabel2=请选择需要的附加任务，然后点击“下一步”。
WizardReady=准备安装
ReadyLabel1=即将把 [name] 安装到当前用户的电脑上。
ReadyLabel2a=点击“安装”继续，或点击“上一步”修改设置。
ReadyLabel2b=点击“安装”继续。
ReadyMemoDir=安装位置
ReadyMemoTasks=附加任务
WizardInstalling=正在安装
InstallingLabel=正在安装 [name]，请稍候。
FinishedHeadingLabel=[name] 安装完成
FinishedLabel=[name] 已安装完成。
FinishedLabelNoIcons=[name] 已安装完成。
ClickFinish=点击“完成”退出安装程序。
