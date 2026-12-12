import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { GraphStore } from '../src/engine/graph-store.mjs';
import { retrieveSubgraph } from '../src/engine/retriever.mjs';
import { parseMemoryLocally } from '../src/engine/external-ai.mjs';
import { tokenize } from '../src/engine/tokenizer.mjs';
import { detectConflicts } from '../src/engine/conflict-detector.mjs';
import { captureFromTurn } from '../src/engine/auto-capture.mjs';
import { NativeMemorySync } from '../src/engine/native-sync.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'memgraph-test-'));
}

test('bilingual tokenizer handles Chinese phrases and code identifiers', () => {
  const tokens = tokenize('将我的职业设为前端顾问，擅长 React 和 TypeScript');
  assert.ok(tokens.includes('前端'));
  assert.ok(tokens.includes('顾问'));
  assert.ok(tokens.includes('react'));
  assert.ok(tokens.includes('typescript'));
});

test('local parser distinguishes personal details, corrections, projects and workflows', () => {
  const u = parseMemoryLocally('将我的职业设为前端顾问');
  assert.equal(u.category, 'user');
  assert.ok(u.entities.includes('前端顾问'));

  const c = parseMemoryLocally('记住：以后不要自动运行 git push，必须先让我确认');
  assert.equal(c.category, 'correction');
  assert.equal(c.importance, 5);

  const p = parseMemoryLocally('DemoApp 项目使用 .NET Framework 4.8 和 build.cmd 编译', {
    workspace: '/workspace/demo-app',
  });
  assert.equal(p.category, 'project');
  assert.ok(p.entities.includes('DemoApp'));

  const w = parseMemoryLocally('我的代码风格偏好：优先使用简洁函数式写法和中文注释');
  assert.equal(w.category, 'workflow');
});

