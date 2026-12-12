import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GraphStore } from './engine/graph-store.mjs';
import { InboxStore } from './engine/inbox-store.mjs';
import { formatPromptBlock, retrieveSubgraph } from './engine/retriever.mjs';
import { NativeMemorySync } from './engine/native-sync.mjs';
import { captureFromTurn } from './engine/auto-capture.mjs';
import { resolveProjectRoot, workspaceKey } from './engine/schema.mjs';

function recall(store, config, workspace, sessionId, query, isStart) {
  const graph = store.loadGraph();
  // Codex already loads AGENTS.md in the applicable directory hierarchy.
  graph.nodes = graph.nodes.filter((n) => n.source !== 'native_md');
  const result = retrieveSubgraph(graph, {
    workspace,
    query,
    topK: isStart ? Math.min(4, config.maxInjectNodes) : config.maxInjectNodes,
    maxHops: isStart ? 1 : config.maxHops,
    minScore: isStart ? 0.2 : config.minScore,
  });

  const key = createHash('sha256').update(JSON.stringify([sessionId, workspaceKey(workspace)])).digest('hex');
  const file = path.join(store.dataDir, 'sessions', `${key}.json`);
  // SessionStart also runs after compaction. Forget prior injections so lost context can be restored.
  const injected = !isStart && fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : {};
  const nodes = result.nodes.filter((n) => injected[n.id] !== n.updatedAt);
  if (nodes.length || (isStart && fs.existsSync(file))) {
    for (const node of nodes) injected[node.id] = node.updatedAt;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(injected), 'utf8');
  }
  return { count: nodes.length, context: formatPromptBlock(nodes, result.edges) };
}

function run({ hook_event_name: event, session_id: sessionId, cwd, prompt }) {
  const isStart = event === 'SessionStart';
  if (!sessionId || !cwd || (!isStart && event !== 'UserPromptSubmit')) return {};
  if (!isStart && (typeof prompt !== 'string' || !prompt.trim())) return {};

  const store = new GraphStore();
  return store.withLock(() => processEvent(store, { event, isStart, sessionId, cwd, prompt }));
}

function processEvent(store, { event, isStart, sessionId, cwd, prompt }) {
  const config = store.loadConfig();
  if (!config.enabled) return {};

  const workspace = resolveProjectRoot(cwd);
  if (isStart && config.nativeSync.enabled) {
    new NativeMemorySync(store).syncFromDisk({ extraWorkspaces: [workspace] });
  }

  const inbox = new InboxStore(store.dataDir);
  const status = { lastEvent: event, [`last${event}At`]: new Date().toISOString() };
  const output = {};
  if (config.autoInject) {
    const { count, context } = recall(store, config, workspace, sessionId, isStart ? '' : prompt, isStart);
    if (count) {
      status.totalInjections = inbox.loadHookStatus().totalInjections + count;
      output.hookSpecificOutput = { hookEventName: event, additionalContext: context };
    }
  }
  if (!isStart && config.autoCapture) {
    captureFromTurn(store, { userInput: prompt, workspace });
  }
  inbox.recordHookEvent(status);
  return output;
}

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(run(input)));
} catch {
  // A local memory failure must not block the user's turn.
  process.stdout.write('{}');
}
