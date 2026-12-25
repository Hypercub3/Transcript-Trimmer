import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectPortableMode } from '../src/main/portable';

describe('detectPortableMode', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttrim-portable-test-'));
    tempDirs.push(dir);
    return dir;
  }

  it('detects PORTABLE_EXECUTABLE_DIR from single-file portable exe', () => {
    const dir = makeTempDir();
    const state = detectPortableMode({
      env: { PORTABLE_EXECUTABLE_DIR: dir },
      argv: [],
      execPath: path.join(dir, 'app', 'Transcript Trimmer.exe'),
    });

    expect(state.isPortable).toBe(true);
    expect(state.source).toBe('portable-exe');
    expect(state.dataDir).toBe(path.join(dir, 'Transcript Trimmer Data'));
  });

  it('detects portable.flag next to executable for portable folder releases', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'portable.flag'), 'portable\n', 'utf8');

    const state = detectPortableMode({
      env: {},
      argv: [],
      execPath: path.join(dir, 'Transcript Trimmer.exe'),
    });

    expect(state.isPortable).toBe(true);
    expect(state.source).toBe('flag-file');
    expect(state.dataDir).toBe(path.join(dir, 'data'));
  });

  it('detects --portable CLI flag', () => {
    const dir = makeTempDir();
    const state = detectPortableMode({
      env: {},
      argv: ['Transcript Trimmer.exe', '--portable'],
      execPath: path.join(dir, 'Transcript Trimmer.exe'),
    });

    expect(state.isPortable).toBe(true);
    expect(state.source).toBe('cli-flag');
    expect(state.dataDir).toBe(path.join(dir, 'data'));
  });

  it('defaults to standard mode when no portable indicators exist', () => {
    const dir = makeTempDir();
    const state = detectPortableMode({
      env: {},
      argv: ['Transcript Trimmer.exe'],
      execPath: path.join(dir, 'Transcript Trimmer.exe'),
    });

    expect(state.isPortable).toBe(false);
    expect(state.source).toBe('standard');
    expect(state.dataDir).toBeNull();
  });
});
