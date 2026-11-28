import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { runTool, TOOLS, type ToolContext } from '../src/mcp/tools.js';
import { findDecisions, importDecisions } from '../src/memory/import.js';
import { indexRepo } from '../src/indexer/index.js';
import { indexed, TEST_CONFIG } from './helpers.js';

test('a decision log gives one memory per section, from its Decision item', () => {
  const log = [
    '# Decisions',
    '',
    '## 001: Store money in cents',
    '',
    '- **Context:** Floats lost cents in reports.',
    '- **Decision:** Amounts are integers in cents everywhere.',
    '  - Display code formats them.',
    '- **Consequences:** Every API takes cents.',
    '',
    '## 002. Postgres, not MySQL',
    '',
    'We use Postgres 16 for all services. It has the JSON support we need.',
  ].join('\n');
  expect(findDecisions(log, 'DECISIONS.md')).toEqual([
    {
      path: 'DECISIONS.md',
      title: 'Store money in cents',
      text: 'Store money in cents: Amounts are integers in cents everywhere. Display code formats them.',
    },
    {
      path: 'DECISIONS.md',
      title: 'Postgres, not MySQL',
      text: 'Postgres, not MySQL: We use Postgres 16 for all services. It has the JSON support we need.',
    },
  ]);
});

test('single ADRs use their Decision or Decision Outcome section, and long text is cut', () => {
  const nygard =
    '# 7. Use event sourcing\n\nDate: 2024-03-01\n\n## Status\n\nAccepted\n\n## Context\n\nAudits.\n\n## Decision\n\nOrders are stored as events.\n';
  expect(findDecisions(nygard, 'docs/adr/0007.md')[0]?.text).toBe(
    'Use event sourcing: Orders are stored as events.',
  );
  const madr = `# Pick a queue\n\n## Decision Outcome\n\n${'Chosen: SQS. '.repeat(80)}\n`;
  const [found] = findDecisions(madr, 'docs/adr/0002.md');
  expect(found?.text.length).toBeLessThanOrEqual(500);
  expect(found?.text.endsWith('.')).toBe(true);
  expect(findDecisions('just some notes', 'notes.md')).toEqual([
    { path: 'notes.md', title: 'notes.md', text: 'notes.md: just some notes' },
  ]);
});

test('importing saves linked, tagged memories once, and a dry run saves nothing', async () => {
  const { root, store } = await indexed('ts-app');
  mkdirSync(join(root, 'docs/adr'), { recursive: true });
  writeFileSync(
    join(root, 'docs/adr/0001-hashing.md'),
    '# Hash passwords with the fixture salt\n\n## Decision\n\nPasswords go through hash() with the fixed salt.\n',
  );
  writeFileSync(
    join(root, 'docs/adr/0002-tokens.md'),
    '# Tokens are opaque\n\n## Decision\n\nClients never parse tokens.\n',
  );
  await indexRepo(root, store, TEST_CONFIG);

  const dry = importDecisions(root, store, ['docs/adr'], { dryRun: true });
  expect(dry.added.map((d) => d.title)).toEqual([
    'Hash passwords with the fixture salt',
    'Tokens are opaque',
  ]);
  expect(store.listMemories()).toEqual([]);

  importDecisions(root, store, ['docs/adr']);
  const memories = store.listMemories();
  expect(memories).toHaveLength(2);
  expect(memories[0]).toMatchObject({ kind: 'decision', tags: ['imported'] });
  expect(memories[0]?.links.map((l) => l.path)).toEqual(['docs/adr/0001-hashing.md']);
  expect(readFileSync(join(root, '.remimem/memory.json'), 'utf8')).toContain('Tokens are opaque');

  const again = importDecisions(root, store, ['docs/adr']);
  expect(again.added).toEqual([]);
  expect(again.skipped).toHaveLength(2);
  expect(() => importDecisions(root, store, ['src/hash.ts'])).not.toThrow();
  store.close();
});

test('remember with an id confirms a stale memory, or updates it keeping what is not given', async () => {
  const { root, store } = await indexed('ts-app');
  const ctx: ToolContext = { root, config: TEST_CONFIG, store, provider: null };
  const remember = TOOLS.find((t) => t.name === 'remember');
  const recall = TOOLS.find((t) => t.name === 'recall');
  if (!remember || !recall) throw new Error('tools missing');
  const run = (tool: typeof remember, args: Record<string, unknown>) =>
    runTool(ctx, tool, args, { refresh: false });

  await run(remember, { text: 'hash() uses a fixed salt.', kind: 'gotcha', symbols: ['hash'] });
  const id = store.listMemories()[0]?.id as string;
  const source = readFileSync(join(root, 'src/hash.ts'), 'utf8');
  writeFileSync(join(root, 'src/hash.ts'), source.replace('31', '37'));
  await indexRepo(root, store, TEST_CONFIG);
  expect(await run(recall, { query: '' })).toContain('remember({ id }) confirms it');

  expect(await run(remember, { id })).toMatch(/^Confirmed memory m_\w+: still true, now linked/);
  expect(store.listMemories()[0]?.stale).toBe(false);

  expect(await run(remember, { id, text: 'hash() salts with 37 rounds.' })).toMatch(
    /^Updated memory .* \(gotcha\), linked to src\/hash\.ts hash\./,
  );
  expect(store.listMemories()).toHaveLength(1);
  await expect(run(remember, { text: 'no kind' })).rejects.toThrow(/needs text and a kind/);
  await expect(run(remember, { id: 'm_missing' })).rejects.toThrow(/No memory with id/);
  store.close();
});
