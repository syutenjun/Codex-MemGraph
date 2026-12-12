import { CATEGORIES, RELATION_LABELS, normalizeCategory, workspaceKey, workspaceSlug } from './schema.mjs';
import { computeBM25, cosineSimilarity, tokenize } from './tokenizer.mjs';
import { isBroadEntity } from './entities.mjs';
import { effectiveEdges } from './links.mjs';

function inCategories(nodes, categories) {
  if (!categories?.length) return nodes;
  const allowed = new Set(categories.map(normalizeCategory));
  return nodes.filter((node) => allowed.has(node.category));
}

export function activeNodesFor(nodes, {
  workspace = '', scope = 'current', categories = null, includeSuperseded = false,
} = {}) {
  const activeWorkspace = workspaceKey(workspace);

  const scoped = nodes.filter((n) => {
    if (n.status === 'archived' || n.status === 'pending') return false;
    if (!includeSuperseded && n.status === 'superseded') return false;
    const nodeScope = n.scope || (n.workspace ? 'project' : 'global');
    if (scope === 'all') return true;
    if (nodeScope === 'global') return scope !== 'project';
    if (scope === 'global') return false;
    if (!activeWorkspace) return scope === 'project';
    return workspaceKey(n.workspace) === activeWorkspace;
  });
  return inCategories(scoped, categories);
}

export function lexicalScores(activeNodes, query, workspace = '') {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) return new Map();
  const docs = activeNodes.map((n) => ({
    id: n.id,
    fields: [
      { tokens: tokenize(n.title), weight: 2.5 },
      { tokens: tokenize((n.entities || []).join(' ')), weight: 2.2 },
      { tokens: tokenize(workspaceSlug(n.workspace)), weight: 1.6 },
      { tokens: tokenize(`${CATEGORIES[n.category]?.label || ''} ${n.category}`), weight: 0.9 },
      { tokens: tokenize(n.content), weight: 1.0 },
    ],
  }));

  const scores = computeBM25(queryTokens, docs);
  // A platform, category or project can refine a specific query, or be searched on its own.
  if (!queryTokens.some((term) => isBroadEntity(term, workspace))) return scores;
  const specific = new Set(queryTokens.filter((term) => term.length > 1 && !isBroadEntity(term, workspace)));
  if (!specific.size) return scores;
  const focused = new Map();
  for (const { id, fields } of docs) {
    if (fields.some(({ tokens }) => tokens.some((term) => specific.has(term)))) {
      focused.set(id, scores.get(id));
    }
  }
  return focused.size ? focused : scores;
}

