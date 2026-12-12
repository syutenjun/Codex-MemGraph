import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { GraphStore } from './engine/graph-store.mjs';
import { InboxStore } from './engine/inbox-store.mjs';
import { activeNodesFor, lexicalScores, retrieveSubgraph } from './engine/retriever.mjs';
import { cosineSimilarity, memoryTextMatcher } from './engine/tokenizer.mjs';
import { computeExternalEmbedding, parseMemoryLocally } from './engine/external-ai.mjs';
import { NativeMemorySync } from './engine/native-sync.mjs';
import { CATEGORIES, CATEGORY_IDS, RELATION_TYPES, resolveProjectRoot, workspaceKey } from './engine/schema.mjs';
import { resolveDataLocation, selectDataDir } from './engine/storage.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://memgraph/app.html';
const categoryInput = z.enum(CATEGORY_IDS);

function categorySummary(state) {
  return state.categories.map(({ label, count }) => `${label} ${count}`).join(' · ');
}

const store = new GraphStore();
const nativeSync = new NativeMemorySync(store);

// Codex runs packaged MCP servers from the plugin directory, not the user's checkout.
const defaultRoot = workspaceKey(process.cwd()) === workspaceKey(__dirname) ? '' : resolveProjectRoot(process.cwd());
const workspaceInput = z.string().optional().describe('当前项目的绝对路径。涉及项目时请传入当前工作目录。');

function projectFor(workspace) {
  if (!workspace) return defaultRoot;
  if (!path.isAbsolute(workspace)) throw new Error('请提供项目的绝对路径。');
  return resolveProjectRoot(workspace);
}

function buildFullState({
  workspace = defaultRoot, syncFromDisk = true, includeArchived = false,
  target = store, dataDirSource = resolveDataLocation().dataDirSource,
} = {}) {
  const index = new NativeMemorySync(target);
  const extraWorkspaces = workspace ? [workspace] : [];
  if (syncFromDisk) index.syncFromDisk({ extraWorkspaces });
  const state = target.getState({ includeArchived });
  const sync = index.getSyncSummary(extraWorkspaces);
  const hookStatus = new InboxStore(target.dataDir).loadHookStatus();
  // The UI compares paths as strings. Use the project picker's spelling for each workspace.
  const paths = new Map(sync.projects.map((p) => [p.id, p.path]));
  const displayPath = (ws) => paths.get(workspaceKey(ws)) || ws;
  const projectCounts = {};
  for (const [ws, count] of Object.entries(state.projectCounts)) {
    const key = displayPath(ws);
    projectCounts[key] = (projectCounts[key] || 0) + count;
  }
  for (const node of state.nodes) {
    if (node.workspace) node.workspace = displayPath(node.workspace);
  }
  return {
    ...state,
    dataDirSource,
    sync,
    hookStatus,
    projectCounts,
    workspaces: [...new Set(state.workspaces.map(displayPath))],
    workspace: displayPath(workspace),
  };
}

function loadAppHtml() {
  return fs.readFileSync(path.join(__dirname, 'app.html'), 'utf8');
}

const server = new McpServer({
  name: 'memgraph',
  version: '0.3.1-b',
});

// 1. Register MCP App UI HTML resource
registerAppResource(
  server,
  'MemGraph 个人记忆图谱 UI',
  APP_URI,
  {
    description: 'MemGraph 交互式个人与项目记忆知识图谱界面（支持暗夜/白日双主题）',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: loadAppHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  })
);

