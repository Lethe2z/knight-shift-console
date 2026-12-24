// Güncelleme sırasında, program kapalıyken görünen bekleme penceresi. update-swap.js açar;
// kurulum bitip yeni program penceresi görününce kendiliğinden kapanır.
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

namespace DualConsole {
sealed class UpdateSplash : Form {
  const int OpenTimeoutMs = 30000; // kurulumdan sonra program açılmazsa pencere ekranda kalmasın
  static readonly Color Neon = Color.FromArgb(255, 43, 78);
  readonly int installerPid;
  readonly string target;
  readonly Timer timer = new Timer { Interval = 300 };
  readonly Timer motion = new Timer { Interval = 20 };
  readonly Panel track = new Panel { Dock = DockStyle.Bottom, Height = 14, BackColor = Color.FromArgb(60, 44, 56) };
  readonly Panel block = new Panel { Size = new Size(110, 14), BackColor = Neon };
  readonly Stopwatch sinceInstalled = new Stopwatch();

  internal UpdateSplash(int installerPid, string target, string title, string text) {
    this.installerPid = installerPid;
    this.target = Path.GetFullPath(target).TrimEnd('\\');
    Text = title;
    Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    AutoScaleMode = AutoScaleMode.Dpi;
    AutoScaleDimensions = new SizeF(96, 96);
    FormBorderStyle = FormBorderStyle.None;
    StartPosition = FormStartPosition.Manual;
    TopMost = true;
    BackColor = Neon; // 2 piksellik çerçeve
    Padding = new Padding(2);
    ClientSize = new Size(460, 170);
    var body = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(20, 14, 24), Padding = new Padding(24, 22, 24, 26) };
    body.Controls.Add(Line(text, 10.5f, FontStyle.Regular, 34));
    body.Controls.Add(Line(title, 15f, FontStyle.Bold, 42));
    track.Controls.Add(block);
    body.Controls.Add(track);
    Controls.Add(body);
    timer.Tick += (s, e) => CloseWhenReady();
    timer.Start();
    motion.Tick += (s, e) => { block.Height = track.Height; block.Left = block.Left > track.Width ? -block.Width : block.Left + 6; };
    motion.Start();
  }

  static Label Line(string text, float size, FontStyle style, int height) {
    return new Label { Text = text, Dock = DockStyle.Top, Height = height, ForeColor = Color.White, Font = new Font("Segoe UI", size, style), TextAlign = ContentAlignment.MiddleCenter };
  }

  // Kullanıcının baktığı yerde açılır: kapanmakta olan programın bulunduğu ekranın ortası. Odak almaz.
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override void OnLoad(EventArgs e) {
    base.OnLoad(e);
    IntPtr window = ProgramWindow();
    Rectangle area = (window == IntPtr.Zero ? Screen.PrimaryScreen : Screen.FromHandle(window)).WorkingArea;
    Location = new Point(area.X + (area.Width - Width) / 2, area.Y + (area.Height - Height) / 2);
  }

  void CloseWhenReady() {
    if (!sinceInstalled.IsRunning) {
      if (!IsRunning(installerPid)) sinceInstalled.Start();
      return;
    }
    if (ProgramWindow() != IntPtr.Zero || sinceInstalled.ElapsedMilliseconds > OpenTimeoutMs) Close();
  }

  static bool IsRunning(int pid) {
    try { using (var p = Process.GetProcessById(pid)) return !p.HasExited; }
    catch (ArgumentException) { return false; }
  }

  IntPtr ProgramWindow() {
    foreach (var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Application.ExecutablePath))) {
      using (p) {
        try {
          if (string.Equals(Path.GetDirectoryName(p.MainModule.FileName), target, StringComparison.OrdinalIgnoreCase) && p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle;
        } catch (Win32Exception) { } catch (InvalidOperationException) { } // süreç bu arada kapanmış
      }
    }
    return IntPtr.Zero;
  }
}
}
