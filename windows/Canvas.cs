using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Timer = System.Windows.Forms.Timer;

namespace Xutu
{
    internal sealed partial class Canvas : Form
    {
        public int Result {get;private set;}
        private readonly bool smoke;
        private readonly EventWaitHandle wake;
        private readonly string data;
        private readonly WebView2 web = new WebView2 { Dock=DockStyle.Fill };
        private readonly Label status = new Label { Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,
            Text="正在打开叙图画布…",BackColor=Color.FromArgb(246,248,245),ForeColor=Color.FromArgb(37,71,57) };
        private readonly LocalService service;
        private readonly NotifyIcon tray = new NotifyIcon();
        private readonly Tab tab = new Tab();
        private readonly Timer timer = new Timer {Interval=210};
        private readonly ToolStripMenuItem switchTab = new ToolStripMenuItem("在 Codex 窗口边缘显示入口") {Checked=true,CheckOnClick=true};
        private IntPtr pinned,host;
        private bool ready,closing,exiting,starting=true;
        private string visit="",current="";
        private CoreWebView2 Browser => web.CoreWebView2;
        private string Preference => Path.Combine(data,"edge.txt");
        private bool Trusted => service.Running && Browser!=null && Browser.Source==service.Page;

        public Canvas(bool test,EventWaitHandle handle)
        {
            smoke=test;wake=handle;service=new LocalService(test);
            Text="叙图画布";
            Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            data=test?Path.Combine(Path.GetTempPath(),"xutu-window-"+Guid.NewGuid().ToString("N"))
                :Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Xutu","Canvas");
            Directory.CreateDirectory(data);
            StartPosition=FormStartPosition.CenterScreen;
            AutoScaleMode=AutoScaleMode.Dpi;
            var area=Screen.PrimaryScreen.WorkingArea;
            Size=new Size(Math.Min(1410,area.Width-32),Math.Min(900,area.Height-32));
            MinimumSize=new Size(480,360);
            Controls.Add(web);Controls.Add(status);
            status.BringToFront();
            if(!test)SetupTray();
            Shown+=async (_,__)=>await Initialize();
            FormClosing+=(_,e)=>{
                if(!smoke&&!exiting&&host!=IntPtr.Zero&&e.CloseReason==CloseReason.UserClosing) {
                    e.Cancel=true;_ = Return();
                }
            };
            FormClosed+=(_,__)=>Shutdown();
        }

        private void SetupTray()
        {
            try {
                var bits=File.ReadAllLines(Preference);
                if(bits.Length==2&&int.TryParse(bits[0],out int p)&&p>=0&&p<=1000) {
                    tab.Position=p/1000.0;switchTab.Checked=bits[1]!="off";
                }
            } catch(IOException){} catch(UnauthorizedAccessException){}
            tray.Icon=Icon;tray.Text=Text;
            var menu=new ContextMenuStrip();
            menu.Items.Add("打开叙图画布",null,(_,__)=>OpenWindow(IntPtr.Zero));
            menu.Items.Add(switchTab);
            switchTab.CheckedChanged+=(_,__)=>{ SavePreference();UpdateTab(); };
            menu.Items.Add("恢复入口位置",null,(_,__)=>{tab.Position=.38;SavePreference();UpdateTab();});
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出叙图",null,(_,__)=>{ exiting=true;Close(); });
            tray.ContextMenuStrip=menu;tray.Visible=true;
            tray.DoubleClick+=(_,__)=>OpenWindow(IntPtr.Zero);
            timer.Tick+=(_,__)=>{
                if(wake.WaitOne(0))OpenWindow(IntPtr.Zero);
                UpdateTab();
            };
            tab.OpenCanvas=()=>{
                var h=pinned;
                if(h!=IntPtr.Zero && h==Host.GetForegroundWindow())OpenWindow(h);
            };
            tab.Reposition=y=>{
                if(!Host.Fits(pinned,out var frame))return;
                var rect=Rectangle.Intersect(frame,Screen.FromHandle(pinned).WorkingArea);
                var pad=Math.Max(9,tab.Height/4);
                tab.Position=Math.Max(0, Math.Min(1,(y-rect.Top-pad)/Math.Max(1,rect.Height-tab.Height-2*pad)));
                tab.Pin(frame,pinned);
            };
            tab.MouseCaptureChanged+=(_,__)=>{if(!tab.Capture)SavePreference();};
        }

        private void SavePreference()
        {
            try { File.WriteAllLines(Preference,new[]{((int)(tab.Position*1000)).ToString(),switchTab.Checked?"on":"off"}); }
            catch(IOException){}catch(UnauthorizedAccessException){}
        }

        private void UpdateTab()
        {
            if(exiting||starting||tab.Capture)return;
            if(Visible&&host!=IntPtr.Zero){
                if(Host.Fits(host,out var b)){
                    if(Bounds!=b)Bounds=b;
                } else { // Minimized/closed host: let the user keep working in a normal window.
                    host=IntPtr.Zero;
                    FormBorderStyle=FormBorderStyle.Sizable;
                    CenterToScreen();
                }
            }
            IntPtr fg=Host.GetForegroundWindow();
            if(switchTab.Checked&&Host.Fits(fg,out var frame)){
                pinned=fg;tab.Pin(frame,fg);
            } else {
                pinned=IntPtr.Zero;
                if(tab.Visible)tab.Hide();
            }
        }