// Open the graph from the sidebar or a conversation.
registerAppTool(
  server,
  'open_memory_graph',
  {
    title: '个人记忆',
    description:
      '打开 MemGraph 个人与项目记忆图谱，查看记忆来源、待审项和覆盖关系。',
    inputSchema: {
      focusCategory: categoryInput
        .optional()
        .describe('可选：默认聚焦的分类枢纽'),
      scope: z.enum(['all', 'global', 'project']).optional().describe('可选：初始作用域视图（全部 / 全局 / 项目）'),
      highlightNodeId: z.string().optional().describe('可选：高亮并打开详情的记忆节点 ID'),
      query: z.string().optional().describe('可选：打开时预填的检索关键词'),
      viewMode: z.enum(['dashboard', 'graph', 'list']).optional().describe('总览、关系图或列表，默认打开总览'),
      workspace: workspaceInput,
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] },
    },
  },
  async (args = {}) => {
    const state = buildFullState({ workspace: projectFor(args.workspace) });
    const inboxNote =
      state.pendingCount > 0
        ? `；待审收件箱 ${state.pendingCount} 条${
            state.conflictPendingCount > 0 ? `（含 ${state.conflictPendingCount} 条疑似冲突）` : ''
          }`
        : '';
    const summary = `个人记忆图谱（${state.config.enabled ? '记忆已开启' : '记忆已暂停'}）：共 ${
      state.totalActive
    } 条活跃记忆（全局 ${state.scopeCounts.global} / 项目 ${state.scopeCounts.project}；${categorySummary(state)}），${
      state.totalEdges
    } 条关系边，已关联 ${state.sync.projects.length} 个项目${inboxNote}。`;
    return {
      content: [{ type: 'text', text: summary }],
      _meta: { state },
      structuredContent: {
        initialFocus: {
          focusCategory: args.focusCategory || null,
          scope: args.scope || 'all',
          highlightNodeId: args.highlightNodeId || null,
          query: args.query || '',
          viewMode: args.viewMode || 'dashboard',
          workspace: state.workspace,
        },
      },
    };
  }
);

// 3. Model + App Tools (Graph RAG core operations)
server.registerTool(
  'memory_search',
  {
    title: '检索个人记忆图谱 (Graph RAG)',
    description:
      '使用本地 Graph RAG（中英文分词 BM25 + 可选语义向量 + 1~2 跳图谱关系扩展 + 当前项目与纠正加权）检索相关个人记忆与子图关系链。',
    inputSchema: {
      query: z.string().default('').describe('检索关键词或当前用户问题'),
      workspace: workspaceInput,
      scope: z.enum(['all', 'global', 'project']).optional().describe('默认检索全局及指定项目。用户明确要求跨项目检索时才使用 all。'),
      categories: z
        .array(categoryInput)
        .optional()
        .describe('可按 decision 查询决策及理由，按 experience 查询实践经验'),
      topK: z.number().int().min(1).max(30).optional().describe('最多返回节点数，默认 8'),
      hops: z.number().int().min(0).max(3).optional().describe('图谱多跳扩展跳数，默认 2'),
      includeSuperseded: z.boolean().optional().describe('是否包含已被覆盖的旧记忆和历史决策'),
    },
  },
  async (args) => {
    const workspace = projectFor(args.workspace);
    if (args.scope === 'project' && !workspace) throw new Error('请提供当前项目的绝对路径。');
    nativeSync.syncFromDisk({ extraWorkspaces: [workspace] });
    const config = store.loadConfig();
    const graph = store.loadGraph();
    const queryEmbedding = config.embedding?.enabled
      ? await computeExternalEmbedding(args.query || '', config.embedding)
      : null;

    const result = retrieveSubgraph(graph, {
      query: args.query || '',
      queryEmbedding,
      workspace,
      scope: args.scope,
      categories: args.categories,
      topK: args.topK ?? 8,
      maxHops: args.hops ?? config.maxHops ?? 2,
      minScore: args.query ? 0.08 : 0.1,
      includeSuperseded: Boolean(args.includeSuperseded),
    });

    if (result.nodes.length > 0) {
      store.touchNodes(result.nodes.map((n) => n.id));
    }

    const text =
      result.nodes.length > 0
        ? result.promptBlock
        : '未检索到匹配的个人记忆节点。';

    return {
      content: [{ type: 'text', text }],
      structuredContent: result,
    };
  }
);

