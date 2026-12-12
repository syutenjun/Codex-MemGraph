import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { GraphStore } from '../src/engine/graph-store.mjs';
import { InboxStore } from '../src/engine/inbox-store.mjs';
import { workspaceKey } from '../src/engine/schema.mjs';

const script = fileURLToPath(new URL('../src/hook.mjs', import.meta.url));

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'memgraph-hooks-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const dataDir = path.join(temp, 'plugin data');
  const store = new GraphStore(dataDir);
  const workspace = path.join(temp, '甲', 'web');
  const other = path.join(temp, '乙', 'web');
  for (const root of [workspace, other]) {
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src'));
  }
  const run = (event, fields) => {
    const payload = { hook_event_name: event, session_id: 'one', cwd: path.join(workspace, 'src'), ...fields };
    return JSON.parse(execFileSync(process.execPath, [script], {
      env: { ...process.env, MEMGRAPH_DATA_DIR: dataDir, CODEX_HOME: temp },
      input: JSON.stringify(payload),
      encoding: 'utf8',
    }));
  };
  const submit = (prompt, fields) => run('UserPromptSubmit', { turn_id: 'turn-1', prompt, ...fields });
  const start = (source) => run('SessionStart', { source });
  return { store, workspace, other, start, submit };
}

test('SessionStart restores scoped context after compaction and skips native rules', (t) => {
  const { store, workspace, other, start, submit } = fixture(t);
  fs.writeFileSync(path.join(workspace, 'AGENTS.md'), '- 原生规则使用独立的检查命令。\n');
  store.upsertNode({ category: 'user', content: '喜欢中文回复' });
  store.upsertNode({ category: 'correction', workspace, content: '用 pnpm 安装依赖' });
  store.upsertNode({ category: 'correction', workspace: other, content: '用 yarn 安装依赖' });

  const { hookSpecificOutput: first } = start('startup');
  assert.equal(first.hookEventName, 'SessionStart');
  assert.match(first.additionalContext, /中文回复/);
  assert.match(first.additionalContext, /pnpm/);
  assert.ok(store.loadGraph().nodes.some((node) => node.source === 'native_md'));
  assert.doesNotMatch(first.additionalContext, /yarn|原生规则/);
  assert.deepEqual(submit('安装依赖'), {});
  const restored = start('compact').hookSpecificOutput;
  assert.match(restored.additionalContext, /pnpm/);
  assert.deepEqual(submit('安装依赖'), {});

  const status = new InboxStore(store.dataDir).loadHookStatus();
  assert.ok(status.lastSessionStartAt && status.lastUserPromptSubmitAt);
  assert.equal(status.totalInjections, 4);
});

test('Prompt recall deduplicates node versions independently per session and workspace', (t) => {
  const { store, other, submit } = fixture(t);
  const { node } = store.upsertNode({ category: 'workflow', title: 'React 测试', content: 'React 测试使用 Vitest' });
  const query = 'React 测试';
  const { hookSpecificOutput: first } = submit(query);
  assert.equal(first.hookEventName, 'UserPromptSubmit');
  assert.match(first.additionalContext, /Vitest/);
  assert.deepEqual(submit(query, { turn_id: 'turn-2' }), {});
  assert.match(submit(query, { session_id: 'two' }).hookSpecificOutput.additionalContext, /Vitest/);
  assert.match(submit(query, { cwd: other }).hookSpecificOutput.additionalContext, /Vitest/);
  store.updateNode(node.id, { content: 'React 测试使用 Jest' });
  assert.match(submit(query).hookSpecificOutput.additionalContext, /使用 Jest/);
});

test('Explicit user preferences enter the inbox once and only approved items are recalled', (t) => {
  const { store, workspace, submit } = fixture(t);
  const directive = '请记住，这个项目以后必须用 pnpm 安装依赖。';
  assert.deepEqual(submit(directive), {});
  assert.deepEqual(submit(directive), {});
  assert.deepEqual(submit('帮我看一下这个文件怎么回事'), {});
  assert.deepEqual(submit('请记住，以后使用 password=local-test'), {});

  const { nodes } = store.loadGraph();
  assert.equal(nodes.length, 1);
  const [item] = nodes;
  assert.equal(item.status, 'pending');
  assert.equal(item.scope, 'project');
  assert.equal(workspaceKey(item.workspace), workspaceKey(workspace));
  assert.deepEqual(submit('安装依赖'), {});
  store.reviewPendingNode(item.id, { action: 'approve' });
  assert.match(submit('安装依赖').hookSpecificOutput.additionalContext, /pnpm/);
});

test('Decisions and supporting experience survive review, recall and a later change of decision', (t) => {
  const { store, other, start, submit } = fixture(t);
  const approve = (node) => store.reviewPendingNode(node.id, { action: 'approve' });
  submit('经验：本项目的 CI 使用 npm 安装依赖时出现锁文件冲突。');
  const [experience] = store.getState().pendingNodes;
  approve(experience);
  submit('决策：CI 改用 pnpm 安装依赖。因为需要锁定依赖版本。');
  const [decision] = store.getState().pendingNodes;
  assert.deepEqual(decision.pendingMeta.conflicts, []);
  approve(decision);
  store.createEdge({ source: decision.id, target: experience.id, relation: 'derived_from' });
  assert.equal(store.getState().totalEdges, 1);
  const recalled = start('compact').hookSpecificOutput.additionalContext;
  assert.match(recalled, /\[决策·.*因为需要锁定依赖版本/);
  assert.match(recalled, /\[经验·.*锁文件冲突/);
  assert.match(recalled, /--\(依据\)-->/);
  assert.deepEqual(submit('CI 安装依赖', { cwd: other }), {});

  submit('决策：CI 改用 yarn 安装依赖。');
  const [next] = store.getState().pendingNodes;
  assert.deepEqual(next.pendingMeta.conflicts.map((c) => c.targetId), [decision.id]);
  store.reviewPendingNode(next.id, { action: 'override', targetId: decision.id });
  const updated = start('compact').hookSpecificOutput.additionalContext;
  assert.match(updated, /yarn/);
  assert.doesNotMatch(updated, /pnpm/);
  assert.match(updated, /锁文件冲突/);
});

test('Capture and injection switches operate independently, the master switch disables both', (t) => {
  const { store, submit } = fixture(t);
  store.upsertNode({ category: 'workflow', content: '中文测试说明使用 Markdown' });
  store.saveConfig({ autoInject: false });
  assert.deepEqual(submit('我喜欢用中文写测试说明。'), {});
  assert.equal(store.getState().pendingNodes[0].scope, 'global');

  store.saveConfig({ enabled: false, autoInject: true });
  assert.deepEqual(submit('我偏好 Markdown 表格布局。'), {});
  store.saveConfig({ enabled: true, autoCapture: false });
  assert.match(submit('我偏好 Markdown 表格布局。').hookSpecificOutput.additionalContext, /Markdown/);
  assert.equal(store.getState().pendingNodes.length, 1);
});
