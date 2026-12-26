using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Collections.Generic;

namespace Xutu
{
    // No captions, accessibility tree, screenshots or process injection.
    // Track only visible top-level windows belonging to the desktop client.
    internal static class Host
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct Rect { public int Left, Top, Right, Bottom; }
        private delegate bool Visitor(IntPtr h, IntPtr data);
        [DllImport("user32.dll")] private static extern bool EnumWindows(Visitor f, IntPtr data);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr h, uint cmd);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
        [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out Rect r);
        [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr h, int id, out Rect r, int size);
        [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr h, int id, out int value, int size);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
        private static string cachedName = "";
        private static int cachedPid;

        public static bool Fits(IntPtr h, out Rectangle bounds)
        {
            bounds = Rectangle.Empty;
            if (h == IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h) || GetWindow(h, 4) != IntPtr.Zero)
                return false;
            if (DwmGetWindowAttribute(h, 14, out int cloaked, 4)==0 && cloaked!=0) return false;
            if (DwmGetWindowAttribute(h, 9, out Rect r, 16)!=0 && !GetWindowRect(h, out r)) return false;
            if (r.Right-r.Left<480 || r.Bottom-r.Top<360) return false;
            GetWindowThreadProcessId(h, out int pid);
            if (pid<=0) return false;
            if (pid!=cachedPid)
            {
                try {
                    using (var process=Process.GetProcessById(pid))
                    {
                        var name=process.ProcessName.ToLowerInvariant();
                        // The unified Windows desktop package can have ChatGPT as
                        // its executable. A generic browser window never matches.
                        if (name=="chatgpt") {
                            var path=process.MainModule?.FileName ?? "";
                            if (!path.Contains(@"\OpenAI.Codex_") && !path.Contains(@"\OpenAI.ChatGPT-Desktop_"))
                                name="";
                        }
                        cachedName=name;
                        cachedPid=pid;
                    }
                } catch { return false; }
            }
            if (cachedName!="codex" && cachedName!="chatgpt") return false;
            bounds=Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom);
            return true;
        }

        public static List<IntPtr> Windows()
        {
            var all=new List<IntPtr>();
            EnumWindows((h,_)=>{ if (Fits(h,out var bounds)) all.Add(h); return true; },IntPtr.Zero);
            return all;
        }

        public static string Id(string input)
        {
            return input!=null && input.Length==36 && Guid.TryParseExact(input,"D",out var id) &&
                id.ToString("D").Equals(input,StringComparison.OrdinalIgnoreCase) ? id.ToString("D") : "";
        }
        public static string Link(string id)
        {
            string value=Id(id);
            return value.Length==0 ? null : "codex://threads/"+value;
        }
        public static string DirectThread(string text, string visit)
        {
            if(text==null || text.Length!=78 || Id(visit)=="" ||
                !text.StartsWith("open:"+visit+":",StringComparison.Ordinal))return "";
            return Id(text.Substring(42));
        }
        public static string ContextAction(string text,string visit)
        {
            if(text==null || text.Length>150000 || Id(visit)=="" ||
               !text.StartsWith("ctx:"+visit+":",StringComparison.Ordinal))return "";
            var p=text.Split(':');
            if(p.Length!=5 || Id(p[2])=="")return "";
            if(p[3]=="arm")
                return System.Text.RegularExpressions.Regex.IsMatch(p[4],@"\A[A-Za-z0-9+/]+=*\z")?"arm":"";
            return p[4]=="" && (p[3]=="install"||p[3]=="remove"||p[3]=="status"||p[3]=="clear")?p[3]:"";
        }
        public static string Thread(string url)
        {
            const string prefix="codex://threads/";
            if (url==null || !url.StartsWith(prefix,StringComparison.Ordinal)) return "";
            return Id(url.Substring(prefix.Length));
        }
        public static bool Open(string id)
        {
            string href=Link(id);
            if (href==null) return false;
            try {
                Process.Start(new ProcessStartInfo(href) { UseShellExecute=true })?.Dispose();
                return true;
            } catch { return false; }
        }
        public static bool Export(string uri,string origin)
        {
            string prefix="blob:"+origin+"/";
            return uri!=null && uri.StartsWith(prefix,StringComparison.Ordinal) &&
                Id(uri.Substring(prefix.Length))!="";
        }
    }
}