server.registerTool(
  'memory_upsert',
  {
    title: '新增或更新个人记忆节点',
    description:
      '写入或更新一条已确认的记忆。决策应保留已选方案和选择理由，经验应保留适用条件和验证结果。',
    inputSchema: {
      category: categoryInput
        .describe('workflow 工作流、user 用户、project 项目、correction 纠正、decision 决策、experience 经验'),
      scope: z
        .enum(['global', 'project'])
        .optional()
        .describe('项目约定和决策默认使用 project，请提供 workspace。通用经验和跨项目偏好使用 global。'),
      title: z.string().min(1).max(60).describe('简洁的节点标题（建议 4~20 字）'),
      content: z.string().min(1).describe('完整清晰的记忆陈述或规则'),
      entities: z.array(z.string()).optional().describe('关键实体标签（如技术栈、工具名、项目名），用于自动构图'),
      workspace: z.string().optional().describe('项目 Memory 对应的工作区绝对路径（全局记忆留空）'),
      importance: z.number().int().min(1).max(5).optional().describe('重要度 1~5（纠正类默认 5）'),
      supersedesId: z.string().optional().describe('若本条是对某条旧记忆的纠正/更新，传入旧节点 ID'),
      links: z
        .array(
          z.object({
            targetId: z.string().optional(),
            targetTitle: z.string().optional(),
            relation: z.enum(RELATION_TYPES).optional(),
            label: z.string().optional(),
            weight: z.number().min(0.1).max(1).optional(),
          })
        )
        .optional()
        .describe('明确知道决策依据时，用 derived_from 从决策指向经验。用 uses 从项目指向已采用的决策。'),
      id: z.string().optional().describe('若更新已有节点，可传节点 ID'),
      forceNew: z.boolean().optional().describe('跳过近似去重，强制新建节点'),
    },
  },
  async (args) => {
    const config = store.loadConfig();
    const embedding = config.embedding?.enabled
      ? await computeExternalEmbedding(`${args.title}\n${args.content}`, config.embedding)
      : undefined;

    const projectScoped = args.workspace || args.category === 'project' || args.category === 'decision';
    const scope = args.scope ?? (projectScoped ? 'project' : 'global');
    const result = store.upsertNode({
      ...args,
      scope,
      workspace: scope === 'project' ? projectFor(args.workspace) : '',
      source: 'agent',
      embedding,
      detectConflicts: Boolean(config.inbox?.detectConflictsOnWrite),
    });

    const catLabel = CATEGORIES[result.node.category]?.label || result.node.category;
    const scopeLabel = result.node.scope === 'project' ? `项目Memory` : '全局Memory';
    const conflictNote =
      result.conflicts?.length > 0
        ? `\n⚠️ 冲突提示：检测到 ${result.conflicts.length} 条疑似冲突/重复旧记忆（最相关：「${
            result.conflicts[0].targetTitle
          }」[${result.conflicts[0].targetId}]，原因：${result.conflicts[0].reasons.join('、')}）。确认替换后，调用 memory_upsert 传入当前节点 id 和被替换的 supersedesId。`
        : '';
    const msg = `已${result.action === 'created' ? '新增' : '更新'}[${scopeLabel}·${catLabel}]记忆「${
      result.node.title
    }」(id: ${result.node.id})，新建关系边 ${result.createdEdges.length} 条。${conflictNote}`;

    return {
      content: [{ type: 'text', text: msg }],
      structuredContent: result,
    };
  }
);

server.registerTool(
  'memory_link',
  {
    title: '管理记忆图谱关系边',
    description: '建立或删除记忆关系。用 uses 从项目指向采用的决策，用 derived_from 从决策指向作为依据的经验。',
    inputSchema: {
      action: z.enum(['create', 'delete']).default('create'),
      source: z.string().optional().describe('源节点 ID（create 时必填）'),
      target: z.string().optional().describe('目标节点 ID（create 时必填）'),
      relation: z.enum(RELATION_TYPES).optional().describe('关系类型'),
      label: z.string().optional().describe('可选自定义边标签'),
      weight: z.number().min(0.1).max(1).optional().describe('关系权重 0.1~1.0'),
      edgeId: z.string().optional().describe('边 ID（delete 时必填）'),
    },
  },
  async (args) => {
    if (args.action === 'delete') {
      if (!args.edgeId) throw new Error('edgeId is required when action is delete');
      const res = store.deleteEdge(args.edgeId);
      return {
        content: [{ type: 'text', text: res.deleted ? `已删除关系边 ${args.edgeId}` : '未找到该关系边' }],
        structuredContent: res,
      };
    }
    if (!args.source || !args.target) {
      throw new Error('source and target are required when action is create');
    }
    const edge = store.createEdge({
      source: args.source,
      target: args.target,
      relation: args.relation || 'relates_to',
      label: args.label || '',
      weight: args.weight ?? 0.8,
      auto: false,
    });
    return {
      content: [
        {
          type: 'text',
          text: edge
            ? `已建立关系边：${args.source} --(${edge.relation})--> ${args.target}`
            : '相同关系边已存在，已更新权重。',
        },
      ],
      structuredContent: { edge },
    };
  }
);

