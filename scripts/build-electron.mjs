import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-electron');

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  external: ['electron', 'onnxruntime-node'],
};

await Promise.all([
  esbuild.build({
    ...common,
    entryPoints: [path.join(rootDir, 'src/main/main.ts')],
    outfile: path.join(outDir, 'main.js'),
    format: 'cjs',
  }),
  esbuild.build({
    ...common,
    entryPoints: [path.join(rootDir, 'src/main/preload.ts')],
    outfile: path.join(outDir, 'preload.js'),
    format: 'cjs',
  }),
  esbuild.build({
    ...common,
    entryPoints: [path.join(rootDir, 'src/main/vadWorker.ts')],
    outfile: path.join(outDir, 'vadWorker.js'),
    format: 'cjs',
  }),
]);

console.log('Built Electron main, preload, and vadWorker bundles.');
