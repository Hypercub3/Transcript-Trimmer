import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;
const releaseDir = path.join(rootDir, 'release');
const portableOnly = process.argv.includes('--portable-only');

function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
  });
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.allocUnsafe(4 * 1024 * 1024);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// 1. Ensure icon exists
const iconPath = path.join(rootDir, 'resources', 'icon.ico');
if (!fs.existsSync(iconPath)) {
  run('powershell', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.join(rootDir, 'scripts', 'generate-icon.ps1'),
    '-OutPath',
    iconPath,
  ]);
}

// 2. Ensure static FFmpeg & FFprobe are staged in resources/bin/
run(process.execPath, [path.join(rootDir, 'scripts', 'prepare-ffmpeg.mjs')]);

// 3. Build production Electron + Vite bundles
run(process.execPath, [path.join(rootDir, 'scripts', 'build-electron.mjs')]);
run(process.execPath, [path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']);

// 4. Clean previous release output so only fresh artifacts exist
if (fs.existsSync(releaseDir)) {
  fs.rmSync(releaseDir, { recursive: true, force: true });
}

// 5. Run electron-builder for Windows x64 targets (invoke cli.js directly to avoid cmd.exe space-in-path quoting issues)
const ebCli = path.join(rootDir, 'node_modules', 'electron-builder', 'cli.js');
const ebArgs = portableOnly
  ? [ebCli, '--win', 'portable', 'dir', '--x64']
  : [ebCli, '--win', 'nsis', 'portable', '--x64'];
run(process.execPath, ebArgs);

// 6. Assemble zero-extraction Portable Folder + ZIP from win-unpacked
const unpackedDir = path.join(releaseDir, 'win-unpacked');
if (!fs.existsSync(unpackedDir)) {
  throw new Error(`Expected electron-builder output at ${unpackedDir}`);
}

const portableFolderName = `Transcript-Trimmer-${version}-win-x64-portable`;
const portableFolderDir = path.join(releaseDir, portableFolderName);
fs.cpSync(unpackedDir, portableFolderDir, { recursive: true });

// Marker file triggers self-contained ./data/ storage in src/main/portable.ts
fs.writeFileSync(
  path.join(portableFolderDir, 'portable.flag'),
  'This marker file enables Portable Mode: all settings, session state, logs, and audio cache are stored in ./data/ next to the executable.\n',
  'utf8'
);
fs.mkdirSync(path.join(portableFolderDir, 'data'), { recursive: true });

const portableReadme = `Transcript Trimmer v${version} — Fully Portable Edition (Windows x64)
====================================================================

This folder is a completely self-contained, zero-installation version of Transcript Trimmer.

What is included:
- Transcript Trimmer.exe (Electron + React UI)
- Bundled Silero VAD v5 ONNX neural voice detection model (resources/models/silero_vad.onnx)
- Bundled static FFmpeg & FFprobe binaries (resources/bin/) — no system FFmpeg needed
- Self-contained portable storage (portable.flag -> stores settings, logs, and temp audio cache in ./data/)

How to use:
1. Keep the contents of this folder together (copy to any folder or USB drive).
2. Double-click "Transcript Trimmer.exe" to launch — or drag and drop any audio/video
   or .ttrim project file directly onto "Transcript Trimmer.exe".
3. Your preferences, presets, and audio cache are stored inside the ./data/ subfolder
   instead of Windows %APPDATA% or %TEMP%.
4. OpenRouter transcription is optional: add your API key in Settings (encrypted via
   Windows DPAPI for the current Windows user) or set the OPENROUTER_API_KEY
   environment variable. Local Silero VAD trimming works 100% offline.

Note on moving between PCs:
- Settings, custom presets, and filler words move cleanly inside ./data/settings.json.
- Because the OpenRouter API key is encrypted with Windows DPAPI (bound to the local
  Windows user account for security on removable drives), re-enter your API key in
  Settings (or use OPENROUTER_API_KEY) when launching on a different Windows PC.
`;
fs.writeFileSync(path.join(portableFolderDir, 'PORTABLE_README.txt'), portableReadme, 'utf8');

// Create Portable ZIP archive
const portableZipName = `${portableFolderName}.zip`;
const portableZipPath = path.join(releaseDir, portableZipName);
console.log(`\nCreating portable ZIP archive: ${portableZipName}...`);
execFileSync('tar', ['-a', '-c', '-f', portableZipPath, '-C', releaseDir, portableFolderName], {
  stdio: 'inherit',
});

// 7. Write SHA256SUMS.txt for all distributable release files
const releaseFiles = fs
  .readdirSync(releaseDir)
  .filter((name) => /\.(exe|zip)$/i.test(name))
  .sort();

const checksumLines = [];
for (const fileName of releaseFiles) {
  const fullPath = path.join(releaseDir, fileName);
  const hash = sha256File(fullPath);
  checksumLines.push(`${hash}  ${fileName}`);
}
const sumsPath = path.join(releaseDir, 'SHA256SUMS.txt');
fs.writeFileSync(sumsPath, checksumLines.join('\n') + '\n', 'utf8');

console.log('\n============================================================');
console.log(`Release artifacts generated in: ${releaseDir}`);
console.log('============================================================');
for (const fileName of releaseFiles) {
  const stat = fs.statSync(path.join(releaseDir, fileName));
  console.log(`  ${fileName.padEnd(48)} ${formatMb(stat.size).padStart(10)}`);
}
console.log(`  ${(portableFolderName + '/').padEnd(48)} [Ready-to-run portable folder]`);
console.log(`  ${'SHA256SUMS.txt'.padEnd(48)} [SHA-256 checksums]`);
