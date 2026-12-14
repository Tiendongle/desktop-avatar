using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace DesktopAvatar.Win32
{
    internal static class NativeMethods
    {
        public const int ABM_NEW = 0x00000000;
        public const int ABM_REMOVE = 0x00000001;
        public const int ABM_QUERYPOS = 0x00000002;
        public const int ABM_SETPOS = 0x00000003;

        public const int ABN_POSCHANGED = 0x00000001;
        public const int ABN_FULLSCREENAPP = 0x00000002;

        public const uint ABE_BOTTOM = 3;

        public const int WS_EX_TRANSPARENT = 0x00000020;
        public const int WS_EX_TOOLWINDOW = 0x00000080;
        public const int WS_EX_APPWINDOW = 0x00040000;
        public const int WS_EX_LAYERED = 0x00080000;
        public const int WS_EX_NOACTIVATE = 0x08000000;

        public const uint LWA_ALPHA = 0x00000002;
        public const int SW_HIDE = 0;
        public const int SW_SHOWNOACTIVATE = 4;
        public const uint SWP_NOACTIVATE = 0x0010;
        public const uint SWP_SHOWWINDOW = 0x0040;
        public static readonly IntPtr HWND_BOTTOM = new IntPtr(1);

        public const int WM_APP = 0x8000;
        public const int WM_APPBAR_CALLBACK = WM_APP + 101;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int left;
            public int top;
            public int right;
            public int bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct APPBARDATA
        {
            public int cbSize;
            public IntPtr hWnd;
            public uint uCallbackMessage;
            public uint uEdge;
            public RECT rc;
            public IntPtr lParam;
        }

        [DllImport("shell32.dll", CallingConvention = CallingConvention.StdCall, SetLastError = true)]
        public static extern IntPtr SHAppBarMessage(uint dwMessage, ref APPBARDATA pData);

        [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern uint RegisterWindowMessage(string lpString);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("shcore.dll")]
        public static extern int SetProcessDpiAwareness(int awareness);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    }

    internal sealed class AppBarForm : Form
    {
        private static readonly object StdoutLock = new object();

        private readonly uint wmTaskbarCreated;
        private bool registered;
        private bool hasTarget;
        private bool applyingPos;
        private bool exiting;

        private int targetLeft;
        private int targetTop;
        private int targetRight;
        private int targetBottom;
        private int targetHeight;

        private bool hasLastEmitted;
        private NativeMethods.RECT lastEmitted;

        public AppBarForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-32000, -32000);
            Size = new Size(0, 0);
            wmTaskbarCreated = NativeMethods.RegisterWindowMessage("TaskbarCreated");
            CreateHandle();
            NativeMethods.SetLayeredWindowAttributes(Handle, 0, 0, NativeMethods.LWA_ALPHA);
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= NativeMethods.WS_EX_LAYERED
                    | NativeMethods.WS_EX_TRANSPARENT
                    | NativeMethods.WS_EX_TOOLWINDOW
                    | NativeMethods.WS_EX_NOACTIVATE;
                cp.ExStyle &= ~NativeMethods.WS_EX_APPWINDOW;
                return cp;
            }
        }

        public static void EmitJson(string json)
        {
            lock (StdoutLock)
            {
                Console.Out.WriteLine(json);
                Console.Out.Flush();
            }
        }

        public void Reserve(int left, int top, int right, int bottom, int height)
        {
            if (exiting) return;
            try
            {
                targetLeft = left;
                targetTop = top;
                targetRight = right;
                targetBottom = bottom;
                targetHeight = Math.Max(1, height);
                hasTarget = true;

                if (!registered)
                {
                    if (!EnsureRegistered())
                    {
                        return;
                    }
                }
                ApplyPos(true);
            }
            catch (Exception ex)
            {
                EmitError("Reserve failed: " + ex.Message, Marshal.GetLastWin32Error(), Marshal.SizeOf(typeof(NativeMethods.APPBARDATA)));
            }
        }

        public void Release(bool emitEvent)
        {
            hasTarget = false;
            hasLastEmitted = false;
            try
            {
                if (registered)
                {
                    NativeMethods.APPBARDATA abd = CreateAppBarData();
                    NativeMethods.SHAppBarMessage(NativeMethods.ABM_REMOVE, ref abd);
                    registered = false;
                }
                if (IsHandleCreated)
                {
                    NativeMethods.ShowWindow(Handle, NativeMethods.SW_HIDE);
                }
                if (emitEvent && !exiting)
                {
                    EmitJson("{\"event\":\"released\"}");
                }
            }
            catch (Exception ex)
            {
                if (!exiting)
                {
                    EmitError("Release failed: " + ex.Message, Marshal.GetLastWin32Error(), Marshal.SizeOf(typeof(NativeMethods.APPBARDATA)));
                }
            }
        }

        public void ReleaseAndExit()
        {
            if (exiting) return;
            exiting = true;
            Release(false);
            Application.ExitThread();
        }

        private static void EmitError(string message, int win32Error, int cbSize)
        {
            string safeMsg = (message ?? string.Empty).Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ");
            EmitJson(string.Format(
                "{{\"event\":\"error\",\"message\":\"{0}\",\"win32Error\":{1},\"cbSize\":{2}}}",
                safeMsg, win32Error, cbSize
            ));
        }

        private NativeMethods.APPBARDATA CreateAppBarData()
        {
            NativeMethods.APPBARDATA abd = new NativeMethods.APPBARDATA();
            abd.cbSize = Marshal.SizeOf(typeof(NativeMethods.APPBARDATA));
            abd.hWnd = Handle;
            abd.uCallbackMessage = NativeMethods.WM_APPBAR_CALLBACK;
            return abd;
        }

        private bool EnsureRegistered()
        {
            if (registered) return true;
            NativeMethods.APPBARDATA abd = CreateAppBarData();
            IntPtr result = NativeMethods.SHAppBarMessage(NativeMethods.ABM_NEW, ref abd);
            registered = result != IntPtr.Zero;
            if (!registered)
            {
                EmitError("ABM_NEW failed", Marshal.GetLastWin32Error(), abd.cbSize);
            }
            return registered;
        }

        private void ApplyPos(bool forceEmit)
        {
            if (!registered || !hasTarget || applyingPos || exiting) return;
            applyingPos = true;
            try
            {
                int initialTop = Math.Max(targetTop, targetBottom - targetHeight);
                NativeMethods.SetWindowPos(
                    Handle,
                    NativeMethods.HWND_BOTTOM,
                    targetLeft,
                    initialTop,
                    Math.Max(1, targetRight - targetLeft),
                    targetHeight,
                    NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW
                );

                NativeMethods.APPBARDATA abd = CreateAppBarData();
                abd.uEdge = NativeMethods.ABE_BOTTOM;
                abd.rc = new NativeMethods.RECT
                {
                    left = targetLeft,
                    top = initialTop,
                    right = targetRight,
                    bottom = targetBottom
                };

                NativeMethods.SHAppBarMessage(NativeMethods.ABM_QUERYPOS, ref abd);
                abd.rc.left = targetLeft;
                abd.rc.right = targetRight;
                abd.rc.top = Math.Max(targetTop, abd.rc.bottom - targetHeight);
                NativeMethods.SHAppBarMessage(NativeMethods.ABM_SETPOS, ref abd);

                NativeMethods.SetWindowPos(
                    Handle,
                    NativeMethods.HWND_BOTTOM,
                    abd.rc.left,
                    abd.rc.top,
                    Math.Max(1, abd.rc.right - abd.rc.left),
                    Math.Max(1, abd.rc.bottom - abd.rc.top),
                    NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW
                );

                bool changed = !hasLastEmitted
                    || lastEmitted.left != abd.rc.left
                    || lastEmitted.top != abd.rc.top
                    || lastEmitted.right != abd.rc.right
                    || lastEmitted.bottom != abd.rc.bottom;

                if (forceEmit || changed)
                {
                    lastEmitted = abd.rc;
                    hasLastEmitted = true;
                    EmitJson(string.Format(
                        "{{\"event\":\"reserved\",\"left\":{0},\"top\":{1},\"right\":{2},\"bottom\":{3}}}",
                        abd.rc.left, abd.rc.top, abd.rc.right, abd.rc.bottom
                    ));
                }
            }
            finally
            {
                applyingPos = false;
            }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == NativeMethods.WM_APPBAR_CALLBACK)
            {
                int notify = unchecked((int)(long)m.WParam);
                if (notify == NativeMethods.ABN_POSCHANGED)
                {
                    if (registered && hasTarget && !applyingPos)
                    {
                        ApplyPos(false);
                    }
                }
                else if (notify == NativeMethods.ABN_FULLSCREENAPP)
                {
                    bool active = m.LParam != IntPtr.Zero;
                    EmitJson(active ? "{\"event\":\"fullscreen\",\"active\":true}" : "{\"event\":\"fullscreen\",\"active\":false}");
                }
            }
            else if (wmTaskbarCreated != 0 && m.Msg == unchecked((int)wmTaskbarCreated))
            {
                if (hasTarget && !exiting)
                {
                    registered = false;
                    EnsureRegistered();
                    ApplyPos(true);
                }
            }

            base.WndProc(ref m);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                Release(false);
            }
            base.Dispose(disposing);
        }
    }

    internal static class Program
    {
        private static readonly Regex StringFieldRegex = new Regex("\"cmd\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.Compiled);

        [STAThread]
        private static int Main(string[] args)
        {
            EnablePerMonitorV2Dpi();

            int parentPid = ParseParentPid(args);
            using (AppBarForm form = new AppBarForm())
            {
                if (parentPid > 0)
                {
                    StartParentWatcher(form, parentPid);
                }

                System.Windows.Forms.Timer readyTimer = new System.Windows.Forms.Timer();
                readyTimer.Interval = 1;
                readyTimer.Tick += (sender, e) =>
                {
                    readyTimer.Stop();
                    readyTimer.Dispose();
                    StartStdinWatcher(form);
                    AppBarForm.EmitJson("{\"event\":\"ready\"}");
                };
                readyTimer.Start();

                Application.Run();
                form.Release(false);
            }
            return 0;
        }

        private static void EnablePerMonitorV2Dpi()
        {
            try
            {
                if (NativeMethods.SetProcessDpiAwarenessContext(new IntPtr(-4)))
                {
                    return;
                }
            }
            catch
            {
            }
            try
            {
                NativeMethods.SetProcessDpiAwareness(2);
                return;
            }
            catch
            {
            }
            try
            {
                NativeMethods.SetProcessDPIAware();
            }
            catch
            {
            }
        }

        private static int ParseParentPid(string[] args)
        {
            for (int i = 0; i < args.Length - 1; i++)
            {
                int pid;
                if (args[i] == "--parent-pid" && int.TryParse(args[i + 1], out pid) && pid > 0)
                {
                    return pid;
                }
            }
            return 0;
        }

        private static void StartStdinWatcher(AppBarForm form)
        {
            Thread thread = new Thread(() =>
            {
                try
                {
                    string line;
                    while ((line = Console.In.ReadLine()) != null)
                    {
                        line = line.Trim();
                        if (line.Length == 0) continue;
                        HandleCommand(form, line);
                    }
                }
                catch
                {
                }
                InvokeExit(form);
            });
            thread.IsBackground = true;
            thread.Start();
        }

        private static void StartParentWatcher(AppBarForm form, int parentPid)
        {
            Thread thread = new Thread(() =>
            {
                try
                {
                    using (Process parent = Process.GetProcessById(parentPid))
                    {
                        parent.WaitForExit();
                    }
                }
                catch
                {
                }
                InvokeExit(form);
            });
            thread.IsBackground = true;
            thread.Start();
        }

        private static void HandleCommand(AppBarForm form, string json)
        {
            Match cmdMatch = StringFieldRegex.Match(json);
            if (!cmdMatch.Success) return;
            string cmd = cmdMatch.Groups[1].Value;

            if (cmd == "reserve")
            {
                int left, top, right, bottom, height;
                if (TryGetInt(json, "left", out left)
                    && TryGetInt(json, "top", out top)
                    && TryGetInt(json, "right", out right)
                    && TryGetInt(json, "bottom", out bottom)
                    && TryGetInt(json, "height", out height))
                {
                    InvokeSafe(form, () => form.Reserve(left, top, right, bottom, height));
                }
            }
            else if (cmd == "release")
            {
                InvokeSafe(form, () => form.Release(true));
            }
            else if (cmd == "quit")
            {
                InvokeExit(form);
            }
        }

        private static bool TryGetInt(string json, string key, out int value)
        {
            value = 0;
            Match m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*(-?\\d+)");
            return m.Success && int.TryParse(m.Groups[1].Value, out value);
        }

        private static void InvokeSafe(AppBarForm form, Action action)
        {
            try
            {
                if (!form.IsDisposed && form.IsHandleCreated)
                {
                    form.BeginInvoke(action);
                }
            }
            catch
            {
            }
        }

        private static void InvokeExit(AppBarForm form)
        {
            InvokeSafe(form, () => form.ReleaseAndExit());
        }
    }
}
