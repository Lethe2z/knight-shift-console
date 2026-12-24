// Knight Shift hafif kabuğu: pencere + Windows'un kendi tarayıcı motoru (WebView2).
// Uygulama mantığı Node'da (main.js) çalışır; electron-shim.js bu programla adlı kanal üzerinden konuşur (satır başına bir JSON).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Obj = System.Collections.Generic.Dictionary<string, object>;

namespace DualConsole {
static class Program {
  internal static string AppDir, UserData, Prelude;
  internal static string BrowserArgs = "--autoplay-policy=no-user-gesture-required";
  internal static CoreWebView2Environment Env;
  internal static readonly Dictionary<int, HostForm> Forms = new Dictionary<int, HostForm>();
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 200 };
  static NamedPipeServerStream pipe;
  static Control ui;
  static Process node;
  static readonly System.Collections.Concurrent.BlockingCollection<byte[]> outQ = new System.Collections.Concurrent.BlockingCollection<byte[]>();

  [STAThread]
  static int Main(string[] args) {
    Application.EnableVisualStyles();
    Application.SetCompatibleTextRenderingDefault(false);
    if (args.Length == 5 && args[0] == "--update-splash") { Application.Run(new UpdateSplash(int.Parse(args[1]), args[2], args[3], args[4])); return 0; }
    string kok = AppDomain.CurrentDomain.BaseDirectory;
    AppDir = Path.Combine(kok, "app");
    UserData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "dual-console-hafif");
    foreach (var a in args) {
      if (a.StartsWith("--user-data-dir=")) UserData = Path.GetFullPath(a.Substring(16));
      else if (a == "--mute-audio" || System.Text.RegularExpressions.Regex.IsMatch(a, @"^--remote-debugging-port=\d{2,5}$")) BrowserArgs += " " + a;
    }
    Directory.CreateDirectory(UserData);
    try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
    catch (WebView2RuntimeNotFoundException) {
      MessageBox.Show("Bu sürüm Microsoft Edge WebView2 bileşenini ister. Microsoft'un sitesinden \"WebView2 Runtime\" kurup yeniden aç.", "Knight Shift");
      return 2;
    }
    ui = new Control(); ui.CreateControl(); var h = ui.Handle;
    SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
    string ad = "dual-console-" + Guid.NewGuid().ToString("N");
    pipe = new NamedPipeServerStream(ad, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 1 << 16, 1 << 16);
    var si = new ProcessStartInfo(Path.Combine(kok, "node.exe"), "\"" + Path.Combine(kok, "shell", "start.js") + "\"") {
      UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = kok };
    si.EnvironmentVariables["DC_KABUK_PIPE"] = ad;
    si.EnvironmentVariables["DC_KABUK_APP"] = AppDir;
    si.EnvironmentVariables["DC_KABUK_DATA"] = UserData;
    node = Process.Start(si);
    node.EnableRaisingEvents = true;
    node.Exited += (s, e) => Ui(() => Application.ExitThread());
    new Thread(ReadLoop) { IsBackground = true }.Start();
    new Thread(WriteLoop) { IsBackground = true }.Start();
    Application.Run();
    if (tray != null) tray.Dispose();
    return 0;
  }

  internal static void Ui(Action a) { try { ui.BeginInvoke(a); } catch (InvalidOperationException) { } }

  static void ReadLoop() {
    try {
      pipe.WaitForConnection();
      var r = new StreamReader(pipe, new UTF8Encoding(false), false, 1 << 16);
      string line;
      while ((line = r.ReadLine()) != null) {
        string l = line;
        // Sayfaya giden iletiler çözülmeden aktarılır: "P<pencere> <json>"
        if (l.Length > 0 && l[0] == 'P') {
          int b = l.IndexOf(' '); int w = int.Parse(l.Substring(1, b - 1)); string j = l.Substring(b + 1);
          Ui(() => { HostForm f; if (Forms.TryGetValue(w, out f)) f.Post(j); });
        } else { var o = Json.Deserialize<Obj>(l); Ui(() => Handle(o)); }
      }
    } catch (IOException) { } catch (ObjectDisposedException) { }
    Ui(() => Application.ExitThread());
  }
  static void WriteLoop() {
    while (!pipe.IsConnected) Thread.Sleep(5);
    try { foreach (var b in outQ.GetConsumingEnumerable()) { pipe.Write(b, 0, b.Length); } }
    catch (IOException) { } catch (InvalidOperationException) { }
  }
  internal static void SendRaw(string s) { outQ.Add(Encoding.UTF8.GetBytes(s + "\n")); }
  internal static void Send(object o) { SendRaw(Json.Serialize(o)); }
  internal static void Event(int w, string e, object d = null) { Send(new Obj { { "w", w }, { "e", e }, { "d", d } }); }

  internal static string S(Obj o, string k, string d = "") { object v; return o != null && o.TryGetValue(k, out v) && v is string ? (string)v : d; }
  internal static bool B(Obj o, string k, bool d = false) { object v; return o != null && o.TryGetValue(k, out v) && v is bool ? (bool)v : d; }
  internal static double N(Obj o, string k, double d = 0) { object v; if (o == null || !o.TryGetValue(k, out v) || v == null || v is string || v is bool) return d; return Convert.ToDouble(v); }

  static async void Handle(Obj m) {
    object id; m.TryGetValue("i", out id);
    object res = null; string err = null;
    try { res = await Run(S(m, "c"), (int)N(m, "w"), m); }
    catch (Exception ex) { err = ex.Message; }
    if (id != null) Send(new Obj { { "r", id }, { "v", res }, { "err", err } });
  }

  static async Task<object> Run(string c, int w, Obj m) {
    HostForm f; Forms.TryGetValue(w, out f);
    switch (c) {
      case "init": Prelude = S(m, "prelude"); return null;
      case "create": f = new HostForm(w, m); Forms[w] = f; await f.Start(S(m, "preload"), S(m, "file")); return null;
      case "openDialog": return Dialogs.Open(f, m);
      case "openPath": {
        try { Process.Start(new ProcessStartInfo(S(m, "path")) { UseShellExecute = true }); return ""; }
        catch (Exception ex) { return ex.Message; }
      }
      case "openExternal": {
        var u = new Uri(S(m, "url"));
        if (u.Scheme != "https" && u.Scheme != "http" && u.Scheme != "mailto") throw new InvalidOperationException("izin verilmeyen adres türü");
        Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); return null;
      }
      case "reveal": Process.Start("explorer.exe", "/select,\"" + S(m, "path").Replace("\"", "") + "\""); return null;
      case "trash": Trash(S(m, "path")); return null;
      case "notify": Notify(m); return null;
      case "displays": return Screen.AllScreens.Select(s => new Obj { { "workArea", R(s.WorkingArea) }, { "bounds", R(s.Bounds) } }).ToArray();
    }
    if (f == null) return null;
    return await f.Run(c, m);
  }
  static Obj R(Rectangle r) { return new Obj { { "x", r.X }, { "y", r.Y }, { "width", r.Width }, { "height", r.Height } }; }

  static void Trash(string p) {
    if (!Path.IsPathRooted(p)) throw new ArgumentException("tam yol gerekli");
    if (Directory.Exists(p)) Microsoft.VisualBasic.FileIO.FileSystem.DeleteDirectory(p, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
    else Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(p, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
  }

  static NotifyIcon tray; static int trayId;
  static void Notify(Obj m) {
    if (tray == null) {
      tray = new NotifyIcon { Text = "Knight Shift", Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) };
      tray.BalloonTipClicked += (s, e) => { Event(0, "notify-click", trayId); tray.Visible = false; };
      tray.BalloonTipClosed += (s, e) => { Event(0, "notify-close", trayId); tray.Visible = false; };
    }
    if (trayId != 0) Event(0, "notify-close", trayId);
    trayId = (int)N(m, "id"); tray.Visible = true;
    string b = S(m, "body"); tray.ShowBalloonTip(6000, S(m, "title", "Knight Shift"), b.Length == 0 ? " " : b, ToolTipIcon.None);
  }
}

