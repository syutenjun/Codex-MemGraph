import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildSync } from 'esbuild';

const nodes = Array.from({ length: 1000 }, (_, i) => ({
  id: `exp${i}`, category: 'experience', status: 'active', scope: 'project',
  workspace: 'E:/demo', title: `工程经验 ${i}`, entities: ['Windows'],
}));
const edges = Array.from({ length: 5000 }, (_, i) => ({
  id: `edge${i}`, source: nodes[i % 1000].id, target: nodes[(i + 1 + Math.floor(i / 1000)) % 1000].id,
  relation: 'relates_to', auto: true,
}));
const matchedIds = nodes.slice(0, 15).map(n => n.id);

// Exercise the UI entry point and its events. Count createElementNS calls, including discarded SVG.
async function launch(baseline) {
  const entry = baseline || fileURLToPath(new URL('../src/ui/app.mjs', import.meta.url));
  const { outputFiles } = buildSync({
    entryPoints: [entry], format: 'cjs', bundle: true, write: false, external: ['@modelcontextprotocol/ext-apps'],
  });
  let created = 0;
  let app;
  class App {
    constructor() { app = this; }
    connect() {}
    getHostCapabilities() {}
    getHostContext() {}
    callServerTool({ name, arguments: args }) {
      created = 0;
      if (name === 'app_get_state') return { structuredContent: { state: { nodes, edges, config: {}, totalActive: 1000 } } };
      assert.equal(name, 'app_search_graph');
      if (!baseline) assert.equal(args.nodeIds?.length, 1000);
      return { structuredContent: { matchedIds } };
    }
  }
  class Element extends EventTarget {
    children = [];
    dataset = {};
    style = {};
    classList = {
      names: new Set(),
      add(name) { this.names.add(name); },
      remove(name) { this.names.delete(name); },
      toggle(name, on = !this.contains(name)) { on ? this.add(name) : this.remove(name); },
      contains(name) { return this.names.has(name); },
    };
    firstElementChild = {};
    lastElementChild = {};
    set innerHTML(value) { this.markup = value; this.children = []; }
    get parentElement() { return this; }
    getBoundingClientRect() { return { width: 1440, height: 900, left: 0, top: 0 }; }
    appendChild(child) { this.children.push(child); }
    setAttribute(name, value) { this[name] = value; }
    querySelectorAll() { return []; }
    click() { this.dispatchEvent(new Event('click')); }
    focus() {}
  }
  const window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
  const dom = {};
  const document = Object.assign(new EventTarget(), {
    documentElement: new Element(),
    querySelectorAll: () => [],
    getElementById: id => dom[id] ??= new Element(),
    createElementNS() { created++; return new Element(); },
  });
  vm.runInNewContext(outputFiles[0].text, { window, document, require: () => ({ App }), setInterval() {} });
  await setImmediate();
  const sample = () => {
    const svg = created;
    created = 0;
    return { svg, scale: Number(dom.viewport.transform.match(/scale\((.+)\)/)[1]) };
  };
  const search = async () => {
    dom['btn-mode-search'].click();
    dom['quick-input'].value = '工程';
    dom['quick-form'].dispatchEvent(new Event('submit'));
    await setImmediate();
    return sample();
  };
  return { dom, window, sample, search, app };
}

if (process.env.MEMGRAPH_BASELINE_UI) {
  test('v0.2.0 baseline with the same viewport, graph and search hits', async t => {
    const { sample, search } = await launch(process.env.MEMGRAPH_BASELINE_UI);
    const overview = sample();
    const result = await search();
    t.diagnostic(JSON.stringify({ overview, result }));
    assert.deepEqual(overview, { svg: 16064, scale: 0.024 });
    assert.deepEqual(result, overview);
  });
}