server.registerTool(
  'memory_delete',
  {
    title: '删除或归档记忆节点',
    description: '删除（或软归档）指定的个人记忆节点及其关联边。',
    inputSchema: {
      id: z.string().min(1).describe('记忆节点 ID'),
      hard: z.boolean().optional().default(true).describe('true 彻底删除，false 软归档'),
    },
  },
  async (args) => {
    const res = store.deleteNode(args.id, { hard: args.hard !== false });
    return {
      content: [
        {
          type: 'text',
          text: res.deleted
            ? `已${args.hard === false ? '归档' : '删除'}记忆节点「${res.node?.title || args.id}」`
            : `未找到节点 ${args.id}`,
        },
      ],
      structuredContent: res,
    };
  }
);

server.registerTool(
  'memory_sync',
  {
    title: '刷新 Codex 规则索引',
    description: '只读索引全局及指定项目根目录的 AGENTS.md，优先读取 AGENTS.override.md。',
    inputSchema: {
      workspace: workspaceInput,
    },
  },
  async (args = {}) => {
    const pull = nativeSync.syncFromDisk({ extraWorkspaces: [projectFor(args.workspace)] });
    const text = `规则索引新增 ${pull.imported} 条，清理 ${pull.removed} 条。`;
    return {
      content: [{ type: 'text', text }],
      structuredContent: { pull },
    };
  }
);

async function reviewItem({ id, action, targetId, patch = {} }) {
  const node = store.getNode(id);
  if (node?.status !== 'pending') throw new Error('未找到此待审记忆。');
  if (patch.workspace) patch.workspace = projectFor(patch.workspace);
  const { embedding: settings } = store.loadConfig();
  const embedding = settings.enabled && action !== 'dismiss'
    ? await computeExternalEmbedding(`${patch.title || node.title}\n${patch.content || node.content}`, settings)
    : null;
  return store.reviewPendingNode(id, { action, targetId, patch, embedding });
}

