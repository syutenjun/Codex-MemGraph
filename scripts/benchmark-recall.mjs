import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GraphStore } from '../src/engine/graph-store.mjs';
import { createEmptyGraph, normalizeWorkspace } from '../src/engine/schema.mjs';

// Pass the extracted v0.2.0 dist/hook.mjs to compare both hooks on the same graph.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'memgraph-recall-'));
const workspace = normalizeWorkspace(path.join(home, 'demo'));
const store = new GraphStore(path.join(home, 'memgraph'));
const currentHook = fileURLToPath(new URL('../src/hook.mjs', import.meta.url));
const oldHook = process.argv[2];
const windows = ['SQLite WAL', '字体', '剪贴板', '时区', '键盘布局', '任务栏', '通知', '鼠标', '蓝牙', '壁纸'];

function fixture() {
  const graph = createEmptyGraph();
  const legacy = [];
  for (let i = 0; i < 1000; i++) {
    const group = Math.floor(i / 10);
    const tag = group ? `Topic${group}` : 'Windows';
    const title = windows[i] || `验证案例 ${i}`;
    const node = {
      id: `exp${i}`, category: 'experience', scope: 'project', workspace, status: 'active',
      title, content: `${title} 的测试记录`, entities: [tag], importance: 3, updatedAt: graph.updatedAt,
    };
    graph.nodes.push(node);
    store._autoLinkNodeInGraph(graph, node);
    // v0.2.0 linked every pair sharing one tag within each group of ten.
    for (let j = group * 10; j < i; j++) {
      legacy.push({
        id: `edge${i}-${j}`, source: node.id, target: graph.nodes[j].id, relation: 'relates_to',
        label: tag.toLowerCase(), weight: 0.55 + 0.15, auto: true,
      });
    }
  }
  store.saveGraph({ ...graph, edges: legacy });
  return {
    nodes: graph.nodes.length, oldAutoEdges: legacy.length,
    newAutoEdges: graph.edges.length, maxNewDegree: maxDegree(graph.edges),
  };
}

function maxDegree(edges) {
  const degrees = new Map();
  for (const { source, target } of edges) {
    for (const id of [source, target]) degrees.set(id, (degrees.get(id) || 0) + 1);
  }
  return Math.max(0, ...degrees.values());
}

function submit(hook, prompt, session) {
  const input = { hook_event_name: 'UserPromptSubmit', session_id: session, cwd: workspace, prompt };
  const result = JSON.parse(execFileSync(process.execPath, [hook], {
    input: JSON.stringify(input), encoding: 'utf8',
    env: { ...process.env, CODEX_HOME: home, MEMGRAPH_DATA_DIR: store.dataDir },
  }));
  return result.hookSpecificOutput.additionalContext;
}

try {
  fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
  const stats = fixture();
  const visible = store.getState().edges;
  const maxVisibleDegree = maxDegree(visible);
  const titles = (context) => Array.from(context.matchAll(/^- \[[^·]+·([^\]]+)\]/gm), (m) => m[1]);
  const before = oldHook && titles(submit(oldHook, 'SQLite WAL', 'baseline'));
  const after = titles(submit(currentHook, 'SQLite WAL', 'current'));
  const broad = titles(submit(currentHook, '验证案例', 'limit'));
  store.upsertNode({
    category: 'decision', workspace, title: '离线存储', content: '采用本地事务日志。',
    links: [{ targetId: 'exp0', relation: 'derived_from' }],
  });
  const linked = submit(currentHook, 'SQLite WAL', 'explicit');
  console.log(JSON.stringify({
    ...stats, visibleAutoEdges: visible.length, maxVisibleDegree, before, after,
    withEvidence: titles(linked), broadQueryInjections: broad.length,
  }, null, 2));
  if (oldHook) assert.deepEqual(before, windows.slice(0, 6));
  assert.deepEqual(after, ['SQLite WAL']);
  assert.ok(stats.newAutoEdges < stats.oldAutoEdges);
  assert.ok(stats.maxNewDegree <= 6 && maxVisibleDegree <= 6);
  assert.deepEqual(titles(linked), ['SQLite WAL', '离线存储']);
  assert.match(linked, /离线存储 --\(依据\)--> SQLite WAL/);
  assert.equal(broad.length, 6);
  assert.equal(store.exportData().graph.edges.length, stats.oldAutoEdges + 1);
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
