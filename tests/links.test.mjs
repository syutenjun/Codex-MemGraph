import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { GraphStore } from '../src/engine/graph-store.mjs';
import { effectiveEdges } from '../src/engine/links.mjs';
import { retrieveSubgraph } from '../src/engine/retriever.mjs';

const workspace = '/clients/A/editor';
function storeFor(t) {
  const temp = mkdtempSync(path.join(tmpdir(), 'memgraph-links-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  return new GraphStore(temp);
}

function memory(i, entities) {
  return {
    id: 'n' + i, status: 'active', scope: 'project', workspace,
    category: 'experience', entities, title: '记录 ' + i, content: '验证案例 ' + i,
  };
}

test('only specific entities create links and a manual link replaces an inference in either direction', (t) => {
  const store = storeFor(t);
  const tags = ['Windows', 'Editor'];
  const { node: base } = store.upsertNode({
    category: 'workflow', workspace, content: '字体设置存入用户配置文件', entities: tags,
  });
  const { node: wal } = store.upsertNode({
    category: 'experience', workspace, content: 'SQLite WAL 缩短事务', entities: [...tags, 'SQLite'],
  });
  assert.equal(store.loadGraph().edges.length, 0);
  const { node: choice, createdEdges } = store.upsertNode({
    category: 'decision', workspace, content: '选用本地数据库', entities: ['WINDOWS', 'sqlite'],
  });
  assert.deepEqual(createdEdges.map((e) => [e.target, e.label]), [[wal.id, 'sqlite']]);
  store.createEdge({ source: wal.id, target: choice.id, relation: 'relates_to', label: '手动说明' });
  store.createEdge({ source: choice.id, target: wal.id, relation: 'derived_from' });
  store.createEdge({ source: base.id, target: choice.id, relation: 'belongs_to' });
  store.upsertNode({ ...wal, content: 'SQLite WAL 已验证' });
  const links = store.getState().edges;
  assert.equal(links.length, 3);
  assert.ok(links.every((e) => !e.auto));
  assert.equal(links[0].label, '手动说明');
  assert.equal(links[0].source, wal.id);
  assert.equal(links[1].relation, 'derived_from');
});

test('new and legacy graphs cap both endpoints and keep the strongest evidence and all explicit links', (t) => {
  const store = storeFor(t);
  const nodes = Array.from({ length: 20 }, (_, i) => memory(i, ['SQLite', 'WAL']));
  nodes[0].entities.push('checkpoint');
  nodes[19].entities.push('checkpoint');
  const graph = { nodes, edges: [] };
  const added = store._autoLinkNodeInGraph(graph, nodes[0]);
  assert.equal(added.length, 6);
  assert.equal(added[0].target, 'n19');
  for (const node of nodes) store._autoLinkNodeInGraph(graph, node);
  const old = nodes.slice(1).map((n) => ({
    source: n.id, target: 'n0', relation: 'relates_to', auto: true, weight: 0.8,
  }));
  const manual = old.slice(0, 8).map((e) => ({ ...e, relation: 'uses', auto: false }));
  const visible = effectiveEdges(nodes, [...old, ...manual]);
  assert.deepEqual(visible.filter((e) => !e.auto), manual);
  assert.ok(visible.some((e) => e.source === 'n19'));
  for (const edges of [graph.edges, visible]) {
    for (const { id } of nodes) {
      const degree = edges.filter((e) => e.auto && (e.source === id || e.target === id)).length;
      assert.ok(degree <= 6);
    }
  }
});

test('old dense data stays intact across restore while noisy links disappear from views, paths and recall', (t) => {
  const store = storeFor(t);
  const nodes = Array.from({ length: 1000 }, (_, i) => memory(i, [i < 10 ? 'Windows' : 'SharedTopic']));
  nodes[0].title = 'SQLite WAL';
  const edges = nodes.flatMap((n, i) => Array.from({ length: 5 }, (_, offset) => ({
    id: 'e' + i + '-' + offset, source: n.id, target: nodes[(i + offset + 1) % nodes.length].id,
    relation: 'relates_to', auto: true, weight: 0.7,
  })));
  edges.push({ id: 'ws', source: 'n0', target: 'n50', relation: 'belongs_to', auto: true });
  store.saveGraph({ ...store.loadGraph(), nodes, edges });
  const recall = (query) => retrieveSubgraph(store.loadGraph(), { query, workspace, topK: 6 });
  assert.equal(store.getState().totalEdges, 0);
  for (const query of ['SQLite WAL', 'SQLite WAL 经验', 'Windows SQLite WAL', 'editor SQLite WAL']) {
    const result = recall(query);
    assert.deepEqual(result.nodes.map((n) => n.id), ['n0']);
    assert.deepEqual(result.paths, []);
    assert.deepEqual(result.edges, []);
  }
  assert.equal(recall('经验').nodes.length, 6);
  assert.equal(recall('Windows').nodes.length, 6);
  const { node: choice } = store.upsertNode({
    category: 'decision', workspace, content: '采用离线存储', links: [{ targetId: 'n0', relation: 'derived_from' }],
  });
  const result = recall('SQLite WAL');
  assert.deepEqual(result.nodes.map((n) => n.id), ['n0', choice.id]);
  assert.match(result.promptBlock, /--\(依据\)-->/);
  store.upsertNode({ category: 'decision', workspace, content: '改为云端存储', supersedesId: choice.id });
  const backup = store.exportData();
  assert.equal(backup.graph.edges.length, edges.length + 2);
  store.importData(backup, { mode: 'replace' });
  assert.deepEqual(store.loadGraph().edges, backup.graph.edges);
  assert.deepEqual(store.getState().edges.map((e) => e.relation), ['derived_from', 'overrides']);
  assert.deepEqual(recall('SQLite WAL').nodes.map((n) => n.id), ['n0']);
  const history = retrieveSubgraph(store.loadGraph(), { query: 'SQLite WAL', workspace, includeSuperseded: true });
  assert.deepEqual(history.nodes.map((n) => n._hop), [0, 1, 2]);
});

test('direct matches fill the requested slots before neighbors and respect full working tree paths', () => {
  const nodes = Array.from({ length: 8 }, (_, i) => memory(i, ['SQLite']));
  for (const node of nodes.slice(0, 6)) node.content = 'checkpoint ' + node.id;
  nodes[7].workspace = '/clients/B/editor';
  const edges = [6, 7].map((i) => ({ source: 'n0', target: 'n' + i, relation: 'relates_to', auto: true }));
  assert.deepEqual(effectiveEdges(nodes, edges), [edges[0]]);
  for (const maxHops of [0, 2]) {
    const result = retrieveSubgraph({ nodes, edges }, { workspace, query: 'checkpoint', maxHops, topK: 6 });
    assert.equal(result.nodes.length, 6);
    assert.ok(result.nodes.every((n) => n._hop === 0 && n.content.includes('checkpoint')));
  }
});

test('category filters cannot reactivate frequent-tag links or recall other categories', () => {
  const nodes = Array.from({ length: 20 }, (_, i) => ({
    ...memory(i, ['SharedTopic']), category: i < 2 ? 'experience' : 'workflow',
  }));
  nodes[0].title = 'SQLite WAL';
  const edges = [
    { source: 'n0', target: 'n1', relation: 'relates_to', auto: true },
    { source: 'n0', target: 'n2', relation: 'uses', auto: false },
  ];
  assert.deepEqual(effectiveEdges(nodes, edges), [edges[1]]);
  const result = retrieveSubgraph({ nodes, edges }, { query: 'SQLite WAL', workspace, categories: ['experience'] });
  assert.deepEqual(result.nodes.map((n) => n.id), ['n0']);
  assert.deepEqual(result.edges, []);
});

test('legacy evidence and override edges survive both merge and later manual links even if marked auto', (t) => {
  const nodes = [
    { ...memory(0, ['SQLite']), category: 'decision', title: '新方案' },
    { ...memory(1, ['SQLite']), title: '写入经验' },
    { ...memory(2, []), category: 'decision', title: '旧方案', status: 'superseded' },
  ];
  const edges = [
    { id: 'proof', source: 'n0', target: 'n1', relation: 'derived_from', auto: true },
    { id: 'history', source: 'n0', target: 'n2', relation: 'overrides', auto: true },
  ];
  const store = storeFor(t);
  store.importData({ nodes, edges }, { mode: 'replace' });
  store.createEdge({ source: 'n1', target: 'n0', relation: 'uses' });
  store.createEdge({ source: 'n0', target: 'n2', relation: 'relates_to' });
  assert.deepEqual(store.exportData().graph.edges.slice(0, 2), edges);
  const restored = storeFor(t);
  restored.importData(store.exportData(), { mode: 'merge' });
  for (const graph of [store.getState(), restored.getState()]) {
    assert.deepEqual(graph.edges.map((e) => e.relation).sort(), ['derived_from', 'overrides', 'relates_to', 'uses']);
    assert.ok(graph.edges.every((e) => !e.auto));
  }
});