        private void OpenWindow(IntPtr target)
        {
            if(exiting||starting||closing)return;
            tab.Hide();pinned=IntPtr.Zero;
            host=target;
            WindowState=FormWindowState.Normal;
            if(Host.Fits(target,out var frame)){
                FormBorderStyle=FormBorderStyle.None;
                Bounds=frame;
            }else{
                host=IntPtr.Zero;
                FormBorderStyle=FormBorderStyle.Sizable;
                if(!Visible)CenterToScreen();
            }
            Show();Activate();web.Focus();
            if(ready)_=EnterVisit();
        }

        private async Task Initialize()
        {
            try {
                service.Stopped+=()=>{
                    if(!exiting&&IsHandleCreated)
                        BeginInvoke(new Action(()=>Fail("本机服务已停止，请重新打开叙图。")));
                };
                await service.Start();
                if(exiting)return;
                var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"WebView"));
                if(exiting)return;
                await web.EnsureCoreWebView2Async(env);
                if(exiting)return;
                ConfigureBrowser();
                Browser.Navigate(service.Page);
                await Task.Delay(30000);
                if(!ready&&!exiting)Fail("打开画布超时，请重新启动叙图。");
            } catch(WebView2RuntimeNotFoundException) {
                Fail("请安装 Microsoft Edge WebView2 运行时后再打开叙图。下载地址见安装说明。");
            } catch(Exception e) {
                if(smoke)Console.Error.WriteLine(e);
                Fail(e is IOException ? e.Message : "启动叙图失败，请检查安装文件与 WebView2 运行时。");
            }
        }

        private void ConfigureBrowser()
        {
            var b=Browser;
            b.Settings.AreHostObjectsAllowed=false;
            b.Settings.AreDevToolsEnabled=false;
            b.Settings.IsStatusBarEnabled=false;
            b.Settings.IsPasswordAutosaveEnabled=false;
            b.Settings.IsGeneralAutofillEnabled=false;
            b.Settings.AreBrowserAcceleratorKeysEnabled=false;
            b.Settings.IsWebMessageEnabled=true;
            b.Profile.PreferredColorScheme=CoreWebView2PreferredColorScheme.Auto;
            b.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            b.AddWebResourceRequestedFilter(service.Origin+"/*",CoreWebView2WebResourceContext.All);
            b.WebResourceRequested+=(_,e)=>{
                if(!service.Running || !e.Request.Uri.StartsWith(service.Origin+"/",StringComparison.Ordinal))return;
                e.Request.Headers.SetHeader("X-Xutu-Window",service.Key);
            };
            b.NavigationStarting+=(_,e)=>{
                if(e.Uri==service.Page&&!e.IsRedirected)return;
                e.Cancel=true;
                if(e.IsUserInitiated&&Trusted&&Host.Thread(e.Uri)!="")_ = Return(Host.Thread(e.Uri));
            };
            b.FrameNavigationStarting+=(_,e)=>e.Cancel=true;
            b.NewWindowRequested+=(_,e)=>{
                e.Handled=true;
                if(e.IsUserInitiated&&Trusted&&Host.Thread(e.Uri)!="")_ = Return(Host.Thread(e.Uri));
            };
            b.DownloadStarting+=(_,e)=>{
                if(!Trusted || !Host.Export(e.DownloadOperation.Uri,service.Origin)){
                    e.Cancel=true;return;
                }
                using(var save=new SaveFileDialog {Title="导出叙图备份",Filter="画布备份 (*.json)|*.json",
                    FileName=Path.GetFileNameWithoutExtension(e.ResultFilePath)+".json",DefaultExt="json",
                    AddExtension=true,OverwritePrompt=true}) {
                    if(save.ShowDialog(this)==DialogResult.OK)e.ResultFilePath=save.FileName;
                    else e.Cancel=true;
                }
                e.Handled=true;
            };
            b.WebMessageReceived+=async (_,e)=>{
                if(!Trusted || e.Source!=service.Page)return;
                string text;
                try {text=e.TryGetWebMessageAsString();}catch(ArgumentException){return;}
                if(text=="close"&&Visible&&!smoke)await Return();
                var action=Host.ContextAction(text,visit);
                if(action!=""&&Visible&&ready&&!closing&&(!entering||action=="status")&&!smoke) {
                    await HandleContext(text,action);
                    return;
                }
                string thread=Host.DirectThread(text,visit);
                if(thread!=""&&Visible&&ready&&!entering&&!smoke)await Return(thread);
                if(text!="ready")return;
                ready=true;starting=false;
                status.Hide();
                if(!smoke)timer.Start();
                web.Focus();
                await EnterVisit();
                if(smoke)await Smoke();
            };
            b.NavigationCompleted+=(_,e)=>{
                if(!e.IsSuccess&&e.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled)
                    Fail("未能加载叙图本机页面，请重新启动叙图。");
            };
            web.KeyDown+=(_,e)=>{
                if(e.Control && e.KeyCode==Keys.W){
                    e.SuppressKeyPress=e.Handled=true;_ = Return();
                }
            };
        }

        private bool entering;
        private async Task HandleContext(string text,string action)
        {
            var expected=visit;
            var prefix="CTX "+expected+" "+text.Split(':')[2]+" ";
            string reply=prefix+"unavailable";
            try {
                bool accepted=true;
                if(action=="install"||action=="remove") {
                    var prompt=action=="install"?
                        "要在 Codex 用户配置 hooks.json 添加叙图钩子吗？每次提问时，Codex 会将输入交给本机脚本。脚本不保存问题，只向画布指定的会话提供连线背景。还需在 Codex 的设置中审核钩子。":
                        "从 hooks.json 移除叙图钩子？其他钩子和已发送的对话保持原样。";
                    accepted=MessageBox.Show(this,prompt,Text,MessageBoxButtons.OKCancel,
                        MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.OK;
                }
                if(!Visible||closing||!Trusted||expected!=visit)return;
                if(accepted) {
                    string value=await service.Exchange(text,8000);
                    if(value!=null&&value.StartsWith(prefix,StringComparison.Ordinal))reply=value;
                } else reply=prefix+"cancelled";
            } catch(Exception) { /* a closed pipe never enables inheritance */ }
            if(!exiting&&Visible&&!closing&&Trusted&&expected==visit) {
                var encoded=new JavaScriptSerializer().Serialize(reply);
                try { await Browser.ExecuteScriptAsync("window.dispatchEvent(new CustomEvent('xutu-context',{detail:"+encoded+"}))"); }
                catch(InvalidOperationException) {}
            }
        }

        private async Task EnterVisit()
        {
            if(entering||!Trusted||!Visible)return;
            entering=true;
            try {
                visit=Guid.NewGuid().ToString("D");
                if(!smoke)await service.Exchange("visit:"+visit,0);
                current="";
                if(!smoke && Host.Windows().Count==1)current=await service.Current(visit);
                if(!Trusted||!Visible)return;
                // Both strings have already passed strict canonical GUID checks.
                await Browser.ExecuteScriptAsync("window.dispatchEvent(new CustomEvent('xutu-entry',{detail:{visit:'"+
                    visit+"',threadId:'"+current+"',inherit:"+(smoke?"false":"true")+"}}));window.dispatchEvent(new Event('xutu-resume'))");
            } catch(Exception e) {if(!exiting)Debug.WriteLine(e.Message);}
            finally { entering=false; }
        }

        private async Task Return(string explicitId=null)
        {
            if(closing||exiting||!Visible||smoke)return;
            closing=true;
            var expected=visit;
            try {
                string id=Host.Id(explicitId);
                if(id==""&&ready&&Trusted&&!entering){
                    string script="(()=>{const el=document.querySelector('button.native-back');return el?.dataset.visit==='"+
                        expected+"'?el.dataset.thread:''})()";
                    var observation=Browser.ExecuteScriptAsync(script);
                    if(await Task.WhenAny(observation,Task.Delay(900))==observation && Trusted && visit==expected)
                        id=Host.Id(new JavaScriptSerializer().Deserialize<string>(await observation));
                }
                if(exiting||!Visible||expected!=visit)return;
                var target=host;
                if(!Host.Fits(target,out _))target=Host.Windows().FirstOrDefault();
                if(id!="" && (explicitId!=null||id!=current||target==IntPtr.Zero)){
                    if(!Host.Open(id)) {
                        await service.Exchange("visit:"+visit,0);
                        MessageBox.Show(this,"Windows 没有可用的 Codex 会话链接。请在 Codex 中打开这段对话。",Text);
                        if(target==IntPtr.Zero || explicitId!=null)return;
                    } else {
                        Hide();host=IntPtr.Zero;
                        if(explicitId!=null)await service.Exchange("opened:"+expected+":"+id,0);
                        return;
                    }
                }
                if(target!=IntPtr.Zero){
                    Hide();host=IntPtr.Zero;Host.SetForegroundWindow(target);
                } else {
                    tray.ShowBalloonTip(3000,Text,"画布已收至通知区域，双击图标可重新打开。",ToolTipIcon.Info);
                    Hide();
                }
            } catch(Exception e){Debug.WriteLine(e.Message);}
            finally {closing=false;}
        }

        private void Fail(string message)
        {
            if(exiting)return;
            Result=1;
            if(smoke)Console.Error.WriteLine(message);
            else MessageBox.Show(message,Text,MessageBoxButtons.OK,MessageBoxIcon.Warning);
            exiting=true;Close();
        }
        private void Shutdown()
        {
            exiting=true;timer.Stop();timer.Dispose();
            tray.Visible=false;tray.ContextMenuStrip?.Dispose();tray.Dispose();tab.Dispose();
            web.Dispose();service.Dispose();
        }
    }
}
