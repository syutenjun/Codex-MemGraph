# Developing MemGraph for Codex

Use Node.js 20 or later. From the repository root, run

```sh
npm ci
npm run build
npm test
```

- `src/engine/` implements graph storage, scope rules, retrieval, conflict detection, capture and the read-only Codex instructions index.
- `src/hook.mjs` handles Codex hook events over standard input and output.
- `src/mcp-server.mjs` exposes the stdio server, tools and MCP Apps resource.
- `src/ui/` contains the graph interface.
- `dist/` is the installable plugin directory referenced by `.agents/plugins/marketplace.json`. Keep the plugin manifest, MCP configuration, hooks, assets and skills there. The build updates `mcp-server.mjs`, `hook.mjs` and `app.html` in place.

Run tests against temporary directories. Set a fresh `CODEX_HOME` for local installation checks and keep both processes on the same data directory. Review updated hook scripts before enabling them.

The directory tests in `tests/storage.test.mjs` isolate `CODEX_HOME` and exercise two MCP servers, a restart and Hook subprocesses. The directory-link test requires permission to create a temporary link. If the OS denies that operation, the test reports a skip.

## Reproduce the 1,000-memory checks

After building, run the current UI and recall fixtures from this directory.

```sh
node --test tests/graph-render.test.mjs tests/constellation.test.mjs tests/browse.test.mjs tests/app-search.test.mjs tests/links.test.mjs
node scripts/benchmark-recall.mjs
```

To compare with a trusted v0.2.0 release, extract it outside the checkout. In PowerShell, point `$old` at the extracted folder containing `src` and `dist`.

```powershell
$old = 'C:\Temp\Codex-MemGraph-0.2.0\Codex-MemGraph'
$env:MEMGRAPH_BASELINE_UI = Join-Path $old 'src\ui\app.mjs'
node --test tests/graph-render.test.mjs
Remove-Item Env:MEMGRAPH_BASELINE_UI
node scripts/benchmark-recall.mjs (Join-Path $old 'dist\hook.mjs')
```

The UI test selects Graph from the current dashboard and runs both entry points with a simulated 1440 × 900 stage. It feeds 1,000 project experiences tagged Windows and 5,000 directed edges straight to the renderer. A stub returns 15 hits. Counts are SVG creation calls per render, including groups and labels. They do not measure frame rate or host latency.

| View | v0.2.0 SVG / scale | v0.3.1b SVG / scale |
| --- | --- | --- |
| Overview | 16,064 / 2.4% | 72 / 115% |
| Single topic, first 20 memories | — | 124 / 100.5% |
| Search, 15 hits | 16,064 / 2.4% | 105 / 115% including 6 neighbors |

The stage excludes the toolbar and header in a browser. The available height determines the number of items per page. The layout test samples link paths against the other nodes on full and partial pages.

The separate recall fixture uses temporary storage and actual Hook subprocesses. It starts with 100 groups of ten memories and 4,500 legacy edges. The first ten share only Windows. With the default two hops, `SQLite WAL` returns one hit and five unrelated memories in v0.2.0, then only the hit in v0.3.0. An explicit `derived_from` link adds the supporting decision. The new graph and the filtered legacy graph each expose 2,376 automatic edges, with at most six per endpoint. A broad prompt injects six memories.
