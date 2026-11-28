// Turns decision records a project already has into memories: architecture decision records
// (one decision per file, with a "Decision" or "Decision Outcome" section) and decision logs
// (one decision per "##" section, as in a DECISIONS.md).
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { resolveInRoot } from '../scanner/index.js';
import type { Store } from '../store/index.js';
import { MemoryError, remember, type MemoryKind } from './index.js';

/** The longest memory an import makes; longer decisions are cut at a sentence. */
const MAX_TEXT = 500;

export interface FoundDecision {
  /** Path from the project root of the document it came from. */
  path: string;
  title: string;
  text: string;
}

interface Section {
  level: number;
  title: string;
  body: string;
}

function sections(markdown: string): Section[] {
  const out: Section[] = [];
  let current: Section | undefined;
  let fence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      current = { level: (heading[1] as string).length, title: heading[2] as string, body: '' };
      out.push(current);
    } else if (current) current.body += `${line}\n`;
  }
  return out;
}

/** Plain text from Markdown: no list markers, emphasis, links, or code fences. */
function plain(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_)(\S.*?\S|\S)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cuts text at the last full sentence that fits. */
function clip(text: string): string {
  if (text.length <= MAX_TEXT) return text;
  const cut = text.slice(0, MAX_TEXT);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  return end > MAX_TEXT / 3 ? cut.slice(0, end + 1) : `${cut.trimEnd()}...`;
}

/** What a section decided: its "Decision:" item or subsection if it has one, else its opening. */
function decisionOf(body: string): string {
  // A labelled item, as in "- **Decision:** ...", with the items nested under it.
  const labelled = /^[ \t]*[-*]?\s*\*\*Decision:?\*\*:?\s*(.*(?:\n(?:[ \t]+.*|\s*))*)/im.exec(body);
  if (labelled?.[1]?.trim()) {
    const lines = (labelled[1] as string).split('\n');
    const kept = [lines[0] as string];
    for (const line of lines.slice(1)) {
      if (/^\S/.test(line) || /^[ \t]*[-*]\s*\*\*\w[^*]*:\*\*/.test(line)) break;
      kept.push(line);
    }
    return plain(kept.join('\n'));
  }
  const paragraph = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(status|date|deciders?)\s*:/i.test(p));
  return plain(paragraph ?? '');
}

const DECISION = /^decision( outcome)?$/i;

/** The decisions in one Markdown document. */
export function findDecisions(markdown: string, path: string): FoundDecision[] {
  const all = sections(markdown);
  const decision = all.find((s) => DECISION.test(plain(s.title)));
  // One ADR per file: the title is the top heading, the text is its Decision section.
  if (decision || all.filter((s) => s.level === 2).length < 2) {
    const top = all.find((s) => s.level === 1) ?? all[0];
    const text = decision ? decisionOf(decision.body) : decisionOf(top?.body ?? markdown);
    const title = plain(top?.title ?? path).replace(/^(ADR[- ]?)?\d+[.:)]?\s*/i, '');
    return text ? [{ path, title, text: clip(`${title}: ${text}`) }] : [];
  }
  // A decision log: every "##" section is one decision.
  return all
    .filter((s) => s.level === 2)
    .flatMap((s) => {
      const title = plain(s.title).replace(/^\d+[.:)]?\s*/, '');
      const text = decisionOf(s.body);
      return text ? [{ path, title, text: clip(`${title}: ${text}`) }] : [];
    });
}

/** The Markdown files a path names: the file itself, or every .md file under a folder. */
function markdownFiles(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(md|markdown)$/i.test(name))
    .sort()
    .map((name) => join(path, name));
}

export interface ImportResult {
  added: FoundDecision[];
  /** Already in memory with the same text, so not added again. */
  skipped: FoundDecision[];
}

/**
 * Imports the decisions found in files or folders under `root`. Each memory is linked to the
 * document it came from (when that document is indexed) and tagged `imported`. Running it again
 * adds only what is new. With `dryRun`, nothing is saved.
 */
export function importDecisions(
  root: string,
  store: Store,
  paths: string[],
  options: { kind?: MemoryKind; dryRun?: boolean } = {},
): ImportResult {
  const found: FoundDecision[] = [];
  // resolveInRoot returns real paths, so compare against the real root (macOS /var is a link).
  const realRoot = realpathSync(root);
  for (const raw of paths) {
    const target = resolveInRoot(root, raw);
    for (const file of markdownFiles(target)) {
      const path = relative(realRoot, file).replaceAll('\\', '/');
      found.push(...findDecisions(readFileSync(file, 'utf8'), path));
    }
  }
  if (found.length === 0) {
    throw new MemoryError(
      'No decisions found. Point it at ADR files (with a "Decision" section) or a log with one "##" section per decision.',
    );
  }
  const known = new Set(store.listMemories().map((m) => m.text));
  const result: ImportResult = { added: [], skipped: [] };
  const indexed = store.fileHashes();
  for (const decision of found) {
    if (known.has(decision.text)) {
      result.skipped.push(decision);
      continue;
    }
    known.add(decision.text);
    result.added.push(decision);
    if (options.dryRun) continue;
    remember(root, store, {
      text: decision.text,
      kind: options.kind ?? 'decision',
      paths: indexed.has(decision.path) ? [decision.path] : [],
      tags: ['imported'],
    });
  }
  return result;
}
