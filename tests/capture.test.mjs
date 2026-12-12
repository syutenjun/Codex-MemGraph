import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { captureFromTurn, extractHighSignalMemories } from '../src/engine/auto-capture.mjs';
import { parseMemoryLocally } from '../src/engine/external-ai.mjs';
import { GraphStore } from '../src/engine/graph-store.mjs';

const workspace = '/projects/memgraph';
const decision = '采用独立图谱存储，AGENTS.md 仅做只读索引。因为 Codex 原生记忆由宿主自动生成和维护，直接修改存在被覆盖的风险';
const experience = 'Windows 下 Codex Hook 使用 %PLUGIN_ROOT% 无法正确解析，使用 ${PLUGIN_ROOT} 可以正常执行。已在 Codex CLI 0.158.0 验证';
const extract = (text) => extractHighSignalMemories(text, { workspace });

test('quick add recognizes choices and verified fixes, respecting an explicit category', () => {
  assert.equal(parseMemoryLocally(decision).category, 'decision');
  assert.equal(parseMemoryLocally(experience).category, 'experience');
  assert.equal(parseMemoryLocally('请记住，我们决定改用 SQLite，因为要避免外部依赖。').category, 'decision');
  assert.equal(parseMemoryLocally('经验：经验证，先编译再启动可以解决缓存问题。').category, 'experience');
  assert.equal(parseMemoryLocally(decision, { defaultCategory: 'project' }).category, 'project');
});

test('capture retains the rationale and verification details as two reviewable items', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'memgraph-capture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new GraphStore(dir);
  const userInput = `决策：${decision}。\n经验：${experience}。`;
  const { pending, captured } = captureFromTurn(store, { userInput, workspace });
  assert.equal(captured.length, 0);
  assert.equal(store.getState().totalActive, 0);
  assert.equal(store.getState().pendingCount, 2);
  assert.deepEqual(pending.map((n) => [n.category, n.importance, n.scope, n.workspace, n.content]), [
    ['decision', 4, 'project', workspace, `决策：${decision}`],
    ['experience', 3, 'global', '', `经验：${experience}`],
  ]);
  assert.equal(captureFromTurn(store, { userInput, workspace }).pending.length, 0);
});

test('decision and experience signals support explicit project and global scope', () => {
  for (const [text, category, scope] of [
    ['请记住，我们决定使用 SQLite，因为需要离线部署。', 'decision', 'project'],
    ['全局决策：所有项目统一采用本地缓存。', 'decision', 'global'],
    ['本仓库经验：经验证，重建索引可恢复搜索。', 'experience', 'project'],
    ['经验：经验证，重建索引可恢复搜索。', 'experience', 'global'],
    ['We decided to keep SQLite because it runs offline.', 'decision', 'project'],
    ['Global: We decided to format reports in Markdown.', 'decision', 'global'],
    ['经验：如果打包时报错，经验证，清理缓存再重新打包可以恢复。', 'experience', 'global'],
    ['Lesson learned: In this repo run the build before tests.', 'experience', 'project'],
    ['We verified that rebuilding the index restores search.', 'experience', 'global'],
  ]) {
    assert.deepEqual(extract(text).map((n) => [n.category, n.scope]), [[category, scope]], text);
  }
});

test('questions, tentative suggestions, debugging and secrets stay out of the inbox', () => {
  for (const text of [
    '我们决定用哪种数据库？',
    '建议我们决定采用 SQLite，因为它比较简单。',
    '我们决定临时打开日志看看效果。',
    '经验证，刚才的调试命令又报错了。',
    '经验：经验证，使用 token=private-value 可以访问接口。',
    '请记住，我们决定使用密码：private-value。',
    'Have we decided to use SQLite?',
    'Decision: use SQLite for now.',
  ]) {
    assert.deepEqual(extract(text), [], text);
  }
});

test('existing profile, workflow, project and explicit correction signals still apply', () => {
  for (const [text, category] of [
    ['我是一名前端工程师，负责设计系统。', 'user'],
    ['我喜欢用中文写测试说明。', 'workflow'],
    ['本项目使用 React 和 TypeScript。', 'project'],
    ['请记住，本仓库以后必须用 pnpm 安装依赖。', 'correction'],
    ['我们决定以后不要再自动执行 git push。', 'correction'],
    ['纠正：我们决定的构建工具是 Vite。', 'correction'],
  ]) {
    assert.deepEqual(extract(text).map((n) => n.category), [category], text);
  }
});
