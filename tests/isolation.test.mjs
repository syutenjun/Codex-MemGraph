import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { captureFromTurn } from '../src/engine/auto-capture.mjs';
import { GraphStore } from '../src/engine/graph-store.mjs';
import { retrieveSubgraph } from '../src/engine/retriever.mjs';

const repoA = '/clients/Alpha/web';
const repoB = '/clients/Beta/web';
const rule = { category: 'project', title: '包管理器', content: '统一使用 npm 安装依赖', entities: ['依赖'] };

function createStore(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'memgraph-isolation-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return new GraphStore(dir);
}

test('default recall isolates same-name repositories before scoring and graph expansion', (t) => {
  const store = createStore(t);
  const a = store.upsertNode({ ...rule, workspace: repoA }).node;
  const b = store.upsertNode({ ...rule, workspace: repoB, content: '统一使用 pnpm 安装依赖' }).node;
  assert.notEqual(a.id, b.id);
  assert.equal(store.getNode(a.id).content, rule.content);
  assert.equal(store.getState().totalEdges, 0);
  const global = store.upsertNode({ ...rule, category: 'workflow', content: '安装依赖前检查锁文件' }).node;
  const graph = store.loadGraph();
  assert.equal(graph.edges.length, 2);
  const recall = (args) => retrieveSubgraph(graph, args).nodes.map((n) => n.id).sort();
  assert.deepEqual(recall({}), [global.id]);
  assert.deepEqual(recall({ workspace: repoA + '/' }), [a.id, global.id].sort());
  assert.deepEqual(recall({ scope: 'project', workspace: repoB }), [b.id]);
  assert.deepEqual(recall({ scope: 'all' }), [a.id, b.id, global.id].sort());
  assert.deepEqual(recall({ workspace: repoA, query: 'unrelated-keyword' }), []);
  assert.equal(store.getState().projectCounts[repoA], 1);
  const result = retrieveSubgraph(graph, { query: '安装依赖 pnpm', workspace: repoA, maxHops: 2 });
  assert.ok(result.nodes.some((n) => n.id === a.id));
  assert.ok(!JSON.stringify(result).includes(b.id));
  assert.ok(!result.promptBlock.includes('pnpm'));
});

test('decision and experience links need evidence beyond a shared workspace or sentence prefix', (t) => {
  const store = createStore(t);
  for (const userInput of [
    'We decided to deploy via GitHub.',
    'We decided to use Prettier.',
    '本项目经验：Firefox 下字体偏移可通过重新载入样式解决。',
    '经验：本项目经验证，Prettier 可自动修复缩进问题。',
  ]) {
    captureFromTurn(store, { userInput, workspace: repoA, routeToInbox: false });
  }
  const graph = store.loadGraph();
  assert.equal(graph.nodes.length, 4);
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0].relation, 'relates_to');
  assert.equal(graph.edges[0].label, 'prettier');
  const result = retrieveSubgraph(graph, { workspace: repoA, query: 'GitHub' });
  assert.equal(result.nodes.length, 1);
  assert.match(result.nodes[0].content, /GitHub/);
});

test('writes, conflict suggestions, merge and override stay within a project', (t) => {
  const store = createStore(t);
  const a = store.upsertNode({ ...rule, workspace: repoA }).node;
  const correction = { category: 'correction', title: '包管理器纠正', content: '以后改用 pnpm 安装依赖' };
  const b = store.enqueuePendingNode({ ...correction, workspace: repoB });
  assert.equal(b.conflicts.length, 0);
  const pending = store.enqueuePendingNode({ ...correction, workspace: repoA });
  assert.equal(pending.conflicts[0].targetId, a.id);
  for (const action of ['merge', 'override']) {
    assert.throws(() => store.reviewPendingNode(b.node.id, { action, targetId: a.id }), /workspace/);
  }
  assert.throws(() => store.upsertNode({ ...rule, workspace: repoB, id: a.id }), /workspace/);
  assert.throws(() => store.upsertNode({ ...correction, workspace: repoB, supersedesId: a.id }), /workspace/);
  assert.throws(() => store.reviewPendingNode(pending.node.id, {
    action: 'override', targetId: a.id, patch: { workspace: repoB },
  }), /workspace/);
  assert.equal(store.getNode(a.id).status, 'active');
  store.reviewPendingNode(pending.node.id, { action: 'override', targetId: a.id });
  assert.equal(store.getNode(a.id).status, 'superseded');
  assert.equal(store.getNode(b.node.id).status, 'pending');
});