server.registerTool(
  'memory_review',
  {
    title: '审核待审记忆收件箱与冲突',
    description:
      '查看或处置自动捕获进入待审收件箱（pending）的候选记忆，支持列出待审与冲突对比、单条批准/覆盖旧记忆(overrides)/合并到旧记忆/丢弃，以及一键批量通过无冲突项。',
    inputSchema: {
      workspace: workspaceInput,
      scope: z.enum(['current', 'all']).default('current').describe('列出或批量审核全局及指定项目的候选项。跨项目操作需指定 all。'),
      action: z
        .enum(['list', 'approve', 'override', 'merge', 'dismiss', 'approve_safe', 'dismiss_all'])
        .default('list')
        .describe('操作类型：list 查看收件箱，approve 批准，override 覆盖旧记忆，merge 合并到旧记忆，dismiss 丢弃，approve_safe 批量批准无冲突项，dismiss_all 清空待审'),
      id: z.string().optional().describe('待审节点 ID（单条操作时必填）'),
      targetId: z.string().optional().describe('目标活跃节点 ID（override / merge 时必填）'),
      patch: z
        .object({
          title: z.string().optional(),
          content: z.string().optional(),
          category: categoryInput.optional(),
          scope: z.enum(['global', 'project']).optional(),
          workspace: z.string().optional(),
          entities: z.array(z.string()).optional(),
          importance: z.number().int().min(1).max(5).optional(),
        })
        .optional()
        .describe('可选：在批准/覆盖/合并时顺手修正字段'),
    },
  },
  async (args = {}) => {
    const action = args.action || 'list';
    const workspace = args.scope === 'all' ? undefined : projectFor(args.workspace);
    if (action === 'list') {
      const state = store.getState({ pendingWorkspace: workspace });
      if (state.pendingCount === 0) {
        return {
          content: [{ type: 'text', text: '待审记忆收件箱当前为空。' }],
          structuredContent: { pendingCount: 0, conflictPendingCount: 0, pendingNodes: [] },
        };
      }
      const lines = [
        `待审收件箱共 ${state.pendingCount} 条（其中 ${state.conflictPendingCount} 条存在疑似冲突/重复）：`,
      ];
      for (const n of state.pendingNodes) {
        const cat = CATEGORIES[n.category]?.label || n.category;
        const scopeTag = n.scope === 'project' ? `项目:${n.workspace}` : '全局';
        const conflicts = n.pendingMeta?.conflicts || [];
        const conflictHint =
          conflicts.length > 0
            ? ` ⚠️ ${conflicts[0].kindLabel} -> 「${conflicts[0].targetTitle}」(${conflicts[0].targetId}: ${conflicts[0].reasons.join('、')})`
            : ' ✅ 无冲突';
        lines.push(`- [${n.id}] (${scopeTag}·${cat}) ${n.title}: ${n.content}${conflictHint}`);
      }
      return {
        content: [{ type: 'text', text: lines.join('\n') }],
        structuredContent: {
          pendingCount: state.pendingCount,
          conflictPendingCount: state.conflictPendingCount,
          pendingNodes: state.pendingNodes,
        },
      };
    }

    if (action === 'approve_safe' || action === 'dismiss_all') {
      const res = store.bulkReviewPending({ action, workspace });
      const text =
        action === 'approve_safe'
          ? `已批量批准 ${res.processed} 条无冲突记忆，剩余 ${res.remaining} 条待审（含冲突项）。`
          : `已清空并丢弃 ${res.processed} 条待审记忆。`;
      return {
        content: [{ type: 'text', text }],
        structuredContent: res,
      };
    }

    const res = await reviewItem(args);
    const labelMap = {
      approved: `已批准「${res.node?.title}」入库`,
      overridden: `已批准「${res.node?.title}」并覆盖旧记忆「${res.supersededNode?.title}」(建立 overrides 边)`,
      merged: `已合并待审项到「${res.node?.title}」`,
      dismissed: `已丢弃待审项「${res.node?.title}」（已记录指纹避免重复捕获）`,
    };
    return {
      content: [{ type: 'text', text: labelMap[res.action] || '已处理' }],
      structuredContent: res,
    };
  }
);

server.registerTool(
  'memory_stats',
  {
    title: '查看个人记忆统计与状态',
    description: '返回当前个人记忆图谱的开关状态、全局/项目分布、各分类节点计数、边数量与原生同步状态。',
    inputSchema: {},
  },
  async () => {
    const state = buildFullState({ syncFromDisk: true });
    const mode = state.config.embedding?.enabled
      ? `混合语义模式 (${state.config.embedding.provider}/${state.config.embedding.model})`
      : '纯本地 Graph RAG 模式 (BM25 + 多跳图谱)';
    const text = [
      `状态：${state.config.enabled ? '记忆已开启' : '记忆已暂停'}（自动注入：${
        state.config.autoInject ? '开' : '关'
      } · AGENTS.md 索引：${state.config.nativeSync?.enabled ? '开' : '关'}）`,
      `模式：${mode}`,
      `作用域分布：全局 Memory ${state.scopeCounts.global} 条 · 项目 Memory ${state.scopeCounts.project} 条（已发现 ${state.sync.projects.length} 个项目）`,
      `分类计数：${categorySummary(state)} · 边 ${state.totalEdges}`,
      `待审收件箱：${state.pendingCount} 条（其中疑似冲突 ${state.conflictPendingCount} 条）`,
      `已索引 ${state.sync.files.length} 份 Codex 规则文件`,
    ].join('\n');
    return {
      content: [{ type: 'text', text }],
      structuredContent: {
        enabled: state.config.enabled,
        autoInject: state.config.autoInject,
        counts: state.counts,
        scopeCounts: state.scopeCounts,
        totalActive: state.totalActive,
        totalEdges: state.totalEdges,
        pendingCount: state.pendingCount,
        conflictPendingCount: state.conflictPendingCount,
        indexedFiles: state.sync.files.length,
      },
    };
  }
);