class HostForm : Form {
  readonly int id; readonly bool frameless, transparent, resizable; readonly WebView2 web = new WebView2();
  readonly Dictionary<int, WebView2> kids = new Dictionary<int, WebView2>();
  string pageUrl; bool full, closing, noActivate; Rectangle before, normal; bool gecis; FormWindowState beforeState, last = FormWindowState.Normal;
  readonly Obj o;
  double Dpi { get { return DeviceDpi / 96.0; } }

  public HostForm(int id, Obj m) {
    this.id = id; o = (Obj)m["o"];
    frameless = !Program.B(o, "frame", true); transparent = Program.B(o, "transparent"); resizable = Program.B(o, "resizable", true);
    Text = Program.S(o, "title", "Knight Shift"); Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    AutoScaleMode = AutoScaleMode.None; StartPosition = FormStartPosition.Manual;
    MaximizeBox = Program.B(o, "maximizable", true); MinimizeBox = Program.B(o, "minimizable", true);
    FormBorderStyle = frameless || !resizable ? FormBorderStyle.None : FormBorderStyle.Sizable;
    BackColor = transparent ? Color.Black : Hex(Program.S(o, "backgroundColor", "#07060b"));
    var h = Handle;
    var wa = Screen.PrimaryScreen.WorkingArea;
    int W = Math.Min(wa.Width, (int)(Program.N(o, "width", 1200) * Dpi)), H = Math.Min(wa.Height, (int)(Program.N(o, "height", 800) * Dpi));
    if (Custom) { int k = Native.GetSystemMetricsForDpi(32, (uint)DeviceDpi) + Native.GetSystemMetricsForDpi(92, (uint)DeviceDpi); W = Math.Min(wa.Width, W + 2 * k); H = Math.Min(wa.Height, H + k + Grip); } // istenen ölçü sayfanın ölçüsü
    MinimumSize = new Size(Math.Min(W, (int)(Program.N(o, "minWidth") * Dpi)), Math.Min(H, (int)(Program.N(o, "minHeight") * Dpi)));
    Bounds = new Rectangle(wa.X + (wa.Width - W) / 2, wa.Y + (wa.Height - H) / 2, W, H);
    if (transparent) { var mg = new Native.MARGINS { l = -1, r = -1, t = -1, b = -1 }; Native.DwmExtendFrameIntoClientArea(h, ref mg); }
    else if (!frameless) { var mg = new Native.MARGINS { t = 1 }; Native.DwmExtendFrameIntoClientArea(h, ref mg); }
    Native.SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, 0x37);
    web.DefaultBackgroundColor = transparent ? Color.Transparent : BackColor;
    Controls.Add(web); LayoutWeb();
    web.KeyDown += (s, e) => Key(e);
  }
  static Color Hex(string s) { try { return ColorTranslator.FromHtml(s.Length == 7 ? s : "#07060b"); } catch { return Color.Black; } }
  protected override bool ShowWithoutActivation { get { return noActivate; } }
  // Taşıma ve kenardan boyutlandırma Windows'un kendisinde kalır; yalnız üst çubuk kaldırılır.
  bool Custom { get { return !frameless && resizable && !full; } }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x83 && Custom && m.WParam != IntPtr.Zero) {
      int top = Marshal.ReadInt32(m.LParam, 4);
      base.WndProc(ref m);
      if (Native.IsZoomed(Handle)) top += Native.GetSystemMetricsForDpi(33, (uint)DeviceDpi) + Native.GetSystemMetricsForDpi(92, (uint)DeviceDpi);
      Marshal.WriteInt32(m.LParam, 4, top); m.Result = IntPtr.Zero; return;
    }
    if (m.Msg == 0x84 && Custom && WindowState == FormWindowState.Normal) {
      base.WndProc(ref m);
      if ((int)m.Result == 1) {
        var p = PointToClient(new Point((short)((long)m.LParam & 0xffff), (short)(((long)m.LParam >> 16) & 0xffff)));
        if (p.Y < Grip + 2) m.Result = (IntPtr)(p.X < 12 ? 13 : p.X > ClientSize.Width - 12 ? 14 : 12);
      }
      return;
    }
    if (m.Msg == 0x02E0) { base.WndProc(ref m); var r = (Native.RECT)Marshal.PtrToStructure(m.LParam, typeof(Native.RECT)); Bounds = Rectangle.FromLTRB(r.l, r.t, r.r, r.b); return; }
    base.WndProc(ref m);
  }
  int Grip { get { return Custom && WindowState == FormWindowState.Normal ? Math.Max(2, (int)(3 * Dpi)) : 0; } }
  void LayoutWeb() { int g = Grip; web.Bounds = new Rectangle(0, g, ClientSize.Width, Math.Max(0, ClientSize.Height - g)); }

  public async Task Start(string preload, string file) {
    if (Program.Env == null)
      Program.Env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.UserData, "webview2"), new CoreWebView2EnvironmentOptions(Program.BrowserArgs));
    await web.EnsureCoreWebView2Async(Program.Env);
    var c = web.CoreWebView2; var s = c.Settings;
    s.AreDevToolsEnabled = false; s.AreDefaultContextMenusEnabled = false; s.AreBrowserAcceleratorKeysEnabled = false;
    s.IsZoomControlEnabled = false; s.IsStatusBarEnabled = false; s.IsNonClientRegionSupportEnabled = true;
    s.IsPasswordAutosaveEnabled = false; s.IsGeneralAutofillEnabled = false; s.IsSwipeNavigationEnabled = false; s.IsBuiltInErrorPageEnabled = false;
    pageUrl = new Uri(Path.Combine(Program.AppDir, file)).AbsoluteUri;
    c.NewWindowRequested += (x, e) => e.Handled = true;
    c.PermissionRequested += (x, e) => e.State = e.PermissionKind == CoreWebView2PermissionKind.Microphone && e.Uri.StartsWith("file:") ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny; // sohbette ses kaydı
    c.DownloadStarting += (x, e) => e.Cancel = true;
    c.WindowCloseRequested += (x, e) => Program.Ui(Close);
    c.NavigationStarting += (x, e) => { if (!SamePage(e.Uri)) e.Cancel = true; };
    c.DocumentTitleChanged += (x, e) => { if (!transparent) Text = c.DocumentTitle; };
    c.WebMessageReceived += (x, e) => { if (SamePage(e.Source)) Page(e.TryGetWebMessageAsString()); };
    c.NavigationCompleted += (x, e) => Program.Event(id, e.IsSuccess ? "did-finish-load" : "did-fail-load");
    c.ProcessFailed += (x, e) => { if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) c.Reload(); };
    // YouTube gömmesi file:// kökenini reddeder: yalnız gömme çerçevesinin isteğine Referer eklenir.
    foreach (var h in new[] { "https://www.youtube.com/embed/*", "https://www.youtube-nocookie.com/embed/*" })
      c.AddWebResourceRequestedFilter(h, CoreWebView2WebResourceContext.Document, CoreWebView2WebResourceRequestSourceKinds.Document);
    c.WebResourceRequested += (x, e) => e.Request.Headers.SetHeader("Referer", "https://dual-console.app/");
    await c.AddScriptToExecuteOnDocumentCreatedAsync(Program.Prelude.Replace("/*PRELOAD*/", preload));
    c.Navigate(pageUrl);
  }
  bool SamePage(string u) { try { return string.Equals(new Uri(u).AbsolutePath, new Uri(pageUrl).AbsolutePath, StringComparison.OrdinalIgnoreCase) && new Uri(u).Scheme == "file"; } catch (UriFormatException) { return false; } }
  public void Post(string json) { if (web.CoreWebView2 != null && !closing) web.CoreWebView2.PostWebMessageAsString(json); } // AsJson alanları alfabetik sıralıyor, sıra bozulmasın

  void Page(string json) {
    // "wv" iletileri (gömülü tarayıcı sekmeleri) burada işlenir, gerisi Node'a aynen gider.
    if (!json.StartsWith("{\"wv\":")) { Program.SendRaw("{\"w\":" + id + ",\"e\":\"page\",\"d\":" + json + "}"); return; }
    var m = new JavaScriptSerializer().Deserialize<Obj>(json); int k = (int)Program.N(m, "wv"); WebView2 v; kids.TryGetValue(k, out v);
    switch (Program.S(m, "op")) {
      case "ac": Program.Send(new Obj { { "w", id }, { "e", "attach-webview" }, { "d", new Obj { { "k", k }, { "src", Program.S(m, "src") } } } }); break;
      case "yer":
        yerler[k] = m; if (v != null) Yerlestir(k, v); // sayfa henüz oluşmadıysa yer saklanır, Kid() uygular
        break;
      case "git": if (v != null && v.CoreWebView2 != null && Web(Program.S(m, "src"))) v.CoreWebView2.Navigate(Program.S(m, "src")); break;
      case "geri": if (v != null && v.CoreWebView2 != null) v.CoreWebView2.GoBack(); break;
      case "ileri": if (v != null && v.CoreWebView2 != null) v.CoreWebView2.GoForward(); break;
      case "yenile": if (v != null && v.CoreWebView2 != null) v.CoreWebView2.Reload(); break;
      case "pencereyi-kapat": Program.Ui(Close); break;
      case "kapat": if (v != null) { kids.Remove(k); yerler.Remove(k); Controls.Remove(v); v.Dispose(); } break;
    }
  }
  static bool Web(string u) { return u.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || u.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || u.StartsWith("about:blank", StringComparison.OrdinalIgnoreCase); }
  readonly Dictionary<int, Obj> yerler = new Dictionary<int, Obj>();
  void Yerlestir(int k, WebView2 v) {
    Obj m; if (!yerler.TryGetValue(k, out m)) return;
    double d = Dpi; int g = Grip; bool gor = Program.B(m, "gor");
    v.Bounds = new Rectangle((int)Math.Round(Program.N(m, "x") * d), g + (int)Math.Round(Program.N(m, "y") * d), (int)Math.Round(Program.N(m, "g") * d), (int)Math.Round(Program.N(m, "h") * d));
    if (v.Visible != gor) { v.Visible = gor; if (gor) v.BringToFront(); }
  }
  void KidEvent(int k, string t, Obj d) { d["wv"] = k; d["t"] = t; Post(new JavaScriptSerializer().Serialize(d)); }

  async Task Kid(int k, string src) {
    if (!Web(src) || kids.ContainsKey(k)) return;
    var v = new WebView2 { Visible = false, DefaultBackgroundColor = Color.White }; kids[k] = v; Controls.Add(v); v.BringToFront(); Yerlestir(k, v);
    v.KeyDown += (s, e) => Key(e);
    var opt = Program.Env.CreateCoreWebView2ControllerOptions(); opt.ProfileName = "dc-browser";
    await v.EnsureCoreWebView2Async(Program.Env, opt);
    if (!kids.ContainsKey(k)) return;
    var c = v.CoreWebView2; c.Settings.AreDevToolsEnabled = false; c.Settings.IsStatusBarEnabled = false; c.Settings.IsWebMessageEnabled = false; c.Settings.AreHostObjectsAllowed = false;
    c.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
    c.NewWindowRequested += (s, e) => { e.Handled = true; Program.Event(id, "webview-open", e.Uri); };
    Action<string> nav = t => KidEvent(k, t, new Obj { { "url", c.Source }, { "isMainFrame", true }, { "geri", c.CanGoBack }, { "ileri", c.CanGoForward } });
    c.NavigationStarting += (s, e) => { if (!Web(e.Uri)) e.Cancel = true; else KidEvent(k, "did-start-loading", new Obj()); };
    c.SourceChanged += (s, e) => nav(e.IsNewDocument ? "did-navigate" : "did-navigate-in-page");
    c.HistoryChanged += (s, e) => nav("gecmis");
    c.NavigationCompleted += (s, e) => KidEvent(k, "did-stop-loading", new Obj());
    c.DocumentTitleChanged += (s, e) => KidEvent(k, "page-title-updated", new Obj { { "title", c.DocumentTitle } });
    c.Navigate(src);
  }

  void Key(KeyEventArgs e) {
    bool f11 = e.KeyCode == Keys.F11; string key = f11 ? "F11" : e.KeyCode >= Keys.D0 && e.KeyCode <= Keys.D9 ? ((int)(e.KeyCode - Keys.D0)).ToString() : null;
    if (key == null || (!f11 && !e.Control)) return;
    e.Handled = true;
    Program.Event(id, "input", new Obj { { "type", "keyDown" }, { "key", key }, { "control", e.Control }, { "alt", e.Alt }, { "shift", e.Shift } });
  }

  void State() {
    Program.Event(id, "state", new Obj { { "focused", Form.ActiveForm == this || ContainsFocus }, { "minimized", WindowState == FormWindowState.Minimized },
      { "maximized", WindowState == FormWindowState.Maximized && !full }, { "full", full }, { "visible", Visible } });
  }
  protected override void OnActivated(EventArgs e) { base.OnActivated(e); if (web.CoreWebView2 != null) web.Focus(); State(); }
  protected override void OnDeactivate(EventArgs e) { base.OnDeactivate(e); Program.Ui(State); }
  protected override void OnVisibleChanged(EventArgs e) { base.OnVisibleChanged(e); State(); }
  protected override void OnResize(EventArgs e) {
    base.OnResize(e); LayoutWeb();
    if (last != WindowState) {
      bool dondu = last == FormWindowState.Maximized && WindowState == FormWindowState.Normal;
      last = WindowState; State();
      if (dondu && !full && !normal.IsEmpty) { var n = normal; Program.Ui(() => { if (WindowState == FormWindowState.Normal) Bounds = n; }); }
    } else if (WindowState == FormWindowState.Normal && !full && !gecis) normal = Bounds;
  }
  protected override void OnFormClosing(FormClosingEventArgs e) { closing = true; base.OnFormClosing(e); }
  protected override void OnFormClosed(FormClosedEventArgs e) {
    base.OnFormClosed(e); Program.Forms.Remove(id); Program.Event(id, "closed");
    foreach (var v in kids.Values) v.Dispose(); kids.Clear();
    if (e.CloseReason == CloseReason.WindowsShutDown) Thread.Sleep(1500); // Node kayıtları yazıp kapansın
  }

  // WinForms, üst çubuk kaldırıldığı için geri dönüşte pencereyi çubuk kadar uzatıyor; son normal ölçü ayrıca saklanır.
  protected override void OnMove(EventArgs e) { base.OnMove(e); if (WindowState == FormWindowState.Normal && last == WindowState && !full && !gecis) normal = Bounds; }
  void Full(bool on) {
    if (on == full) return;
    gecis = true;
    if (on) {
      before = WindowState == FormWindowState.Normal || normal.IsEmpty ? Bounds : normal; beforeState = WindowState; full = true;
      WindowState = FormWindowState.Normal; FormBorderStyle = FormBorderStyle.None; Bounds = Screen.FromControl(this).Bounds;
    } else {
      full = false; FormBorderStyle = FormBorderStyle.Sizable; Bounds = before;
      var mg = new Native.MARGINS { t = 1 }; Native.DwmExtendFrameIntoClientArea(Handle, ref mg);
      normal = before; Bounds = before;
      if (beforeState == FormWindowState.Maximized) WindowState = beforeState;
    }
    gecis = false; LayoutWeb(); State();
  }

  public async Task<object> Run(string c, Obj m) {
    switch (c) {
      case "show": Show(); Activate(); break;
      case "showInactive": noActivate = true; Show(); noActivate = false; break;
      case "focus": Activate(); break;
      case "minimize": WindowState = FormWindowState.Minimized; break;
      case "restore": if (WindowState == FormWindowState.Minimized) Native.ShowWindow(Handle, 9); break;
      case "maximize": WindowState = FormWindowState.Maximized; break;
      case "unmaximize": WindowState = FormWindowState.Normal; break;
      case "full": Full(Program.B(m, "on")); break;
      case "close": Close(); break;
      case "size": Size = new Size((int)(Program.N(m, "x") * Dpi), (int)(Program.N(m, "y") * Dpi)); break;
      case "pos": Location = new Point((int)Program.N(m, "x"), (int)Program.N(m, "y")); break;
      case "kid": await Kid((int)Program.N(m, "k"), Program.S(m, "src")); break;
      case "js": return await web.CoreWebView2.ExecuteScriptAsync(Program.S(m, "js"));
    }
    return null;
  }
}

