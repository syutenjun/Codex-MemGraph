# MemGraph for Codex

[中文](README.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

MemGraph stores personal preferences and project conventions locally. Review suggestions, resolve conflicting instructions, and explore related memories in the graph. Automatic recall runs when a session starts, after compaction, and when you submit a prompt.

<p align="center">
  <img src="docs/screenshots/motion.gif" alt="From the animated dashboard to experience topics, related memories and the review inbox" width="72%" />
  <img src="docs/screenshots/sidebar.png" alt="Two-column dashboard in a narrow Codex sidebar" width="24%" />
</p>

## Preview

The demo uses synthetic data, including 1,000 experience records. Select a topic to explore memories and direct links, or use the list to search across records. [View the static dashboard](docs/screenshots/dashboard.png)

| Explore topics | Search the list |
| --- | --- |
| ![Experience records grouped into 36 topics](docs/screenshots/topics.png) | ![Category and keyword filters](docs/screenshots/list.png) |
| **Review pending memories** | **Choose a storage location** |
| ![Review and approve suggested memories](docs/screenshots/inbox.png) | ![Data folder and automatic recall settings](docs/screenshots/settings.png) |

## Install

Download `Codex-MemGraph-0.3.2.zip` from [GitHub Releases](https://github.com/syutenjun/Codex-MemGraph/releases/latest). Use Node.js 20 or later and a Codex CLI with plugin support. Keep the extracted folder in a stable location. On Windows, run `install.cmd`. On any supported platform, you can run these commands from the repository root.

```sh
codex plugin marketplace add .
codex plugin add memgraph@memgraph-local
```

Review and trust the MemGraph `SessionStart` and `UserPromptSubmit` hooks in desktop Settings or the CLI's `/hooks`. Open a new local chat.

To upgrade, extract the release over the original installation folder, rerun the installer and review both hooks. You can keep using your existing graph.

### Pin the desktop sidebar entry

The Windows installer attempts to pin the local MemGraph app, labeled **个人记忆**. This step requires Node.js 22.13 or later with `node:sqlite`. It changes the local sidebar visibility preference in `$CODEX_HOME/.codex-global-state.sqlite`. This is an internal desktop setting. Client updates and synced account layouts can affect it.

If the desktop app has not discovered the plugin yet, open the graph once with the PowerShell command below. After the graph loads, quit the desktop app, run the pin command from the repository, and reopen the desktop app.

```powershell
Start-Process 'codex://plugins/memgraph@memgraph-local/app/open_memory_graph'
node scripts/sidebar.mjs --pin
```

Use `node scripts/sidebar.mjs --status` to check the local preference and `node scripts/sidebar.mjs --unpin` to remove it. Manage pins in the desktop client if there are multiple local profiles, a synced layout, or no free slots.

## Try it

Tell Codex “Remember to always use pnpm in this repo.” Ask to review pending memories for the current project and approve the suggestion. Start another chat in that repository and ask how to install dependencies. An MCP Apps client can open the interactive graph. The CLI can use `memory_search`, `memory_stats` and `memory_review`.

Recall includes global preferences and the current Git worktree, identified by its full root path. Outside Git, the working directory identifies the project. Pass an absolute `workspace` for project tools. Select `scope: "all"` for cross-project searches. The graph indexes global and root-level `AGENTS.md` instructions read-only and prefers a nonempty `AGENTS.override.md` in the same directory.

## Six categories

MemGraph groups memories into workflows, user details, projects, corrections, decisions and experience. Try “We decided to use SQLite because the app must work offline.” Decisions default to the current project. “Lesson learned: Shorter SQLite transactions reduced lock contention in our tests.” Experience defaults to global scope. Include “in this repo” to keep it local. Review the suggestions before recall.

Filter `memory_search` with `categories` set to `["decision"]` or `["experience"]`. With `memory_link`, connect a project to a decision using `uses` and a decision to its supporting experience using `derived_from`. Confirm the specific rationale when linking. To replace an earlier decision, use the override action during review.

## Browse and search

The dashboard opens with six dot-matrix panels. Select a scope and optionally a repository. Each panel shows an active memory count and a preview of topics or a memory title in that scope. Select a panel to browse its category or use the graph and list controls. Categories with more than eight entries group by entity. Each memory has one browsing topic, favoring recurring specific tags. Untagged entries appear together. The underlying categories and tags stay intact.

Open a topic to explore the memories around it, up to 20 per page. Narrow panels show up to six arranged above and below the topic. Select a memory to inspect direct links, follow evidence and trace superseded decisions. Back or Esc goes up one level. Focus mode draws links and labels on hover or selection.

The magnifier searches all pages of the selected scope, categories or topic. Separate terms with spaces. A page includes at most six related neighbors in addition to hits. Clear results to restore the page and zoom. List view filters titles, text, tags and project paths before paging in batches of 36.

Each memory has up to six effective automatic links. A shared workspace or platform such as Windows alone is insufficient. A tag used by more than 12 memories in one workspace needs a second shared specific tag. Manual links, decision evidence and override history remain available. Filtering applies to existing graphs on read. Backups retain the original edges. Prompt recall prioritizes direct hits and injects up to six memories by default.

## Data

Open Settings and enter an absolute path for a new or empty local folder outside the current data directory. Save to copy the graph, settings including stored service keys, session records, hook status and event log. The graph and hooks use the new location after validation. The old folder retains a snapshot. Protect both copies.

The path is saved in `$CODEX_HOME/memgraph-location.json`. The `--data-dir=...` argument takes priority over `MEMGRAPH_DATA_DIR`, followed by the saved selection and the default `$CODEX_HOME/memgraph` (usually `~/.codex/memgraph`). A startup argument or environment override makes the path read-only in Settings.

Local retrieval uses bilingual BM25 and graph traversal. Recalled text is sent to Codex as context. Optional embeddings send memory and search text to the configured provider and store its key in local configuration. Keep this directory and exported backups private.

## Uninstall

```sh
codex plugin remove memgraph@memgraph-local
codex plugin marketplace remove memgraph-local
```

Your local memory data remains in place.

## Acknowledgments

MemGraph for Codex builds on [AGY-Memgraph](https://github.com/syutenjun/AGY-Memgraph) and adapts it for Codex plugins, hooks and MCP Apps. It retains the [MIT license](LICENSE).
