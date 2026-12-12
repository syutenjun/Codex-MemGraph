import { memoryTextMatcher } from '../engine/tokenizer.mjs';
import { isBroadEntity } from '../engine/entities.mjs';

// Each memory has one browsing location, even when several tags match.
export function groupTopics(nodes) {
  const tags = nodes.map(n => [...new Set((n.entities || []).map(s => s.trim()).filter(Boolean))]);
  const counts = new Map();
  for (const names of tags) {
    for (const key of new Set(names.map(s => s.toLowerCase()))) {
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const groups = new Map();
  nodes.forEach((node, i) => {
    const specific = tags[i].filter(s => !isBroadEntity(s, node.workspace));
    // Prefer a recurring, specific tag over a one-off or a ubiquitous platform.
    let name = specific[0] || tags[i][0] || '';
    for (const candidate of specific) {
      const freq = counts.get(candidate.toLowerCase());
      const best = counts.get(name.toLowerCase());
      if (freq > 1 && (best === 1 || freq < best)) name = candidate;
    }
    const key = name.toLowerCase();
    if (!groups.has(key)) {
      groups.set(key, { key, title: name || '未标注', category: node.category, nodes: [] });
    }
    groups.get(key).nodes.push(node);
  });
  return [...groups.values()].sort((a, b) => b.nodes.length - a.nodes.length);
}

export function scopedMemories(nodes, page) {
  if (!page.category) return nodes;
  const category = nodes.filter(n => n.category === page.category);
  if (page.kind !== 'topic') return category;
  return groupTopics(category).find(t => t.key === page.key)?.nodes || [];
}

export function pageSlice(items, offset, size) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const index = Math.min(pages - 1, Math.floor(offset / size));
  const start = index * size;
  return { items: items.slice(start, start + size), total: items.length, index, pages, size };
}

export function indexEdges(edges) {
  const incident = new Map();
  for (const edge of edges) {
    for (const id of [edge.source, edge.target]) {
      if (!incident.has(id)) incident.set(id, []);
      incident.get(id).push(edge);
    }
  }
  return incident;
}

export function neighbors(ids, incident, byId, excluded, limit) {
  const candidates = new Set();
  for (const id of ids) {
    for (const edge of incident.get(id) || []) candidates.add(edge);
  }
  const ordered = [...candidates].sort((a, b) =>
    Number(!!a.auto) - Number(!!b.auto) || b.weight - a.weight
  );
  const result = new Set();
  for (const edge of ordered) {
    if (result.size >= limit) break;
    const id = ids.has(edge.source) ? edge.target : edge.source;
    if (!excluded.has(id) && byId.has(id)) result.add(byId.get(id));
  }
  return [...result];
}

export function searchPage(nodes, page, incident, capacity) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const hits = page.ids.map(id => byId.get(id)).filter(Boolean);
  const reserve = Math.min(6, Math.floor(capacity / 4));
  const slice = pageSlice(hits, page.offset, capacity - reserve);
  const seeds = new Set(slice.items.map(n => n.id));
  const related = neighbors(seeds, incident, byId, new Set(page.ids), reserve);
  return { ...slice, seeds, items: [...slice.items, ...related] };
}

export function filterList(nodes, category, query) {
  const matches = memoryTextMatcher(query);
  return nodes.filter(n => (category === 'all' || n.category === category) && (!query || matches(n)));
}
