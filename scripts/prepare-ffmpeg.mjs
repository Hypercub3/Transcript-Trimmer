import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const binDir = path.join(rootDir, 'resources', 'bin');
const ffmpegDest = path.join(binDir, 'ffmpeg.exe');
const ffprobeDest = path.join(binDir, 'ffprobe.exe');

const MIN_REAL_BINARY_BYTES = 10 * 1024 * 1024; // Reject small shim wrappers (<10 MB)

function isValidBinary(exePath) {
  if (!fs.existsSync(exePath)) return false;
  const stat = fs.statSync(exePath);
  if (stat.size < MIN_REAL_BINARY_BYTES) return false;
  try {
    const out = execFileSync(exePath, ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return out.toLowerCase().includes('version');
  } catch {
    return false;
  }
}

function findRecursive(dir, targetName) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findRecursive(full, targetName);
      if (found) return found;
    } else if (entry.name.toLowerCase() === targetName.toLowerCase()) {
      return full;
    }
  }
  return null;
}

async function downloadFile(url, destPath) {
  console.log(`Downloading ${url}...`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
  console.log(`Downloaded ${(buf.length / (1024 * 1024)).toFixed(1)} MB to ${path.basename(destPath)}`);
}

function find7zBinary() {
  const candidates = [
    path.join(rootDir, 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe'),
    'C:\\Program Files\\7-Zip\\7z.exe',
    'C:\\Program Files (x86)\\7-Zip\\7z.exe',
    'C:\\ProgramData\\chocolatey\\tools\\7z.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

async function prepareFromGyanEssentials() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttrim-ffmpeg-dl-'));
  try {
    const extractDir = path.join(workDir, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });
    const sevenZip = find7zBinary();

    if (sevenZip) {
      const archive7z = path.join(workDir, 'ffmpeg-essentials.7z');
      await downloadFile('https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.7z', archive7z);
      console.log(`Extracting ffmpeg.exe and ffprobe.exe via ${path.basename(sevenZip)}...`);
      execFileSync(
        sevenZip,
        ['e', '-y', `-o${extractDir}`, archive7z, '*\\bin\\ffmpeg.exe', '*\\bin\\ffprobe.exe'],
        { stdio: 'inherit' }
      );
    } else {
      const archiveZip = path.join(workDir, 'ffmpeg-essentials.zip');
      await downloadFile('https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip', archiveZip);
      execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `Expand-Archive -Path '${archiveZip}' -DestinationPath '${extractDir}' -Force`,
        ],
        { stdio: 'inherit' }
      );
    }

    const foundFfmpeg = findRecursive(extractDir, 'ffmpeg.exe');
    const foundFfprobe = findRecursive(extractDir, 'ffprobe.exe');
    if (!foundFfmpeg || !foundFfprobe) {
      throw new Error('Extracted archive did not contain both ffmpeg.exe and ffprobe.exe');
    }

    fs.mkdirSync(binDir, { recursive: true });
    fs.copyFileSync(foundFfmpeg, ffmpegDest);
    fs.copyFileSync(foundFfprobe, ffprobeDest);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

function tryCopyLocalStaticFfmpeg() {
  const localDirs = [
    'C:\\ProgramData\\chocolatey\\lib\\ffmpeg-full\\tools\\ffmpeg\\bin',
    'C:\\ProgramData\\chocolatey\\lib\\ffmpeg\\tools\\ffmpeg\\bin',
    'C:\\ffmpeg\\bin',
  ];
  for (const dir of localDirs) {
    const f1 = path.join(dir, 'ffmpeg.exe');
    const f2 = path.join(dir, 'ffprobe.exe');
    if (isValidBinary(f1) && isValidBinary(f2)) {
      console.log(`Copying local static FFmpeg binaries from ${dir}...`);
      fs.mkdirSync(binDir, { recursive: true });
      fs.copyFileSync(f1, ffmpegDest);
      fs.copyFileSync(f2, ffprobeDest);
      return true;
    }
  }
  return false;
}

const force = process.argv.includes('--force');

if (!force && isValidBinary(ffmpegDest) && isValidBinary(ffprobeDest)) {
  const f1 = (fs.statSync(ffmpegDest).size / (1024 * 1024)).toFixed(1);
  const f2 = (fs.statSync(ffprobeDest).size / (1024 * 1024)).toFixed(1);
  console.log(`Bundled FFmpeg already ready in resources/bin/ (ffmpeg.exe: ${f1} MB, ffprobe.exe: ${f2} MB)`);
  process.exit(0);
}

try {
  await prepareFromGyanEssentials();
} catch (err) {
  console.warn(`Online FFmpeg essentials download failed: ${err.message}`);
  if (!tryCopyLocalStaticFfmpeg()) {
    console.error('Failed to obtain static ffmpeg.exe and ffprobe.exe binaries.');
    process.exit(1);
  }
}

if (!isValidBinary(ffmpegDest) || !isValidBinary(ffprobeDest)) {
  console.error('Prepared FFmpeg binaries failed validation.');
  process.exit(1);
}

const versionLine = execFileSync(ffmpegDest, ['-version'], { encoding: 'utf8' }).split(/\r?\n/)[0];
const f1Mb = (fs.statSync(ffmpegDest).size / (1024 * 1024)).toFixed(1);
const f2Mb = (fs.statSync(ffprobeDest).size / (1024 * 1024)).toFixed(1);
console.log(`Prepared bundled FFmpeg binaries in resources/bin/:`);
console.log(`  ${versionLine}`);
console.log(`  ffmpeg.exe:  ${f1Mb} MB`);
console.log(`  ffprobe.exe: ${f2Mb} MB`);
