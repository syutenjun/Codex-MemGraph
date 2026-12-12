import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { GraphStore } from '../src/engine/graph-store.mjs';

const src = fileURLToPath(new URL('../src/', import.meta.url));

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memgraph-storage-')));
  const original = path.join(home, 'memgraph');
  const env = { CODEX_HOME: home, MEMGRAPH_DATA_DIR: '' };
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()));
    fs.rmSync(home, { recursive: true, force: true });
  });
  async function connect(override = '', args = []) {
    const client = new Client({ name: 'memgraph-storage', version: '1.0.0' });
    clients.push(client);
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['mcp-server.mjs', ...args], cwd: src,
      env: { ...env, MEMGRAPH_DATA_DIR: override },
    }));
    return async (name, params = {}) => {
      const response = await client.callTool({ name, arguments: params });
      if (response.isError) throw new Error(response.content[0].text);
      return response.structuredContent;
    };
  }
  function submit(prompt, session_id) {
    const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: home, session_id, prompt });
    return JSON.parse(execFileSync(process.execPath, ['hook.mjs'], {
      cwd: src, env: { ...process.env, ...env }, input, encoding: 'utf8',
    }));
  }
  return { home, original, connect, submit };
}

test('changing location copies only MemGraph data, including session deduplication, and redirects live servers and hooks', async (t) => {
  const { home, original, connect, submit } = fixture(t);
  const [call, peer] = await Promise.all([connect(), connect()]);
  const { state: before } = await call('app_update_config', {
    maxInjectNodes: 4, nativeSync: { enabled: false }, embedding: { apiKey: 'local-test-key' },
  });
  assert.equal(before.dataDir, original);
  assert.equal(before.dataDirSource, 'default');
  await call('memory_upsert', { category: 'experience', title: 'SQLite WAL', content: '测试通过' });
  assert.match(submit('SQLite WAL', 'one').hookSpecificOutput.additionalContext, /测试通过/);
  const [session] = fs.readdirSync(path.join(original, 'sessions'));
  fs.writeFileSync(path.join(original, 'sessions', 'notes.json'), '{}');
  fs.writeFileSync(path.join(original, 'personal.txt'), 'private');
  const files = ['config.json', 'graph.json', 'events.jsonl', 'hook-status.json', path.join('sessions', session)];
  const source = (name) => fs.readFileSync(path.join(original, name), 'utf8');
  const snapshot = files.map(source);

  const dataDir = path.join(home, '新位置', 'my memories');
  const { state } = await call('app_update_config', { dataDir, uiTheme: 'dark' });
  assert.equal(state.dataDirSource, 'custom');
  assert.equal(state.dataDir, dataDir);
  assert.equal(state.totalActive, 1);
  assert.equal(state.config.uiTheme, 'dark');
  assert.equal(state.config.maxInjectNodes, 4);
  assert.equal(state.hookStatus.totalInjections, 1);
  assert.ok(!JSON.stringify(state).includes('local-test-key'));
  assert.equal(new GraphStore(dataDir).loadConfig().embedding.apiKey, 'local-test-key');
  assert.ok(!Object.hasOwn(state.config, 'dataDir'));
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'sessions')), [session]);
  assert.ok(!fs.existsSync(path.join(dataDir, 'personal.txt')));
  for (const file of files.slice(1)) assert.equal(fs.readFileSync(path.join(dataDir, file), 'utf8'), source(file));
  assert.deepEqual(submit('SQLite WAL', 'one'), {});
  await peer('memory_upsert', { category: 'workflow', title: 'Prettier', content: '格式化代码' });
  assert.match(submit('Prettier', 'two').hookSpecificOutput.additionalContext, /格式化代码/);
  submit('请记住，本仓库以后必须用 pnpm 安装依赖。', 'three');
  const restarted = await connect();
  for (const request of [call, peer, restarted]) {
    const { state: active } = await request('app_get_state');
    assert.equal(active.dataDir, dataDir);
    assert.equal(active.totalActive, 2);
    assert.equal(active.pendingCount, 1);
  }
  assert.deepEqual(files.map(source), snapshot);
  const empty = path.join(home, 'empty');
  fs.mkdirSync(empty);
  await call('app_update_config', { dataDir: empty });
  const { state: unchanged } = await peer('app_update_config', { dataDir: empty });
  assert.equal(unchanged.dataDir, empty);
  assert.equal(unchanged.totalActive, 2);
});

