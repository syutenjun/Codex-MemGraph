import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { GraphStore } from '../src/engine/graph-store.mjs';
import { normalizeWorkspace } from '../src/engine/schema.mjs';

async function fixture(t, queryEmbedding) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'memgraph-app-'));
  const store = new GraphStore(path.join(home, 'memgraph'));
  const workspace = normalizeWorkspace(path.join(home, 'Alpha', 'web'));
  const other = normalizeWorkspace(path.join(home, 'Beta', 'web'));
  const client = new Client({ name: 'app-search-test', version: '1.0.0' });
  t.after(async () => {
    await client.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const args = [];
  if (queryEmbedding) {
    const mock = `globalThis.fetch = async () => Response.json({ embeddings: [${JSON.stringify(queryEmbedding)}] });`;
    args.push('--import', `data:text/javascript,${encodeURIComponent(mock)}`);
  }
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [...args, 'mcp-server.mjs'],
    cwd: fileURLToPath(new URL('../src/', import.meta.url)),
    env: { CODEX_HOME: home, MEMGRAPH_DATA_DIR: store.dataDir },
  }));
  const call = async (name, args) => {
    const res = await client.callTool({ name, arguments: args });
    assert.ok(!res.isError, res.content[0].text);
    return res.structuredContent;
  };
  const search = async (query, args) => (await call('app_search_graph', {
    query, workspace, scope: 'project', ...args,
  })).matchedIds;
  return { store, workspace, other, call, search };
}

test('app search checks every eligible record, separating direct hits from graph neighbors', async (t) => {
  const { store, workspace, other, call, search } = await fixture(t);
  const records = Array.from({ length: 1000 }, (_, i) => ({
    id: `n${i}`, title: `记录 #${String(i).padStart(4, '0')}`, content: '离线运行',
    status: 'active', scope: 'project', workspace, category: 'experience', entities: ['Windows'],
  }));
  if (process.platform === 'win32') records[998].workspace = workspace.toUpperCase();
  records[0].content = 'SQLite 字体';
  records[999].content = 'SQLite WAL 锚点';
  records[999].entities.push('Checkpoint');
  const hit = records[999];
  const nodes = [
    ...records,
    { ...hit, id: 'choice', category: 'decision', content: 'SQLite WAL', entities: [] },
    { ...hit, id: 'other', workspace: other },
    { ...hit, id: 'global', scope: 'global', workspace: '' },
    ...['superseded', 'archived', 'pending'].map((status) => ({ ...hit, id: status, status })),
  ];
  const manual = { id: 'proof', source: 'choice', target: hit.id, relation: 'derived_from', auto: false };
  const weak = { id: 'weak', source: 'n0', target: hit.id, relation: 'relates_to', label: 'windows', auto: true };
  store.saveGraph({ ...store.loadGraph(), nodes, edges: [weak, manual] });

  const { state } = await call('app_get_state', {
    workspace: process.platform === 'win32' ? workspace.toUpperCase() : workspace,
  });
  assert.equal(state.projectCounts[state.workspace], 1001);
  assert.equal(state.nodes.filter((n) => n.workspace === state.workspace && n.status === 'active').length, 1001);
  assert.equal(state.sync.projects.length, 2);
  assert.deepEqual(state.edges, [manual]);
  assert.equal(state.totalEdges, 1);
  assert.equal(store.loadGraph().edges.length, 2);

  const all = await search('Windows');
  assert.deepEqual(new Set(all), new Set(records.map((n) => n.id)));
  assert.deepEqual(await search('锚'), [hit.id]);
  assert.deepEqual(await search('point'), [hit.id]);
  assert.deepEqual(await search('Alpha\\web  #0998'), ['n998']);
  assert.deepEqual(await search('wal SQLITE', { categories: ['experience'] }), [hit.id]);
  assert.deepEqual(await search('SQLite WAL', { categories: ['decision'] }), ['choice']);
  assert.deepEqual(await search('SQLite WAL', { scope: 'global' }), ['global']);
  assert.deepEqual((await search('锚', { workspace: '' })).sort(), [hit.id, 'other']);
  assert.deepEqual((await search('锚', { scope: 'all' })).sort(), ['global', hit.id, 'other']);
  assert.deepEqual(await search('Windows', { nodeIds: [hit.id, 'other', 'global', 'superseded'] }), [hit.id]);
  assert.deepEqual(await search('Windows', { nodeIds: [] }), []);
  assert.deepEqual(await search('Windows', { categories: [] }), []);
  assert.deepEqual(await search('SQLite 选项不存在'), []);
});

test('app search ranks literal hits first and includes strong in-scope semantic matches', async (t) => {
  const { store, workspace, other, search } = await fixture(t, [1, 0]);
  store.saveConfig({ embedding: { enabled: true } });
  const base = { title: '事务', content: '短事务减少锁等待', workspace, category: 'experience', status: 'active' };
  store.saveGraph({ ...store.loadGraph(), nodes: [
    { ...base, id: 'other', workspace: other, embedding: [1, 0] },
    { ...base, id: 'weak', embedding: [0.3, 0.9] },
    { ...base, id: 'semantic', embedding: [1, 0] },
    { ...base, id: 'body', content: '短事务改善并发写入' },
    { ...base, id: 'literal', title: '并发写入 #42' },
  ] });
  assert.deepEqual(await search('并发写入'), ['literal', 'body', 'semantic']);
  assert.deepEqual(await search('#4'), ['literal', 'semantic']);
});
