$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$in = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.UTF8Encoding]::new($false))
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Threading; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class PC {
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public int data; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public U u; }
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  public static void Init() { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
  static void Send(INPUT i) { if (SendInput(1, new[]{i}, Marshal.SizeOf(typeof(INPUT))) == 0) throw new Exception("Windows blocked the input (for example a window with administrator rights)."); }
  static void Mouse(uint f, int data) { var i = new INPUT(); i.type = 0; i.u.mi.flags = f; i.u.mi.data = data; Send(i); }
  static void Key(ushort vk, ushort scan, uint f) { var i = new INPUT(); i.type = 1; i.u.ki.vk = vk; i.u.ki.scan = scan; i.u.ki.flags = f; Send(i); }
  public static void Move(int x, int y) { SetCursorPos(x, y); Thread.Sleep(30); }
  public static void Click(int x, int y, string b, int n) {
    Move(x, y); uint d = b == "right" ? 8u : b == "middle" ? 32u : 2u;
    for (int i = 0; i < n; i++) { Mouse(d, 0); Thread.Sleep(25); Mouse(d * 2, 0); Thread.Sleep(60); }
  }
  public static void Drag(int x, int y, int x2, int y2) {
    Move(x, y); Mouse(2, 0); Thread.Sleep(80);
    for (int i = 1; i <= 20; i++) { SetCursorPos(x + (x2 - x) * i / 20, y + (y2 - y) * i / 20); Thread.Sleep(12); }
    Thread.Sleep(80); Mouse(4, 0);
  }
  public static void Scroll(int x, int y, int n) { Move(x, y); for (int i = 0; i < Math.Abs(n); i++) { Mouse(0x800, n > 0 ? -120 : 120); Thread.Sleep(20); } }
  public static void Type(string s) {
    foreach (char c in s) { if (c == '\r') continue; if (c == '\n') { Key(13, 0, 0); Key(13, 0, 2); } else { Key(0, c, 4); Key(0, c, 6); } Thread.Sleep(4); }
  }
  static readonly HashSet<ushort> Ext = new HashSet<ushort>{0x21,0x22,0x23,0x24,0x25,0x26,0x27,0x28,0x2D,0x2E,0x5B};
  public static void Combo(int[] vks) {
    foreach (int v in vks) Key((ushort)v, 0, Ext.Contains((ushort)v) ? 1u : 0u); Thread.Sleep(40);
    for (int i = vks.Length - 1; i >= 0; i--) Key((ushort)vks[i], 0, 2u | (Ext.Contains((ushort)vks[i]) ? 1u : 0u));
  }
  public static List<string> Windows() {
    var r = new List<string>(); EnumWindows((h, l) => { if (IsWindowVisible(h)) { var s = new StringBuilder(300); GetWindowText(h, s, 300); if (s.Length > 0) r.Add(h.ToInt64() + "|" + s); } return true; }, IntPtr.Zero); return r;
  }
  public static void Focus(long id) { var h = new IntPtr(id); if (IsIconic(h)) ShowWindow(h, 9); Key(18, 0, 0); Key(18, 0, 2); SetForegroundWindow(h); Thread.Sleep(200); }
}
'@
[PC]::Init()
$vk = @{ ctrl=17; strg=17; control=17; shift=16; umschalt=16; alt=18; win=91; super=91; cmd=91; enter=13; return=13; tab=9; esc=27; escape=27; space=32; leertaste=32; backspace=8; delete=46; del=46; entf=46; insert=45; home=36; pos1=36; end=35; ende=35; pageup=33; pagedown=34; up=38; down=40; left=37; right=39; capslock=20; printscreen=44; plus=187; minus=189; comma=188; period=190 }
1..24 | ForEach-Object { $vk["f$_"] = 111 + $_ }
function Monitor($n) { $s = [Windows.Forms.Screen]::AllScreens | Sort-Object { -not $_.Primary }, { $_.Bounds.X }; $i = [Math]::Max(0, [Math]::Min($s.Count - 1, [int]$n - 1)); ,@($s[$i], $s.Count) }
while ($null -ne ($line = $in.ReadLine())) {
  try {
    $r = $line | ConvertFrom-Json; $o = @{ ok = $true }
    switch ($r.op) {
      'monitor' { $m, $c = Monitor $r.monitor; $b = $m.Bounds; $o.x = $b.X; $o.y = $b.Y; $o.w = $b.Width; $o.h = $b.Height; $o.count = $c }
      'shot' {
        $bmp = [Drawing.Bitmap]::new([int]$r.w, [int]$r.h); $g = [Drawing.Graphics]::FromImage($bmp)
        $g.CopyFromScreen([int]$r.x, [int]$r.y, 0, 0, $bmp.Size)
        $out = [Drawing.Bitmap]::new([int]$r.ow, [int]$r.oh); $g2 = [Drawing.Graphics]::FromImage($out); $g2.InterpolationMode = 'HighQualityBicubic'; $g2.DrawImage($bmp, 0, 0, [int]$r.ow, [int]$r.oh)
        $ms = [IO.MemoryStream]::new(); $out.Save($ms, [Drawing.Imaging.ImageFormat]::Png); $o.png = [Convert]::ToBase64String($ms.ToArray())
        $g.Dispose(); $g2.Dispose(); $bmp.Dispose(); $out.Dispose(); $ms.Dispose()
      }
      'click' { [PC]::Click($r.x, $r.y, $r.button, $r.count) }
      'move' { [PC]::Move($r.x, $r.y) }
      'drag' { [PC]::Drag($r.x, $r.y, $r.x2, $r.y2) }
      'scroll' { [PC]::Scroll($r.x, $r.y, $r.n) }
      'type' { [PC]::Type($r.text) }
      'keys' {
        $codes = foreach ($k in ($r.keys.ToLower() -split '\+')) { $k = $k.Trim(); if ($vk.ContainsKey($k)) { $vk[$k] } elseif ($k -match '^[a-z0-9]$') { [int][char]$k.ToUpper() } else { throw "Unknown key: $k" } }
        [PC]::Combo([int[]]@($codes))
      }
      'windows' { $o.active = [PC]::GetForegroundWindow().ToInt64(); $o.list = @([PC]::Windows()) }
      'focus' { [PC]::Focus($r.id) }
      'open' { Start-Process -FilePath $r.target }
      default { throw "Unknown: $($r.op)" }
    }
  } catch { $o = @{ ok = $false; error = "$($_.Exception.Message)" } }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush()
}
