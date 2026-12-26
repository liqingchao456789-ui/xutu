using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace Xutu
{
    // A single wrapper owns the server. No tokens in URLs, CLI arguments,
    // log files, browser storage or the child environment.
    internal sealed class LocalService : IDisposable
    {
        private readonly Process child = new Process();
        private readonly bool smoke;
        private bool started;
        private readonly SemaphoreSlim channel = new SemaphoreSlim(1,1);
        public string Origin { get; private set; }
        public string Page => Origin + "/?codex=1&overlay=1";
        public string Key { get; }
        public bool Running => started && !child.HasExited;
        public event Action Stopped;

        public LocalService(bool test)
        {
            smoke = test;
            var data = new byte[32];
            using (var r = RandomNumberGenerator.Create()) r.GetBytes(data);
            Key = BitConverter.ToString(data).Replace("-", "").ToLowerInvariant();
        }

        public async Task Start()
        {
            var root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "resources");
            var info = new ProcessStartInfo
            {
                FileName = Path.Combine(root, "node.exe"),
                WorkingDirectory = root,
                Arguments = @"--no-warnings windows\host.mjs" + (smoke ? " --smoke-test" : ""),
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            info.EnvironmentVariables.Clear();
            string[] pass = {"SystemRoot","PATH","USERPROFILE","APPDATA","LOCALAPPDATA","ProgramFiles",
                "ProgramFiles(x86)","ProgramW6432","ProgramData","TEMP","TMP","USERNAME","LANG",
                "PATHEXT","PROCESSOR_ARCHITECTURE","CODEX_HOME","HTTPS_PROXY","HTTP_PROXY","NO_PROXY"};
            foreach (string k in pass)
            {
                var v = Environment.GetEnvironmentVariable(k);
                if (!string.IsNullOrEmpty(v)) info.EnvironmentVariables[k] = v;
            }
            child.StartInfo = info;
            child.EnableRaisingEvents = true;
            child.Exited += (_, __) => { if (started) Stopped?.Invoke(); };
            started = child.Start();
            child.BeginErrorReadLine();
            child.StandardInput.AutoFlush = true;
            child.StandardInput.WriteLine(Key);
            string line = await Response(35000);
            if (line == "OCCUPIED") throw new IOException("本机端口 43128 已占用，请先退出旧版叙图。");
            if (line == null || !line.StartsWith("READY ", StringComparison.Ordinal) ||
                !int.TryParse(line.Substring(6), out int port) || port < 1 || port > 65535 ||
                (!smoke && port != 43128))
                throw new IOException("叙图本机服务没有就绪，请检查安装文件。");
            Origin = "http://127.0.0.1:" + port;
        }

        private async Task<string> Response(int timeout)
        {
            var read = child.StandardOutput.ReadLineAsync();
            if (await Task.WhenAny(read, Task.Delay(timeout)) != read)
                throw new IOException("叙图本机服务没有及时响应。");
            return await read;
        }

        public async Task<string> Current(string visit)
        {
            if (!Running || !Guid.TryParseExact(visit, "D", out _)) return "";
            string reply = await Exchange(visit,3000);
            string prefix = "ENTRY " + visit + " ";
            if (reply == null || !reply.StartsWith(prefix, StringComparison.Ordinal)) return "";
            return Host.Id(reply.Substring(prefix.Length));
        }

        public async Task<string> Exchange(string line, int timeout)
        {
            await channel.WaitAsync();
            try {
                if(!Running)return "";
                await child.StandardInput.WriteLineAsync(line);
                return timeout>0 ? await Response(timeout) : "";
            }
            finally { channel.Release(); }
        }

        public void Dispose()
        {
            if (started)
            {
                started = false;
                try { child.StandardInput.Close(); } catch (IOException) {}
                try { if (!child.WaitForExit(2200)) child.Kill(); }
                catch (InvalidOperationException) {}
            }
            child.Dispose();
        }
    }
}
