# Media helper for Halo (based on the Dynamic Island helper).
# Prints JSON lines:  {"type":"media",...}  and  {"type":"sys","volume":..,"muted":..,"brightness":..}
# Reads commands on stdin: toggle | next | prev | vol <0-1> | mute | bright <0-100> | radios | radio <wifi|bt> <on|off>
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid ctx);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid ctx);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int p, out IAudioEndpointVolume aev); int OpenPropertyStore(int a, out IntPtr p); int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ep); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class IslandAudio {
  static IAudioEndpointVolume Vol() {
    var en = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev = null; Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev));
    IAudioEndpointVolume v = null; var id = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(dev.Activate(ref id, 23, 0, out v)); return v;
  }
  public static string DefaultId { get {
    var en = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev = null; if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return "";
    string id; dev.GetId(out id); return id ?? ""; } }
  public static float Volume {
    get { float v = -1; Vol().GetMasterVolumeLevelScalar(out v); return v; }
    set { Vol().SetMasterVolumeLevelScalar(value, Guid.Empty); }
  }
  public static bool Mute {
    get { bool m = false; Vol().GetMute(out m); return m; }
    set { Vol().SetMute(value, Guid.Empty); }
  }
}
public class IslandFullscreen {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  static readonly string[] Shell = { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow",
    "XamlExplorerHostIslandWindow", "MultitaskingViewFrame", "ForegroundStaging", "NotifyIconOverflowWindow", "TopLevelWindowForOverflowXamlIsland", "#32768" };
  // What is in front on the primary monitor: 0 desktop/shell/nothing, 1 app window, 2 maximized app, 3 full-screen app
  public static int Level(int selfPid) {
    int st;
    if (SHQueryUserNotificationState(out st) == 0 && (st == 3 || st == 4)) return 3; // D3D full screen / presentation
    return LevelOf(GetForegroundWindow(), selfPid);
  }
  public static int LevelOf(IntPtr h, int selfPid) {
    if (h == IntPtr.Zero) return 0;
    uint pid; GetWindowThreadProcessId(h, out pid);
    if (pid == (uint)selfPid) return 0;
    var sb = new System.Text.StringBuilder(256); GetClassName(h, sb, 256);
    if (Array.IndexOf(Shell, sb.ToString()) >= 0) return 0;
    RECT r; if (!GetWindowRect(h, out r)) return 0;
    var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) return 0;
    if ((mi.dwFlags & 1) == 0) return 0; // only the primary monitor (where the island lives)
    var m = mi.rcMonitor;
    bool covers = r.L <= m.L && r.T <= m.T && r.R >= m.R && r.B >= m.B;
    bool caption = (GetWindowLong(h, -16) & 0x00C00000) == 0x00C00000;
    bool zoomed = IsZoomed(h);
    if (covers && !(caption && zoomed)) return 3;
    if (zoomed) return 2;
    return 1;
  }
}
'@

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $null = $t.Wait(3000)
  $t.Result
}

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [type[]]@([Windows.Storage.Streams.IInputStream]))
$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$mgr = Await ($mgrType::RequestAsync()) $mgrType

# Spotify sometimes hands Windows its own logo (white on a see-through background) instead of the album cover.
# Real covers are solid pictures, so a mostly see-through image is treated as "no cover".
function Test-Placeholder([byte[]]$bytes) {
  try {
    $bm = New-Object System.Drawing.Bitmap (New-Object System.IO.MemoryStream (,$bytes))
    $clear = 0; $n = 0
    for ($y = 0; $y -lt 12; $y++) { for ($x = 0; $x -lt 12; $x++) {
      $c = $bm.GetPixel([int](($x + 0.5) * $bm.Width / 12), [int](($y + 0.5) * $bm.Height / 12)); $n++
      if ($c.A -lt 40) { $clear++ }
    } }
    $bm.Dispose()
    return ($clear / $n) -gt 0.2
  } catch { return $false }
}

