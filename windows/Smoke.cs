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
                if(Host.Thread(Host.Link(sample))!=sample||Host.Thread("codex://threads/"+sample+"?extra")!=""||
                   Host.Link("../task")!=null||Host.Export("https://example.com",service.Origin))
                    throw new InvalidOperationException("Invalid link policy");
                await Expect("document.querySelector('.native-back')?.dataset.visit==='"+visit+"'");
                Browser.Profile.PreferredColorScheme=CoreWebView2PreferredColorScheme.Light;
                await Expect("document.querySelector('.app')?.dataset.theme==='pine'");
                await Expect("document.querySelector('.scene-light')?.width>300");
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
                await Expect("document.querySelectorAll('.scene-light').length===1");
                await Expect("getComputedStyle(document.querySelector('.scene-art')).backgroundImage.includes('pine.png')");
                Console.WriteLine("PASS WebView2 bridge, theme, profile, app and loopback");
                Result=0;exiting=true;Close();
            } catch(Exception ex) { Fail(ex.ToString()); }
        }
    }
}