test('GraphStore CRUD, auto-linking, conflict superseding, and multi-hop Graph RAG', () => {
  const dir = makeTempDir();
  try {
    const store = new GraphStore(dir);

    const n1 = store.upsertNode({
      category: 'project',
      title: 'DemoApp 架构',
      content: 'DemoApp 是 Windows 端零依赖桌面工具，使用 WPF 与 csc.exe 编译。',
      entities: ['DemoApp', 'WPF', 'csc.exe'],
      workspace: '/workspace/demo-app',
    });

    const n2 = store.upsertNode({
      category: 'workflow',
      title: 'WPF 动画约定',
      content: '在 WPF 中避免使用 Storyboard，统一手工积分弹簧动画以保持丝滑手感。',
      entities: ['WPF', 'Spring'],
    });

    const n3 = store.upsertNode({
      category: 'correction',
      title: '禁止复用上游图标',
      content: '不要复用上游项目的名称或图标，必须保持 DemoApp 独立视觉。',
      entities: ['DemoApp', 'Upstream'],
      workspace: '/workspace/demo-app',
    });

    // Auto-linking should connect n1 <-> n2 (shared WPF) and n1 <-> n3 (shared DemoApp)
    const state = store.getState();
    assert.equal(state.totalActive, 3);
    assert.ok(state.totalEdges >= 2, `Expected >=2 auto edges, got ${state.totalEdges}`);

    // Multi-hop query mentioning only "Storyboard 弹簧动画" should reach n2 directly (hop 0)
    // and expand via shared WPF edge to n1 (hop 1)
    const graph = store.loadGraph();
    const res = retrieveSubgraph(graph, {
      query: 'Storyboard 弹簧动画',
      workspace: '/workspace/demo-app',
      topK: 5,
      maxHops: 2,
      minScore: 0.1,
    });
    const ids = res.nodes.map((n) => n.id);
    assert.ok(ids.includes(n2.node.id), 'Should retrieve direct seed node');
    assert.ok(ids.includes(n1.node.id), 'Should retrieve 1-hop connected project node via Graph RAG');
    assert.ok(res.promptBlock.includes('<memgraph_recalled_memories>'));

    // Conflict superseding test
    const oldPref = store.upsertNode({
      category: 'workflow',
      title: '包管理器偏好',
      content: '默认使用 npm 安装依赖',
      entities: ['npm'],
    });
    const correction = store.upsertNode({
      category: 'correction',
      title: '改用 pnpm',
      content: '不要再用 npm，以后统一使用 pnpm',
      entities: ['pnpm'],
      supersedesId: oldPref.node.id,
    });
    const updatedOld = store.getNode(oldPref.node.id);
    assert.equal(updatedOld.status, 'superseded');

    const activeQuery = retrieveSubgraph(store.loadGraph(), {
      query: '安装依赖 npm pnpm',
      topK: 5,
    });
    assert.ok(!activeQuery.nodes.some((n) => n.id === oldPref.node.id));
    assert.ok(activeQuery.nodes.some((n) => n.id === correction.node.id));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Bundled MCP server exposes MCP App entrypoints, UI resource, and memory tools over stdio', async () => {
  const dir = makeTempDir();
  const serverScript = path.join(rootDir, 'dist', 'mcp-server.mjs');

  const child = spawn(process.execPath, [serverScript, `--data-dir=${dir}`], {
    stdio: ['pipe', 'pipe', 'pipe'],
    cwd: path.dirname(serverScript),
    env: { ...process.env, CODEX_HOME: dir },
  });

  const pending = new Map();
  let buf = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve } = pending.get(msg.id);
        pending.delete(msg.id);
        resolve(msg);
      }
    }
  });

  let nextId = 1;
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`RPC timeout: ${method}`)), 5000);
      pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  try {
    const init = await rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(init.result.serverInfo.name, 'memgraph');

    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

    const toolsRes = await rpc('tools/list');
    const tools = toolsRes.result.tools;
    const openTool = tools.find((t) => t.name === 'open_memory_graph');
    assert.ok(openTool, 'open_memory_graph tool must be registered');
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://memgraph/app.html');
    const entrypoints = openTool._meta?.['openai/ui']?.entrypoints || [];
    assert.ok(entrypoints.some((e) => e.type === 'thread'));
    assert.ok(entrypoints.some((e) => e.type === 'global'));

    const appOnly = tools.find((t) => t.name === 'app_quick_add');
    assert.deepEqual(appOnly._meta?.ui?.visibility, ['app']);

    const readRes = await rpc('resources/read', { uri: 'ui://memgraph/app.html' });
    const content = readRes.result.contents[0];
    assert.equal(content.mimeType, 'text/html;profile=mcp-app');
    assert.ok(content.text.includes('个人记忆'));
    assert.ok(content.text.length < 10 * 1024 * 1024);

    // Quick add via app tool -> verify state update
    const added = await rpc('tools/call', {
      name: 'app_quick_add',
      arguments: { text: '将我的职业设为前端顾问' },
    });
    assert.equal(added.result.structuredContent.state.counts.user, 1);

    // Search via model tool
    const searched = await rpc('tools/call', {
      name: 'memory_search',
      arguments: { query: '前端顾问' },
    });
    assert.equal(searched.result.structuredContent.nodes.length, 1);

    const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
    const store = new GraphStore(dir);
    const a = path.join(dir, '甲', 'web');
    const b = path.join(dir, '乙', 'web');
    for (const root of [a, b]) {
      fs.mkdirSync(path.join(root, '.git'), { recursive: true });
      store.enqueuePendingNode({ workspace: root, category: 'project', content: '本项目安装依赖时检查锁文件' });
    }
    const workspace = path.join(a, 'src');
    const current = await call('memory_review', { action: 'list', workspace });
    assert.equal(current.structuredContent.pendingCount, 1);
    const approved = await call('memory_review', { action: 'approve_safe', workspace });
    assert.equal(approved.structuredContent.processed, 1);
    assert.equal(store.getState().pendingCount, 1);
    const other = await call('memory_upsert', {
      workspace: b, category: 'project', title: '依赖', content: '另一个项目指定使用 yarn',
    });
    const found = await call('memory_search', { workspace, query: '依赖 yarn' });
    assert.ok(found.structuredContent.nodes.some((n) => n.content.includes('锁文件')));
    assert.ok(!JSON.stringify(found).includes(other.structuredContent.node.id));
    const localOnly = await call('memory_search', { query: '' });
    assert.ok(localOnly.structuredContent.nodes.every((n) => n.scope === 'global'));

    const settings = await call('app_update_config', { embedding: { apiKey: 'test-key', provider: 'openai' } });
    assert.ok(!JSON.stringify(settings).includes('test-key'));
    const opened = await call('open_memory_graph', { workspace });
    assert.equal(opened.structuredContent.initialFocus.viewMode, 'dashboard');
    const graphView = await call('open_memory_graph', { workspace, viewMode: 'graph' });
    assert.equal(graphView.structuredContent.initialFocus.viewMode, 'graph');
    assert.equal(opened.structuredContent.initialFocus.workspace, a.replaceAll('\\', '/'));
    assert.equal(opened._meta.state.nodes.length, 3);
    assert.ok(!JSON.stringify(opened.structuredContent).includes('yarn'));
    assert.ok(!JSON.stringify(opened).includes('test-key'));
    await call('app_update_config', { embedding: { baseUrl: 'https://example.org' } });
    assert.equal(store.loadConfig().embedding.apiKey, '');
  } finally {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Conflict detector identifies replacement, polarity contradiction, near-duplicate, and respects project scope', () => {
  const dir = makeTempDir();
  try {
    const store = new GraphStore(dir);
    const npmNode = store.upsertNode({
      category: 'workflow',
      scope: 'global',
      title: '包管理器规范',
      content: '项目统一使用 npm 安装依赖',
      entities: ['npm', '包管理器'],
    }).node;

    const langNode = store.upsertNode({
      category: 'workflow',
      scope: 'global',
      title: '回复语言习惯',
      content: '回答一律使用简体中文输出',
      entities: ['中文', '回复风格'],
    }).node;

    const projANode = store.upsertNode({
      category: 'project',
      scope: 'project',
      workspace: 'C:/code/repo-a',
      title: 'Repo A 构建器',
      content: '本项目统一使用 webpack 打包',
      entities: ['webpack'],
    }).node;

    const graph = store.loadGraph();

    // 1. Replacement (mutually exclusive tool switch: npm -> pnpm)
    const cReplace = detectConflicts(graph, {
      category: 'correction',
      scope: 'global',
      title: '改用 pnpm',
      content: '以后不要用 npm，统一改用 pnpm 安装依赖',
      entities: ['npm', 'pnpm'],
    });
    assert.ok(cReplace.length > 0);
    assert.equal(cReplace[0].targetId, npmNode.id);
    assert.equal(cReplace[0].kind, 'replacement');
    assert.equal(cReplace[0].recommendedAction, 'override');

    // 2. Polarity contradiction
    const cContra = detectConflicts(graph, {
      category: 'correction',
      scope: 'global',
      title: '禁用中文回复',
      content: '不要使用中文回复，改为英文',
      entities: ['中文', '回复风格'],
    });
    assert.ok(cContra.length > 0);
    assert.equal(cContra[0].targetId, langNode.id);
    assert.ok(['replacement', 'contradiction'].includes(cContra[0].kind));

    // 3. Near duplicate
    const cDup = detectConflicts(graph, {
      category: 'workflow',
      scope: 'global',
      title: '包管理依赖习惯',
      content: '项目统一使用 npm 来安装管理前端依赖',
      entities: ['npm'],
    });
    assert.ok(cDup.length > 0);
    assert.equal(cDup[0].targetId, npmNode.id);
    assert.equal(cDup[0].kind, 'near_duplicate');
    assert.equal(cDup[0].recommendedAction, 'merge');

    // 4. Cross-project isolation: Repo B using vite should NOT conflict with Repo A using webpack
    const cCrossProj = detectConflicts(graph, {
      category: 'project',
      scope: 'project',
      workspace: 'C:/code/repo-b',
      title: 'Repo B 构建器',
      content: '本项目使用 vite 构建',
      entities: ['vite'],
    });
    assert.equal(cCrossProj.some((c) => c.targetId === projANode.id), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Inbox review lifecycle: approve, override, merge, dismiss fingerprint, and bulk approve_safe', () => {
  const dir = makeTempDir();
  try {
    const store = new GraphStore(dir);

    const existing = store.upsertNode({
      category: 'workflow',
      scope: 'global',
      title: '包管理器规范',
      content: '统一使用 npm 管理依赖',
      entities: ['npm'],
    }).node;

    // Enqueue 1 safe item + 1 conflicting item + 1 dismissable item
    const safePend = store.enqueuePendingNode({
      category: 'user',
      scope: 'global',
      title: '技术架构师',
      content: '我是一名全栈技术架构师，专注 AI 基础设施',
      entities: ['架构师', 'AI'],
    });
    assert.equal(safePend.action, 'pending');
    assert.equal(safePend.conflicts.length, 0);

    const conflictPend = store.enqueuePendingNode({
      category: 'correction',
      scope: 'global',
      title: '改用 pnpm',
      content: '以后不要再用 npm，全部改用 pnpm 管理依赖',
      entities: ['npm', 'pnpm'],
    });
    assert.equal(conflictPend.action, 'pending');
    assert.ok(conflictPend.conflicts.length > 0);
    assert.equal(conflictPend.conflicts[0].targetId, existing.id);

    const mergePend = store.enqueuePendingNode({
      category: 'workflow',
      scope: 'global',
      title: '补充依赖规范',
      content: '统一使用 npm 管理依赖并锁定 package-lock',
      entities: ['npm', 'package-lock'],
    });
    assert.equal(mergePend.action, 'pending');

    const dismissPend = store.enqueuePendingNode({
      category: 'workflow',
      scope: 'global',
      title: '临时测试偏好',
      content: '以后每次调试都打印完整堆栈',
      entities: ['调试'],
    });
    assert.equal(dismissPend.action, 'pending');

    // 1. Dismiss writes fingerprint so captureFromTurn will NOT re-capture it
    store.reviewPendingNode(dismissPend.node.id, { action: 'dismiss' });
    const reCapture = captureFromTurn(store, {
      userInput: '以后每次调试都打印完整堆栈',
    });
    assert.equal(reCapture.pending.length, 0);
    assert.equal(reCapture.captured.length, 0);

    // 2. Bulk approve_safe only approves conflict-free items, keeping conflict items pending
    const bulk = store.bulkReviewPending({ action: 'approve_safe' });
    assert.equal(bulk.processed, 1);
    assert.equal(bulk.remaining, 2);
    assert.equal(store.getNode(safePend.node.id).status, 'active');
    assert.equal(store.getNode(conflictPend.node.id).status, 'pending');

    // 3. Merge into existing active node
    const merged = store.reviewPendingNode(mergePend.node.id, {
      action: 'merge',
      targetId: existing.id,
    });
    assert.equal(merged.action, 'merged');
    assert.ok(store.getNode(existing.id).content.includes('package-lock'));
    assert.ok(store.getNode(existing.id).entities.includes('package-lock'));
    assert.equal(store.getNode(mergePend.node.id), null);

    // 4. Override supersedes old active node and creates overrides edge
    const overridden = store.reviewPendingNode(conflictPend.node.id, {
      action: 'override',
      targetId: existing.id,
    });
    assert.equal(overridden.action, 'overridden');
    assert.equal(store.getNode(conflictPend.node.id).status, 'active');
    assert.equal(store.getNode(existing.id).status, 'superseded');
    const stAfter = store.getState();
    assert.equal(stAfter.pendingCount, 0);
    assert.ok(
      stAfter.edges.some(
        (e) =>
          e.source === conflictPend.node.id &&
          e.target === existing.id &&
          e.relation === 'overrides'
      )
    );

  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP server exposes memory_review tool and emits conflict warning on memory_upsert', async () => {
  const dir = makeTempDir();
  const fakeHome = makeTempDir();
  const serverScript = path.join(rootDir, 'dist', 'mcp-server.mjs');
  const child = spawn(process.execPath, [serverScript], {
    env: { ...process.env, MEMGRAPH_DATA_DIR: dir, CODEX_HOME: fakeHome },
  });

  let buffer = '';
  const pendingReq = new Map();
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id && pendingReq.has(msg.id)) {
          pendingReq.get(msg.id)(msg);
          pendingReq.delete(msg.id);
        }
      } catch {
        // Ignore non-JSON lines
      }
    }
  });

  let reqId = 1;
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = reqId++;
      const timer = setTimeout(() => reject(new Error(`RPC timeout: ${method}`)), 5000);
      pendingReq.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  try {
    await rpc('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.1.0' },
    });

    const toolsRes = await rpc('tools/list');
    const toolNames = (toolsRes.result?.tools || []).map((t) => t.name);
    assert.ok(toolNames.includes('memory_review'));
    assert.ok(toolNames.includes('app_review_pending'));
    assert.ok(toolNames.includes('app_override_existing'));

    // Write initial rule
    await rpc('tools/call', {
      name: 'memory_upsert',
      arguments: {
        category: 'workflow',
        scope: 'global',
        title: '测试框架规范',
        content: '单元测试统一使用 Jest',
        entities: ['Jest', '单元测试'],
      },
    });

    // Write conflicting rule without supersedesId -> should return conflict hint
    const conflictWrite = await rpc('tools/call', {
      name: 'memory_upsert',
      arguments: {
        category: 'correction',
        scope: 'global',
        title: '改用 Vitest',
        content: '以后不要用 Jest，改用 Vitest 跑单元测试',
        entities: ['Jest', 'Vitest'],
      },
    });
    assert.ok(conflictWrite.result?.content?.[0]?.text.includes('冲突提示'));
    assert.ok((conflictWrite.result?.structuredContent?.conflicts || []).length > 0);

    // Seed a pending node and approve via memory_review
    const store = new GraphStore(dir);
    const p = store.enqueuePendingNode({
      category: 'user',
      scope: 'global',
      title: '前端专家',
      content: '我是资深前端架构师',
      entities: ['前端'],
    });
    const listRes = await rpc('tools/call', {
      name: 'memory_review',
      arguments: { action: 'list' },
    });
    assert.equal(listRes.result?.structuredContent?.pendingCount, 1);

    const approveRes = await rpc('tools/call', {
      name: 'memory_review',
      arguments: { action: 'approve', id: p.node.id },
    });
    assert.equal(approveRes.result?.structuredContent?.action, 'approved');
    assert.equal(store.getState().pendingCount, 0);
  } finally {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('Codex rules are indexed read-only and refreshed independently per repository', (t) => {
  const temp = makeTempDir();
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const store = new GraphStore(path.join(temp, 'data'));
  const sync = new NativeMemorySync(store, { homeDir: temp });
  const a = path.join(temp, 'alpha', 'web');
  const b = path.join(temp, 'beta', 'web');
  for (const root of [a, b]) fs.mkdirSync(root, { recursive: true });
  const globalRules = '- 使用中文答复\n- password=fixture-secret';
  const baseRules = '- 使用 npm 安装依赖';
  fs.writeFileSync(path.join(temp, 'AGENTS.md'), globalRules);
  fs.writeFileSync(path.join(a, 'AGENTS.md'), baseRules);
  fs.writeFileSync(path.join(b, 'AGENTS.md'), '- 使用 yarn 安装依赖');
  const refresh = (...extraWorkspaces) => sync.syncFromDisk({ extraWorkspaces });
  assert.equal(refresh(a, b).imported, 3);
  assert.equal(refresh(a).imported, 0);
  assert.ok(!JSON.stringify(store.loadGraph()).includes('fixture-secret'));

  fs.writeFileSync(path.join(a, 'AGENTS.override.md'), '- 使用 pnpm 安装依赖');
  assert.deepEqual(refresh(a), { imported: 1, removed: 1 });
  assert.ok(store.getState().nodes.some((n) => n.content.includes('yarn')));
  assert.ok(store.getState().nodes.some((n) => n.content.includes('pnpm')));
  assert.equal(fs.readFileSync(path.join(a, 'AGENTS.md'), 'utf8'), baseRules);
  fs.unlinkSync(path.join(a, 'AGENTS.override.md'));
  assert.equal(refresh(a).removed, 1);
  fs.unlinkSync(path.join(b, 'AGENTS.md'));
  assert.equal(refresh(b).removed, 1);
  assert.equal(store.getState().totalActive, 2);
  assert.equal(fs.readFileSync(path.join(temp, 'AGENTS.md'), 'utf8'), globalRules);
});

test('an unreadable local graph cannot be overwritten by the automatic rule index', (t) => {
  const temp = makeTempDir();
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const store = new GraphStore(temp);
  const sync = new NativeMemorySync(store, { homeDir: temp });
  fs.writeFileSync(store.graphPath, '{"nodes":[');
  assert.throws(() => sync.syncFromDisk(), SyntaxError);
  assert.equal(fs.readFileSync(store.graphPath, 'utf8'), '{"nodes":[');
});

test('concurrent packaged hooks write to the same local graph without losing candidates', async (t) => {
  const home = makeTempDir();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const store = new GraphStore(path.join(home, 'memgraph'));
  const env = { ...process.env, CODEX_HOME: home, MEMGRAPH_DATA_DIR: '' };
  await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(rootDir, 'dist', 'hook.mjs')], { env });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error('hook exit ' + code)));
    child.stdin.end(JSON.stringify({
      hook_event_name: 'UserPromptSubmit', session_id: 'session-' + i, turn_id: '1',
      cwd: path.join(home, 'team-' + i, 'web'), prompt: '请记住，本仓库以后必须用 pnpm 安装依赖。',
    }));
  })));
  assert.equal(store.getState().pendingCount, 8);
});
