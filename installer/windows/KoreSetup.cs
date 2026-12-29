using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Security;
using System.Net.Sockets;
using System.Reflection;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

/// Installs, updates, repairs and removes Korè Office on a Windows computer.
/// With no options it opens a window. For IT: /silent /cloud=https://... [/practice] [/thiscomputeronly] [/port=4300], or /silent /uninstall [/deletedata].
/// /selftest=<empty folder> runs everything from that folder without installing anything, then stops it again.
static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        var o = new Options(args);
        try
        {
            if (o.SelfTest != null) return new Installer(o, Console.WriteLine).SelfTest() ? 0 : 1;
            if (!IsAdmin()) return Elevate(args);
            if (o.Uninstall && RunningFromInstall()) return RunFromTemp(args);
            if (o.Silent)
            {
                var i = new Installer(o, Console.WriteLine);
                if (o.Uninstall) i.Uninstall(o.DeleteData); else i.Install();
                return 0;
            }
            Application.EnableVisualStyles();
            Application.Run(new SetupWindow(o));
            return 0;
        }
        catch (Exception e)
        {
            if (o.Silent || o.SelfTest != null) Console.Error.WriteLine(e.Message);
            else MessageBox.Show(e.Message, Installer.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static bool IsAdmin()
    {
        using (var me = WindowsIdentity.GetCurrent()) return new WindowsPrincipal(me).IsInRole(WindowsBuiltInRole.Administrator);
    }

    static int Start(string exe, string[] args, bool elevate)
    {
        var info = new ProcessStartInfo(exe, string.Join(" ", args.Select(a => "\"" + a.Replace("\"", "") + "\"")));
        info.UseShellExecute = true;
        if (elevate) info.Verb = "runas";
        try
        {
            using (var p = Process.Start(info))
            {
                if (!elevate) return 0;
                p.WaitForExit();
                return p.ExitCode;
            }
        }
        catch (System.ComponentModel.Win32Exception)
        {
            return 1; // The person said no to the Windows question.
        }
    }

    static int Elevate(string[] args) { return Start(Application.ExecutablePath, args, true); }
    static bool RunningFromInstall() { return Application.ExecutablePath.StartsWith(Installer.ProgramDir, StringComparison.OrdinalIgnoreCase); }

    /// A program can't delete itself, so removal runs from a copy.
    static int RunFromTemp(string[] args)
    {
        string dir = Path.Combine(Path.GetTempPath(), "KoreSetup-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        string copy = Path.Combine(dir, "KoreOfficeSetup.exe");
        File.Copy(Application.ExecutablePath, copy);
        return Start(copy, args, false);
    }
}

class Options
{
    public bool Silent, Uninstall, DeleteData, Practice, ThisComputerOnly;
    public string Cloud, SelfTest;
    public int Port = 4300, BridgePort = 4310;

    public Options(string[] args)
    {
        foreach (string a in args)
        {
            int at = a.IndexOf('=');
            string key = (at < 0 ? a : a.Substring(0, at)).ToLowerInvariant();
            string value = at < 0 ? "" : a.Substring(at + 1);
            switch (key)
            {
                case "/silent": Silent = true; break;
                case "/uninstall": Uninstall = true; break;
                case "/deletedata": DeleteData = true; break;
                case "/practice": Practice = true; break;
                case "/thiscomputeronly": ThisComputerOnly = true; break;
                case "/cloud": Cloud = value; break;
                case "/port": Port = int.Parse(value); break;
                case "/bridgeport": BridgePort = int.Parse(value); break;
                case "/selftest": SelfTest = Path.GetFullPath(value); break;
                default: throw new ArgumentException("Unknown option: " + a);
            }
        }
    }
}

class Installer
{
    public const string Name = "Korè Office";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\KoreOffice";
    const string FirewallRule = "Kore Office Server";
    static readonly string[] Services = { "KoreOfficeServer", "KoreDeviceBridge" };
    static readonly string[] ServiceNames = { "Korè Office Server", "Korè Device Bridge" };
    static readonly string[] Parts = { "office", "bridge" };

    public static readonly string ProgramDir = Path.Combine(Environment.GetEnvironmentVariable("ProgramW6432") ?? Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Kore Office");
    public static readonly string DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kore Office");
    static readonly string Shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), "Korè Office.url");

    readonly Options o;
    readonly Action<string> say;

    public Installer(Options o, Action<string> say) { this.o = o; this.say = say; }

    public static string Version { get { return Assembly.GetExecutingAssembly().GetName().Version.ToString(3); } }
    public static bool Installed { get { return File.Exists(Path.Combine(ProgramDir, "KoreService.exe")); } }
    static string ConfigFile(string root, string part) { return Path.Combine(root, "config", part, part + ".json"); }

    public static string CheckCloud(string address)
    {
        Uri u;
        if (!Uri.TryCreate((address ?? "").Trim(), UriKind.Absolute, out u)) throw new ArgumentException("Type the web address of Korè Enterprise, starting with https://.");
        if (u.Scheme != "https" && !(u.Scheme == "http" && u.IsLoopback)) throw new ArgumentException("The address of Korè Enterprise must start with https://.");
        return u.GetLeftPart(UriPartial.Authority);
    }

    // ---- Installing, updating and repairing are the same steps. What is already there is kept.

    public void Install()
    {
        if (!Environment.Is64BitOperatingSystem) throw new InvalidOperationException("Korè Office needs a 64-bit version of Windows.");
        bool update = Installed;
        var kept = ReadConfig(ConfigFile(DataDir, "office"));
        string cloud = CheckCloud(o.Cloud ?? Get(kept, "KORE_CLOUD_URL"));
        int port = update && kept.ContainsKey("KORE_OFFICE_PORT") ? int.Parse(kept["KORE_OFFICE_PORT"]) : o.Port;
        if (!update && PortInUse(port)) throw new InvalidOperationException("Another program on this computer already uses port " + port + ". Close it, or start this installer with a different one, for example /port=4400.");

        string before = ProgramDir + ".before", fresh = ProgramDir + ".new", rescue = Path.Combine(DataDir, "before-update");
        say("Unpacking");
        DeleteDir(fresh);
        Unpack(fresh);
        File.Copy(Application.ExecutablePath, Path.Combine(fresh, "KoreOfficeSetup.exe"), true);

        if (update)
        {
            say("Stopping the old version");
            foreach (string s in Services.Reverse()) StopService(s);
            say("Keeping a copy of this office's records");
            DeleteDir(rescue);
            CopyDatabase(Path.Combine(DataDir, "office"), rescue);
            DeleteDir(before);
            MoveDir(ProgramDir, before);
        }
        try
        {
            MoveDir(fresh, ProgramDir);
            say("Setting up the services");
            for (int i = 0; i < Services.Length; i++) CreateService(i);
            // Folders are closed to everyone else before anything private is written to them.
            LockFolders();
            say("Writing the settings");
            var cert = WriteSettings(DataDir, ProgramDir, cloud, port, o.BridgePort, kept, true);
            Firewall(port, !o.ThisComputerOnly);
            say("Starting");
            foreach (string s in Services) StartService(s);
            if (!Healthy(port, cert)) throw new InvalidOperationException("The office server didn't start properly. Its log is in " + Path.Combine(DataDir, "logs", "office") + ".");
        }
        catch (Exception e)
        {
            if (!update) throw;
            say("That didn't work. Putting the old version back");
            foreach (string s in Services.Reverse()) StopService(s);
            DeleteDir(ProgramDir);
            MoveDir(before, ProgramDir);
            RestoreDatabase(rescue, Path.Combine(DataDir, "office"));
            foreach (string s in Services) StartService(s);
            throw new InvalidOperationException("The update didn't work, so the old version is running again. " + e.Message);
        }
        Register(port);
        DeleteDir(before);
        say("Done");
    }

    public string Address { get { return "https://localhost:" + Get(ReadConfig(ConfigFile(DataDir, "office")), "KORE_OFFICE_PORT"); } }

    public void Uninstall(bool deleteData)
    {
        say("Stopping");
        foreach (string s in Services.Reverse()) StopService(s);
        foreach (string s in Services) if (Exists(s)) Run("sc.exe", "delete " + s, true);
        Run("netsh.exe", "advfirewall firewall delete rule name=\"" + FirewallRule + "\"", false);
        ForgetOldCertificates(null);
        say("Removing the program");
        DeleteDir(ProgramDir);
        File.Delete(Shortcut);
        Registry.LocalMachine.DeleteSubKeyTree(UninstallKey, false);
        if (deleteData) { say("Deleting this office's records"); DeleteDir(DataDir); }
        say("Done");
    }

    /// Runs the whole package from an empty folder and checks that it answers. Changes nothing else on the computer.
    public bool SelfTest()
    {
        if (Directory.Exists(o.SelfTest) && Directory.EnumerateFileSystemEntries(o.SelfTest).Any()) throw new InvalidOperationException("Choose an empty folder for the check.");
        string app = Path.Combine(o.SelfTest, "app"), data = Path.Combine(o.SelfTest, "data");
        say("Unpacking");
        Unpack(app);
        foreach (string d in new[] { "office", "bridge", "link" }) Directory.CreateDirectory(Path.Combine(data, d));
        var cert = WriteSettings(data, app, CheckCloud(o.Cloud ?? "http://localhost:4100"), o.Port, o.BridgePort, new Dictionary<string, string>(), false);
        var running = Parts.Select(p => StartForCheck(app, data, p)).ToList();
        bool ok;
        try
        {
            ok = Healthy(o.Port, cert);
            if (!ok && inspected)
            {
                // Nothing is made trusted during a check, so an antivirus in between can only be reported, not looked past.
                ok = ReadShared(Path.Combine(data, "logs", "office", "log.txt")).Contains("is running at https://");
                say("Another program, usually an antivirus, reads encrypted connections on this computer, so the office server's certificate couldn't be checked from here");
                say(ok ? "The office server says it is running" : "The office server didn't start");
            }
            else say(ok ? "The office server answered over its encrypted connection" : "The office server didn't answer");
            string identity = Path.Combine(data, "link", "bridge-pairing.json");
            // The bridge collects the note the server leaves for it, and the server then removes it.
            bool met = ok && WaitFor(20, () => !File.Exists(identity) && ReadShared(Path.Combine(data, "logs", "bridge", "log.txt")).Contains("Connected to this computer"));
            say(met ? "The Device Bridge connected to the office server" : "The Device Bridge didn't connect");
            ok = met;
        }
        finally
        {
            foreach (var p in running) p.StandardInput.Close();
            foreach (var p in running) if (!p.WaitForExit(25000)) { p.Kill(); say("One part had to be ended by force"); }
        }
        bool clean = ReadShared(Path.Combine(data, "logs", "office", "log.txt")).Contains("Ended with code 0") && ReadShared(Path.Combine(data, "logs", "bridge", "log.txt")).Contains("Ended with code 0");
        say(clean ? "Both stopped cleanly" : "They didn't stop cleanly");
        return ok && clean;
    }

    static Process StartForCheck(string app, string data, string part)
    {
        var info = new ProcessStartInfo(Path.Combine(app, "KoreService.exe"), part + " --console --root \"" + data + "\"");
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardInput = true;
        return Process.Start(info);
    }

    // ---- Files

    static void Unpack(string to)
    {
        Directory.CreateDirectory(to);
        using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        using (var zip = new ZipArchive(s, ZipArchiveMode.Read)) zip.ExtractToDirectory(to);
    }

    static void DeleteDir(string dir)
    {
        for (int i = 0; Directory.Exists(dir); i++)
        {
            try { Directory.Delete(dir, true); return; }
            catch (Exception e) { if (i > 10 || !(e is IOException || e is UnauthorizedAccessException)) throw; Thread.Sleep(500); }
        }
    }

    /// A stopped program's files can stay in use for a moment.
    static void MoveDir(string from, string to)
    {
        for (int i = 0; ; i++)
        {
            try { Directory.Move(from, to); return; }
            catch (IOException) { if (i > 20) throw; Thread.Sleep(500); }
        }
    }

    static void CopyDatabase(string from, string to)
    {
        if (!Directory.Exists(from)) return;
        Directory.CreateDirectory(to);
        foreach (string f in Directory.GetFiles(from, "office.db*")) File.Copy(f, Path.Combine(to, Path.GetFileName(f)), true);
    }

    static void RestoreDatabase(string from, string to)
    {
        if (!Directory.Exists(from)) return;
        foreach (string f in Directory.GetFiles(to, "office.db*")) File.Delete(f);
        CopyDatabase(from, to);
    }

    static string ReadShared(string file)
    {
        if (!File.Exists(file)) return "";
        using (var s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) return new StreamReader(s).ReadToEnd();
    }

    /// Only Windows itself, administrators and the one service that needs it can open each folder.
    static void LockFolders()
    {
        Lock(DataDir, null, 0);
        Lock(Path.Combine(DataDir, "office"), new[] { Services[0] }, FileSystemRights.Modify);
        Lock(Path.Combine(DataDir, "bridge"), new[] { Services[1] }, FileSystemRights.Modify);
        Lock(Path.Combine(DataDir, "link"), Services, FileSystemRights.Modify);
        for (int i = 0; i < Parts.Length; i++)
        {
            Lock(Path.Combine(DataDir, "config", Parts[i]), new[] { Services[i] }, FileSystemRights.ReadAndExecute);
            Lock(Path.Combine(DataDir, "logs", Parts[i]), new[] { Services[i] }, FileSystemRights.Modify);
        }
    }

    static void Lock(string dir, string[] services, FileSystemRights rights)
    {
        Directory.CreateDirectory(dir);
        var s = new DirectorySecurity();
        s.SetAccessRuleProtection(true, false);
        const InheritanceFlags all = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
        foreach (var known in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
            s.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(known, null), FileSystemRights.FullControl, all, PropagationFlags.None, AccessControlType.Allow));
        foreach (string name in services ?? new string[0])
            s.AddAccessRule(new FileSystemAccessRule(new NTAccount("NT SERVICE", name), rights, all, PropagationFlags.None, AccessControlType.Allow));
        Directory.SetAccessControl(dir, s);
    }

    // ---- Settings

    static string Get(Dictionary<string, string> d, string key) { string v; return d.TryGetValue(key, out v) ? v : null; }

    X509Certificate2 WriteSettings(string root, string app, string cloud, int port, int bridgePort, Dictionary<string, string> kept, bool trust)
    {
        string dir = Path.Combine(root, "config", "office");
        Directory.CreateDirectory(dir);
        Directory.CreateDirectory(Path.Combine(root, "config", "bridge"));
        string pfx = Path.Combine(dir, "server.pfx"), pass = Path.Combine(dir, "server.pass");
        DateTime expires;
        // Other computers may already trust the one that is there, so it is only replaced when it has to be.
        var cert = trust ? StillGood(pfx, pass, Get(kept, "KORE_OFFICE_TLS_EXPIRES"), out expires) : NoCertificate(out expires);
        if (cert == null) cert = MakeCertificate(pfx, pass, Path.Combine(root, "Trust this office.cer"), out expires, trust);

        // Settings someone added by hand are kept.
        var office = new Dictionary<string, string>(kept);
        office["KORE_OFFICE_DATA"] = Path.Combine(root, "office");
        office["KORE_OFFICE_WEB"] = Path.Combine(app, "web");
        office["KORE_OFFICE_PORT"] = port.ToString();
        office["KORE_OFFICE_HOST"] = !trust || o.ThisComputerOnly ? "127.0.0.1" : "0.0.0.0";
        office["KORE_CLOUD_URL"] = cloud;
        if (!office.ContainsKey("KORE_BRIDGE_PORT")) office["KORE_BRIDGE_PORT"] = bridgePort.ToString();
        office["KORE_OFFICE_PAIRING_FILE"] = Path.Combine(root, "link", "bridge-pairing.json");
        office["KORE_OFFICE_TLS_PFX"] = pfx;
        office["KORE_OFFICE_TLS_PASSPHRASE_FILE"] = pass;
        office["KORE_OFFICE_TLS_EXPIRES"] = expires.ToString("yyyy-MM-dd");
        WriteConfig(ConfigFile(root, "office"), office);

        var bridge = ReadConfig(ConfigFile(root, "bridge"));
        bridge["KORE_BRIDGE_DATA"] = Path.Combine(root, "bridge");
        bridge["KORE_BRIDGE_PAIRING"] = office["KORE_OFFICE_PAIRING_FILE"];
        if (o.Practice || !trust) bridge["KORE_BRIDGE_ADAPTERS"] = "pcsc,simulators";
        else if (!bridge.ContainsKey("KORE_BRIDGE_ADAPTERS")) bridge["KORE_BRIDGE_ADAPTERS"] = "pcsc";
        WriteConfig(ConfigFile(root, "bridge"), bridge);
        return cert;
    }

    /// The settings files hold names and plain text only, so this small reader and writer is enough.
    static Dictionary<string, string> ReadConfig(string file)
    {
        var d = new Dictionary<string, string>();
        if (!File.Exists(file)) return d;
        foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(File.ReadAllText(file), "\"([A-Z_]+)\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\""))
            d[m.Groups[1].Value] = m.Groups[2].Value.Replace("\\\"", "\"").Replace("\\\\", "\\");
        return d;
    }

    static void WriteConfig(string file, Dictionary<string, string> d)
    {
        var lines = d.Select(p => "  \"" + p.Key + "\": \"" + p.Value.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"");
        File.WriteAllText(file, "{\r\n" + string.Join(",\r\n", lines) + "\r\n}\r\n", new UTF8Encoding(false));
    }

    // ---- Certificate

    static X509Certificate2 NoCertificate(out DateTime expires) { expires = DateTime.MinValue; return null; }

    /// The current certificate, unless it ends within 90 days or was made for a different computer name.
    static X509Certificate2 StillGood(string pfx, string passFile, string until, out DateTime expires)
    {
        if (!DateTime.TryParseExact(until ?? "", "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out expires)) return null;
        if (!File.Exists(pfx) || !File.Exists(passFile) || expires < DateTime.UtcNow.AddDays(90)) return null;
        using (var whole = new X509Certificate2(File.ReadAllBytes(pfx), File.ReadAllText(passFile).Trim()))
            return whole.Subject == "CN=" + Dns.GetHostName().ToLowerInvariant() ? new X509Certificate2(whole.RawData) : null;
    }

    /// Makes this office's own certificate. The key that signed it is thrown away at once, so trusting it can never be
    /// used to vouch for any other site.
    static X509Certificate2 MakeCertificate(string pfx, string passFile, string publicFile, out DateTime expires, bool trust)
    {
        var from = DateTimeOffset.UtcNow.AddDays(-1);
        var until = from.AddDays(825);
        expires = until.UtcDateTime;
        string host = Dns.GetHostName().ToLowerInvariant();
        using (var rootKey = new RSACng(3072))
        using (var key = new RSACng(2048))
        {
            var rootReq = new CertificateRequest("CN=Kore Office " + host + " " + from.ToString("yyyyMMddHHmmss"), rootKey, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            rootReq.CertificateExtensions.Add(new X509BasicConstraintsExtension(true, true, 0, true));
            rootReq.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.KeyCertSign, true));
            using (var root = rootReq.CreateSelfSigned(from, until))
            {
                var names = new SubjectAlternativeNameBuilder();
                foreach (string n in new[] { "localhost", host, host + ".local", "kore-server.local" }.Distinct()) names.AddDnsName(n);
                names.AddIpAddress(IPAddress.Loopback);
                foreach (var ip in Addresses()) names.AddIpAddress(ip);
                var req = new CertificateRequest("CN=" + host, key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
                req.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, true));
                req.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.KeyEncipherment, true));
                req.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(new OidCollection { new Oid("1.3.6.1.5.5.7.3.1") }, false));
                req.CertificateExtensions.Add(names.Build());
                var random = new byte[24];
                var serial = new byte[16];
                using (var rng = RandomNumberGenerator.Create()) { rng.GetBytes(random); rng.GetBytes(serial); }
                serial[0] &= 0x7f;
                string pass = Convert.ToBase64String(random);
                using (var signed = req.Create(root, from, until, serial))
                using (var whole = signed.CopyWithPrivateKey(key))
                {
                    File.WriteAllBytes(pfx, whole.Export(X509ContentType.Pfx, pass));
                    File.WriteAllText(passFile, pass);
                }
                var open = new X509Certificate2(root.Export(X509ContentType.Cert));
                File.WriteAllBytes(publicFile, open.RawData);
                if (trust)
                {
                    using (var store = new X509Store(StoreName.Root, StoreLocation.LocalMachine)) { store.Open(OpenFlags.ReadWrite); store.Add(open); }
                    ForgetOldCertificates(open.Thumbprint);
                }
                using (var made = new X509Certificate2(File.ReadAllBytes(pfx), pass)) return new X509Certificate2(made.RawData);
            }
        }
    }

    static void ForgetOldCertificates(string except)
    {
        using (var store = new X509Store(StoreName.Root, StoreLocation.LocalMachine))
        {
            store.Open(OpenFlags.ReadWrite);
            foreach (var c in store.Certificates.Cast<X509Certificate2>().Where(c => c.Subject.StartsWith("CN=Kore Office ") && c.Subject == c.Issuer && c.Thumbprint != except).ToList()) store.Remove(c);
        }
    }

    static IEnumerable<IPAddress> Addresses()
    {
        return NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up).SelectMany(n => n.GetIPProperties().UnicastAddresses).Select(a => a.Address).Where(a => a.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a)).Distinct().ToList();
    }

    // ---- Windows

    static bool PortInUse(int port) { return IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(l => l.Port == port); }
    static bool Exists(string service) { return ServiceController.GetServices().Any(s => s.ServiceName == service); }

    /// Each service gets its own Windows account with no password and no rights beyond its own folders.
    static void CreateService(int i)
    {
        string s = Services[i];
        string settings = " binPath= \"\\\"" + Path.Combine(ProgramDir, "KoreService.exe") + "\\\" " + Parts[i] + "\" start= auto obj= \"NT SERVICE\\" + s + "\" DisplayName= \"" + ServiceNames[i] + "\"";
        Run("sc.exe", (Exists(s) ? "config " : "create ") + s + settings, true);
        Run("sc.exe", "description " + s + " \"" + (i == 0 ? "Attendance, staff cards and doors for this office." : "Talks to card readers, printers and door controllers.") + "\"", true);
        Run("sc.exe", "failure " + s + " reset= 86400 actions= restart/5000/restart/30000/restart/60000", true);
    }

    static void StartService(string name)
    {
        using (var c = new ServiceController(name))
        {
            if (c.Status == ServiceControllerStatus.Running) return;
            c.Start();
            c.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(40));
        }
    }

    static void StopService(string name)
    {
        if (!Exists(name)) return;
        using (var c = new ServiceController(name))
        {
            if (c.Status == ServiceControllerStatus.Stopped) return;
            if (c.Status != ServiceControllerStatus.StopPending) c.Stop();
            c.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(40));
        }
    }

    static void Firewall(int port, bool open)
    {
        Run("netsh.exe", "advfirewall firewall delete rule name=\"" + FirewallRule + "\"", false);
        // Only the office's own network, and never one Windows calls public.
        if (open) Run("netsh.exe", "advfirewall firewall add rule name=\"" + FirewallRule + "\" dir=in action=allow protocol=TCP localport=" + port + " profile=private,domain remoteip=localsubnet program=\"" + Path.Combine(ProgramDir, "node.exe") + "\"", true);
    }

    static void Run(string exe, string args, bool must)
    {
        var info = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, exe), args);
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardOutput = true;
        using (var p = Process.Start(info))
        {
            string said = p.StandardOutput.ReadToEnd();
            p.WaitForExit();
            if (must && p.ExitCode != 0) throw new InvalidOperationException("Windows refused a step (" + exe + "): " + said.Trim());
        }
    }

    static void Register(int port)
    {
        using (var k = Registry.LocalMachine.CreateSubKey(UninstallKey))
        {
            string setup = Path.Combine(ProgramDir, "KoreOfficeSetup.exe");
            k.SetValue("DisplayName", Name);
            k.SetValue("DisplayVersion", Version);
            k.SetValue("Publisher", "Korè");
            k.SetValue("InstallLocation", ProgramDir);
            k.SetValue("DisplayIcon", setup);
            k.SetValue("UninstallString", "\"" + setup + "\"");
            k.SetValue("QuietUninstallString", "\"" + setup + "\" /silent /uninstall");
            k.SetValue("NoModify", 1);
            k.SetValue("EstimatedSize", (int)(new DirectoryInfo(ProgramDir).GetFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) / 1024));
        }
        File.WriteAllText(Shortcut, "[InternetShortcut]\r\nURL=https://localhost:" + port + "/\r\n");
    }

    static bool WaitFor(int seconds, Func<bool> ready)
    {
        for (var end = DateTime.UtcNow.AddSeconds(seconds); DateTime.UtcNow < end; Thread.Sleep(500)) if (ready()) return true;
        return false;
    }

    /// Set when something on this computer, usually an antivirus, answered with a certificate of its own.
    static bool inspected;

    /// Asks the server how it is. The answer must come with the certificate made for it, or with one Windows trusts:
    /// antivirus programs that read encrypted connections put their own in its place.
    static bool Healthy(int port, X509Certificate2 cert)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        return WaitFor(45, delegate
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("https://localhost:" + port + "/api/v1/state");
                req.Timeout = 3000;
                req.Proxy = null;
                req.ServerCertificateValidationCallback = delegate(object s, X509Certificate c, X509Chain chain, SslPolicyErrors errors) { 
                    bool own = c != null && c.GetCertHashString() == cert.GetCertHashString();
                    if (c != null && !own) inspected = true;
                    return own || errors == SslPolicyErrors.None;
                };
                using (var res = (HttpWebResponse)req.GetResponse()) return res.StatusCode == HttpStatusCode.OK;
            }
            catch (WebException) { return false; }
        });
    }
}

