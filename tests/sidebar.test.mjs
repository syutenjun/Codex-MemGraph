import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const { DatabaseSync } = isBuiltin('node:sqlite') ? await import('node:sqlite') : {};
const script = fileURLToPath(new URL('../scripts/sidebar.mjs', import.meta.url));
const entry = 'mcp:["mcp-global","memgraph","open_memory_graph","global"]';
const layout = 'inline-sidebar-customization-state-by-account-id-v2';
const cache = 'mcp-global-entrypoints-v3';
const scope = 'electron-owner-atoms:example';
const app = {
  pluginId: 'memgraph@memgraph-local', server: 'memgraph', resourceUri: 'ui://memgraph/app.html',
  tool: { name: 'open_memory_graph', _meta: { 'openai/ui': { entrypoints: [{ type: 'global' }] } } },
};

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'memgraph-sidebar-'));
  const db = new DatabaseSync(path.join(home, '.codex-global-state.sqlite'));
  t.after(() => {
    db.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  db.exec(`PRAGMA user_version = 1;
    CREATE TABLE settings(scope TEXT, key TEXT, value TEXT, PRIMARY KEY(scope,key)) WITHOUT ROWID`);
  const put = (key, value, owner = scope) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?, ?)')
    .run(owner, key, JSON.stringify(value));
  const run = arg => spawnSync(process.execPath, [script, arg], {
    env: { ...process.env, CODEX_HOME: home }, encoding: 'utf8',
  });
  const rows = () => db.prepare('SELECT * FROM settings ORDER BY scope,key').all();
  const read = () => JSON.parse(db.prepare('SELECT value FROM settings WHERE scope=? AND key=?').get(scope, layout).value);
  put(cache, { '["user","account","local"]': [app] });
  put('unrelated', { keep: true });
  return { put, run, rows, read };
}

test('a new local pin survives reopening and changes only the desktop visibility preference', { skip: !DatabaseSync }, t => {
  const { run, rows, read } = fixture(t);
  const before = rows();
  assert.equal(run('--status').status, 0);
  assert.deepEqual(rows(), before);
  assert.equal(run('--pin').status, 0);
  assert.deepEqual(read(), { version: 2, orderByAccountId: {}, visibilityByAccountId: { account: { [entry]: true } } });
  assert.deepEqual(rows().filter(row => row.key !== layout), before);
  const pinned = rows();
  assert.equal(run('--pin').status, 0);
  assert.deepEqual(rows(), pinned);
});

test('pinning and unpinning preserve other destinations, order and profiles', { skip: !DatabaseSync }, t => {
  const { put, run, rows, read } = fixture(t);
  const initial = {
    version: 2, orderByAccountId: { account: ['builtin:projects', 'builtin:library'] },
    visibilityByAccountId: { account: { 'builtin:projects': true, 'builtin:library': false }, other: { a: true } },
  };
  put(layout, initial);
  put(layout, { version: 2, visibilityByAccountId: {} }, 'electron-owner-atoms:other');
  const before = rows();
  assert.equal(run('--pin').status, 0);
  assert.deepEqual(read().visibilityByAccountId.account, { ...initial.visibilityByAccountId.account, [entry]: true });
  assert.equal(run('--unpin').status, 0);
  assert.deepEqual(rows(), before);
});

test('ambiguous profiles, synchronized layouts, unsupported state and full sidebars are left untouched', { skip: !DatabaseSync }, t => {
  const { put, run, rows } = fixture(t);
  const blocked = () => {
    const before = rows();
    assert.notEqual(run('--pin').status, 0);
    assert.deepEqual(rows(), before);
  };
  put(layout, { version: 4 });
  blocked();
  put(layout, { version: 2, visibilityByAccountId: { account: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i, true])) } });
  blocked();
  put(layout, { version: 2, visibilityByAccountId: {} });
  put('sidebar-customization-snapshots-v2', { '["account","user"]': { order: [], pinOverrides: {} } });
  blocked();
  put('sidebar-customization-snapshots-v2', {});
  put(cache, { '["user","account","local"]': [app], '["user2","account2","local"]': [] });
  blocked();
  put(cache, { '["user","account","local"]': [{ ...app, pluginId: 'different@marketplace' }] });
  blocked();
  put(cache, { '["user","account","local"]': [] });
  blocked();
  put(cache, {});
  blocked();
});
