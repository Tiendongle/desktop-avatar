import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const distDir = path.join(rootDir, 'dist');

fs.mkdirSync(distDir, { recursive: true });

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
    outfile: path.join(distDir, 'main.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: true,
  }),
  esbuild.build({
    entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
    outfile: path.join(distDir, 'preload.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: true,
  }),
  esbuild.build({
    entryPoints: [path.join(rootDir, 'electron', 'settingsPreload.ts')],
    outfile: path.join(distDir, 'settingsPreload.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: true,
  }),
  esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'renderer.ts')],
    outfile: path.join(distDir, 'renderer.js'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome128',
    sourcemap: true,
  }),
  esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'settingsPanel.ts')],
    outfile: path.join(distDir, 'settingsPanel.js'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome128',
    sourcemap: true,
  }),
]);

fs.copyFileSync(
  path.join(rootDir, 'src', 'index.html'),
  path.join(distDir, 'index.html')
);
fs.copyFileSync(
  path.join(rootDir, 'src', 'settingsPanel.html'),
  path.join(distDir, 'settingsPanel.html')
);

function needsBuild(srcPath, outPath) {
  if (!fs.existsSync(outPath)) return true;
  return fs.statSync(srcPath).mtimeMs > fs.statSync(outPath).mtimeMs;
}

if (process.platform === 'win32') {
  const cscCandidates = [
    path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ];
  const cscPath = cscCandidates.find(candidate => fs.existsSync(candidate));
  if (!cscPath) {
    throw new Error('Could not find .NET Framework csc.exe to build win-appbar-helper.exe');
  }
  const srcPath = path.join(rootDir, 'electron', 'win32', 'appbar-helper.cs');
  const outExe = path.join(distDir, 'win-appbar-helper.exe');
  if (needsBuild(srcPath, outExe)) {
    execFileSync(
      cscPath,
      ['/nologo', '/optimize+', '/target:winexe', `/out:${outExe}`, '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', srcPath],
      { stdio: 'inherit' }
    );
  }
} else if (process.platform === 'darwin') {
  const srcPath = path.join(rootDir, 'electron', 'macos', 'window-guard.swift');
  const outBin = path.join(distDir, 'mac-window-guard');
  if (needsBuild(srcPath, outBin)) {
    try {
      execFileSync('swiftc', ['-O', srcPath, '-o', outBin], { stdio: 'inherit' });
    } catch (err) {
      console.warn('[desktop-avatar] Could not compile mac-window-guard (swiftc unavailable):', err);
    }
  }
}

console.log('Built desktop-avatar into dist/');
