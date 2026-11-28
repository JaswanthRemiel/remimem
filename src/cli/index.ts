#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { CONFIG_DIR } from '../config/index.js';
import { onModelDownload } from '../embedder/index.js';
import { RemimemError } from '../errors.js';
import { probeSqlite } from '../store/probe.js';
import { downloadDisplay, paint, welcome } from './ui.js';

const pkg = createRequire(import.meta.url)('../../package.json') as { version: string };

/**
 * Prints any failure so a person can act on it: the message, every underlying cause, and what to
 * do next. Errors remimem did not expect also say how to get the full trace.
 */
function report(error: unknown): void {
  const err = process.stderr;
  const expected = error instanceof RemimemError;
  const message = error instanceof Error ? error.message : String(error);
  err.write(
    `${paint('red', 'error:', err)} ${expected ? message : `remimem stopped unexpectedly: ${message}`}\n`,
  );
  let cause = error instanceof Error ? error.cause : undefined;
  for (let depth = 0; cause !== undefined && depth < 5; depth++) {
    err.write(
      `  ${paint('dim', 'because:', err)} ${cause instanceof Error ? cause.message : String(cause)}\n`,
    );
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  const debug = process.env['REMIMEM_LOG_LEVEL'] === 'debug';
  if (!expected) {
    err.write(
      `Run \`remimem doctor\` to check the setup${debug ? '.' : ', or set REMIMEM_LOG_LEVEL=debug for the full trace.'}\n`,
    );
  }
  if (debug && error instanceof Error && error.stack) err.write(`${error.stack}\n`);
  process.exitCode = 1;
}

// Exit quietly when the reader goes away, as in `remimem search x | head`.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error;
  process.exit(0);
});
// Failures outside a command's own flow (a watcher callback, a stray promise) are shown too.
process.on('uncaughtException', (error) => {
  report(error);
  process.exit(1);
});
process.on('unhandledRejection', (error) => {
  report(error);
  process.exit(1);
});

const args = process.argv.slice(2);
const command = args[0];

// A bare `remimem` greets the user instead of printing an error and the full help.
if (command === undefined) {
  console.log(welcome(pkg.version, existsSync(join(process.cwd(), CONFIG_DIR, 'index.db'))));
  process.exit(0);
}

// Every command but help and the version reads the index, so check SQLite first: a broken native
// module would otherwise crash the process with no message at all.
const helpOnly = args.some((a) => ['-h', '--help', '-v', '--version'].includes(a));
if (!helpOnly) {
  const sqlite = probeSqlite();
  if (!sqlite.ok) {
    process.stderr.write(`${paint('red', 'error:', process.stderr)} ${sqlite.message}\n`);
    process.exit(1);
  }
}

// The MCP server talks over stdio, so it never draws anything.
if (command !== 'serve') {
  let display: ReturnType<typeof downloadDisplay> | undefined;
  onModelDownload((model, loaded, total) => {
    display ??= downloadDisplay(model);
    display.update(loaded, total);
  });
}

try {
  // Loaded after the check above: these modules open SQLite.
  const { buildProgram } = await import('./program.js');
  await buildProgram().parseAsync();
} catch (error) {
  report(error);
}