static class Dialogs {
  public static object Open(Form f, Obj m) {
    var props = ((System.Collections.ArrayList)m["props"]).Cast<object>().Select(x => x.ToString()).ToList();
    var d = (Native.IFileOpenDialog)new Native.FileOpenDialog();
    uint fl; d.GetOptions(out fl); fl |= 0x40 | 0x800 | 0x8; // dosya sistemi, yol var, klasör değiştirme
    if (props.Contains("openDirectory")) fl |= 0x20; else fl |= 0x1000;
    if (props.Contains("multiSelections")) fl |= 0x200;
    d.SetOptions(fl);
    if (Program.S(m, "title") != "") d.SetTitle(Program.S(m, "title"));
    var fs = m["filters"] as System.Collections.ArrayList;
    if (fs != null && fs.Count > 0) {
      var a = fs.Cast<Obj>().Select(x => new Native.FILTER { n = Program.S(x, "name"), s = string.Join(";", ((System.Collections.ArrayList)x["extensions"]).Cast<object>().Select(e => "*." + e)) }).ToArray();
      d.SetFileTypes((uint)a.Length, a);
    }
    if (d.Show(f == null ? IntPtr.Zero : f.Handle) != 0) return new string[0];
    Native.IShellItemArray r; d.GetResults(out r); uint n; r.GetCount(out n); var l = new List<string>();
    for (uint i = 0; i < n; i++) { Native.IShellItem it; r.GetItemAt(i, out it); string p; it.GetDisplayName(0x80058000, out p); l.Add(p); }
    return l.ToArray();
  }
}

