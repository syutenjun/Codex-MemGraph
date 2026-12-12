import assert from 'node:assert/strict';
import test from 'node:test';
import { filterList, groupTopics, indexEdges, pageSlice, scopedMemories, searchPage } from '../src/ui/browse.mjs';

const node = (id, entities) => ({
  id, title: `案例 ${id}`, category: 'experience', workspace: 'E:/Apps/Editor', entities,
});

test('topics partition a category once, favor specific recurring tags and keep untagged memories reachable', () => {
  const nodes = [
    node('1', ['Windows', 'Editor', 'misc', 'SQLite', 'WAL']),
    node('2', ['SQLite', 'wal']), node('3', [' SQLite ']), node('4', ['sqlite']),
    node('5', ['Windows']), node('6', []), node('7'), node('8', ['   ']),
  ];
  const original = structuredClone(nodes);
  const groups = groupTopics(nodes);
  assert.deepEqual(groups.map(t => [t.title, t.nodes.length]),
    [['未标注', 3], ['WAL', 2], ['SQLite', 2], ['Windows', 1]]);
  const full = [...nodes, { ...node('9', ['WAL']), category: 'decision' }];
  const seen = groups.flatMap(({ key }) =>
    scopedMemories(full, { kind: 'topic', category: 'experience', key }));
  assert.deepEqual(seen.map(n => n.id).sort(), nodes.map(n => n.id));
  assert.deepEqual(nodes, original);
});

test('list and narrow search pages cover all hits without borrowing neighbors from another selection', () => {
  const nodes = Array.from({ length: 1000 }, (_, i) => node(String(i), ['Windows']));
  const page = { ids: nodes.map(n => n.id), offset: 0 };
  const seen = [];
  while (page.offset < nodes.length) {
    const slice = searchPage(nodes, page, new Map(), 6);
    assert.ok(slice.items.length <= 6);
    seen.push(...slice.seeds);
    page.offset += slice.size;
  }
  assert.deepEqual(seen, page.ids);
  assert.equal(pageSlice(nodes, 999, 36).items.at(-1).id, '999');
  assert.deepEqual(filterList(nodes, 'experience', 'apps\\Editor Windows 999'), [nodes[999]]);
  assert.deepEqual(filterList(nodes, 'decision', '999'), []);
  const incident = indexEdges([
    { source: '0', target: '1', auto: true },
    { source: '0', target: 'external' },
    { source: '3', target: '0', relation: 'derived_from' },
  ]);
  const local = (ids) => searchPage(nodes, { ids, offset: 0 }, incident, 6);
  assert.deepEqual(local(['0']).items, [nodes[0], nodes[3]]);
  assert.deepEqual(local([]).items, []);
});
