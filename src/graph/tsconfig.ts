// Path aliases from tsconfig.json and jsconfig.json (`compilerOptions.baseUrl` and `paths`), so
// an import such as `@/lib/db` resolves to the file it names instead of a guess by file name.
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

export interface TsPaths {
  /** Folder of the config file, from the project root ('' for the root). */
  dir: string;
  /** Where non-relative imports and `paths` targets start, from the project root. */
  base: string;
  /** Alias patterns, each with at most one `*`, and the targets they map to. */
  paths: [pattern: string, targets: string[]][];
  /** True when `baseUrl` is set, which also makes plain `lib/x` imports resolve from it. */
  hasBaseUrl: boolean;
}

/** JSON with comments and trailing commas, as TypeScript accepts it. */
export function parseJsonc(text: string): unknown {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i === -1) break;
      i++;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1')) as unknown;
}

/**
 * Reads the alias settings of the given config files (paths from the project root). Files that
 * are missing, unreadable, or have no aliases are skipped.
 * shortcut: `extends` is not followed, so aliases defined only in a base config are missed; follow
 * it when someone reports a monorepo that keeps them there.
 */
export function readTsPaths(root: string, configPaths: string[]): TsPaths[] {
  const out: TsPaths[] = [];
  for (const path of configPaths) {
    let options: { baseUrl?: unknown; paths?: unknown } | undefined;
    try {
      const config = parseJsonc(readFileSync(join(root, path), 'utf8')) as {
        compilerOptions?: { baseUrl?: unknown; paths?: unknown };
      };
      options = config.compilerOptions;
    } catch {
      continue;
    }
    if (!options) continue;
    const dir = posix.dirname(path) === '.' ? '' : posix.dirname(path);
    const hasBaseUrl = typeof options.baseUrl === 'string';
    const base = posix.normalize(posix.join(dir, hasBaseUrl ? (options.baseUrl as string) : '.'));
    const paths = Object.entries(
      typeof options.paths === 'object' && options.paths !== null ? options.paths : {},
    ).flatMap(([pattern, targets]): [string, string[]][] =>
      Array.isArray(targets)
        ? [[pattern, targets.filter((t): t is string => typeof t === 'string')]]
        : [],
    );
    if (paths.length > 0 || hasBaseUrl) {
      out.push({ dir, base: base === '.' ? '' : base, paths, hasBaseUrl });
    }
  }
  return out;
}

/**
 * The candidate paths (from the project root, without extension) an import source maps to under
 * one config, in the order TypeScript tries them: the most specific matching alias first, then
 * `baseUrl`.
 */
export function aliasCandidates(config: TsPaths, source: string): string[] {
  let best: { prefixLength: number; targets: string[]; star: string } | undefined;
  for (const [pattern, targets] of config.paths) {
    const star = pattern.indexOf('*');
    if (star === -1) {
      if (pattern === source) best = { prefixLength: Infinity, targets, star: '' };
      continue;
    }
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (
      source.startsWith(prefix) &&
      source.endsWith(suffix) &&
      source.length >= prefix.length + suffix.length &&
      (!best || prefix.length > best.prefixLength)
    ) {
      best = {
        prefixLength: prefix.length,
        targets,
        star: source.slice(prefix.length, source.length - suffix.length),
      };
    }
  }
  const out = (best?.targets ?? []).map((target) =>
    posix.normalize(posix.join(config.base, target.replace('*', best?.star ?? ''))),
  );
  if (config.hasBaseUrl) out.push(posix.normalize(posix.join(config.base, source)));
  return out.map((p) => (p === '.' ? '' : p.replace(/^\.\//, '')));
}
