using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Text;
using System.Threading;

/// Runs one Korè program in the background as a Windows service, starts it again if it stops by itself, and keeps its log.
/// Usage: KoreService.exe office|bridge [--root <data folder>] [--console]
class KoreService : ServiceBase
{
    readonly string part, root;
    readonly ManualResetEvent stopping = new ManualResetEvent(false);
    readonly object gate = new object();
    Process child;
    Thread keeper;
    LogFile log;

    KoreService(string part, string root)
    {
        this.part = part;
        this.root = root;
        ServiceName = part == "office" ? "KoreOfficeServer" : "KoreDeviceBridge";
        CanShutdown = true;
    }

    static int Main(string[] args)
    {
        string part = args.Length > 0 ? args[0] : "";
        if (part != "office" && part != "bridge") { Console.Error.WriteLine("Say which program to run: office or bridge."); return 2; }
        string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kore Office");
        bool console = false;
        for (int i = 1; i < args.Length; i++)
        {
            if (args[i] == "--console") console = true;
            else if (args[i] == "--root" && i + 1 < args.Length) root = Path.GetFullPath(args[++i]);
        }
        var service = new KoreService(part, root);
        if (!console) { Run(service); return 0; }
        // For checks: runs until its input ends.
        service.OnStart(args);
        while (Console.In.ReadLine() != null) { }
        service.OnStop();
        return 0;
    }

    protected override void OnStart(string[] args)
    {
        log = new LogFile(Path.Combine(root, "logs", part));
        keeper = new Thread(Keep);
        keeper.IsBackground = true;
        keeper.Start();
    }

    protected override void OnShutdown() { OnStop(); }

    protected override void OnStop()
    {
        stopping.Set();
        // Not available outside a real service, such as during a check.
        try { RequestAdditionalTime(25000); } catch (InvalidOperationException) { }
        Process p;
        lock (gate) p = child;
        if (p != null)
        {
            // Closing its input asks it to finish what it is saving and leave.
            try { p.StandardInput.Close(); } catch (Exception) { }
            try { if (!p.WaitForExit(15000)) { log.Write("It didn't stop in time, so it was ended."); p.Kill(); } } catch (InvalidOperationException) { }
        }
        if (keeper != null) keeper.Join(5000);
        log.Write("Stopped.");
    }

    void Keep()
    {
        int[] waits = { 2, 5, 10, 30, 60 };
        int failures = 0;
        while (!stopping.WaitOne(0))
        {
            var started = DateTime.UtcNow;
            try
            {
                RunOnce();
            }
            catch (Exception e)
            {
                log.Write("Could not start: " + e.Message);
            }
            if (stopping.WaitOne(0)) return;
            if (DateTime.UtcNow - started > TimeSpan.FromMinutes(5)) failures = 0;
            int wait = waits[Math.Min(failures++, waits.Length - 1)];
            log.Write("It stopped by itself. Starting again in " + wait + " seconds.");
            if (stopping.WaitOne(wait * 1000)) return;
        }
    }

    void RunOnce()
    {
        string here = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(here, part == "office" ? "office-server.cjs" : "device-bridge.cjs");
        var info = new ProcessStartInfo(Path.Combine(here, "node.exe"), "--disable-warning=ExperimentalWarning \"" + script + "\"");
        info.WorkingDirectory = here;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardInput = info.RedirectStandardOutput = info.RedirectStandardError = true;
        info.StandardOutputEncoding = info.StandardErrorEncoding = Encoding.UTF8;
        info.EnvironmentVariables["KORE_SERVICE"] = "1";
        info.EnvironmentVariables["NODE_ENV"] = "production";
        // Would let someone else's settings change how the program runs.
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables[part == "office" ? "KORE_OFFICE_CONFIG" : "KORE_BRIDGE_CONFIG"] = Path.Combine(root, "config", part, part + ".json");
        using (var p = new Process())
        {
            p.StartInfo = info;
            p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) log.Write(e.Data); };
            p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) log.Write(e.Data); };
            lock (gate)
            {
                if (stopping.WaitOne(0)) return;
                p.Start();
                child = p;
            }
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            log.Write("Started, process " + p.Id + ".");
            p.WaitForExit();
            lock (gate) child = null;
            log.Write("Ended with code " + p.ExitCode + ".");
        }
    }
}

/// One file and the one before it, so the log can never fill the disk.
class LogFile
{
    readonly string file;
    readonly object gate = new object();

    public LogFile(string folder)
    {
        Directory.CreateDirectory(folder);
        file = Path.Combine(folder, "log.txt");
    }

    public void Write(string line)
    {
        lock (gate)
        {
            try
            {
                if (File.Exists(file) && new FileInfo(file).Length > 5000000)
                {
                    File.Delete(file + ".1");
                    File.Move(file, file + ".1");
                }
                File.AppendAllText(file, DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ") + " " + line + Environment.NewLine);
            }
            catch (IOException) { }
        }
    }
}