test('capture and dismissal are local to each project while personal preferences are global', (t) => {
  const store = createStore(t);
  const userInput = '请记住，本仓库以后必须用 pnpm 安装依赖。';
  const capture = (workspace) => captureFromTurn(store, { userInput, workspace }).pending;
  const [a] = capture(repoA);
  assert.equal(a.category, 'correction');
  assert.equal(a.workspace, repoA);
  assert.equal(capture(repoA + '/').length, 0);
  const [b] = capture(repoB);
  assert.equal(b.workspace, repoB);
  store.reviewPendingNode(a.id, { action: 'dismiss' });
  assert.equal(capture(repoA).length, 0);
  assert.ok(store.isDismissed(a.content, repoA));
  assert.ok(!store.isDismissed(a.content, repoB));
  assert.ok(!store.isDismissed(a.content));
  assert.equal(capture('').length, 0);
  const [preference] = captureFromTurn(store, { userInput: '我喜欢用中文写测试说明。', workspace: repoB }).pending;
  assert.equal(preference.scope, 'global');
  assert.equal(preference.workspace, '');
});

test('AGENTS.md nodes are read-only and graph imports preserve review status', (t) => {
  const store = createStore(t);
  const native = { ...rule, id: 'rule', source: 'native_md', workspace: repoA, scope: 'project', status: 'active' };
  store.saveGraph({ ...store.loadGraph(), nodes: [native] });
  const manual = store.upsertNode({ ...rule, workspace: repoA }).node;
  assert.notEqual(manual.id, native.id);
  assert.throws(() => store.updateNode(native.id, { title: '新规则' }), /read-only/);
  assert.throws(() => store.deleteNode(native.id), /read-only/);
  assert.throws(() => store.upsertNode({ ...rule, workspace: repoA, supersedesId: native.id }), /read-only/);
  store.touchNodes([native.id]);
  const imported = { nodes: [
    { ...native, content: '替换原文件' },
    { ...rule, id: 'candidate', status: 'pending' },
    { ...rule, id: 'prior', status: 'superseded' },
  ] };
  store.importData(imported);
  assert.equal(store.getState().pendingCount, 1);
  assert.equal(store.getState().totalActive, 2);
  assert.ok(store.getState().nodes.some((n) => n.status === 'superseded'));
  store.importData(imported, { mode: 'replace' });
  assert.deepEqual(store.getNode(native.id), native);
  assert.equal(store.getState().totalActive, 1);
});

test('only the internal embedding config contains the API key', (t) => {
  const store = createStore(t);
  store.saveConfig({ embedding: { apiKey: 'private-test-value' } });
  assert.equal(store.loadConfig().embedding.apiKey, 'private-test-value');
  assert.ok(!Object.hasOwn(store.getState().config.embedding, 'apiKey'));
});

test('a one-word package manager correction survives dedup, review and recall', (t) => {
  const store = createStore(t);
  const capture = (tool) => captureFromTurn(store, {
    userInput: `请记住，本仓库以后必须用 ${tool} 安装依赖。`,
    workspace: repoA,
  }).pending;
  const [first] = capture('npm');
  store.reviewPendingNode(first.id, { action: 'approve' });
  assert.equal(capture('npm').length, 0);
  const [correction] = capture('pnpm');
  assert.ok(correction);
  assert.equal(correction.pendingMeta.conflicts[0].kind, 'replacement');
  assert.equal(correction.pendingMeta.conflicts[0].targetId, first.id);
  assert.equal(capture('pnpm').length, 0);
  const recall = () => retrieveSubgraph(store.loadGraph(), {
    query: 'npm pnpm 安装依赖', workspace: repoA,
  }).nodes.map((n) => n.content);
  assert.deepEqual(recall(), [first.content]);
  store.reviewPendingNode(correction.id, { action: 'override', targetId: first.id });
  assert.deepEqual(recall(), ['请记住，本仓库以后必须用 pnpm 安装依赖']);
  assert.equal(capture('pnpm').length, 0);
});

test('equal titles with opposite instructions are flagged for review', (t) => {
  const store = createStore(t);
  const previous = store.upsertNode({ ...rule, workspace: repoA }).node;
  const next = store.enqueuePendingNode({ ...rule, workspace: repoA, content: '禁止使用 npm 安装依赖' });
  assert.equal(next.action, 'pending');
  assert.equal(next.conflicts[0].kind, 'contradiction');
  assert.equal(next.conflicts[0].targetId, previous.id);
});
