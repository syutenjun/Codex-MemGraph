import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isBuiltin } from 'node:module';

const LAYOUT = 'inline-sidebar-customization-state-by-account-id-v2';
const SNAPSHOTS = 'sidebar-customization-snapshots-v2';
const HOME = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const record = value => value && typeof value === 'object' && !Array.isArray(value);

// Desktop stores global entrypoints per [user, account, host] and pins per account.
// Use the desktop's own scope. Never guess which of several profiles to modify.
function localProfile(db) {
  const profiles = [];
  const rows = db.prepare(`
    SELECT scope, value FROM settings
    WHERE scope GLOB 'electron-owner-atoms:*' AND key = 'mcp-global-entrypoints-v3'
  `).all();
  for (const { scope, value } of rows) {
    for (const [key, entries] of Object.entries(JSON.parse(value))) {
      const [user, account, host] = JSON.parse(key);
      if (host === 'local' && typeof user === 'string' && typeof account === 'string' && user && account) {
        profiles.push({ scope, account, user, entries });
      }
    }
  }
  if (profiles.length > 1) throw new Error('发现多个桌面账号，请在目标账号的侧栏中单独固定「个人记忆」。');
  const entry = profiles[0]?.entries.find(item =>
    item.server === 'memgraph' && item.pluginId === 'memgraph@memgraph-local' &&
    item.tool?.name === 'open_memory_graph' && item.resourceUri === 'ui://memgraph/app.html' &&
    item.tool._meta?.['openai/ui']?.entrypoints?.some(point => point.type === 'global'));
  if (!entry) throw new Error('请先在桌面端打开一次 MemGraph，再运行 node scripts/sidebar.mjs --pin。');
  return { ...profiles[0], id: 'mcp:' + JSON.stringify(['mcp-global', entry.server, entry.tool.name, 'global']) };
}

function update(db, action) {
  if (db.prepare('PRAGMA user_version').get().user_version !== 1) throw new Error('暂不支持此版本的桌面偏好格式。');
  const { scope, account, user, id } = localProfile(db);
  const row = db.prepare('SELECT value FROM settings WHERE scope = ? AND key = ?');
  const snapshots = JSON.parse(row.get(scope, SNAPSHOTS)?.value ?? '{}');
  if (snapshots[JSON.stringify([account, user])] != null) {
    throw new Error('当前账号使用同步的侧栏布局，请在桌面端的自定义边栏中修改。');
  }
  const raw = row.get(scope, LAYOUT)?.value;
  const state = raw === undefined
    ? { version: 2, orderByAccountId: {}, visibilityByAccountId: {} }
    : JSON.parse(raw);
  const visible = state.visibilityByAccountId;
  const pins = visible?.[account] ?? {};
  const orders = state.orderByAccountId ?? {};
  if (state.version !== 2 || !record(visible) || !record(orders) ||
      !Object.values(orders).every(order => Array.isArray(order) && order.every(key => typeof key === 'string')) ||
      !Object.values(visible).every(map => record(map) && Object.values(map).every(flag => typeof flag === 'boolean'))) {
    throw new Error('无法识别本机侧栏布局，已保留原设置。');
  }

  if (action === '--status') return pins[id] ? '本地固定偏好已开启' : '本地固定偏好未开启';
  if (action === '--pin') {
    if (pins[id]) return '本地固定偏好已开启';
    if (Object.values(pins).filter(Boolean).length >= 8) throw new Error('侧栏已固定 8 项，请先腾出一个位置。');
    pins[id] = true;
    visible[account] = pins;
  } else {
    if (!pins[id]) return '本地固定偏好未开启';
    delete pins[id];
    if (!Object.keys(pins).length) delete visible[account];
  }

  db.prepare(`
    INSERT INTO settings (scope, key, value) VALUES (?, ?, ?)
    ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value
  `).run(scope, LAYOUT, JSON.stringify(state));
  return action === '--pin' ? '已写入固定偏好' : '已撤销固定偏好';
}

async function main(action) {
  if (!['--pin', '--unpin', '--status'].includes(action)) throw new Error('用法：node scripts/sidebar.mjs --pin | --unpin | --status');
  if (!isBuiltin('node:sqlite')) throw new Error('固定侧栏需要支持 node:sqlite 的 Node.js 22.13 或更高版本。');
  const { DatabaseSync } = await import('node:sqlite');
  const file = path.join(HOME, '.codex-global-state.sqlite');
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error('找不到 Codex 桌面端的本地偏好文件。');
  const readOnly = action === '--status';
  const db = new DatabaseSync(file, { readOnly });
  try {
    db.exec('PRAGMA busy_timeout = 3000');
    db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
    const result = update(db, action);
    db.exec('COMMIT');
    console.log('MemGraph · 个人记忆 — ' + result);
  } finally {
    db.close();
  }
}

main(process.argv[2]).catch(error => {
  console.error('MemGraph — ' + error.message);
  process.exitCode = 1;
});