class SetupWindow : Form
{
    readonly Options o;
    readonly TextBox cloud = new TextBox();
    readonly CheckBox network = new CheckBox(), practice = new CheckBox(), deleteData = new CheckBox();
    readonly Button go = new Button(), remove = new Button();
    readonly Label status = new Label();
    readonly ProgressBar bar = new ProgressBar();
    bool busy;

    public SetupWindow(Options o)
    {
        this.o = o;
        bool installed = Installer.Installed;
        Text = Installer.Name + " set-up";
        Font = new Font("Segoe UI", 10f);
        BackColor = Color.White;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(620, installed ? 330 : 400);

        var head = new Panel { Dock = DockStyle.Top, Height = 84, BackColor = Color.FromArgb(25, 67, 50) };
        head.Controls.Add(new Label { Text = Installer.Name, ForeColor = Color.White, Font = new Font("Segoe UI Semibold", 17f), AutoSize = true, Location = new Point(26, 16) });
        head.Controls.Add(new Label { Text = "Attendance, staff cards and doors for one office. Version " + Installer.Version, ForeColor = Color.FromArgb(205, 220, 212), AutoSize = true, Location = new Point(28, 51) });
        Controls.Add(head);

        int y = 108;
        if (!installed)
        {
            Add(new Label { Text = "Web address of Korè Enterprise", AutoSize = true }, 28, y);
            cloud.Text = o.Cloud ?? "https://";
            cloud.Width = 560;
            Add(cloud, 30, y + 26);
            Add(new Label { Text = "The address you use to open Korè Enterprise in a browser.", AutoSize = true, ForeColor = Color.DimGray }, 28, y + 58);
            network.Text = "Let other computers in this office open the office screens";
            network.Checked = !o.ThisComputerOnly;
            practice.Text = "Add pretend devices to practise with";
            practice.Checked = o.Practice;
            foreach (var c in new[] { network, practice }) { c.AutoSize = true; }
            Add(network, 30, y + 96);
            Add(practice, 30, y + 126);
            y += 170;
        }
        else
        {
            Add(new Label { Text = "Korè Office is already on this computer. Updating keeps all of this office's records and settings. Its security certificate is renewed if it is close to running out.", AutoSize = false, Size = new Size(560, 48) }, 28, y);
            deleteData.Text = "When removing, also delete the records kept on this computer";
            deleteData.AutoSize = true;
            Add(deleteData, 30, y + 60);
            y += 100;
        }
        status.AutoSize = false;
        status.Size = new Size(560, 22);
        Add(status, 28, y);
        bar.Size = new Size(560, 6);
        bar.Style = ProgressBarStyle.Marquee;
        bar.Visible = false;
        Add(bar, 30, y + 26);

        go.Text = installed ? "Update or repair" : "Install";
        go.Size = new Size(150, 36);
        go.FlatStyle = FlatStyle.Flat;
        go.FlatAppearance.BorderSize = 0;
        go.BackColor = Color.FromArgb(25, 67, 50);
        go.ForeColor = Color.White;
        Add(go, 440, ClientSize.Height - 56);
        AcceptButton = go;
        go.Click += delegate { Work(false); };
        if (installed)
        {
            remove.Text = "Remove";
            remove.Size = new Size(110, 36);
            Add(remove, 318, ClientSize.Height - 56);
            remove.Click += delegate
            {
                string q = deleteData.Checked ? "Remove Korè Office and delete every record kept on this computer? Anything not yet sent to Korè Enterprise will be lost. This can't be undone." : "Remove Korè Office? This office's cards and attendance will stop. The records stay on this computer.";
                if (MessageBox.Show(this, q, Installer.Name, MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.OK) Work(true);
            };
        }
        FormClosing += delegate(object s, FormClosingEventArgs e) { if (busy) e.Cancel = true; };
    }

    void Add(Control c, int x, int y) { c.Location = new Point(x, y); Controls.Add(c); }

    void Work(bool uninstall)
    {
        if (!Installer.Installed)
        {
            try { o.Cloud = Installer.CheckCloud(cloud.Text); }
            catch (ArgumentException e) { status.ForeColor = Color.Firebrick; status.Text = e.Message; cloud.Focus(); return; }
            o.ThisComputerOnly = !network.Checked;
            o.Practice = practice.Checked;
        }
        busy = true;
        go.Enabled = remove.Enabled = cloud.Enabled = network.Enabled = practice.Enabled = deleteData.Enabled = false;
        bar.Visible = true;
        status.ForeColor = Color.Black;
        bool delete = deleteData.Checked;
        var installer = new Installer(o, delegate(string m) { BeginInvoke(new Action(delegate { status.Text = m; })); });
        ThreadPool.QueueUserWorkItem(delegate
        {
            Exception failed = null;
            try { if (uninstall) installer.Uninstall(delete); else installer.Install(); }
            catch (Exception e) { failed = e; }
            BeginInvoke(new Action(delegate
            {
                busy = false;
                bar.Visible = false;
                if (failed != null)
                {
                    status.Text = "That didn't work.";
                    MessageBox.Show(this, failed.Message, Installer.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    go.Enabled = remove.Enabled = cloud.Enabled = network.Enabled = practice.Enabled = deleteData.Enabled = true;
                    return;
                }
                if (uninstall) MessageBox.Show(this, "Korè Office was removed.", Installer.Name);
                else if (MessageBox.Show(this, "Korè Office is running. Open it now to connect this office with its pairing code?", Installer.Name, MessageBoxButtons.YesNo) == DialogResult.Yes) Process.Start(installer.Address);
                Close();
            }));
        });
    }
}
