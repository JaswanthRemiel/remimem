import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { classifyProbe, probeSqlite } from '../src/store/probe.js';

const versions = 'Node.js v22.13.1, win32-x64, better-sqlite3 13.2.0';

test('a native crash on Windows is explained, with the steps to fix it', () => {
  // 0xC0000005, the access violation reported on a Windows laptop.
  const result = classifyProbe({ status: 3221225477, signal: null, stderr: '' }, versions);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.kind).toBe('crash');
  expect(result.message).toContain('SQLite crashed on this machine');
  expect(result.message).toContain('exit 0xC0000005, access violation');
  expect(result.message).toContain(versions);
  expect(result.message).toContain('npm rebuild -g better-sqlite3 --build-from-source');
  expect(result.message).toContain('npm install -g remimem');
});

test('a crash by signal on macOS or Linux is a crash too', () => {
  const result = classifyProbe({ status: null, signal: 'SIGSEGV', stderr: '' }, versions);
  expect(result.ok || result.kind).toBe('crash');
  expect(result.ok || result.message).toContain('killed by SIGSEGV');
});

test('a binary built for another Node.js, or none at all, is reported as missing', () => {
  for (const stderr of [
    'Error: Could not locate the bindings file. Tried: ...',
    'Error: The module was compiled against a different Node.js version using NODE_MODULE_VERSION 127.',
  ]) {
    const result = classifyProbe({ status: 1, signal: null, stderr }, versions);
    expect(result.ok || result.kind).toBe('missing');
    expect(result.ok || result.message).toContain(stderr.split('\n')[0]);
  }
});

test("a corrupt binary is missing too, and the error line is shown, not Node's footer", () => {
  const stderr = [
    'node:internal/modules/cjs/loader:1921',
    'Error: dlopen(/x/better_sqlite3.node, 0x0001): slice is not valid mach-o file',
    '    at Object..node (node:internal/modules/cjs/loader:1921:18)',
    'Node.js v24.20.0',
  ].join('\n');
  const result = classifyProbe({ status: 1, signal: null, stderr }, versions);
  expect(result.ok || result.kind).toBe('missing');
  expect(result.ok || result.message).toContain('slice is not valid mach-o file');
  expect(result.ok || result.message).not.toContain('Node.js v24.20.0');
});

test('any other failure keeps its last line of output', () => {
  const result = classifyProbe(
    { status: 1, signal: null, stderr: 'boom\nError: disk full' },
    versions,
  );
  expect(result.ok || result.kind).toBe('failed');
  expect(result.ok || result.message).toContain('Error: disk full');
  expect(classifyProbe({ status: 0, signal: null, stderr: '' }, versions)).toEqual({ ok: true });
});

test('the real check passes here, and its success is remembered', () => {
  const cache = mkdtempSync(join(tmpdir(), 'remimem-probe-'));
  vi.stubEnv('REMIMEM_CACHE_DIR', cache);
  try {
    expect(probeSqlite()).toEqual({ ok: true });
    const markers = readdirSync(join(cache, 'checks'));
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatch(/^sqlite-.+-abi\d+-/);
    // The second call is answered from the marker.
    expect(existsSync(join(cache, 'checks', markers[0] as string))).toBe(true);
    expect(probeSqlite()).toEqual({ ok: true });
  } finally {
    vi.unstubAllEnvs();
  }
});
