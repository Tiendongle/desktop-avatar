import { app, screen } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

interface ReserveCallbacks {
  onReservedRect: (rectDip: Electron.Rectangle | null, displayId: number | null) => void;
  onFullscreenChange: (active: boolean) => void;
  onPermissionChange?: (granted: boolean) => void;
}

interface PendingReserve {
  displayId: number;
  requestKey: string;
  command: string;
}

type HelperEvent =
  | { event: 'ready' }
  | { event: 'reserved'; left: number; top: number; right: number; bottom: number }
  | { event: 'released' }
  | { event: 'fullscreen'; active: boolean }
  | { event: 'permission'; granted: boolean }
  | { event: 'error'; message: string; win32Error?: number; cbSize?: number };

function getHelperBinaryName(): string | null {
  if (process.platform === 'win32') return 'win-appbar-helper.exe';
  if (process.platform === 'darwin') return 'mac-window-guard';
  return null;
}

export class ScreenReserveManager {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private disposed = false;
  private fullscreenActive = false;

  private activeDisplayId: number | null = null;
  private activeReservedRectDip: Electron.Rectangle | null = null;
  private lastRequestKey: string | null = null;
  private pendingReserve: PendingReserve | null = null;
  private pendingReleaseResolvers: Array<() => void> = [];

  constructor(private readonly callbacks: ReserveCallbacks) {}

  public isSupported(): boolean {
    const binPath = this.getHelperPath();
    return binPath !== null && fs.existsSync(binPath);
  }

  public isFullscreenActive(): boolean {
    return this.fullscreenActive;
  }

  public getReservedRect(displayId: number): Electron.Rectangle | null {
    if (this.activeDisplayId !== displayId || !this.activeReservedRectDip) {
      return null;
    }
    return { ...this.activeReservedRectDip };
  }

  public reserve(display: Electron.Display, heightDip: number): void {
    if (this.disposed || !this.isSupported()) return;

    let left: number;
    let top: number;
    let right: number;
    let bottom: number;
    let height: number;

    if (process.platform === 'win32') {
      const boundsPx = screen.dipToScreenRect(null, display.bounds);
      const heightPx = Math.max(1, Math.round(heightDip * display.scaleFactor));
      left = boundsPx.x;
      top = boundsPx.y;
      right = boundsPx.x + boundsPx.width;
      bottom = boundsPx.y + boundsPx.height;
      height = heightPx;
    } else {
      const area = display.workArea;
      left = Math.round(area.x);
      top = Math.round(area.y);
      right = Math.round(area.x + area.width);
      bottom = Math.round(area.y + area.height);
      height = Math.max(1, Math.round(heightDip));
    }

    const requestKey = `${display.id}:${left},${top},${right},${bottom}:${height}`;
    if (requestKey === this.lastRequestKey && (this.proc !== null || this.pendingReserve !== null)) {
      return;
    }

    this.lastRequestKey = requestKey;
    this.activeDisplayId = display.id;
    const command = JSON.stringify({ cmd: 'reserve', left, top, right, bottom, height });

    this.ensureProcess();
    if (this.ready && this.proc) {
      this.sendLine(command);
    } else {
      this.pendingReserve = { displayId: display.id, requestKey, command };
    }
  }

  public async release(): Promise<void> {
    this.pendingReserve = null;
    this.lastRequestKey = null;
    const hadActive = this.activeDisplayId !== null || this.activeReservedRectDip !== null;
    this.activeDisplayId = null;
    this.activeReservedRectDip = null;

    if (this.fullscreenActive) {
      this.fullscreenActive = false;
      this.callbacks.onFullscreenChange(false);
    }
    if (hadActive) {
      this.callbacks.onReservedRect(null, null);
    }

    if (!this.proc || this.proc.killed) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      this.pendingReleaseResolvers.push(finish);
      setTimeout(finish, 300);
      this.sendLine(JSON.stringify({ cmd: 'release' }));
    });
  }

  public async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingReserve = null;
    this.lastRequestKey = null;
    this.activeDisplayId = null;
    this.activeReservedRectDip = null;

    const proc = this.proc;
    if (!proc) return;

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {
        }
        finish();
      }, 450);

      proc.once('exit', () => {
        clearTimeout(timer);
        finish();
      });

      try {
        proc.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n');
        proc.stdin.end();
      } catch {
        clearTimeout(timer);
        try {
          proc.kill();
        } catch {
        }
        finish();
      }
    });
    this.proc = null;
  }

  private getHelperPath(): string | null {
    const binName = getHelperBinaryName();
    if (!binName) return null;
    return app.isPackaged
      ? path.join(process.resourcesPath, binName)
      : path.join(__dirname, binName);
  }

  private ensureProcess(): void {
    if (this.proc || this.disposed) return;
    const binPath = this.getHelperPath();
    if (!binPath || !fs.existsSync(binPath)) return;

    const args = process.platform === 'win32' ? ['--parent-pid', String(process.pid)] : [];
    const child = spawn(binPath, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = child;
    this.ready = false;

    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as HelperEvent;
        this.handleEvent(msg);
      } catch (err) {
        console.warn('[desktop-avatar] Invalid helper message:', trimmed, err);
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (text) console.warn('[desktop-avatar] Screen reserve helper:', text);
    });

    child.on('exit', () => {
      rl.close();
      if (this.proc === child) {
        this.proc = null;
        this.ready = false;
      }
      const resolvers = this.pendingReleaseResolvers.splice(0);
      for (const resolve of resolvers) resolve();
    });
  }

  private sendLine(line: string): void {
    if (!this.proc || this.proc.killed || !this.proc.stdin.writable) return;
    try {
      this.proc.stdin.write(line + '\n');
    } catch (err) {
      console.warn('[desktop-avatar] Failed writing to screen reserve helper:', err);
    }
  }

  private handleEvent(msg: HelperEvent): void {
    if (msg.event === 'ready') {
      this.ready = true;
      if (this.pendingReserve) {
        const { command } = this.pendingReserve;
        this.pendingReserve = null;
        this.sendLine(command);
      }
      return;
    }

    if (msg.event === 'reserved') {
      if (this.activeDisplayId === null) return;
      const rawRect: Electron.Rectangle = {
        x: msg.left,
        y: msg.top,
        width: Math.max(0, msg.right - msg.left),
        height: Math.max(0, msg.bottom - msg.top),
      };
      const dipRect = process.platform === 'win32'
        ? screen.screenToDipRect(null, rawRect)
        : rawRect;
      this.activeReservedRectDip = dipRect;
      this.callbacks.onReservedRect({ ...dipRect }, this.activeDisplayId);
      return;
    }

    if (msg.event === 'released') {
      const resolvers = this.pendingReleaseResolvers.splice(0);
      for (const resolve of resolvers) resolve();
      return;
    }

    if (msg.event === 'fullscreen') {
      if (this.fullscreenActive !== msg.active) {
        this.fullscreenActive = msg.active;
        this.callbacks.onFullscreenChange(msg.active);
      }
      return;
    }

    if (msg.event === 'permission') {
      this.callbacks.onPermissionChange?.(msg.granted);
      return;
    }

    if (msg.event === 'error') {
      console.warn('[desktop-avatar] Screen reserve helper error:', msg.message, msg.win32Error ?? '', msg.cbSize ?? '');
      this.lastRequestKey = null;
    }
  }
}