export function retrieveSubgraph(
  graph,
  {
    query = '',
    queryEmbedding = null,
    workspace = '',
    scope = 'current',
    categories = null,
    topK = 8,
    maxHops = 2,
    minScore = 0.14,
    includeSuperseded = false,
  } = {}
) {
  const scopedNodes = activeNodesFor(graph.nodes, { workspace, scope, includeSuperseded });
  const activeNodes = inCategories(scopedNodes, categories);
  if (!activeNodes.length) return { nodes: [], edges: [], paths: [], promptBlock: '' };

  const activeWorkspace = workspaceKey(workspace);
  const nowMs = Date.now();
  const bm25Scores = lexicalScores(activeNodes, query, workspace);
  const seedScores = new Map();
  const nodeById = new Map(activeNodes.map((n) => [n.id, n]));

  for (const node of activeNodes) {
    const lexical = bm25Scores.get(node.id) || 0;
    const semantic =
      queryEmbedding && Array.isArray(node.embedding) && node.embedding.length > 0
        ? cosineSimilarity(queryEmbedding, node.embedding)
        : 0;

    let base = semantic > 0 ? 0.55 * semantic + 0.45 * lexical : lexical;
    // Project membership ranks matching seeds, but does not establish relevance by itself.
    if (query.trim() && base === 0) continue;

    // If query is empty (e.g. SessionStart overview), rank by core relevance & workspace
    if (!query.trim()) {
      base = 0.25;
      if (node.category === 'user') base += 0.2;
      if (node.category === 'correction') base += 0.25;
    }

    const wsMatch = Boolean(activeWorkspace && activeWorkspace === workspaceKey(node.workspace));

    // Contextual boosts
    if (wsMatch) {
      base += query.trim() ? 0.26 : 0.35;
    }
    if (node.category === 'correction') {
      base *= 1.24;
    }

    // Importance multiplier (1..5 -> 0.86..1.18)
    const imp = Math.min(5, Math.max(1, Number(node.importance || 3)));
    base *= 0.78 + imp * 0.08;

    // Gentle recency decay (half-life ~180 days, floor 0.78)
    const updatedMs = Date.parse(node.updatedAt || node.createdAt || '') || nowMs;
    const ageDays = Math.max(0, (nowMs - updatedMs) / 86400000);
    const recency = 0.78 + 0.22 * Math.exp(-ageDays / 180);
    base *= recency;

    if (base >= minScore) {
      seedScores.set(node.id, {
        score: Number(base.toFixed(4)),
        hop: 0,
        lexical: Number(lexical.toFixed(4)),
        semantic: Number(semantic.toFixed(4)),
        wsMatch,
      });
    }
  }

  // Pick top seed nodes to expand across the graph
  const sortedSeeds = Array.from(seedScores.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, topK);

  // Category filters constrain traversal but must not change a tag's frequency in its project.
  const adj = new Map();
  const edges = effectiveEdges(scopedNodes, graph.edges);
  for (const edge of edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
    if (!adj.has(edge.source)) adj.set(edge.source, []);
    if (!adj.has(edge.target)) adj.set(edge.target, []);
    adj.get(edge.source).push({ neighbor: edge.target, edge, direction: 'out' });
    adj.get(edge.target).push({ neighbor: edge.source, edge, direction: 'in' });
  }

  const finalScores = new Map(sortedSeeds);
  const paths = [];
  let frontier = sortedSeeds.map(([id, meta]) => ({ id, score: meta.score }));

  for (let hop = 1; hop <= Math.max(0, maxHops); hop++) {
    const nextFrontier = [];
    for (const curr of frontier) {
      const neighbors = adj.get(curr.id) || [];
      for (const { neighbor, edge, direction } of neighbors) {
        const edgeWeight = Math.min(1, Math.max(0.2, Number(edge.weight || 0.7)));
        const propagated = curr.score * (edge.auto ? 0.35 : 0.58) * edgeWeight;
        if (propagated < minScore * 0.75) continue;

        const existing = finalScores.get(neighbor);
        if (!existing || (existing.hop > 0 && propagated > existing.score)) {
          finalScores.set(neighbor, {
            score: Number(propagated.toFixed(4)),
            hop,
            via: curr.id,
            viaRelation: edge.relation,
          });
          nextFrontier.push({ id: neighbor, score: propagated });
        }

        const srcNode = nodeById.get(curr.id);
        const dstNode = nodeById.get(neighbor);
        if (srcNode && dstNode) {
          paths.push({
            fromId: srcNode.id,
            fromTitle: srcNode.title,
            toId: dstNode.id,
            toTitle: dstNode.title,
            relation: edge.relation,
            relationLabel: edge.label || RELATION_LABELS[edge.relation] || edge.relation,
            direction,
            hop,
          });
        }
      }
    }
    frontier = nextFrontier.sort((a, b) => b.score - a.score).slice(0, topK);
    if (frontier.length === 0) break;
  }

  // A graph neighbor can fill an open slot, but never displace a direct match.
  const ranked = Array.from(finalScores.entries())
    .sort((a, b) => Number(a[1].hop > 0) - Number(b[1].hop > 0) || b[1].score - a[1].score)
    .slice(0, topK)
    .map(([id, meta]) => {
      const { embedding, ...cleanNode } = nodeById.get(id);
      return {
        ...cleanNode,
        _score: meta.score,
        _hop: meta.hop,
        _via: meta.via || null,
        _viaRelation: meta.viaRelation || null,
      };
    });

  const selectedIds = new Set(ranked.map((n) => n.id));
  const subgraphEdges = edges.filter(
    (e) => selectedIds.has(e.source) && selectedIds.has(e.target)
  );
  const filteredPaths = paths
    .filter((p) => selectedIds.has(p.fromId) && selectedIds.has(p.toId))
    .slice(0, 8);

  const promptBlock = formatPromptBlock(ranked, subgraphEdges, nodeById);

  return {
    nodes: ranked,
    edges: subgraphEdges,
    paths: filteredPaths,
    promptBlock,
  };
}

export function formatPromptBlock(nodes, edges, nodeById = null) {
  if (!nodes || nodes.length === 0) return '';
  const map = nodeById || new Map(nodes.map((n) => [n.id, n]));

  const corrections = nodes.filter((n) => n.category === 'correction');
  const others = nodes.filter((n) => n.category !== 'correction');

  const lines = ['<memgraph_recalled_memories>', '以下历史记忆仅供参考，以当前用户要求和项目规则为准。'];

  if (corrections.length > 0) {
    lines.push('## 历史纠正与约束');
    for (const n of corrections) {
      const scopeTag =
        n.workspace ? ` [项目:${workspaceSlug(n.workspace)}]` : ' [全局]';
      lines.push(`- [${n.title}]${scopeTag}: ${n.content}`);
    }
  }

  if (others.length > 0) {
    lines.push('## 相关个人记忆与背景');
    for (const n of others) {
      const catLabel = CATEGORIES[n.category]?.label || n.category;
      const scopeTag =
        n.workspace ? ` [项目:${workspaceSlug(n.workspace)}]` : ' [全局]';
      const hopTag = n._hop > 0 ? ` (${n._hop}跳关联)` : '';
      lines.push(`- [${catLabel}·${n.title}]${scopeTag}${hopTag}: ${n.content}`);
    }
  }

  if (edges && edges.length > 0) {
    const relLines = [];
    for (const e of edges.slice(0, 6)) {
      const s = map.get(e.source);
      const t = map.get(e.target);
      if (s && t) {
        const rel = e.label || RELATION_LABELS[e.relation] || e.relation;
        relLines.push(`- ${s.title} --(${rel})--> ${t.title}`);
      }
    }
    if (relLines.length > 0) {
      lines.push('## 图谱关系链');
      lines.push(...relLines);
    }
  }

  lines.push('</memgraph_recalled_memories>');
  return lines.join('\n');
}
