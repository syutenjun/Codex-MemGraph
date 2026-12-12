import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { GraphStore } from '../src/engine/graph-store.mjs';

test('MCP keeps existing memories and preserves decisions, experience and their links across restore', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'memgraph-categories-'));
  const client = new Client({ name: 'memgraph-test', version: '1.0.0' });
  t.after(async () => {
    await client.close();
    fs.rmSync(home, { recursive: true, force: true });
  });

  const workspace = path.join(home, 'app');
  fs.mkdirSync(workspace);
  const store = new GraphStore(path.join(home, 'memgraph'));
  const existing = Object.entries({
    user: '担任产品设计师', workflow: '提交前运行测试', project: '桌面端使用 TypeScript', correction: '禁止直接推送主分支',
  }).map(([category, content]) => store.upsertNode({
    category, content, workspace: category === 'project' ? workspace : '',
  }).node);

  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['mcp-server.mjs'],
    cwd: fileURLToPath(new URL('../dist/', import.meta.url)),
    env: { CODEX_HOME: home },
  }));
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, `${name}: ${result.content[0].text}`);
    return result.structuredContent;
  };

  const { node: experience } = await call('memory_upsert', {
    category: 'experience', title: '并发写入', content: 'SQLite 使用短事务可以减少锁等待。',
  });
  const { node: decision } = await call('memory_upsert', {
    category: 'decision', workspace, title: '本地存储', content: '为支持离线工作，决定使用 SQLite。',
    links: [{ targetId: experience.id, relation: 'derived_from' }],
  });
  assert.equal(experience.scope, 'global');
  assert.equal(decision.scope, 'project');
  for (const [category, id] of [['decision', decision.id], ['experience', experience.id]]) {
    const result = await call('memory_search', { workspace, query: 'SQLite', categories: [category] });
    assert.deepEqual(result.nodes.map((n) => n.id), [id]);
    const { initialFocus } = await call('open_memory_graph', { workspace, focusCategory: category });
    assert.equal(initialFocus.focusCategory, category);
  }

  const { node: candidate } = store.enqueuePendingNode({ category: 'workflow', content: '图片预加载后首屏闪烁消失。' });
  await call('memory_review', { action: 'approve', id: candidate.id, patch: { category: 'experience' } });
  const stats = await call('memory_stats');
  assert.deepEqual(stats.counts, { workflow: 1, user: 1, project: 1, correction: 1, decision: 1, experience: 2 });
  assert.equal(stats.totalActive, 7);

  const { exportedJson } = await call('app_export_import', { action: 'export' });
  await call('memory_delete', { id: decision.id });
  const { state } = await call('app_export_import', { action: 'import', mode: 'replace', jsonText: exportedJson });
  assert.deepEqual(state.counts, stats.counts);
  for (const { id, content, category } of existing) {
    assert.ok(state.nodes.some((n) => n.id === id && n.content === content && n.category === category));
  }
  assert.ok(state.edges.some((e) =>
    e.source === decision.id && e.target === experience.id && e.relation === 'derived_from'
  ));
});
