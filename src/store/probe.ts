// A check of the native SQLite modules, run in a child process. better-sqlite3 and sqlite-vec are
// compiled code: a binary built for another Node.js version, or a broken one, can kill the whole
// process with an access violation before any JavaScript error handling runs, so the CLI would
// exit with no message. A child that crashes instead lets the parent explain what happened.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

export interface ProbeOutcome {
  status: number | null;
  signal: string | null;
  stderr: string;
}

export type ProbeResult =
  { ok: true } | { ok: false; kind: 'missing' | 'crash' | 'failed'; message: string };

const DOCS = 'https://github.com/JaswanthRemiel/remimem/blob/main/SETUP.md#troubleshooting';

/** Windows reports a native crash as an NTSTATUS exit code, such as 0xC0000005. */
function describeExit({ status, signal }: ProbeOutcome): string {
  if (signal) return `killed by ${signal}`;
  if (status === null) return 'no exit code';
  if (status > 255) {
    const hex = `0x${(status >>> 0).toString(16).toUpperCase()}`;
    return hex === '0xC0000005' ? `exit ${hex}, access violation` : `exit ${hex}`;
  }
  return `exit ${status}`;
}

/** Turns what the child did into a message that says what is wrong and how to fix it. */
export function classifyProbe(outcome: ProbeOutcome, versions: string): ProbeResult {
  if (outcome.status === 0) return { ok: true };
  const stderr = outcome.stderr.trim();
  // The line that names the error; Node's last line is only its version footer.
  const lines = stderr
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const last =
    lines.find((l) => /error/i.test(l)) ?? lines.filter((l) => !/^Node\.js v/.test(l)).at(-1) ?? '';
  const missing =
    /bindings file|NODE_MODULE_VERSION|was compiled against a different Node\.js version|Cannot find module|invalid ELF|not a valid Win32 application|image not found|dlopen|mach-o|slice is not valid/i.test(
      stderr,
    );
  const crashed = outcome.signal !== null || outcome.status === null || outcome.status > 255;
  const steps = [
    'Update Node.js to the latest 22.x or 24.x release, then reinstall: npm install -g remimem',
    'Or build the SQLite module on this machine: npm rebuild -g better-sqlite3 --build-from-source (needs C++ build tools; on Windows, Visual Studio Build Tools with "Desktop development with C++")',
    'If you run remimem through npx, clear its cache first: npx clear-npx-cache',
    `More help: ${DOCS}`,
  ];
  const fix = steps.map((step, i) => `  ${i + 1}. ${step}`).join('\n');
  if (missing) {
    return {
      ok: false,
      kind: 'missing',
      message: `The SQLite module is missing or was built for a different Node.js (${versions}).\n${last}\nTo fix it:\n${fix}`,
    };
  }
  if (crashed) {
    return {
      ok: false,
      kind: 'crash',
      message: `SQLite crashed on this machine (${describeExit(outcome)}; ${versions}). remimem stores its index in SQLite, so it cannot run until this is fixed.\nTo fix it:\n${fix}`,
    };
  }
  return {
    ok: false,
    kind: 'failed',
    message: `SQLite failed to start (${describeExit(outcome)}; ${versions}).\n${last}\nTo fix it:\n${fix}`,
  };
}

function versionOf(name: string): string {
  try {
    return (require(`${name}/package.json`) as { version: string }).version;
  } catch {
    return 'unknown';
  }
}

/**
 * Opens an in-memory database with the vector extension in a child process. A success is
 * remembered per platform, Node.js ABI and module version, so the check runs once per setup.
 */
export function probeSqlite(): ProbeResult {
  const sqlite = versionOf('better-sqlite3');
  const versions = `Node.js ${process.version}, ${process.platform}-${process.arch}, better-sqlite3 ${sqlite}`;
  const marker = join(
    process.env['REMIMEM_CACHE_DIR'] ?? join(homedir(), '.cache', 'remimem'),
    'checks',
    `sqlite-${process.platform}-${process.arch}-abi${process.versions.modules}-${sqlite}-${versionOf('sqlite-vec')}`,
  );
  if (existsSync(marker)) return { ok: true };

  let script: string;
  try {
    script = [
      `const Database = require(${JSON.stringify(require.resolve('better-sqlite3'))});`,
      `const vec = require(${JSON.stringify(require.resolve('sqlite-vec'))});`,
      `const db = new Database(':memory:');`,
      `vec.load(db);`,
      `db.prepare('select vec_version() as v').get();`,
      `db.close();`,
    ].join('\n');
  } catch (cause) {
    const outcome = { status: 1, signal: null, stderr: `Cannot find module: ${String(cause)}` };
    return classifyProbe(outcome, versions);
  }
  const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 30_000 });
  const result = classifyProbe(
    {
      status: child.status,
      signal: child.signal,
      stderr: child.stderr ?? String(child.error ?? ''),
    },
    versions,
  );
  if (result.ok) {
    try {
      mkdirSync(dirname(marker), { recursive: true });
      writeFileSync(marker, `${new Date().toISOString()}\n`);
    } catch {
      // Not being able to cache the result only means the check runs again next time.
    }
  }
  return result;
}
