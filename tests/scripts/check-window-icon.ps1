param(
    [Parameter(Mandatory = $true)]
    [int]$ProcessId,
    [string]$OutputDirectory = '',
    [string]$SourceIconPath = ''
)

$ErrorActionPreference = 'Stop'
if (-not $SourceIconPath) { $SourceIconPath = Join-Path $PSScriptRoot '../../src-tauri/icons/icon.ico' }
$SourceIconPath = (Resolve-Path -LiteralPath $SourceIconPath).Path
$process = Get-Process -Id $ProcessId
if ($OutputDirectory) {
    $OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
    [IO.Directory]::CreateDirectory($OutputDirectory) | Out-Null
}
Add-Type -AssemblyName System.Drawing
$drawingAssemblies = if ($PSVersionTable.PSEdition -eq 'Core') {
    @([Drawing.Bitmap].Assembly.Location, [Drawing.Size].Assembly.Location, 'System.Runtime') +
        @([AppDomain]::CurrentDomain.GetAssemblies() | Where-Object {
            $_.GetName().Name -like 'System.Private.Windows.*'
        } | ForEach-Object { $_.Location })
} else { @('System.Drawing') }
Add-Type -ReferencedAssemblies $drawingAssemblies @'
using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;

public static class WindowIconCheck {
    delegate bool EnumCallback(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")]
    static extern bool EnumWindows(EnumCallback callback, IntPtr data);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder name, int length);

    public static IntPtr FindMainWindow(uint pid) {
        IntPtr main = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hwnd, IntPtr data) {
            uint owner;
            GetWindowThreadProcessId(hwnd, out owner);
            if (owner != pid || !IsWindowVisible(hwnd)) return true;
            var name = new System.Text.StringBuilder(256);
            GetClassName(hwnd, name, name.Capacity);
            if (name.ToString() != "Tauri Window") return true;
            main = hwnd;
            return false;
        }, IntPtr.Zero);
        return main;
    }
    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr w, IntPtr l,
        uint flags, uint timeout, out IntPtr result);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);
    [DllImport("kernel32.dll")]
    static extern bool FreeLibrary(IntPtr module);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr LoadImage(IntPtr module, IntPtr name, uint type, int width, int height, uint flags);
    [DllImport("user32.dll", EntryPoint = "LoadImageW", CharSet = CharSet.Unicode)]
    static extern IntPtr LoadFileIcon(IntPtr module, string name, uint type, int width, int height, uint flags);
    [DllImport("user32.dll")]
    static extern bool DestroyIcon(IntPtr icon);

    static IntPtr GetIcon(IntPtr hwnd, int size) {
        IntPtr icon;
        if (SendMessageTimeout(hwnd, 0x7f, (IntPtr)size, IntPtr.Zero, 2, 2000, out icon) == IntPtr.Zero)
            throw new Exception("WM_GETICON timed out or failed.");
        if (icon == IntPtr.Zero)
            throw new Exception(size == 1 ? "Missing taskbar ICON_BIG." : "Missing window ICON_SMALL.");
        return icon;
    }

    public static void Verify(IntPtr hwnd, string exe, string output, string sourcePath) {
        IntPtr big = GetIcon(hwnd, 1);
        IntPtr small = GetIcon(hwnd, 0);
        IntPtr module = LoadLibraryEx(exe, IntPtr.Zero, 2);
        if (module == IntPtr.Zero) throw new Exception("Cannot load executable resources.");
        IntPtr expected = IntPtr.Zero;
        IntPtr source = IntPtr.Zero;
        try {
            using (Bitmap actual = Icon.FromHandle(big).ToBitmap()) {
                // Load the resource at the window's actual DPI-dependent icon size.
                expected = LoadImage(module, (IntPtr)32512, 1, actual.Width, actual.Height, 0);
                if (expected == IntPtr.Zero) throw new Exception("Executable has no application icon.");
                source = LoadFileIcon(IntPtr.Zero, sourcePath, 1, actual.Width, actual.Height, 0x10);
                if (source == IntPtr.Zero) throw new Exception("Cannot load source ICO.");
                using (Bitmap reference = Icon.FromHandle(expected).ToBitmap())
                using (Bitmap sourceBitmap = Icon.FromHandle(source).ToBitmap())
                using (Bitmap windowSmall = Icon.FromHandle(small).ToBitmap()) {
                    if (!String.IsNullOrEmpty(output)) {
                        actual.Save(Path.Combine(output, "taskbar.png"));
                        reference.Save(Path.Combine(output, "executable.png"));
                        sourceBitmap.Save(Path.Combine(output, "source.png"));
                        windowSmall.Save(Path.Combine(output, "window-small.png"));
                    }
                    if (actual.Size != reference.Size) throw new Exception("Taskbar icon size differs from executable.");
                    if (actual.Size != sourceBitmap.Size) throw new Exception("Taskbar icon size differs from source ICO.");
                    for (int y = 0; y < actual.Height; y++)
                        for (int x = 0; x < actual.Width; x++) {
                            if (actual.GetPixel(x, y) != reference.GetPixel(x, y))
                                throw new Exception("Taskbar icon pixels differ from executable.");
                            if (actual.GetPixel(x, y) != sourceBitmap.GetPixel(x, y))
                                throw new Exception("Executable/taskbar icon differs from source ICO; rebuild native resources.");
                        }
                }
            }
        } finally {
            if (expected != IntPtr.Zero) DestroyIcon(expected);
            if (source != IntPtr.Zero) DestroyIcon(source);
            FreeLibrary(module);
        }
    }
}
'@
$timer = [Diagnostics.Stopwatch]::StartNew()
do {
    if ($process.HasExited) { throw 'Process exited before the Tauri window was ready.' }
    $window = [WindowIconCheck]::FindMainWindow($ProcessId)
    if ($window -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 100
} while ($timer.Elapsed.TotalSeconds -lt 10)
if ($window -eq [IntPtr]::Zero) { throw 'No visible Tauri Window for this process after 10 seconds.' }
[WindowIconCheck]::Verify($window, $process.Path, $OutputDirectory, $SourceIconPath)
Write-Output "PASS: window small icon exists; taskbar large icon matches executable and source ICO pixels."
if ($OutputDirectory) { Write-Output "Evidence: $OutputDirectory" }
