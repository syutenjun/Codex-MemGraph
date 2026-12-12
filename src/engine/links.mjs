import { isBroadEntity } from './entities.mjs';
import { workspaceKey } from './schema.mjs';

export const AUTO_LINK_LIMIT = 6;

export function isInferred(edge) {
  return edge.auto && edge.relation !== 'overrides' && edge.relation !== 'derived_from';
}

// Count each tag once per active memory, independently for each working tree.
function indexEntities(nodes) {
  const frequencies = new Map();
  const byId = new Map();
  for (const node of nodes) {
    if (node.status !== 'active' || node.source === 'native_md') continue;
    const key = workspaceKey(node.workspace);
    if (!frequencies.has(key)) frequencies.set(key, new Map());
    const counts = frequencies.get(key);
    const tags = new Set((node.entities || [])
      .filter((tag) => !isBroadEntity(tag, key))
      .map((tag) => tag.trim().toLowerCase()));
    for (const tag of tags) counts.set(tag, (counts.get(tag) || 0) + 1);
    byId.set(node.id, { key, tags, counts });
  }

  return (source, target) => {
    const a = byId.get(source);
    const b = byId.get(target);
    if (!a || !b || (a.key && b.key && a.key !== b.key)) return [];
    const shared = [...a.tags].filter((tag) => b.tags.has(tag));
    // A tag shared by more than two full neighborhoods needs corroboration.
    if (shared.length === 1 &&
        Math.max(a.counts.get(shared[0]), b.counts.get(shared[0])) > 2 * AUTO_LINK_LIMIT) return [];
    return shared;
  };
}

function pairKey(a, b) {
  return a < b ? a + '\0' + b : b + '\0' + a;
}

// Read old graphs without rewriting them. Manual links take precedence in either direction.
function indexLinks(nodes, edges) {
  const ids = new Set(nodes.map((n) => n.id));
  const sharedEntities = indexEntities(nodes);
  const selected = [];
  const pairs = new Set();
  const automatic = [];
  const degree = new Map();
  for (const edge of edges) {
    const { source, target, relation } = edge;
    if (!ids.has(source) || !ids.has(target)) continue;
    if (!isInferred(edge)) {
      selected.push(edge.auto ? { ...edge, auto: false } : edge);
      pairs.add(pairKey(source, target));
    } else if (relation !== 'belongs_to') {
      const strength = sharedEntities(source, target).length;
      if (strength) automatic.push({ edge, strength });
    }
  }

  automatic.sort((a, b) => b.strength - a.strength || b.edge.weight - a.edge.weight);
  for (const { edge } of automatic) {
    const { source, target } = edge;
    if (degree.get(source) >= AUTO_LINK_LIMIT || degree.get(target) >= AUTO_LINK_LIMIT) continue;
    const pair = pairKey(source, target);
    if (pairs.has(pair)) continue;
    pairs.add(pair);
    selected.push(edge);
    degree.set(source, (degree.get(source) || 0) + 1);
    degree.set(target, (degree.get(target) || 0) + 1);
  }
  return { selected, degree, sharedEntities };
}

export function effectiveEdges(nodes, edges) {
  return indexLinks(nodes, edges).selected;
}

export function autoLinkTargets({ nodes, edges }, node) {
  if (!node.entities?.length) return [];
  const { degree, sharedEntities } = indexLinks(nodes, edges);
  const remaining = AUTO_LINK_LIMIT - (degree.get(node.id) || 0);
  if (!remaining) return [];
  const linked = new Set();
  for (const edge of edges) {
    if (edge.source === node.id) linked.add(edge.target);
    if (edge.target === node.id) linked.add(edge.source);
  }
  const candidates = [];
  for (const other of nodes) {
    if (other.id === node.id || linked.has(other.id) || degree.get(other.id) >= AUTO_LINK_LIMIT) continue;
    const shared = sharedEntities(node.id, other.id);
    if (shared.length) candidates.push({ other, shared });
  }
  return candidates.sort((a, b) => b.shared.length - a.shared.length ||
    b.other.importance - a.other.importance ||
    String(b.other.updatedAt).localeCompare(String(a.other.updatedAt))
  ).slice(0, remaining);
}
