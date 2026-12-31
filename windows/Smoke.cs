using System;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace Xutu
{
    // --smoke-test runs in a private temporary WebView profile with CLI discovery,
    // route lookup, the floating tab and external navigation disabled.
    internal sealed partial class Canvas
    {
        private async Task Expect(string test)
        {
            for(int i=0;i<50;i++)
            {
                if((await Browser.ExecuteScriptAsync("Boolean("+test+")"))=="true")return;
                await Task.Delay(85);
            }
            throw new InvalidOperationException("Windows check failed: "+test);
        }

        private async Task Smoke()
        {
            try {
                if(!smoke||!Trusted)throw new InvalidOperationException("Not test context");
                string sample="00000000-0000-7000-8000-000000000001";
                if(Host.DirectThread("open:"+visit+":"+sample,visit)!=sample ||
                   Host.DirectThread("open:"+sample+":"+sample,visit)!="" ||
                   Host.DirectThread("open:"+visit+":"+sample+"?extra",visit)!="" ||
                   Host.DirectThread("open:"+visit+":https://example.com",visit)!="")
                    throw new InvalidOperationException("Invalid direct navigation policy");
                var ask="ctx:"+visit+":"+sample+":";
                if(Host.ContextAction(ask+"status:",visit)!="status" ||
                   Host.ContextAction(ask+"arm:e30=",visit)!="arm" ||
                   Host.ContextAction(ask+"remove:",sample)!="" ||
                   Host.ContextAction(ask+"install:some-path",visit)!="" ||
                   Host.ContextAction(ask+"arm:e30=\n",visit)!="" ||
                   Host.ContextAction(ask+"visit:",visit)!="")
                    throw new InvalidOperationException("Invalid hook bridge policy");
                if(Host.Thread(Host.Link(sample))!=sample||Host.Thread("codex://threads/"+sample+"?extra")!=""||
                   Host.Link("../task")!=null||Host.Export("https://example.com",service.Origin))
                    throw new InvalidOperationException("Invalid link policy");
                await Expect("document.querySelector('.native-back')?.dataset.visit==='"+visit+"'");
                Browser.Profile.PreferredColorScheme=CoreWebView2PreferredColorScheme.Light;
                await Expect("document.querySelector('.app')?.dataset.theme==='pine'");
                await Expect("document.querySelector('.scene-surface')?.width>300 || !!document.querySelector('.scene-art[data-renderer=still] .scene-poster')");
                Browser.Profile.PreferredColorScheme=CoreWebView2PreferredColorScheme.Dark;
                await Expect("document.querySelector('.app').dataset.theme==='night'");
                await Browser.ExecuteScriptAsync("document.querySelector('.look-menu>button').click()");
                await Expect("document.querySelector('[data-choice=prism]')");
                foreach (var item in new []{"prism","paper"}){
                    await Browser.ExecuteScriptAsync("document.querySelector('[data-choice="+item+"]').click()");
                    await Expect("document.querySelector('.app').dataset.theme==='"+item+"'");
                }
                Browser.Profile.PreferredColorScheme=CoreWebView2PreferredColorScheme.Light;
                await Task.Delay(300);
                await Expect("document.querySelector('.app').dataset.theme==='paper'");
                await Browser.ExecuteScriptAsync("document.querySelector('.look-check').click()");
                await Expect("document.querySelector('.app').dataset.theme==='pine'");
                await Expect("document.querySelectorAll('.scene-surface, .scene-light').length===1");
                await Expect("document.querySelector('.scene')?.dataset.material==='silk'");
                await Browser.ExecuteScriptAsync("document.querySelector('[data-material-choice=ink]').click()");
                await Expect("document.querySelector('.scene[data-material=ink] .scene-surface')");
                await Browser.ExecuteScriptAsync("document.querySelector('[data-backdrop-choice=lake]').click()");
                await Expect("document.querySelector('.scene[data-material=lake] .scene-surface')");
                await Browser.ExecuteScriptAsync("document.querySelector('[data-backdrop-choice=dots]').click()");
                await Expect("document.querySelector('.scene')?.dataset.backdrop==='dots'");
                await Browser.ExecuteScriptAsync("document.querySelector('[data-backdrop-choice=original]').click()");
                await Expect("getComputedStyle(document.querySelector('.scene-art')).backgroundImage.includes('pine.png')");
                await Browser.ExecuteScriptAsync("document.querySelector('[data-backdrop-choice=vista]').click()");
                await Expect("document.querySelector('.scene .vista-art')?.dataset.paint==='pine'");
                await Browser.ExecuteScriptAsync(@"(()=>{
                    const canvas=document.createElement('canvas');
                    canvas.width=40;canvas.height=30;
                    canvas.getContext('2d').fillRect(0,0,40,30);
                    canvas.toBlob(blob=>{
                        const data=new DataTransfer();
                        data.items.add(new File([blob],'local.png',{type:'image/png'}));
                        const field=document.querySelector('.look-panel input[type=file]');
                        field.files=data.files;
                        field.dispatchEvent(new Event('change',{bubbles:true}));
                    });
                })()");
                await Expect("document.querySelector('.scene[data-custom] img')?.naturalWidth===40");
                await Browser.ExecuteScriptAsync("document.querySelector('.look-files button:nth-child(2)').click()");
                await Expect("!document.querySelector('.scene[data-custom],.look-files button:nth-child(2)')");
                Console.WriteLine("PASS local background storage, display and removal");
                Console.WriteLine("PASS WebView2 bridge, theme, profile, app and loopback");
                Result=0;exiting=true;Close();
            } catch(Exception ex) { Fail(ex.ToString()); }
        }
    }
}
