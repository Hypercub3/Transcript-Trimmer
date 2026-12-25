import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const iconPath = path.join(rootDir, 'resources', 'icon.ico');
const iconScript = path.join(rootDir, 'scripts', 'generate-icon.ps1');
const sourcePath = path.join(rootDir, 'launcher', 'Launcher.cs');
const outExe = path.join(rootDir, 'Transcript Trimmer.exe');

if (!fs.existsSync(iconPath)) {
  execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', iconScript, '-OutPath', iconPath],
    { stdio: 'inherit', cwd: rootDir }
  );
}

const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
];
const cscPath = cscCandidates.find((p) => fs.existsSync(p));
if (!cscPath) {
  throw new Error('Could not find Windows .NET Framework csc.exe to compile launcher.');
}

execFileSync(
  cscPath,
  [
    '/nologo',
    '/target:winexe',
    '/optimize+',
    `/win32icon:${iconPath}`,
    `/out:${outExe}`,
    '/r:System.Windows.Forms.dll',
    sourcePath,
  ],
  { stdio: 'inherit', cwd: rootDir }
);

const stat = fs.statSync(outExe);
console.log(`Built ${outExe} (${stat.size} bytes)`);
