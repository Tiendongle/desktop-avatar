import * as esbuild from 'esbuild';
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
    entryPoints: [path.join(rootDir, 'src', 'renderer.ts')],
    outfile: path.join(distDir, 'renderer.js'),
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

console.log('Built desktop-avatar into dist/');
