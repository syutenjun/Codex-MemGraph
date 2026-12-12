import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
export { codexHome, resolveDataDir } from './storage.mjs';

export const CATEGORIES = {
  workflow: {
    id: 'workflow',
    label: '工作流',
    enLabel: 'Workflow',
    description: '编码习惯、协作流程、回答风格、工具链与常用工作流偏好',
    defaultImportance: 3,
    accent: '#38bdf8',
  },
  user: {
    id: 'user',
    label: '用户',
    enLabel: 'User',
    description: '职业身份、专业背景、语言偏好、长期目标与个人画像',
    defaultImportance: 4,
    accent: '#2dd4bf',
  },
  project: {
    id: 'project',
    label: '项目',
    enLabel: 'Project',
    description: '代码库结构、技术栈约束、部署约定与特定项目的长期背景',
    defaultImportance: 3,
    accent: '#a78bfa',
  },
  correction: {
    id: 'correction',
    label: '纠正',
    enLabel: 'Correction',
    description: '用户明确纠正过的错误行为与必须遵守的高优先级红线',
    defaultImportance: 5,
    accent: '#fb7185',
  },
  decision: {
    id: 'decision',
    label: '决策',
    enLabel: 'Decision',
    description: '已经确定的方案、选择理由和放弃其他方案的原因',
    defaultImportance: 4,
    accent: '#fb923c',
  },
  experience: {
    id: 'experience',
    label: '经验',
    enLabel: 'Experience',
    description: '实践中遇到的问题、验证过的解决办法和适用条件',
    defaultImportance: 3,
    accent: '#facc15',
  },
};

export const CATEGORY_IDS = Object.keys(CATEGORIES);

export const NODE_STATUSES = ['active', 'pending', 'superseded', 'archived'];

export const RELATION_TYPES = [
  'relates_to',
  'uses',
  'prefers',
  'belongs_to',
  'depends_on',
  'overrides',
  'derived_from',
  'fixes',
];

export const RELATION_LABELS = {
  relates_to: '关联',
  uses: '使用',
  prefers: '偏好',
  belongs_to: '属于',
  depends_on: '依赖',
  overrides: '覆盖纠正',
  derived_from: '依据',
  fixes: '修正',
};

export function createDefaultConfig() {
  return {
    enabled: true,
    uiTheme: 'auto', // 'auto' | 'dark' | 'light'
    autoInject: true,
    autoCapture: true,
    maxInjectNodes: 6,
    maxHops: 2,
    minScore: 0.14,
    inbox: {
      enabled: true,
      routeAutoCapture: true,
      detectConflictsOnWrite: true,
      maxPending: 30,
    },
    nativeSync: {
      enabled: true,
    },
    embedding: {
      enabled: false,
      provider: 'ollama', // 'ollama' | 'openai' | 'gemini'
      baseUrl: 'http://localhost:11434',
      model: 'nomic-embed-text',
      apiKey: '',
    },
  };
}

export function createEmptyGraph() {
  const now = new Date().toISOString();
  return {
    version: 1,
    updatedAt: now,
    nodes: [],
    edges: [],
    dismissedHashes: [],
  };
}

export function normalizeCategory(cat) {
  if (!cat) return 'user';
  const raw = String(cat).trim().toLowerCase();
  if (CATEGORY_IDS.includes(raw)) return raw;
  if (raw.includes('决策')) return 'decision';
  if (raw.includes('经验')) return 'experience';
  if (raw.includes('工作') || raw.includes('流程') || raw.includes('习惯') || raw.includes('work')) {
    return 'workflow';
  }
  if (raw.includes('项目') || raw.includes('工程') || raw.includes('仓库') || raw.includes('proj')) {
    return 'project';
  }
  if (raw.includes('纠') || raw.includes('修正') || raw.includes('禁止') || raw.includes('corr')) {
    return 'correction';
  }
  return 'user';
}

export function normalizeRelation(rel) {
  if (!rel) return 'relates_to';
  const raw = String(rel).trim().toLowerCase().replace(/\s+/g, '_');
  if (RELATION_TYPES.includes(raw)) return raw;
  return 'relates_to';
}

export function normalizeWorkspace(ws) {
  if (!ws || typeof ws !== 'string') return '';
  const s = ws.trim();
  if (!s) return '';
  const filename = s.startsWith('file:///') ? fileURLToPath(s) : s;
  return path.normalize(filename).replace(/\\/g, '/').replace(/([^:])\/$/, '$1');
}

export function workspaceKey(workspace) {
  const normalized = normalizeWorkspace(workspace);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

export function resolveProjectRoot(cwd) {
  if (!cwd) return '';
  const start = path.resolve(normalizeWorkspace(cwd));
  let dir = start;
  while (true) {
    if (fs.existsSync(path.join(dir, '.git'))) return normalizeWorkspace(dir);
    const parent = path.dirname(dir);
    if (parent === dir) return normalizeWorkspace(start);
    dir = parent;
  }
}

export function normalizeScope(scope, workspace = '') {
  if (scope === 'project') return 'project';
  if (scope === 'global') return 'global';
  return normalizeWorkspace(workspace) ? 'project' : 'global';
}

export function workspaceSlug(ws) {
  const norm = normalizeWorkspace(ws);
  if (!norm) return '';
  const parts = norm.split('/').filter(Boolean);
  return (parts[parts.length - 1] || '').toLowerCase();
}