function Send($obj) {
  $j = $obj | ConvertTo-Json -Compress -Depth 5
  $j = [regex]::Replace($j, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
  [Console]::Out.WriteLine($j); [Console]::Out.Flush()
}

# ---- Wi-Fi / Bluetooth radios (same switches as the Windows quick settings) ----
$null = [Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
$null = [Windows.Devices.Bluetooth.BluetoothDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$null = [Windows.Devices.Bluetooth.BluetoothLEDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$null = [Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
$radioAccess = $false
function Get-Radios {
  if (-not $script:radioAccess) { $script:radioAccess = "$(Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]))" -eq 'Allowed' }
  @(Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]))
}
function Find-Bt($selector) {
  @(Await ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($selector)) ([Windows.Devices.Enumeration.DeviceInformationCollection]) | ForEach-Object { $_.Name } | Where-Object { $_ })
}
function Send-Radios {
  $wifi = @{ present = $false; on = $false; ssid = ''; signal = 0 }
  $bt = @{ present = $false; on = $false; connected = @(); paired = @() }
  foreach ($r in (Get-Radios)) {
    $on = "$($r.State)" -eq 'On'
    switch ("$($r.Kind)") { 'WiFi' { $wifi.present = $true; $wifi.on = $on } 'Bluetooth' { $bt.present = $true; $bt.on = $on } }
  }
  if ($wifi.on) {
    $prev = [Console]::OutputEncoding; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
    foreach ($l in (cmd /c "chcp 65001 >nul & netsh wlan show interfaces")) {
      if ($l -match '^\s+SSID\s+:\s(.*)$') { $wifi.ssid = $Matches[1].Trim() }
      elseif ($l -match '^\s+Signal\s+:\s(\d+)%') { $wifi.signal = [int]$Matches[1] }
      elseif ($l -match '^\s+State\s+:\s(.*)$' -and $Matches[1].Trim() -ne 'connected') { $wifi.ssid = '' }
    }
    [Console]::OutputEncoding = $prev
  }
  if ($bt.on) {
    $bt.connected = @(@((Find-Bt ([Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelectorFromConnectionStatus('Connected')))) +
      @((Find-Bt ([Windows.Devices.Bluetooth.BluetoothLEDevice]::GetDeviceSelectorFromConnectionStatus('Connected')))) | Select-Object -Unique)
    $bt.paired = @(Find-Bt ([Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelectorFromPairingState($true)) | Select-Object -Unique)
  }
  Send @{ type = 'radios'; wifi = $wifi; bt = $bt }
}
function Set-Radio([string]$kind, [bool]$on) {
  $k = if ($kind -eq 'bt') { 'Bluetooth' } else { 'WiFi' }
  foreach ($r in (Get-Radios)) {
    if ("$($r.Kind)" -eq $k) { $null = Await ($r.SetStateAsync($(if ($on) { 'On' } else { 'Off' }))) ([Windows.Devices.Radios.RadioAccessStatus]) }
  }
}
function Get-Brightness { try { [int](Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness } catch { -1 } }

$lastKey = ''; $lastArt = ''; $artTries = 0; $sentArt = $null; $lastOutId = $null; $btOut = $false
$lastSys = ''
$lastFs = $null
$parentPid = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
$bright = Get-Brightness
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
$tick = 10

while ($true) {
  if ($pending.IsCompleted) {
    $cmd = $pending.Result
    if ($null -eq $cmd) { exit }
    $parts = $cmd.Trim().Split(' ')
    $s = $mgr.GetCurrentSession()
    switch ($parts[0]) {
      'toggle' { if ($s) { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) } }
      'next'   { if ($s) { $null = Await ($s.TrySkipNextAsync()) ([bool]) } }
      'prev'   { if ($s) { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) } }
      'shuffle' { if ($s) { $null = Await ($s.TryChangeShuffleActiveAsync(-not [bool]$s.GetPlaybackInfo().IsShuffleActive)) ([bool]) } }
      'repeat' { if ($s) { $cur = "$($s.GetPlaybackInfo().AutoRepeatMode)"; $next = @{ 'None' = 'List'; 'List' = 'Track'; 'Track' = 'None' }[$cur]; if (-not $next) { $next = 'List' }
                 $null = Await ($s.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]$next)) ([bool]) } }
      'seek'   { if ($s) { $null = Await ($s.TryChangePlaybackPositionAsync([long]([double]::Parse($parts[1], [Globalization.CultureInfo]::InvariantCulture) * 10000000))) ([bool]) } }
      'vol'    { [IslandAudio]::Volume = [float]::Parse($parts[1], [Globalization.CultureInfo]::InvariantCulture); if ([IslandAudio]::Mute) { [IslandAudio]::Mute = $false } }
      'mute'   { [IslandAudio]::Mute = -not [IslandAudio]::Mute }
      'bright' {
        $b = [int]$parts[1]
        Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 0; Brightness = [byte]$b } | Out-Null
        $bright = $b
      }
      'radios' { Send-Radios }
      'radio'  { Set-Radio $parts[1] ($parts[2] -eq 'on'); Start-Sleep -Milliseconds 400; Send-Radios }
    }
    $pending = $stdin.ReadLineAsync()
    $tick = 10
  }

  # what kind of window is in front? (checked ~3x a second, sent only on change)
  if ($tick % 3 -eq 0) {
    $fs = [IslandFullscreen]::Level([int]$parentPid)
    if ($fs -ne $lastFs) { $lastFs = $fs; Send @{ type = 'foreground'; level = $fs } }
  }

  # volume / brightness (sent only when changed)
  if ($tick % 2 -eq 0) {
    if ($tick % 20 -eq 0) { $bright = Get-Brightness }
    $sys = @{ type = 'sys'; volume = [math]::Round([IslandAudio]::Volume, 2); muted = [IslandAudio]::Mute; brightness = $bright }
    $key = "$($sys.volume)|$($sys.muted)|$($sys.brightness)"
    if ($key -ne $lastSys) { $lastSys = $key; Send $sys }
  }

  # which speaker/headphones are playing: Bluetooth adds ~0.2 s before you hear it (checked when the output changes)
  if ($tick % 50 -eq 0) {
    try {
      $oid = [IslandAudio]::DefaultId
      if ($oid -ne $lastOutId) {
        $lastOutId = $oid
        $oname = "$((Get-PnpDeviceProperty -InstanceId ('SWD\MMDEVAPI\' + $oid) -KeyName 'DEVPKEY_Device_FriendlyName').Data)"
        $inner = if ($oname -match '\((.+)\)\s*$') { $Matches[1] } else { $oname }
        $btNames = @(Get-PnpDevice -Class Bluetooth -PresentOnly | ForEach-Object { $_.FriendlyName })
        $btOut = ($oname -match 'Bluetooth|Hands-Free') -or ($btNames -contains $inner) -or ($btNames | Where-Object { $_ -and $inner -like "$_*" })
        $btOut = [bool]$btOut
      }
    } catch {}
  }

  # media about 3 times a second (the cover is only sent when it changes)
  if ($tick % 3 -eq 0) {
    $out = @{ type = 'media'; active = $false }
    $s = $mgr.GetCurrentSession()
    if ($s) {
      $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $pb = $s.GetPlaybackInfo()
      $tl = $s.GetTimelineProperties()
      $key = "$($p.Title)|$($p.Artist)"
      if ($key -ne $lastKey) { $lastKey = $key; $lastArt = ''; $artTries = 0; $artPh = $false }
      if ($lastArt -eq '' -and $artTries -lt 6 -and $p.Thumbnail) {
        $artTries++
        try {
          $rs = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
          $st = $asStream.Invoke($null, @($rs))
          $ms = New-Object System.IO.MemoryStream
          $st.CopyTo($ms)
          if ($ms.Length -gt 0) {
            $bytes = $ms.ToArray()
            if (Test-Placeholder $bytes) { $artPh = $true } else { $artPh = $false; $lastArt = 'data:image/png;base64,' + [Convert]::ToBase64String($bytes) }
          }
          $st.Dispose(); $ms.Dispose()
        } catch {}
      }
      $out = @{
        type     = 'media'
        active   = $true
        title    = "$($p.Title)"
        artist   = "$($p.Artist)"
        app      = "$($s.SourceAppUserModelId)"
        playing  = ($pb.PlaybackStatus.ToString() -eq 'Playing')
        artPh    = [bool]($artPh -and -not $lastArt)
        shuffle  = [bool]$pb.IsShuffleActive
        repeat   = "$($pb.AutoRepeatMode)"
        canShuffle = [bool]$pb.Controls.IsShuffleEnabled
        canRepeat  = [bool]$pb.Controls.IsRepeatEnabled
        position = $tl.Position.TotalSeconds
        duration = $tl.EndTime.TotalSeconds
        updated  = $tl.LastUpdatedTime.ToUnixTimeMilliseconds()
        btOut    = [bool]$btOut
      }
      if ($lastArt -ne $sentArt) { $out.art = $lastArt; $sentArt = $lastArt }
    }
    Send $out
  }
  Start-Sleep -Milliseconds 100
  $tick++
  if ($tick -ge 1000) { $tick = 0 }
}