// 4. App-only UI Tools (hidden from model, called by the MCP App frontend)
const APP_ONLY_META = { ui: { visibility: ['app'] } };

server.registerTool(
  'app_get_state',
  {
    title: 'Get Graph State',
    description: 'Fetch complete graph nodes, edges, category counts, projects, and sync state for the UI.',
    inputSchema: {
      includeArchived: z.boolean().optional(),
      workspace: workspaceInput,
    },
    _meta: APP_ONLY_META,
  },
  async (args = {}) => {
    const state = buildFullState({
      workspace: projectFor(args.workspace),
      syncFromDisk: true,
      includeArchived: Boolean(args.includeArchived),
    });
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { state },
    };
  }
);

server.registerTool(
  'app_sync_native',
  {
    title: 'Refresh Codex instructions',
    description: 'Read global and project AGENTS.md files into the graph.',
    inputSchema: {
      workspace: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args = {}) => {
    const workspace = projectFor(args.workspace);
    const pull = nativeSync.syncFromDisk({ extraWorkspaces: [workspace] });
    const state = buildFullState({ workspace, syncFromDisk: false });
    return {
      content: [{ type: 'text', text: 'synced' }],
      structuredContent: { pull, state },
    };
  }
);

server.registerTool(
  'app_toggle_enabled',
  {
    title: 'Toggle Memory System Enabled',
    description: 'Enable or pause the personal memory system globally.',
    inputSchema: {
      enabled: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args = {}) => {
    const current = store.loadConfig();
    const nextEnabled = typeof args.enabled === 'boolean' ? args.enabled : !current.enabled;
    store.withLock(() => store.saveConfig({ enabled: nextEnabled }));
    const state = buildFullState({ syncFromDisk: false });
    return {
      content: [{ type: 'text', text: nextEnabled ? '记忆已开启' : '记忆已暂停' }],
      structuredContent: { enabled: nextEnabled, state },
    };
  }
);

server.registerTool(
  'app_quick_add',
  {
    title: 'Quick Add Personal Memory',
    description: 'Parse a natural-language sentence into a categorized global or project memory node.',
    inputSchema: {
      text: z.string().min(1),
      category: z.enum(['auto', ...CATEGORY_IDS]).optional(),
      scope: z.enum(['global', 'project']).optional(),
      workspace: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const config = store.loadConfig();
    const effectiveScope = args.scope || (args.workspace ? 'project' : 'global');
    const effectiveWs = effectiveScope === 'project' ? projectFor(args.workspace) : '';
    const parsed = parseMemoryLocally(args.text, {
      defaultCategory: args.category || 'auto',
      workspace: effectiveWs,
    });

    const embedding = config.embedding?.enabled
      ? await computeExternalEmbedding(`${parsed.title}\n${parsed.content}`, config.embedding)
      : undefined;

    const created = store.upsertNode({
      category: parsed.category,
      scope: effectiveScope,
      title: parsed.title,
      content: parsed.content,
      entities: parsed.entities,
      workspace: effectiveWs,
      importance: parsed.importance,
      links: parsed.relations,
      source: 'user_input',
      embedding,
      detectConflicts: Boolean(config.inbox?.detectConflictsOnWrite),
    });

    const state = buildFullState({
      workspace: effectiveWs || defaultRoot,
      syncFromDisk: false,
    });
    return {
      content: [{ type: 'text', text: `已记录：${created.node.title}` }],
      structuredContent: { created, conflicts: created.conflicts || [], state },
    };
  }
);

server.registerTool(
  'app_update_node',
  {
    title: 'Update Memory Node',
    description: 'Edit a memory node (including global/project scope) from the UI detail drawer.',
    inputSchema: {
      id: z.string().min(1),
      title: z.string().optional(),
      content: z.string().optional(),
      category: categoryInput.optional(),
      scope: z.enum(['global', 'project']).optional(),
      entities: z.array(z.string()).optional(),
      workspace: z.string().optional(),
      importance: z.number().int().min(1).max(5).optional(),
      status: z.enum(['active', 'superseded', 'archived']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const config = store.loadConfig();
    const prev = store.getNode(args.id);
    const patch = { ...args };
    delete patch.id;

    if (patch.workspace) patch.workspace = projectFor(patch.workspace);
    if (config.embedding?.enabled && (patch.title || patch.content)) {
      const nextText = `${patch.title || prev?.title || ''}\n${patch.content || prev?.content || ''}`;
      const emb = await computeExternalEmbedding(nextText, config.embedding);
      if (emb) patch.embedding = emb;
    }

    const node = store.updateNode(args.id, patch);
    const state = buildFullState({ syncFromDisk: false });
    return {
      content: [{ type: 'text', text: `已更新：${node.title}` }],
      structuredContent: { node, state },
    };
  }
);

server.registerTool(
  'app_delete_node',
  {
    title: 'Delete Memory Node',
    description: 'Delete a memory node from the UI.',
    inputSchema: {
      id: z.string().min(1),
      hard: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const result = store.deleteNode(args.id, { hard: args.hard !== false });
    const state = buildFullState({ syncFromDisk: false });
    return {
      content: [{ type: 'text', text: result.deleted ? '已删除' : '未找到' }],
      structuredContent: { result, state },
    };
  }
);

server.registerTool(
  'app_manage_edge',
  {
    title: 'Manage Graph Edge',
    description: 'Create or delete an edge between two nodes from the UI.',
    inputSchema: {
      action: z.enum(['create', 'delete']),
      source: z.string().optional(),
      target: z.string().optional(),
      relation: z.enum(RELATION_TYPES).optional(),
      label: z.string().optional(),
      edgeId: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    if (args.action === 'delete') {
      store.deleteEdge(args.edgeId);
    } else {
      store.createEdge({
        source: args.source,
        target: args.target,
        relation: args.relation || 'relates_to',
        label: args.label || '',
        auto: false,
      });
    }
    const state = buildFullState({ syncFromDisk: false });
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { state },
    };
  }
);

async function searchAppNodes({ query, scope, workspace, categories, nodeIds }) {
  if (!query || categories?.length === 0) return [];
  let nodes = activeNodesFor(store.loadGraph().nodes, { scope, workspace, categories });
  if (nodeIds) {
    const topic = new Set(nodeIds);
    nodes = nodes.filter((node) => topic.has(node.id));
  }

  // Literal matches include partial identifiers and single characters omitted by tokenization.
  const matches = memoryTextMatcher(query);
  const lexical = lexicalScores(nodes, query, workspace);
  const embedding = nodes.some((node) => node.embedding?.length)
    ? await computeExternalEmbedding(query, store.loadConfig().embedding)
    : null;
  const hits = [];
  for (const node of nodes) {
    const literal = matches(node);
    const score = literal ? lexical.get(node.id) || 0 : cosineSimilarity(embedding, node.embedding);
    if (literal || score >= 0.72) hits.push({ id: node.id, literal, score });
  }
  return hits.sort((a, b) => b.literal - a.literal || b.score - a.score).map((hit) => hit.id);
}

server.registerTool(
  'app_search_graph',
  {
    title: 'Search the current graph selection',
    description: 'Return all matching active memory IDs ranked within the selected projects, categories and topic.',
    inputSchema: {
      query: z.string().trim().default(''),
      workspace: z.string().optional(),
      scope: z.enum(['all', 'global', 'project']).default('all'),
      categories: z.array(categoryInput).optional(),
      nodeIds: z.array(z.string()).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const matchedIds = await searchAppNodes(args);
    return {
      content: [{ type: 'text', text: `matched ${matchedIds.length}` }],
      structuredContent: { matchedIds },
    };
  }
);

server.registerTool(
  'app_review_pending',
  {
    title: 'Review Pending Inbox Memories',
    description: 'Approve, override, merge, dismiss, or bulk-process pending memory candidates from the UI.',
    inputSchema: {
      action: z.enum(['approve', 'override', 'merge', 'dismiss', 'approve_safe', 'dismiss_all']),
      id: z.string().optional(),
      targetId: z.string().optional(),
      patch: z
        .object({
          title: z.string().optional(),
          content: z.string().optional(),
          category: categoryInput.optional(),
          scope: z.enum(['global', 'project']).optional(),
          workspace: z.string().optional(),
          entities: z.array(z.string()).optional(),
          importance: z.number().int().min(1).max(5).optional(),
        })
        .optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const result = ['approve_safe', 'dismiss_all'].includes(args.action)
      ? store.bulkReviewPending({ action: args.action })
      : await reviewItem(args);
    const state = buildFullState({ syncFromDisk: false });
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { result, state },
    };
  }
);

server.registerTool(
  'app_override_existing',
  {
    title: 'Mark Active Node As Overriding Another',
    description: 'Supersede an older active memory node with a newer active node and create an overrides edge.',
    inputSchema: {
      sourceId: z.string().min(1),
      targetId: z.string().min(1),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const { node: src, supersededNode: tgt } = store.reviewPendingNode(args.sourceId, {
      action: 'override', targetId: args.targetId, activeSource: true,
    });
    const state = buildFullState({ syncFromDisk: false });
    return {
      content: [{ type: 'text', text: `已用「${src.title}」覆盖「${tgt.title}」` }],
      structuredContent: { state },
    };
  }
);

server.registerTool(
  'app_update_config',
  {
    title: 'Update MemGraph Settings',
    description: 'Update storage location, retrieval, review, native sync and embedding settings.',
    inputSchema: {
      dataDir: z.string().optional().describe('本地记忆数据目录的绝对路径，请选择新目录或空目录。'),
      enabled: z.boolean().optional(),
      uiTheme: z.enum(['auto', 'dark', 'light']).optional(),
      autoInject: z.boolean().optional(),
      autoCapture: z.boolean().optional(),
      maxInjectNodes: z.number().int().min(1).max(15).optional(),
      maxHops: z.number().int().min(0).max(3).optional(),
      minScore: z.number().min(0.02).max(0.8).optional(),
      inbox: z
        .object({
          enabled: z.boolean().optional(),
          routeAutoCapture: z.boolean().optional(),
          detectConflictsOnWrite: z.boolean().optional(),
          maxPending: z.number().int().min(5).max(100).optional(),
        })
        .optional(),
      nativeSync: z
        .object({
          enabled: z.boolean().optional(),
        })
        .optional(),
      embedding: z
        .object({
          enabled: z.boolean().optional(),
          provider: z.enum(['ollama', 'openai', 'gemini']).optional(),
          baseUrl: z.string().optional(),
          model: z.string().optional(),
          apiKey: z.string().optional(),
        })
        .optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ dataDir, ...args }) => {
    const state = store.withLock(() => selectDataDir(dataDir, (location) => {
      const target = location.dataDir === store.dataDir ? store : new GraphStore(location.dataDir);
      const next = args.embedding;
      if (next && next.apiKey === undefined) {
        const previous = target.loadConfig().embedding;
        if (['provider', 'baseUrl'].some((key) => next[key] !== undefined && next[key] !== previous[key])) {
          next.apiKey = '';
        }
      }
      if (Object.keys(args).length) target.saveConfig(args);
      return buildFullState({
        target, dataDirSource: location.dataDirSource,
        syncFromDisk: target === store && Boolean(args.nativeSync?.enabled),
      });
    }));
    return {
      content: [{ type: 'text', text: '设置已保存' }],
      structuredContent: { state },
    };
  }
);

server.registerTool(
  'app_export_import',
  {
    title: 'Export or Import Memory Graph',
    description: 'Backup graph JSON or import existing memories.',
    inputSchema: {
      action: z.enum(['export', 'import']),
      mode: z.enum(['merge', 'replace']).optional(),
      jsonText: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    if (args.action === 'export') {
      const exported = store.exportData();
      return {
        content: [{ type: 'text', text: 'exported' }],
        structuredContent: { exportedJson: JSON.stringify(exported, null, 2) },
      };
    }
    const parsed = JSON.parse(args.jsonText || '{}');
    const summary = store.importData(parsed, { mode: args.mode || 'merge' });
    const state = buildFullState({ syncFromDisk: false });
    return {
      content: [{ type: 'text', text: `已导入 ${summary.importedNodes} 条记忆` }],
      structuredContent: { summary, state },
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
