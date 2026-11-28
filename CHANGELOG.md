# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). While the version is below 1.0.0, a minor version may contain breaking changes.

## 0.3.1 - 2026-11-29

### Fixed

- `remimem serve` started by hand in a terminal now says it is the MCP server waiting for a client, instead of printing nothing and looking hung.
- `remimem init` reminds you to restart the client after adding the server, since clients start MCP servers only when a session begins.

## 0.3.0 - 2026-11-29

### Added

- **Live agent activity** in the dashboard: every tool call your agent makes, as it happens, with the query, tokens returned, the share saved against reading whole files, and the time it took.
- **TypeScript path aliases.** Imports such as `@/lib/db` resolve through the `paths` and `baseUrl` of the nearest `tsconfig.json` or `jsconfig.json`, so the call graph links them to the right file even when several files share a name. A config's `extends` is not followed yet.
- **Confirm a stale memory.** `remimem memory confirm <id>`, the Still true button in the dashboard, and `remember({ id })` for agents mark a memory as still true and link it to the current code. Before, it had to be deleted and added again. `remember` with an `id` and other fields now updates a memory, keeping what is not given.
- **Import decisions from docs.** `remimem memory import <paths>` turns ADRs (a `Decision` or `Decision Outcome` section per file) or a decision log (one `##` section per decision) into memories, tagged `imported` and linked to their document. `--dry-run` previews; running it again adds only what is new.
- The dashboard uses the website's look: electric blue on deep navy, Geist Pixel headings, Inter and JetBrains Mono, bundled so it works offline.

### Fixed

- A crashing native SQLite module (seen as exit code `0xC0000005` on Windows with `better-sqlite3` 13.2.0 and Node.js 22.13.1) no longer ends the CLI silently. remimem now opens a test database in a separate process before its first command, and explains a crash or a missing binary with the steps to fix it. A success is cached per Node.js version, so the check runs once.
- Errors show their underlying causes on `because:` lines, so a failed model download says why (for example `connect ECONNREFUSED`). Unexpected errors print a short message with a pointer to `remimem doctor` instead of a stack trace; `REMIMEM_LOG_LEVEL=debug` adds the trace.
- When output is not a terminal, a model download prints one line when it starts and one when it ends.
- A model already in the cache is no longer shown as downloading. The model library reports progress for cached files too, which could flash the download drawing on every run.

## 0.2.0 - 2026-11-19

### Added

- A local dashboard: the code graph one folder at a time (click a file for its symbols with their callers and callees, and click a symbol for its code), a search playground that shows each result's score and reasons and the exact packed answer, a memory manager (add, edit, forget, stale flags), savings per day and per tool, the `doctor` checks, re-indexing, and a validated editor for `.remimem/config.json`. `remimem serve` runs it alongside the MCP tools, and `remimem dashboard` opens it or starts one when no agent is running. It listens on 127.0.0.1 only; every data request needs the random token in the printed address, must be addressed to the dashboard's own host, and changes must be JSON from the dashboard page.
- `dashboard.enabled` (default `true`) and `dashboard.port` (default `0`, any free port) in the configuration.
- `index_status` ends with the dashboard's address when one is running.
- A welcome screen for a bare `remimem`, help grouped by task with examples, a logo for people at a terminal, and an amphora that fills while the embedding model downloads. Piped output stays plain and `NO_COLOR` is honored.

### Changed

- `remimem` with no command prints the welcome screen and exits with code 0 instead of 1.
- `remimem serve` opens a local port for the dashboard unless `dashboard.enabled` is `false`.

## 0.1.0 - 2026-11-15

First version.

### Added

- Indexing: a scanner that respects `.gitignore` and skips vendored, generated, binary, oversized, and secret-looking files; tree-sitter parsing for TypeScript, TSX, JavaScript, Python, and Go; one chunk per function, method, type, and class header; line windows for every other text file.
- Storage in one SQLite file per project, with an identifier-aware keyword index, vectors in `sqlite-vec`, and numbered migrations.
- Embeddings from a local model by default (`Xenova/all-MiniLM-L6-v2`), with optional OpenAI and Voyage providers and a cache so unchanged text is not embedded twice.
- Hybrid retrieval: keyword and vector rankings fused by reciprocal rank, exact symbol names first, a reason on every result.
- A call graph with a confidence on every link (`exact`, `import`, `name-match`), used to add the neighbors of the top results as signatures.
- A packer that fits results into a token budget, grouped by file in line order, and never exceeds it.
- Project memory: decisions, conventions, gotchas, and todos, linked to code, mirrored to `.remimem/memory.json`, and marked stale when the linked code changes.
- An MCP server over stdio with nine tools (`get_context`, `search_code`, `get_symbol`, `get_file_outline`, `find_references`, `remember`, `recall`, `forget`, `index_status`) and the `remimem://overview` resource. Changed files are re-indexed before each tool call.
- A CLI: `init`, `index`, `watch`, `serve`, `search`, `context`, `memory`, `stats`, `doctor`, and `bench`.
- A reproducible benchmark on three open-source repositories with a grep-and-read baseline, ablations, and a held-out test split.

### Notes

- The project was developed under the working name codemem and renamed before release, because that name was taken on npm.