static class Native {
  [StructLayout(LayoutKind.Sequential)] public struct MARGINS { public int l, r, t, b; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct FILTER { [MarshalAs(UnmanagedType.LPWStr)] public string n; [MarshalAs(UnmanagedType.LPWStr)] public string s; }
  [DllImport("dwmapi.dll")] public static extern int DwmExtendFrameIntoClientArea(IntPtr h, ref MARGINS m);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetSystemMetricsForDpi(int i, uint dpi);
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] public class FileOpenDialog { }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IShellItem { void BindToHandler(IntPtr a, ref Guid b, ref Guid c, out IntPtr d); void GetParent(out IShellItem p); void GetDisplayName(uint t, [MarshalAs(UnmanagedType.LPWStr)] out string n); }
  [ComImport, Guid("B63EA76D-1F85-456F-A19C-48159EFA858B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IShellItemArray { void a(); void b(); void c(); void e(); void GetCount(out uint n); void GetItemAt(uint i, out IShellItem s); }
  [ComImport, Guid("D57C7288-D4AD-4768-BE02-9D969532D960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IFileOpenDialog {
    [PreserveSig] int Show(IntPtr h); void SetFileTypes(uint n, [MarshalAs(UnmanagedType.LPArray)] FILTER[] f); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i);
    void Advise(IntPtr p, out uint c); void Unadvise(uint c); void SetOptions(uint o); void GetOptions(out uint o); void SetDefaultFolder(IShellItem i); void SetFolder(IShellItem i);
    void GetFolder(out IShellItem i); void GetCurrentSelection(out IShellItem i); void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string n); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string n);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string t); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string t); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string t);
    void GetResult(out IShellItem i); void AddPlace(IShellItem i, int p); void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string e); void Close(int hr); void SetClientGuid(ref Guid g); void ClearClientData(); void SetFilter(IntPtr f);
    void GetResults(out IShellItemArray r);
  }
}
}