test('CLI and environment overrides outrank the saved location and make only the directory read-only', async (t) => {
  const { home, connect } = fixture(t);
  const custom = path.join(home, 'custom');
  const call = await connect();
  await call('app_update_config', { dataDir: custom });
  const env = path.join(home, 'environment');
  const cli = path.join(home, 'argument');
  for (const [dataDirSource, expected, args] of [['cli', cli, ['--data-dir=' + cli]], ['env', env, []]]) {
    const request = await connect(env, args);
    const { state } = await request('app_update_config', { autoCapture: false });
    assert.equal(state.dataDir, expected);
    assert.equal(state.dataDirSource, dataDirSource);
    assert.equal(state.config.autoCapture, false);
    await assert.rejects(request('app_update_config', { dataDir: path.join(home, 'blocked') }), /启动参数|环境变量/);
  }
  assert.equal((await call('app_get_state')).state.dataDir, custom);
});

test('invalid, nonempty or nested paths do not change the active memory or configuration', async (t) => {
  const { home, original, connect } = fixture(t);
  const call = await connect();
  await call('app_update_config', { maxInjectNodes: 3 });
  const taken = path.join(home, 'taken');
  fs.mkdirSync(taken);
  const file = path.join(taken, 'graph.json');
  fs.writeFileSync(file, 'occupied');
  for (const dataDir of [
    '', 'relative', '//host/share/path', taken, file,
    path.join(original, 'child'), path.join(home, 'memgraph-location.json'),
  ]) {
    await assert.rejects(call('app_update_config', { dataDir, maxInjectNodes: 9 }), /目录|路径/);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), 'occupied');
  assert.deepEqual(fs.readdirSync(taken), ['graph.json']);
  const { state } = await call('app_get_state');
  assert.equal(state.dataDir, original);
  assert.equal(state.config.maxInjectNodes, 3);
});

test('links cannot redirect the target or supply unrelated session files', async (t) => {
  const { home, original, connect } = fixture(t);
  const taken = path.join(home, 'taken');
  const linked = path.join(home, 'linked');
  fs.mkdirSync(taken);
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    fs.symlinkSync(taken, linked, kind);
  } catch (error) {
    if (error.code === 'EPERM') return t.skip('Creating directory links requires additional permissions.');
    throw error;
  }
  const call = await connect();
  for (const dataDir of [linked, path.join(linked, 'child')]) {
    await assert.rejects(call('app_update_config', { dataDir }), /符号链接/);
  }
  fs.symlinkSync(taken, path.join(original, 'sessions'), kind);
  await assert.rejects(call('app_update_config', { dataDir: path.join(home, 'proposed') }), /会话目录/);
  assert.deepEqual(fs.readdirSync(taken), []);
});

test('a failed validation leaves the original data and the active location untouched', async (t) => {
  const { home, original, connect } = fixture(t);
  const call = await connect();
  const dataDir = path.join(home, 'empty');
  fs.mkdirSync(dataDir);
  const graph = path.join(original, 'graph.json');
  fs.writeFileSync(graph, '{"nodes":[');
  await assert.rejects(call('app_update_config', { dataDir, uiTheme: 'light' }));
  assert.equal(fs.readFileSync(graph, 'utf8'), '{"nodes":[');
  assert.deepEqual(fs.readdirSync(dataDir), []);
  assert.ok(!fs.existsSync(path.join(home, 'memgraph-location.json')));
});

test('partial writes and failed renames leave no temporary credentials and preserve the previous config', (t) => {
  const { original } = fixture(t);
  const store = new GraphStore(original);
  store.saveConfig({ uiTheme: 'dark' });
  const before = fs.readFileSync(store.configPath, 'utf8');
  if (process.platform !== 'win32') assert.equal(fs.statSync(store.configPath).mode & 0o077, 0);
  for (const method of ['writeFileSync', 'renameSync']) {
    const write = fs.writeFileSync;
    const fault = t.mock.method(fs, method, (...args) => {
      if (method === 'writeFileSync') write(...args);
      throw new Error('storage fault');
    });
    assert.throws(() => store.saveConfig({ embedding: { apiKey: 'test-credential' } }), /storage fault/);
    fault.mock.restore();
    assert.deepEqual(fs.readdirSync(original), ['config.json']);
    assert.equal(fs.readFileSync(store.configPath, 'utf8'), before);
  }
});

test('long-running migrations keep their lock while an exited owner permits recovery', (t) => {
  const { original } = fixture(t);
  const store = new GraphStore(original);
  const lock = store.graphPath + '.lock';
  const old = new Date(Date.now() - 60000);
  store.withLock(() => {
    fs.utimesSync(lock, old, old);
    const peer = new GraphStore(original);
    assert.throws(() => peer.withLock(() => {}), { code: 'EEXIST' });
  });
  const deadOwner = execFileSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }).trim();
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, deadOwner), '');
  fs.utimesSync(lock, old, old);
  assert.equal(store.withLock(() => 'recovered'), 'recovered');
  assert.ok(!fs.existsSync(lock));
});