test('1,000 memories and 5,000 edges render only the open level, page and focused links', async t => {
  const { dom, window, sample, search } = await launch();
  const hubs = dom['layer-hubs'];
  const leaves = dom['layer-memory-nodes'];
  const links = dom['layer-semantic-edges'];
  const ids = () => leaves.children.map(n => n['data-node-id']);
  assert.equal(dom['panel-experience']['aria-label'], '经验，1000 条记忆');
  assert.equal(dom['panel-decision']['aria-label'], '决策，0 条记忆');
  assert.equal(leaves.children.length, 0);
  dom['panel-experience'].click();
  assert.equal(leaves.children[0]['data-topic'], 'windows');
  dom['graph-up'].click();
  sample();
  dom['btn-network'].click();
  const overview = sample();
  assert.ok(overview.svg < 150 && overview.scale >= 0.9);
  assert.equal(hubs.children.length, 6);
  const hub = hubs.children.find(n => n['data-category'] === 'experience');
  assert.equal(hub.children.find(n => n.class === 'mg-hub-count').textContent, '1000');
  hub.click();
  assert.equal(leaves.children.length, 1);
  assert.equal(leaves.children[0]['data-topic'], 'windows');
  const category = sample();
  leaves.children[0].click();
  const topic = sample();
  assert.ok(topic.svg < 300 && topic.scale >= 0.9);
  assert.equal(links.children.length, 0);
  const seen = [];
  do {
    if (seen.length) dom['graph-pages'].lastElementChild.onclick();
    assert.ok(leaves.children.length > 0 && leaves.children.length <= 20);
    seen.push(...ids());
  } while (seen.length < nodes.length);
  assert.deepEqual(seen, nodes.map(n => n.id));
  const last = ids();
  const result = await search();
  t.diagnostic(JSON.stringify({ overview, category, topic, result }));
  assert.ok(result.svg < 160 && result.scale >= 0.9);
  assert.deepEqual(ids().slice(0, 15), matchedIds);
  assert.ok(ids().length > 15 && ids().length <= 21);
  assert.equal(links.children.length, 0);
  const hit = leaves.children[7];
  hit.dispatchEvent(new Event('mouseenter'));
  assert.equal(links.children.filter(n => n.class === 'mg-edge-label').length, 10);
  assert.equal(sample().svg, 20);
  hit.dispatchEvent(new Event('mouseleave'));
  assert.equal(links.children.length, 0);
  hit.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0 }));
  window.dispatchEvent(new Event('pointerup'));
  assert.equal(leaves.children.length, 11);
  assert.equal(links.children.length, 20);
  dom['graph-up'].click();
  assert.deepEqual(ids().slice(0, 15), matchedIds);
  dom['btn-clear-search'].click();
  assert.deepEqual(ids(), last);

  leaves.children[0].dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0 }));
  window.dispatchEvent(new Event('pointerup'));
  const detail = ids();
  dom['quick-input'].value = '工程';
  dom['quick-form'].dispatchEvent(new Event('submit'));
  await setImmediate();
  assert.deepEqual(ids().slice(0, 15), matchedIds);
  dom['btn-clear-search'].click();
  assert.deepEqual(ids(), detail);
  dom['btn-mode-search'].click();
  assert.deepEqual(ids(), detail);
  dom['graph-up'].click();
  assert.deepEqual(ids(), last);
  dom['graph-up'].click();
  assert.equal(leaves.children[0]['data-topic'], 'windows');
  dom['graph-up'].click();
  assert.equal(hubs.children.length, 6);
});

test('graph entrance follows navigation and hover follows only the associated branch', async () => {
  const { dom, window, search } = await launch();
  const entering = () => dom.viewport.classList.contains('is-entering');
  dom['btn-network'].click();
  assert.equal(entering(), true);
  window.dispatchEvent(new Event('resize'));
  assert.equal(entering(), false);
  const branches = dom['layer-hub-links'].children;
  const topic = dom['layer-memory-nodes'].children[0];
  topic.dispatchEvent(new Event('mouseenter'));
  assert.deepEqual(branches.filter(p => p.classList.contains('is-linked')), [branches.at(-1)]);
  topic.dispatchEvent(new Event('mouseleave'));
  assert.equal(branches.at(-1).classList.contains('is-linked'), false);
  topic.click();
  assert.equal(entering(), true);
  await search();
  assert.equal(entering(), false);
});

test('a project decision can show global evidence and its old version without exposing another project', async () => {
  const { dom, app } = await launch();
  const decision = { ...nodes[0], category: 'decision' };
  const memories = [
    decision, { ...nodes[1], workspace: '', scope: 'global' },
    { ...nodes[2], category: 'decision', status: 'superseded' },
    { ...nodes[3], workspace: 'E:/other/demo' },
  ];
  const links = memories.slice(1).map((n, i) => ({
    source: decision.id, target: n.id, relation: ['derived_from', 'overrides', 'uses'][i],
  }));
  app.ontoolresult({
    structuredContent: { initialFocus: { scope: 'project', workspace: decision.workspace,
      focusCategory: 'decision', highlightNodeId: decision.id } },
    _meta: { state: { nodes: memories, edges: links, config: {} } },
  });
  const ids = () => dom['layer-memory-nodes'].children.map(n => n['data-node-id']);
  assert.deepEqual(ids(), ['exp0', 'exp1', 'exp2']);
  assert.equal(dom['layer-semantic-edges'].children.length, 4);
  app.ontoolresult({ _meta: { state: { nodes: memories.slice(1), edges: [], config: {} } } });
  assert.deepEqual(ids(), []);
});

test('dashboard summaries respect scope and the list displays distinct content only once', async () => {
  const { dom, app } = await launch();
  const workspace = nodes[0].workspace;
  const active = nodes.slice(0, 10).map(n => ({ ...n, entities: ['<build>'], content: n.title + '。' }));
  active[0].content = '补充说明';
  app.ontoolresult({
    structuredContent: { initialFocus: { scope: 'project', workspace } },
    _meta: { state: { nodes: [
      ...active, { ...nodes[10], workspace: 'E:/other', entities: ['outside'] },
      { ...nodes[11], status: 'superseded', entities: ['history'] },
    ], edges: [], config: {} } },
  });
  assert.equal(dom['panel-summary-experience'].markup, '1 个主题 · &lt;build&gt;');
  dom['btn-view-toggle'].click();
  const list = dom['list-cards'].markup;
  assert.equal(list.match(/class="mg-card"/g).length, 10);
  assert.equal(list.match(/class="mg-card-body"/g).length, 1);
  assert.match(list, /补充说明/);
  assert.doesNotMatch(list, /outside|history|<build>/);
});
