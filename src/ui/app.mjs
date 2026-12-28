import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

import { iconSvg, matrixText, panelGraphic } from './matrix.mjs';
import { constellationPath, constellationPositions, constellationSize } from './constellation.mjs';
import { filterList, groupTopics, indexEdges, neighbors, pageSlice, scopedMemories, searchPage } from './browse.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const narrowPanel = window.matchMedia('(max-width: 680px)');

const HUB_SPECS = [
  { id: 'workflow', label: '工作流', x: 0, y: -148, color: 'var(--mg-cat-workflow)' },
  { id: 'user', label: '用户', x: -149, y: -74, color: 'var(--mg-cat-user)' },
  { id: 'project', label: '项目', x: 149, y: -74, color: 'var(--mg-cat-project)' },
  { id: 'correction', label: '纠正', x: 0, y: 148, color: 'var(--mg-cat-correction)' },
  { id: 'decision', label: '决策', x: 149, y: 74, color: 'var(--mg-cat-decision)' },
  { id: 'experience', label: '经验', x: -149, y: 74, color: 'var(--mg-cat-experience)' },
];

const HUB_BY_ID = Object.fromEntries(HUB_SPECS.map((h) => [h.id, h]));
const CATEGORY_IDS = Object.keys(HUB_BY_ID);

function countCategories(nodes) {
  const counts = Object.fromEntries(CATEGORY_IDS.map((id) => [id, 0]));
  for (const node of nodes) counts[node.category]++;
  return counts;
}

const RELATION_LABELS = {
  relates_to: '关联',
  uses: '使用',
  prefers: '偏好',
  belongs_to: '属于',
  depends_on: '依赖',
  overrides: '覆盖纠正',
  derived_from: '依据',
  fixes: '修正',
};

// Runtime UI state
const ui = {
  state: {
    config: {
      enabled: true,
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
      nativeSync: { enabled: true },
      embedding: { enabled: false, provider: 'ollama', baseUrl: 'http://localhost:11434', model: 'nomic-embed-text' },
    },
    scopeCounts: { global: 0, project: 0 },
    projectCounts: {},
    sync: {
      lastSyncAt: null,
      files: [],
      projects: [],
    },
    totalActive: 0,
    totalEdges: 0,
    pendingCount: 0,
    conflictPendingCount: 0,
    pendingNodes: [],
    dataDir: '',
    nodes: [],
    edges: [],
  },
  activeConflicts: new Map(), // nodeId -> conflicts[] from recent manual writes
  viewMode: 'graph', // 'graph' | 'list'
  scopeFilter: 'all', // 'all' | 'global' | 'project'
  selectedProjectPath: '', // '' means all projects when scopeFilter === 'project'
  inputScope: 'global', // 'global' | 'project'
  visibleCategories: new Set(CATEGORY_IDS),
  edgeMode: 'focus', // 'focus' (clean default) | 'all' | 'hidden'
  themePref: 'auto', // 'auto' | 'dark' | 'light'
  hostTheme: 'dark',
  listCategory: 'all',
  listQuery: '',
  listOffset: 0,
  page: { kind: 'dashboard', offset: 0 },
  incident: new Map(),
  scene: null,
  selectedNodeId: null,
  hoveredNodeId: null,
  selectedInputCategory: 'auto',
  searchMode: false,
  nodePositions: new Map(), // id -> { x, y, manual }
  camera: { x: 0, y: 0, scale: 1, minScale: 0.35 },
  capabilities: {},
  workspace: '',
  connected: false,
};

// DOM references
const el = {
  root: document.getElementById('app'),
  workspace: document.getElementById('workspace'),
  inboxBackdrop: document.getElementById('inbox-backdrop'),
  dashboard: document.getElementById('dashboard'),
  panels: document.getElementById('category-panels'),
  btnDashboard: document.getElementById('btn-dashboard'),
  btnNetwork: document.getElementById('btn-network'),
  cfgDataHint: document.getElementById('cfg-data-hint'),
  stage: document.getElementById('graph-stage'),
  dotGrid: document.getElementById('dot-grid'),
  svg: document.getElementById('graph-svg'),
  viewport: document.getElementById('viewport'),
  layerHubLinks: document.getElementById('layer-hub-links'),
  layerSemanticEdges: document.getElementById('layer-semantic-edges'),
  layerMemoryNodes: document.getElementById('layer-memory-nodes'),
  layerHubs: document.getElementById('layer-hubs'),
  layerCore: document.getElementById('layer-core'),
  emptyHint: document.getElementById('empty-hint'),
  listStage: document.getElementById('list-stage'),
  listCards: document.getElementById('list-cards'),
  listSearchInput: document.getElementById('list-search-input'),
  btnBack: document.getElementById('btn-back'),
  btnInfo: document.getElementById('btn-info'),
  infoPopover: document.getElementById('info-popover'),
  btnViewToggle: document.getElementById('btn-view-toggle'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  iconThemeMoon: document.getElementById('icon-theme-moon'),
  iconThemeSun: document.getElementById('icon-theme-sun'),
  btnSettings: document.getElementById('btn-settings'),
  scopeSwitcher: document.getElementById('scope-switcher'),
  scopeCountAll: document.getElementById('scope-count-all'),
  scopeCountGlobal: document.getElementById('scope-count-global'),
  scopeCountProject: document.getElementById('scope-count-project'),
  projectFilterSelect: document.getElementById('project-filter-select'),
  btnInbox: document.getElementById('btn-inbox'),
  inboxBadge: document.getElementById('inbox-badge'),
  inboxDrawer: document.getElementById('inbox-drawer'),
  inboxDrawerCount: document.getElementById('inbox-drawer-count'),
  btnCloseInbox: document.getElementById('btn-close-inbox'),
  inboxToolbar: document.getElementById('inbox-toolbar'),
  btnInboxApproveSafe: document.getElementById('btn-inbox-approve-safe'),
  btnInboxDismissAll: document.getElementById('btn-inbox-dismiss-all'),
  inboxList: document.getElementById('inbox-list'),
  btnSyncNow: document.getElementById('btn-sync-now'),
  syncLabel: document.getElementById('sync-label'),
  btnToggleEnabled: document.getElementById('btn-toggle-enabled'),
  statusLabel: document.getElementById('status-label'),
  graphNav: document.getElementById('graph-nav'),
  graphUp: document.getElementById('graph-up'),
  graphPath: document.getElementById('graph-path'),
  graphPages: document.getElementById('graph-pages'),
  listPages: document.getElementById('list-pages'),
  searchBadge: document.getElementById('search-status-badge'),
  searchStatusText: document.getElementById('search-status-text'),
  searchRelated: document.getElementById('search-related'),
  btnClearSearch: document.getElementById('btn-clear-search'),
  zoomControls: document.getElementById('zoom-controls'),
  filterBar: document.getElementById('graph-filter-bar'),
  colorFilterGroup: document.getElementById('color-filter-group'),
  btnEdgeMode: document.getElementById('btn-edge-mode'),
  edgeModeLabel: document.getElementById('edge-mode-label'),
  btnResetFilters: document.getElementById('btn-reset-filters'),
  btnZoomIn: document.getElementById('btn-zoom-in'),
  btnZoomOut: document.getElementById('btn-zoom-out'),
  btnZoomFit: document.getElementById('btn-zoom-fit'),
  quickForm: document.getElementById('quick-form'),
  quickInput: document.getElementById('quick-input'),
  btnCatMenu: document.getElementById('btn-cat-menu'),
  btnInputScope: document.getElementById('btn-input-scope'),
  catPicker: document.getElementById('category-picker'),
  selectedCatBadge: document.getElementById('selected-cat-badge'),
  btnModeSearch: document.getElementById('btn-mode-search'),
  btnSubmit: document.getElementById('btn-submit'),
  drawer: document.getElementById('detail-drawer'),
  drawerCatDot: document.getElementById('drawer-cat-dot'),
  drawerHeading: document.getElementById('drawer-heading'),
  btnToggleEdit: document.getElementById('btn-toggle-edit'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  drawerReadBody: document.getElementById('drawer-read-body'),
  drawerConflictBanner: document.getElementById('drawer-conflict-banner'),
  drawerEditBody: document.getElementById('drawer-edit-body'),
  readBadges: document.getElementById('read-badges'),
  readTitle: document.getElementById('read-title'),
  readContent: document.getElementById('read-content'),
  readEntitiesWrap: document.getElementById('read-entities-wrap'),
  readEntities: document.getElementById('read-entities'),
  editTitle: document.getElementById('edit-title'),
  editCategory: document.getElementById('edit-category'),
  editImportance: document.getElementById('edit-importance'),
  editContent: document.getElementById('edit-content'),
  editEntities: document.getElementById('edit-entities'),
  editScope: document.getElementById('edit-scope'),
  editProjectSelect: document.getElementById('edit-project-select'),
  editWorkspace: document.getElementById('edit-workspace'),
  drawerSyncPath: document.getElementById('drawer-sync-path'),
  drawerEdgesList: document.getElementById('drawer-edges-list-read'),
  edgeRelationSelect: document.getElementById('edge-relation-select'),
  edgeTargetSelect: document.getElementById('edge-target-select'),
  btnAddEdge: document.getElementById('btn-add-edge'),
  drawerMeta: document.getElementById('drawer-meta'),
  btnAttachContext: document.getElementById('btn-attach-context'),
  btnSendChat: document.getElementById('btn-send-chat'),
  btnDeleteNode: document.getElementById('btn-delete-node'),
  btnCancelEdit: document.getElementById('btn-cancel-edit'),
  btnSaveNode: document.getElementById('btn-save-node'),
  btnOpenEdit: document.getElementById('btn-open-edit'),
  tooltip: document.getElementById('node-tooltip'),
  tooltipBadge: document.getElementById('tooltip-badge'),
  tooltipScope: document.getElementById('tooltip-scope'),
  tooltipTitle: document.getElementById('tooltip-title'),
  tooltipBody: document.getElementById('tooltip-body'),
  settingsModal: document.getElementById('settings-modal'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  btnCancelSettings: document.getElementById('btn-cancel-settings'),
  btnSaveSettings: document.getElementById('btn-save-settings'),
  cfgSyncEnabled: document.getElementById('cfg-sync-enabled'),
  cfgSyncSummary: document.getElementById('cfg-sync-summary'),
  cfgAutoInject: document.getElementById('cfg-auto-inject'),
  cfgAutoCapture: document.getElementById('cfg-auto-capture'),
  cfgHookStatus: document.getElementById('cfg-hook-status'),
  cfgInboxEnabled: document.getElementById('cfg-inbox-enabled'),
  cfgInboxAutoCapture: document.getElementById('cfg-inbox-auto-capture'),
  cfgMaxInject: document.getElementById('cfg-max-inject'),
  cfgMaxHops: document.getElementById('cfg-max-hops'),
  cfgEmbEnabled: document.getElementById('cfg-emb-enabled'),
  cfgEmbProvider: document.getElementById('cfg-emb-provider'),
  cfgEmbModel: document.getElementById('cfg-emb-model'),
  cfgEmbUrl: document.getElementById('cfg-emb-url'),
  cfgEmbKey: document.getElementById('cfg-emb-key'),
  cfgDataDir: document.getElementById('cfg-data-dir'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnImportToggle: document.getElementById('btn-import-toggle'),
  importBox: document.getElementById('import-box'),
  importTextarea: document.getElementById('import-textarea'),
  btnImportConfirm: document.getElementById('btn-import-confirm'),
  toast: document.getElementById('toast'),
};

// MCP Apps SDK setup
const app = new App({ name: 'memgraph', version: '0.3.1-b' }, {});

for (const icon of document.querySelectorAll('[data-icon]')) {
  icon.innerHTML = iconSvg(icon.dataset.icon);
}
el.btnInfo.innerHTML = matrixText('MEMGRAPH');
el.panels.innerHTML = HUB_SPECS.map(({ id, label }, i) => `
  <button type="button" class="mg-panel" id="panel-${id}" data-panel="${id}" style="--index:${i}">
    <span class="mg-panel-head" aria-hidden="true">
      <span>0${i + 1}</span> ${id.toUpperCase()}
      ${iconSvg('arrowUpRight')}
    </span>
    <span class="mg-panel-art">${panelGraphic(id)}</span>
    <span class="mg-panel-foot">
      <strong>${label}</strong>
      <span class="mg-panel-summary" id="panel-summary-${id}"></span>
      <span id="panel-count-${id}" class="mg-panel-count"></span>
    </span>
  </button>`).join('');

for (const { id } of HUB_SPECS) {
  document.getElementById(`panel-${id}`).addEventListener('click', () => {
    closeInboxDrawer();
    openCategory(id);
    renderGraph(true);
  });
}

function renderDashboard() {
  ui.scene = null;
  ui.nodePositions.clear();
  const visible = getVisibleActiveNodes({ ignoreCategoryFilter: true });
  for (const { id, label } of HUB_SPECS) {
    const items = visible.filter(node => node.category === id);
    const count = items.length;
    const topics = count > 8 ? groupTopics(items) : [];
    const examples = topics.filter(t => t.key).slice(0, 2);
    const summary = topics.length
      ? `${topics.length} 个主题 · ${escapeHtml(examples[0]?.title || topics[0].title)}`
      : escapeHtml(items[0]?.title || '暂无记忆');
    const more = examples[1] ? `<span class="mg-panel-more"> / ${escapeHtml(examples[1].title)}</span>` : '';
    document.getElementById(`panel-summary-${id}`).innerHTML = summary + more;
    document.getElementById(`panel-${id}`).setAttribute('aria-label', `${label}，${count} 条记忆`);
    const counter = document.getElementById(`panel-count-${id}`);
    if (counter.dataset.count !== String(count)) {
      counter.dataset.count = String(count);
      counter.innerHTML = matrixText(count);
    }
  }
}

function resolveActiveTheme() {
  if (ui.themePref === 'light' || ui.themePref === 'dark') return ui.themePref;
  return ui.hostTheme === 'light' ? 'light' : 'dark';
}

function applyResolvedTheme() {
  const active = resolveActiveTheme();
  document.documentElement.setAttribute('data-theme', active);
  el.iconThemeMoon.classList.toggle('hidden', active === 'light');
  el.iconThemeSun.classList.toggle('hidden', active !== 'light');
  const label =
    ui.themePref === 'auto'
      ? `外观主题：跟随宿主（当前${active === 'light' ? '白日' : '暗夜'}），点击切换`
      : `外观主题：${active === 'light' ? '白日模式' : '暗夜模式'}，点击切换`;
  el.btnThemeToggle.title = label;
}

function showToast(msg, ms = 2200) {
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, ms);
}

async function callTool(name, args = {}) {
  if (!ui.connected) {
    showToast('当前处于离线预览模式');
    return null;
  }
  const res = await app.callServerTool({ name, arguments: args });
  if (res.isError) {
    showToast(res.content?.[0]?.text || '操作失败');
    return null;
  }
  return res?.structuredContent || null;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Camera & Dot-Grid Sync
function centerCamera(scale = 1) {
  const rect = el.stage.getBoundingClientRect();
  ui.camera.x = rect.width / 2;
  ui.camera.y = rect.height / 2 - 14;
  ui.camera.scale = scale;
  applyCameraTransform();
}

function applyCameraTransform() {
  const { x, y, scale } = ui.camera;
  el.viewport.setAttribute('transform', `translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${scale.toFixed(3)})`);
  const spacing = Math.max(12, 24 * scale);
  el.dotGrid.style.backgroundSize = `${spacing.toFixed(1)}px ${spacing.toFixed(1)}px`;
  el.dotGrid.style.backgroundPosition = `${(x % spacing).toFixed(1)}px ${(y % spacing).toFixed(1)}px`;
}

function graphArea() {
  const { width, height } = el.stage.getBoundingClientRect();
  const top = ui.page.kind === 'overview' ? 8 : 54;
  return { width, top, height: Math.max(120, height - top - 8) };
}

function fitGraphToView() {
  if (!ui.scene || ui.viewMode !== 'graph') return;
  const { width, top, height } = graphArea();
  if (!width) return;
  const { bounds } = ui.scene;
  const scale = Math.min(1.15, (width - 28) / (bounds.right - bounds.left), height / (bounds.bottom - bounds.top));
  ui.camera.scale = scale;
  ui.camera.minScale = Math.min(scale, 0.35);
  ui.camera.x = width / 2 - (bounds.left + bounds.right) * scale / 2;
  ui.camera.y = top + height / 2 - (bounds.top + bounds.bottom) * scale / 2;
  applyCameraTransform();
}

function getNodeScope(node) {
  return node?.scope || (node?.workspace ? 'project' : 'global');
}

function inScope(node) {
  const scope = getNodeScope(node);
  if (ui.scopeFilter === 'all') return true;
  if (ui.scopeFilter !== scope) return false;
  return scope !== 'project' || !ui.selectedProjectPath || node.workspace === ui.selectedProjectPath;
}

function getVisibleActiveNodes({ ignoreCategoryFilter = false } = {}) {
  return ui.state.nodes.filter(n => n.status === 'active' && inScope(n) &&
    (ignoreCategoryFilter || ui.visibleCategories.has(n.category)));
}

function syncFilterControls() {
  el.colorFilterGroup.querySelectorAll('.mg-color-chip').forEach((chip) => {
    chip.classList.toggle('is-on', ui.visibleCategories.has(chip.dataset.cat));
  });
  const modeText =
    ui.edgeMode === 'focus' ? '仅焦点' : ui.edgeMode === 'hidden' ? '隐藏连线' : '全部连线';
  el.edgeModeLabel.textContent = modeText;
  el.btnEdgeMode.setAttribute('aria-label', `连线 · ${modeText}`);
  el.btnEdgeMode.classList.toggle('is-focus', ui.edgeMode === 'focus');
  el.btnEdgeMode.classList.toggle('is-off', ui.edgeMode === 'hidden');

  const hasCustomFilter = ui.visibleCategories.size < CATEGORY_IDS.length || ui.edgeMode !== 'focus';
  el.btnResetFilters.classList.toggle('hidden', !hasCustomFilter);
}

function getTargetProjectPath() {
  return ui.selectedProjectPath || ui.workspace;
}

function getProjectLabel(wsPath) {
  if (!wsPath) return '';
  const projects = ui.state.sync?.projects || [];
  const found = projects.find((p) => p.path === wsPath);
  if (!found || projects.some((p) => p.name === found.name && p.path !== wsPath)) return wsPath;
  return found.name;
}

function syncScopeControls() {
  const sc = ui.state.scopeCounts || { global: 0, project: 0 };
  el.scopeCountAll.textContent = String(ui.state.totalActive || 0);
  el.scopeCountGlobal.textContent = String(sc.global || 0);
  el.scopeCountProject.textContent = String(sc.project || 0);

  el.scopeSwitcher.querySelectorAll('.mg-scope-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.scope === ui.scopeFilter);
  });

  const projects = ui.state.sync?.projects || [];
  const projCounts = ui.state.projectCounts || {};
  const prevFilter = ui.selectedProjectPath;
  el.projectFilterSelect.innerHTML =
    `<option value="">全部项目 (${projects.length})</option>` +
    projects
      .map((p) => {
        const cnt = projCounts[p.path] || 0;
        return `<option value="${escapeHtml(p.path)}">${escapeHtml(getProjectLabel(p.path))} (${cnt})</option>`;
      })
      .join('');
  el.projectFilterSelect.value = prevFilter;
  el.projectFilterSelect.title = prevFilter || '选择项目';
  el.projectFilterSelect.classList.toggle('hidden', ui.scopeFilter !== 'project');

  // Update bottom input bar scope chip
  if (ui.inputScope === 'project') {
    const targetPath = getTargetProjectPath();
    const label = targetPath ? getProjectLabel(targetPath) : '选择项目';
    el.btnInputScope.textContent = label;
    el.btnInputScope.title = targetPath || '请从上方选择项目';
    el.btnInputScope.classList.remove('is-global');
    el.btnInputScope.classList.add('is-project');
  } else {
    el.btnInputScope.textContent = '全局';
    el.btnInputScope.title = '切换为项目记忆';
    el.btnInputScope.classList.remove('is-project');
    el.btnInputScope.classList.add('is-global');
  }

  // Update sync pill label
  const syncOn = ui.state.config?.nativeSync?.enabled !== false && ui.state.config?.enabled !== false;
  el.syncLabel.textContent = syncOn ? '刷新规则' : '同步暂停';
  el.btnSyncNow.disabled = !syncOn;
}

// Measure exact visual pill dimensions so layout & rendering stay 100% in sync
function getNodeMetrics(node) {
  const titleDisplay = node.title.length > 15 ? `${node.title.slice(0, 14)}…` : node.title;
  if (node.nodes) return { titleDisplay, width: 204, height: 48 };
  let textW = 0;
  for (const ch of titleDisplay) {
    textW += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 12.2 : 7.4;
  }
  const source = node.status === 'superseded' ? '已覆盖'
    : node.workspace ? getProjectLabel(node.workspace) : node.source === 'native_md' ? 'AGENTS.md' : '';
  const subtitle = [source, node.entities?.[0]].filter(Boolean).join(' · ');
  const subText = subtitle.length > 16 ? `${subtitle.slice(0, 15)}…` : subtitle;
  let subWidth = 0;
  for (const ch of subText) subWidth += ch.charCodeAt(0) > 255 ? 10.5 : 6.5;
  const width = Math.max(106, Math.min(204, Math.ceil(36 + Math.max(textW, subWidth))));
  const hasSub = Boolean(subText);
  const height = hasSub ? 44 : 32;
  return { titleDisplay, width, height, hasSub, subText };
}

function getHubPosition(hub, totalActive) {
  const scale = totalActive >= 12 ? 1.14 : totalActive >= 6 ? 1.06 : 1;
  return {
    x: Math.round(hub.x * scale * (narrowPanel.matches ? 0.46 : 1)),
    y: Math.round(hub.y * scale),
  };
}

function layoutOverview(activeNodes) {
  const totalActive = activeNodes.length;
  const byCat = Object.fromEntries(CATEGORY_IDS.map((id) => [id, []]));
  for (const n of activeNodes) {
    if (byCat[n.category]) byCat[n.category].push(n);
  }

  const metricsMap = new Map();
  for (const n of activeNodes) {
    metricsMap.set(n.id ?? n, getNodeMetrics(n));
  }

  // The top and bottom hubs fan out horizontally. Each side has two mirrored sectors.
  for (const hub of HUB_SPECS) {
    const list = byCat[hub.id] || [];
    const total = list.length;
    if (total === 0) continue;

    const hPos = getHubPosition(hub, totalActive);
    const dirY = Math.sign(hPos.y);

    list.forEach((node, idx) => {
      const existing = ui.nodePositions.get(node.id ?? node);
      if (existing?.manual) return;

      let x;
      let y;

      if (hPos.x !== 0) {
        const maxPerCol = 4;
        const col = Math.floor(idx / maxPerCol);
        const row = idx % maxPerCol;
        const countInCol = Math.min(maxPerCol, total - col * maxPerCol);
        const firstY = Math.max(46, 138 - (countInCol - 1) * 36);
        y = dirY * (firstY + row * 72);
        const offset = narrowPanel.matches
          ? 76 + metricsMap.get(node.id ?? node).width / 2
          : 193 + Math.abs(y) * 0.22;
        x = hPos.x + Math.sign(hPos.x) * (offset + col * 232);
      } else {
        const maxPerRow = narrowPanel.matches ? 2 : 3;
        const row = Math.floor(idx / maxPerRow);
        const col = idx % maxPerRow;
        const countInRow = Math.min(maxPerRow, total - row * maxPerRow);
        const colSpacing = narrowPanel.matches ? 178 : 198;
        const xOffset = (col - (countInRow - 1) / 2) * colSpacing;
        const archY = Math.abs(xOffset) * 0.12;
        x = hPos.x + xOffset;
        y = hPos.y + dirY * (108 + row * 68 + archY);
      }

      ui.nodePositions.set(node.id ?? node, { x, y, manual: false });
    });
  }

  // Iterative AABB collision and obstacle relaxation.
  const obstacles = [
    { x: 0, y: 0, hw: 54, hh: 54 }, // Center core chip
    ...HUB_SPECS.map((h) => {
      const hp = getHubPosition(h, totalActive);
      return { x: hp.x, y: hp.y, hw: 54, hh: 54 };
    }),
  ];

  const padX = 16;
  const padY = 14;
  const items = activeNodes.map((n) => {
    const pos = ui.nodePositions.get(n.id ?? n);
    const m = metricsMap.get(n.id ?? n);
    const hp = getHubPosition(HUB_BY_ID[n.category] || HUB_SPECS[1], totalActive);
    return {
      node: n,
      pos,
      hw: m.width / 2 + padX,
      hh: m.height / 2 + padY,
      hubX: hp.x,
      hubY: hp.y,
    };
  });

  for (let iter = 0; iter < 64; iter++) {
    let anyMoved = false;

    // A. Pairwise memory pill AABB separation
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const overlapX = a.hw + b.hw - Math.abs(dx);
        const overlapY = a.hh + b.hh - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          anyMoved = true;
          // Push along minimum penetration axis
          let pushX = 0;
          let pushY = 0;
          if (overlapX < overlapY) {
            const sign = dx === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dx);
            pushX = sign * (overlapX * 0.54 + 0.5);
          } else {
            const sign = dy === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dy);
            pushY = sign * (overlapY * 0.54 + 0.5);
          }

          if (!a.pos.manual && !b.pos.manual) {
            a.pos.x -= pushX;
            a.pos.y -= pushY;
            b.pos.x += pushX;
            b.pos.y += pushY;
          } else if (!a.pos.manual) {
            a.pos.x -= pushX * 2;
            a.pos.y -= pushY * 2;
          } else if (!b.pos.manual) {
            b.pos.x += pushX * 2;
            b.pos.y += pushY * 2;
          }
        }
      }
    }

    // Keep leaves clear of the core and category hubs.
    for (const item of items) {
      if (item.pos.manual) continue;
      for (const obs of obstacles) {
        const dx = item.pos.x - obs.x;
        const dy = item.pos.y - obs.y;
        const overlapX = item.hw + obs.hw - Math.abs(dx);
        const overlapY = item.hh + obs.hh - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          anyMoved = true;
          if (overlapX < overlapY) {
            const sign = dx === 0 ? Math.sign(item.hubX || 1) : Math.sign(dx);
            item.pos.x += sign * (overlapX + 2);
          } else {
            const sign = dy === 0 ? Math.sign(item.hubY || 1) : Math.sign(dy);
            item.pos.y += sign * (overlapY + 2);
          }
        }
      }
    }

    if (!anyMoved) break;
  }
}

// Render Original MemGraph Center Emblem: Neural Prism Constellation Core
function renderCoreNode() {
  el.layerCore.innerHTML = '';
  const enabled = Boolean(ui.state.config.enabled);
  const gradRef = enabled ? 'url(#prismGrad)' : 'url(#prismGradOff)';
  const g = svgEl('g', { class: 'mg-core-group' });

  // Soft radial atmosphere halo
  g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 64, fill: 'url(#coreGlow)', opacity: enabled ? '1' : '0.25' }));

  // Outer fine dashed constellation orbit
  g.appendChild(
    svgEl('circle', {
      cx: 0,
      cy: 0,
      r: 39,
      fill: 'none',
      stroke: 'var(--mg-core-ring-outer)',
      'stroke-width': 1.15,
      'stroke-dasharray': '3 4.5',
    })
  );

  // Inner luminous circular bezel
  g.appendChild(
    svgEl('circle', {
      cx: 0,
      cy: 0,
      r: 31,
      fill: 'var(--mg-core-fill)',
      stroke: 'var(--mg-core-ring)',
      'stroke-width': 1.35,
    })
  );

  for (const hub of HUB_SPECS) {
    const { x, y } = getHubPosition(hub, 0);
    const radius = Math.hypot(x, y);
    g.appendChild(
      svgEl('circle', {
        cx: 31 * x / radius,
        cy: 31 * y / radius,
        r: 2.8,
        fill: enabled ? hub.color : '#64748b',
      })
    );
  }

  // Faceted hexagonal Neural Prism crystal
  g.appendChild(
    svgEl('polygon', {
      points: '0,-20 17.3,-10 17.3,10 0,20 -17.3,10 -17.3,-10',
      fill: 'var(--mg-core-fill)',
      stroke: gradRef,
      'stroke-width': 1.9,
      'stroke-linejoin': 'round',
    })
  );

  // Internal crystal facet lines converging to nucleus
  g.appendChild(
    svgEl('path', {
      d: 'M 0 -20 L 0 0 M 17.3 -10 L 0 0 M -17.3 -10 L 0 0 M 0 0 L 0 20',
      stroke: gradRef,
      'stroke-opacity': enabled ? '0.52' : '0.28',
      'stroke-width': 1.2,
    })
  );

  // Luminous pulsing neural nucleus
  const nuc = svgEl('g', { class: `mg-core-nucleus${enabled ? ' is-active' : ''}` });
  nuc.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 5.2, fill: gradRef }));
  nuc.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 2.1, fill: 'var(--mg-core-dot)', opacity: enabled ? '0.95' : '0.45' }));
  g.appendChild(nuc);

  g.style.cursor = 'pointer';
  g.addEventListener('click', (e) => {
    e.stopPropagation();
    closeDrawer();
    renderGraph(true);
  });

  el.layerCore.appendChild(g);
}

function buildHubIcon(id) {
  const g = svgEl('g', {
    transform: 'translate(-8, -22) scale(0.68)',
    fill: 'none',
    stroke: HUB_BY_ID[id].color,
    'stroke-width': 1.9,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
  if (id === 'workflow') {
    g.appendChild(svgEl('circle', { cx: 6, cy: 18, r: 3 }));
    g.appendChild(svgEl('circle', { cx: 18, cy: 6, r: 3 }));
    g.appendChild(svgEl('path', { d: 'M18 9a9 9 0 0 1-9 9' }));
    g.appendChild(svgEl('path', { d: 'M6 15V6' }));
    g.appendChild(svgEl('circle', { cx: 6, cy: 6, r: 2 }));
  } else if (id === 'user') {
    g.appendChild(svgEl('path', { d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' }));
    g.appendChild(svgEl('circle', { cx: 12, cy: 7, r: 4 }));
  } else if (id === 'project') {
    g.appendChild(svgEl('path', { d: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' }));
  } else if (id === 'decision') {
    g.appendChild(svgEl('path', { d: 'M12 2 22 12 12 22 2 12Z M8 12l3 3 5-6' }));
  } else if (id === 'experience') {
    g.appendChild(svgEl('path', { d: 'M9 17c0-3-4-4-4-8a7 7 0 0 1 14 0c0 4-4 5-4 8Z M10 21h4 M12 17v-5l-2-2 M12 12l2-2' }));
  } else {
    g.appendChild(svgEl('rect', { x: 3, y: 4, width: 18, height: 15, rx: 2.5 }));
    g.appendChild(svgEl('path', { d: 'M8 10h8' }));
    g.appendChild(svgEl('path', { d: 'M8 14h5' }));
  }
  return g;
}

function organicCurvePath(x1, y1, x2, y2, bend = 16) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * bend;
  const ny = (dx / len) * bend;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${(mx + nx).toFixed(1)} ${(my + ny).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function enterPage(next) {
  ui.page.camera = { ...ui.camera };
  ui.page.positions = new Map([...ui.nodePositions].filter(([, pos]) => pos.manual));
  ui.page = { parent: ui.page, offset: 0, ...next };
  ui.nodePositions = new Map();
}

function popPage() {
  ui.page = ui.page.parent;
  ui.nodePositions = ui.page.positions;
  ui.camera = ui.page.camera;
  applyCameraTransform();
}

function goBack() {
  if (ui.selectedNodeId) closeDrawer();
  else if (ui.viewMode === 'list') return setViewMode('graph');
  else if (ui.page.kind === 'search') return clearSearch();
  else if (ui.page.parent) popPage();
  else return showRoot('dashboard');
  renderGraph();
}

function openCategory(category) {
  closeDrawer();
  ui.visibleCategories.add(category);
  syncFilterControls();
  enterPage({ kind: 'category', category });
}

function renderPages(elPages, slice, change) {
  const { index, pages, size } = slice;
  elPages.classList.toggle('hidden', pages <= 1);
  if (pages <= 1) return;
  elPages.innerHTML = `
    <button type="button" class="mg-nav-btn" aria-label="上一页" ${index === 0 ? 'disabled' : ''}>${iconSvg('back')}</button>
    <span>${index + 1} / ${pages}</span>
    <button type="button" class="mg-nav-btn" aria-label="下一页" ${index === pages - 1 ? 'disabled' : ''}>${iconSvg('next')}</button>`;
  elPages.firstElementChild.onclick = () => change((index - 1) * size);
  elPages.lastElementChild.onclick = () => change((index + 1) * size);
}

function renderNavigation(scene) {
  const page = ui.page;
  el.graphNav.classList.toggle('hidden', page.kind === 'overview');
  if (page.kind === 'overview') return;
  const searching = page.kind === 'search';
  el.searchBadge.classList.toggle('hidden', !searching);
  if (searching) {
    el.searchStatusText.textContent = `命中 ${scene.total} 条`;
    el.searchBadge.title = page.query;
    const related = scene.items.length - scene.seeds.size;
    el.searchRelated.textContent = related ? `关联 ${related} 条` : '';
    el.searchRelated.classList.toggle('hidden', !related);
  }
  el.graphPath.textContent = scene.path;
  el.graphPath.title = scene.path;
  renderPages(el.graphPages, scene, offset => {
    page.offset = offset;
    ui.nodePositions.clear();
    renderGraph(true);
  });
}

function overviewScene(nodes, compact) {
  const counts = countCategories(getVisibleActiveNodes({ ignoreCategoryFilter: true }));
  const items = [];
  const topics = {};
  for (const id of ui.visibleCategories) {
    const category = nodes.filter(n => n.category === id);
    if (category.length > 8) {
      const groups = groupTopics(category);
      topics[id] = groups.length;
      if (!compact) items.push(...groups.slice(0, 3));
    } else if (!compact && (nodes.length <= 24 || category.length <= 4)) {
      items.push(...category);
    }
  }
  return { items, counts, topics, total: nodes.length };
}

function graphScene() {
  const nodes = getVisibleActiveNodes();
  const page = ui.page;
  const area = graphArea();
  const { width, height } = area;
  if (page.kind === 'overview') return overviewScene(nodes, width < 800);

  const columns = Math.min(4, Math.max(1, Math.floor(width / 235)));
  const rows = Math.min(8, Math.max(2, Math.floor((height - 86) / 64)));
  const size = columns * rows;
  if (page.kind === 'relations') {
    const center = ui.state.nodes.find(n => n.id === ui.selectedNodeId);
    const anchor = new Set([center.id]);
    const related = ui.state.nodes.filter(inRelationScope);
    const near = neighbors(anchor, ui.incident, new Map(related.map(n => [n.id, n])), anchor, Infinity);
    const slice = pageSlice(near, page.offset, Math.min(12, rows * 2));
    return { ...slice, center, items: [center, ...slice.items], path: `${center.title} · ${near.length} 条直接关联` };
  }

  const base = page.kind === 'search' ? page.parent : page;
  const eligible = scopedMemories(nodes, base);
  const label = HUB_BY_ID[base.category]?.label || '总览';
  const path = base.kind === 'topic' ? `${label} / ${base.title}` : label;
  if (page.kind === 'search') {
    return { ...searchPage(eligible, page, ui.incident, size), columns, path };
  }
  const grouped = page.kind === 'category' && eligible.length > 8;
  const entries = grouped ? groupTopics(eligible) : eligible;
  const detail = grouped ? `${entries.length} 个主题 · ${eligible.length} 条记忆` : `${entries.length} 条记忆`;
  return {
    ...pageSlice(entries, page.offset, constellationSize(area)), area, path: `${path} · ${detail}`,
    root: page.kind === 'topic' ? page.title : label, count: eligible.length,
  };
}

function computeNodeLayout(scene) {
  const { items, center, root } = scene;
  const overview = ui.page.kind === 'overview';
  const previous = ui.nodePositions;
  ui.nodePositions = new Map();
  for (const node of items) {
    const pin = previous.get(node.id);
    if (pin?.manual) ui.nodePositions.set(node.id, pin);
  }
  if (overview) {
    layoutOverview(items);
  } else if (center) {
    if (!ui.nodePositions.has(center.id)) ui.nodePositions.set(center.id, { x: 0, y: 0 });
    const count = items.length - 1;
    items.slice(1).forEach((node, i) => {
      if (ui.nodePositions.has(node.id)) return;
      const side = i % 2;
      const length = Math.ceil((count - side) / 2);
      const y = (Math.floor(i / 2) - (length - 1) / 2) * 88;
      const x = (side ? 1 : -1) * (320 - Math.abs(y) * 0.2);
      ui.nodePositions.set(node.id, { x, y });
    });
  } else if (root) {
    const points = constellationPositions(items.length, scene.area);
    items.forEach((node, i) => {
      if (!ui.nodePositions.has(node.id)) ui.nodePositions.set(node.id ?? node, points[i]);
    });
  } else {
    const cols = Math.min(scene.columns, items.length);
    items.forEach((node, i) => {
      const x = (i % cols - (cols - 1) / 2) * 248;
      const y = Math.floor(i / cols) * 66;
      if (!ui.nodePositions.has(node.id)) ui.nodePositions.set(node.id ?? node, { x, y });
    });
  }
  const extent = overview ? (narrowPanel.matches ? 120 : 216) : root ? 150 : 112;
  const bounds = { left: -extent, right: extent, top: overview ? -216 : -32, bottom: overview ? 216 : 32 };
  for (const node of items) {
    const pos = ui.nodePositions.get(node.id ?? node);
    const { width } = getNodeMetrics(node);
    bounds.left = Math.min(bounds.left, pos.x - width / 2 - 18);
    bounds.right = Math.max(bounds.right, pos.x + width / 2 + 18);
    bounds.top = Math.min(bounds.top, pos.y - 32);
    bounds.bottom = Math.max(bounds.bottom, pos.y + 32);
  }
  scene.bounds = bounds;
}

function drawBranch(target, d, name, opacity = 1) {
  const path = svgEl('path', { d, class: name, pathLength: 1, opacity });
  el.layerHubLinks.appendChild(path);
  target.addEventListener('mouseenter', () => path.classList.add('is-linked'));
  target.addEventListener('mouseleave', () => path.classList.remove('is-linked'));
}

function drawOverview(scene) {
  renderCoreNode();
  const hubPositions = {};
  HUB_SPECS.forEach((hub, idx) => {
    const { x, y } = hubPositions[hub.id] = getHubPosition(hub, scene.items.length);
    const enabled = ui.visibleCategories.has(hub.id);
    const count = scene.counts[hub.id];
    const topics = scene.topics[hub.id];
    const hg = svgEl('g', {
      class: 'mg-hub-group', 'data-category': hub.id,
      transform: `translate(${x}, ${y})`, opacity: enabled ? '1' : '0.35',
    });
    drawBranch(hg, organicCurvePath(0, 0, x, y, idx % 2 ? -11 : 11), 'mg-hub-link', enabled ? 1 : .25);
    hg.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 36, class: 'mg-hub-circle' }));
    hg.appendChild(buildHubIcon(hub.id));
    const lbl = svgEl('text', { x: 0, y: 8, class: 'mg-hub-label' });
    lbl.textContent = hub.label;
    hg.appendChild(lbl);
    const cnt = svgEl('text', { x: 0, y: 23, class: 'mg-hub-count' });
    cnt.textContent = String(count);
    hg.appendChild(cnt);
    if (topics || (enabled && count && !scene.items.some(n => n.category === hub.id))) {
      const hint = svgEl('text', { x: 0, y: 53, class: 'mg-expand', fill: hub.color });
      hint.textContent = topics ? `${topics} 个主题` : '展开';
      hg.appendChild(hint);
    }
    hg.addEventListener('click', () => {
      if (count) openCategory(hub.id);
      renderGraph(true);
    });
    el.layerHubs.appendChild(hg);
  });
  scene.items.forEach((node, i) => {
    const hp = hubPositions[node.category];
    const pos = ui.nodePositions.get(node.id ?? node);
    drawBranch(el.layerMemoryNodes.children[i], organicCurvePath(hp.x, hp.y, pos.x, pos.y, 12), 'mg-leaf-link');
  });
}

function drawConstellation(scene) {
  const group = svgEl('g', { class: 'mg-graph-center' });
  group.appendChild(svgEl('rect', { x: -90, y: -27, width: 180, height: 54, rx: 15 }));
  const title = svgEl('text', { x: 0, y: -3, class: 'mg-hub-label' });
  title.textContent = scene.root.length > 11 ? scene.root.slice(0, 10) + '…' : scene.root;
  group.appendChild(title);
  const count = svgEl('text', { x: 0, y: 15, class: 'mg-hub-count' });
  count.textContent = `${scene.count} 条记忆`;
  group.appendChild(count);
  el.layerHubs.appendChild(group);
  scene.items.forEach((node, i) => {
    const point = ui.nodePositions.get(node.id ?? node);
    drawBranch(el.layerMemoryNodes.children[i], constellationPath(point, scene.area), 'mg-branch');
  });
}

function drawTopic(topic, pos) {
  const color = HUB_BY_ID[topic.category].color;
  const group = svgEl('g', {
    transform: `translate(${pos.x}, ${pos.y})`, class: 'mg-topic', 'data-topic': topic.key,
  });
  const title = svgEl('title');
  title.textContent = topic.title;
  group.appendChild(title);
  group.appendChild(svgEl('rect', { x: -102, y: -24, width: 204, height: 48, rx: 12, class: 'mg-mem-pill' }));
  group.appendChild(svgEl('path', {
    d: 'M-90 -4l8 -4 8 4 -8 4z M-90 0l8 4 8 -4 M-90 4l8 4 8 -4',
    fill: 'none', stroke: color, 'stroke-width': 1.45, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
  }));
  const label = svgEl('text', { x: -64, y: 5, class: 'mg-topic-name' });
  label.textContent = topic.title.length > 8 ? topic.title.slice(0, 8) + '…' : topic.title;
  group.appendChild(label);
  const count = svgEl('text', { x: 86, y: 5, 'text-anchor': 'end', class: 'mg-topic-count' });
  count.textContent = String(topic.nodes.length);
  group.appendChild(count);
  group.addEventListener('click', () => {
    if (ui.page.kind === 'overview') openCategory(topic.category);
    enterPage({ kind: 'topic', category: topic.category, key: topic.key, title: topic.title });
    renderGraph(true);
  });
  el.layerMemoryNodes.appendChild(group);
}

function renderGraph(fit = false) {
  if (ui.viewMode !== 'graph') return;
  ui.hoveredNodeId = null;
  hideNodeTooltip();
  // Refreshes, resizing and drag completion rebuild the SVG but keep the same page.
  const entering = ui.page.kind !== 'search' && (ui.scene?.page !== ui.page || el.stage.classList.contains('hidden'));
  syncViews();
  if (ui.page.kind === 'dashboard') return renderDashboard();
  el.viewport.classList.toggle('is-entering', entering);
  const scene = ui.scene = { ...graphScene(), page: ui.page };
  computeNodeLayout(scene);
  renderNavigation(scene);
  el.layerCore.innerHTML = '';
  el.layerHubLinks.innerHTML = '';
  el.layerMemoryNodes.innerHTML = '';
  el.layerHubs.innerHTML = '';
  el.emptyHint.classList.toggle('hidden', scene.total > 0 || !!scene.center);
  if (!scene.total) {
    el.emptyHint.textContent = ui.page.kind === 'search' ? '当前范围内没有匹配的记忆'
      : ui.page.kind === 'overview' ? '在下方输入框记录第一条记忆' : '当前范围内暂无记忆';
  }
  updateEdgeHighlights(ui.selectedNodeId, entering);
  for (const node of scene.items) {
    const pos = ui.nodePositions.get(node.id ?? node);
    if (node.nodes) {
      drawTopic(node, pos);
      continue;
    }
    const hub = HUB_BY_ID[node.category];
    const { titleDisplay, width, height, hasSub, subText } = getNodeMetrics(node);
    const classes = [
      'mg-mem-node',
      getNodeScope(node) === 'project' ? 'is-project-scope' : '',
      ui.selectedNodeId === node.id ? 'is-selected' : '',
      scene.seeds ? (scene.seeds.has(node.id) ? 'is-matched' : 'is-hop-neighbor') : '',
    ].filter(Boolean).join(' ');

    const ng = svgEl('g', {
      class: classes,
      'data-node-id': node.id,
      transform: `translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`,
    });

    ng.appendChild(
      svgEl('rect', {
        x: (-width / 2).toFixed(1),
        y: (-height / 2).toFixed(1),
        width: width.toFixed(1),
        height,
        rx: 10,
        class: 'mg-mem-pill',
      })
    );

    ng.appendChild(
      svgEl('circle', {
        cx: (-width / 2 + 13).toFixed(1),
        cy: hasSub ? -5 : 0,
        r: 3.6,
        fill: hub.color,
      })
    );

    const titleEl = svgEl('text', {
      x: (-width / 2 + 23).toFixed(1),
      y: hasSub ? -1 : 4,
      class: 'mg-mem-title',
    });
    titleEl.textContent = titleDisplay;
    ng.appendChild(titleEl);

    if (hasSub) {
      const subEl = svgEl('text', {
        x: (-width / 2 + 23).toFixed(1),
        y: 13,
        class: 'mg-mem-sub',
      });
      subEl.textContent = subText;
      ng.appendChild(subEl);
    }

    ng.addEventListener('mouseenter', (ev) => {
      if (activeNodeDrag) return;
      ui.hoveredNodeId = node.id;
      updateEdgeHighlights(node.id, true);
      showNodeTooltip(node, ev);
    });
    ng.addEventListener('mousemove', (ev) => {
      if (activeNodeDrag) {
        hideNodeTooltip();
        return;
      }
      positionTooltip(ev);
    });
    ng.addEventListener('mouseleave', () => {
      if (ui.hoveredNodeId === node.id) {
        ui.hoveredNodeId = null;
        updateEdgeHighlights(ui.selectedNodeId);
      }
      hideNodeTooltip();
    });

    // Leak-proof click vs drag state machine
    ng.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      hideNodeTooltip();
      startNodePointerInteraction(node, ng, pos, e);
    });

    el.layerMemoryNodes.appendChild(ng);
  }
  if (ui.page.kind === 'overview') drawOverview(scene);
  else if (scene.root) drawConstellation(scene);
  const { width, height } = graphArea();
  if (fit || width !== ui.page.width || height !== ui.page.height) fitGraphToView();
  ui.page.width = width;
  ui.page.height = height;
}

// Only the semantic layer changes on hover. The other layers keep their event targets.
function updateEdgeHighlights(focusId, trace = false) {
  el.layerSemanticEdges.innerHTML = '';
  if (ui.edgeMode === 'hidden') return;
  const edges = ui.edgeMode === 'all' ? ui.state.edges : ui.incident.get(focusId) || [];
  for (const edge of edges) {
    const s = ui.nodePositions.get(edge.source);
    const t = ui.nodePositions.get(edge.target);
    if (!s || !t) continue;
    const incident = edge.source === focusId || edge.target === focusId;
    const path = svgEl('path', {
      d: organicCurvePath(s.x, s.y, t.x, t.y, 12),
      class: `mg-semantic-edge${edge.relation === 'overrides' ? ' is-overrides' : ''}${incident ? ' is-highlighted' : ''}`,
      opacity: incident ? 1 : focusId ? 0.14 : 0.65,
    });
    el.layerSemanticEdges.appendChild(path);
    if (!incident) continue;
    if (trace) {
      path.setAttribute('pathLength', '1');
      if (edge.target === focusId) path.classList.add('is-incoming');
    }
    const label = svgEl('text', {
      x: (s.x + t.x) / 2, y: (s.y + t.y) / 2 - 7, class: 'mg-edge-label',
    });
    const name = edge.label || RELATION_LABELS[edge.relation] || edge.relation;
    const direction = Math.abs(t.x - s.x) >= Math.abs(t.y - s.y)
      ? (t.x > s.x ? '→' : '←') : (t.y > s.y ? '↓' : '↑');
    label.textContent = `${direction} ${name}`;
    el.layerSemanticEdges.appendChild(label);
  }
}

function showNodeTooltip(node, ev) {
  if (ui.selectedNodeId === node.id && !el.drawer.classList.contains('hidden')) {
    hideNodeTooltip();
    return;
  }
  const hub = HUB_BY_ID[node.category] || HUB_SPECS[1];
  const sc = getNodeScope(node);
  el.tooltipBadge.textContent = hub.label;
  el.tooltipBadge.style.color = hub.color;
  el.tooltipScope.textContent =
    sc === 'project' && node.workspace ? `项目: ${getProjectLabel(node.workspace)}` : '全局';
  el.tooltipTitle.textContent = node.title || '';
  el.tooltipBody.textContent = node.content || '';
  el.tooltip.classList.remove('hidden');
  positionTooltip(ev);
}

function positionTooltip(ev) {
  if (el.tooltip.classList.contains('hidden')) return;
  const stageRect = el.stage.getBoundingClientRect();
  const tipW = el.tooltip.offsetWidth || 280;
  const tipH = el.tooltip.offsetHeight || 120;
  let left = ev.clientX - stageRect.left + 16;
  let top = ev.clientY - stageRect.top + 16;
  if (left + tipW > stageRect.width - 16) left = ev.clientX - stageRect.left - tipW - 14;
  if (top + tipH > stageRect.height - 92) top = ev.clientY - stageRect.top - tipH - 14;
  el.tooltip.style.left = `${Math.max(12, left)}px`;
  el.tooltip.style.top = `${Math.max(54, top)}px`;
}

function hideNodeTooltip() {
  el.tooltip.classList.add('hidden');
}

// Single global drag state machine: impossible to get stuck/magnetized to cursor
let activeNodeDrag = null;

function cancelActiveNodeDrag({ revert = false } = {}) {
  if (!activeNodeDrag) return;
  const d = activeNodeDrag;
  activeNodeDrag = null;
  if (d.ng) d.ng.classList.remove('is-dragging');
  if (revert && d.moved) {
    ui.nodePositions.set(d.node.id, { x: d.origX, y: d.origY, manual: d.wasManual });
    renderGraph();
  }
}

function startNodePointerInteraction(node, ng, pos, e) {
  cancelActiveNodeDrag();
  activeNodeDrag = {
    node,
    ng,
    startX: e.clientX,
    startY: e.clientY,
    origX: pos.x,
    origY: pos.y,
    wasManual: Boolean(pos.manual),
    moved: false,
  };
}

window.addEventListener('pointermove', (ev) => {
  if (!activeNodeDrag) return;
  // Critical safety guard: if mouse button was already released anywhere (even outside iframe), release immediately!
  if ((ev.buttons & 1) === 0) {
    const d = activeNodeDrag;
    activeNodeDrag = null;
    if (d.ng) d.ng.classList.remove('is-dragging');
    if (d.moved) renderGraph();
    return;
  }

  const dxScreen = ev.clientX - activeNodeDrag.startX;
  const dyScreen = ev.clientY - activeNodeDrag.startY;
  if (!activeNodeDrag.moved && Math.hypot(dxScreen, dyScreen) > 8) {
    activeNodeDrag.moved = true;
    activeNodeDrag.ng.classList.add('is-dragging');
  }

  if (activeNodeDrag.moved) {
    const nextX = activeNodeDrag.origX + dxScreen / ui.camera.scale;
    const nextY = activeNodeDrag.origY + dyScreen / ui.camera.scale;
    ui.nodePositions.set(activeNodeDrag.node.id, { x: nextX, y: nextY, manual: true });
    // Smooth GPU transform update without destroying SVG DOM
    activeNodeDrag.ng.setAttribute('transform', `translate(${nextX.toFixed(1)}, ${nextY.toFixed(1)})`);
  }
});

window.addEventListener('pointerup', () => {
  if (!activeNodeDrag) return;
  const d = activeNodeDrag;
  activeNodeDrag = null;
  if (d.ng) d.ng.classList.remove('is-dragging');

  if (d.moved) {
    // Re-sync connected edges once on drop
    renderGraph();
  } else {
    // Crisp single-click: toggle detail panel
    if (ui.selectedNodeId === d.node.id && !el.drawer.classList.contains('hidden')) {
      closeDrawer();
      renderGraph();
    } else {
      openDrawer(d.node.id);
    }
  }
});

window.addEventListener('pointercancel', () => cancelActiveNodeDrag({ revert: false }));
window.addEventListener('blur', () => {
  cancelActiveNodeDrag({ revert: false });
  if (panState) {
    panState = null;
    el.stage.classList.remove('is-panning');
  }
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (activeNodeDrag) {
      cancelActiveNodeDrag({ revert: true });
      showToast('已取消拖动');
      return;
    }
    if (!el.settingsModal.classList.contains('hidden')) {
      closeSettings();
      return;
    }
    if (!el.drawer.classList.contains('hidden')) {
      closeDrawer();
      renderGraph();
      return;
    }
    if (!el.inboxDrawer.classList.contains('hidden')) {
      closeInboxDrawer();
      return;
    }
    if (ui.page.parent && ui.viewMode === 'graph') goBack();
  }
});

// Render List View
function renderListView() {
  const scopedNodes = getVisibleActiveNodes({ ignoreCategoryFilter: true });
  const counts = countCategories(scopedNodes);
  document.getElementById('tab-count-all').textContent = String(scopedNodes.length);
  for (const id of CATEGORY_IDS) {
    document.getElementById(`tab-count-${id}`).textContent = String(counts[id]);
  }

  const matches = filterList(scopedNodes, ui.listCategory, ui.listQuery);
  const slice = pageSlice(matches, ui.listOffset, 36);
  renderPages(el.listPages, slice, offset => {
    ui.listOffset = offset;
    el.listStage.scrollTop = 0;
    renderListView();
  });
  const filtered = slice.items;
  if (filtered.length === 0) {
    el.listCards.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--mg-text-dim);padding:48px 16px;">当前范围内没有匹配的记忆。</div>`;
    return;
  }

  el.listCards.innerHTML = filtered
    .map((n) => {
      const hub = HUB_BY_ID[n.category] || HUB_SPECS[1];
      const project = getNodeScope(n) === 'project' ? getProjectLabel(n.workspace) : '全局';
      const meta = [project, n.source === 'native_md' ? 'AGENTS.md' : '', ...(n.entities || [])];
      const content = n.content?.trim();
      const excerpt = content && content.replace(/[。.!！?？]+$/, '') !== n.title.trim().replace(/[。.!！?？]+$/, '')
        ? `<span class="mg-card-body">${escapeHtml(content)}</span>` : '';
      return `
        <button type="button" class="mg-card" data-id="${escapeHtml(n.id)}">
          <span class="mg-card-head">
            <span class="mg-card-title">${escapeHtml(n.title)}</span>
            <span class="mg-cat-pill" style="--dot-color:${hub.color}">${hub.label}</span>
          </span>
          ${excerpt}
          <span class="mg-card-meta">${escapeHtml([...new Set(meta.filter(Boolean))].slice(0, 3).join('   /   '))}</span>
        </button>`;
    })
    .join('');

  el.listCards.querySelectorAll('.mg-card').forEach((card) => {
    card.addEventListener('click', () => openDrawer(card.dataset.id));
  });
}

// Detail Drawer (Read-First View + Toggleable Edit Form)
let drawerEditMode = false;

function setDrawerMode(isEdit) {
  const readOnly = ui.state.nodes.find((n) => n.id === ui.selectedNodeId)?.source === 'native_md';
  drawerEditMode = Boolean(isEdit && !readOnly);
  el.drawerReadBody.classList.toggle('hidden', drawerEditMode);
  el.drawerEditBody.classList.toggle('hidden', !drawerEditMode);
  el.btnToggleEdit.textContent = drawerEditMode ? '返回阅读' : '编辑';
  el.btnToggleEdit.classList.toggle('hidden', readOnly);
  el.btnDeleteNode.classList.toggle('hidden', readOnly);
  el.btnOpenEdit.classList.toggle('hidden', drawerEditMode || readOnly);
  el.btnSaveNode.classList.toggle('hidden', !drawerEditMode);
  el.btnCancelEdit.classList.toggle('hidden', !drawerEditMode);
}

function openDrawer(nodeId, { edit = false, offset = 0 } = {}) {
  const node = ui.state.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  closeInboxDrawer();
  const expand = ui.viewMode === 'graph' &&
    (ui.page.kind !== 'overview' || !ui.nodePositions.has(nodeId) || ui.scene.total > ui.scene.items.length);
  if (expand) {
    if (ui.page.kind !== 'relations') enterPage({ kind: 'relations', offset });
    else if (ui.selectedNodeId !== nodeId) {
      ui.page.offset = 0;
      ui.nodePositions.clear();
    }
  }
  ui.selectedNodeId = nodeId;
  hideNodeTooltip();
  const hub = HUB_BY_ID[node.category] || HUB_SPECS[1];
  const nodeScope = getNodeScope(node);

  el.drawerCatDot.style.background = hub.color;
  el.drawerHeading.textContent = hub.label;

  renderDrawerConflictBanner(nodeId);

  // Populate Read View
  const scope = nodeScope === 'project' ? getProjectLabel(node.workspace) : '全局';
  const badges = [scope, node.status === 'superseded' ? '已覆盖' : '', `重要度 ${node.importance || 3}/5`,
    node.source === 'native_md' ? 'AGENTS.md · 只读' : ''];
  el.readBadges.innerHTML = badges.filter(Boolean).map(t => `<span class="mg-tag">${escapeHtml(t)}</span>`).join('');
  el.readTitle.textContent = node.title || '';
  el.readContent.textContent = node.content || '';

  const ents = node.entities || [];
  el.readEntitiesWrap.classList.toggle('hidden', ents.length === 0);
  el.readEntities.innerHTML = ents.map((t) => `<span class="mg-tag"># ${escapeHtml(t)}</span>`).join('');

  // Populate Edit Form
  el.editTitle.value = node.title || '';
  el.editCategory.value = node.category || 'user';
  el.editImportance.value = String(node.importance || 3);
  el.editContent.value = node.content || '';
  el.editEntities.value = ents.join(', ');
  el.editScope.value = nodeScope;
  el.editWorkspace.value = node.workspace || '';

  const projects = ui.state.sync?.projects || [];
  el.editProjectSelect.innerHTML =
    '<option value="">（全局 / 手动填写路径）</option>' +
    projects
      .map((p) => `<option value="${escapeHtml(p.path)}">${escapeHtml(getProjectLabel(p.path))}</option>`)
      .join('');
  el.editProjectSelect.value = node.workspace || '';
  el.editProjectSelect.disabled = nodeScope !== 'project';
  el.editWorkspace.disabled = nodeScope !== 'project';

  const path = node.source === 'native_md' ? node.originFile : node.workspace;
  el.drawerSyncPath.classList.toggle('hidden', !path);
  el.drawerSyncPath.textContent = path || '';

  const created = node.createdAt ? new Date(node.createdAt).toLocaleString() : '-';
  el.drawerMeta.textContent = `ID: ${node.id} · 来源: ${node.source || 'agent'} · 访问 ${
    node.accessCount || 0
  } 次 · 创建于 ${created}`;

  renderDrawerEdges(nodeId);

  // Capability-gated host actions
  el.btnAttachContext.classList.toggle('hidden', !ui.capabilities?.updateModelContext);
  el.btnSendChat.classList.toggle('hidden', !ui.capabilities?.message);

  setDrawerMode(edit);
  el.drawer.classList.remove('hidden');
  renderGraph(expand);
}

function inRelationScope(node) {
  return inScope(node) || (ui.scopeFilter === 'project' && getNodeScope(node) === 'global');
}

function renderDrawerEdges(nodeId) {
  const nodeById = new Map(ui.state.nodes.map((n) => [n.id, n]));
  const incident = (ui.incident.get(nodeId) || []).filter(edge =>
    inRelationScope(nodeById.get(edge.source === nodeId ? edge.target : edge.source))
  );
  const readOnly = nodeById.get(nodeId).source === 'native_md';
  el.btnAddEdge.parentElement.classList.toggle('hidden', readOnly);

  if (incident.length === 0) {
    el.drawerEdgesList.innerHTML = `<div class="mg-meta-line">暂无关联</div>`;
  } else {
    el.drawerEdgesList.innerHTML = incident
      .map((e) => {
        const isOut = e.source === nodeId;
        const other = nodeById.get(isOut ? e.target : e.source);
        const rel = e.label || RELATION_LABELS[e.relation] || e.relation;
        const arrow = isOut ? `→ (${escapeHtml(rel)}) →` : `← (${escapeHtml(rel)}) ←`;
        const targetId = other?.id || '';
        const remove = readOnly || other?.source === 'native_md' ? '' :
          `<button type="button" class="mg-inline-icon" data-del-edge="${escapeHtml(e.id)}" title="断开关系">${iconSvg('close')}</button>`;
        return `
          <div class="mg-edge-item">
            <span>${arrow} <b class="${targetId ? 'mg-edge-jump' : ''}" data-jump-node="${escapeHtml(targetId)}">${escapeHtml(other?.title || '未知节点')}</b></span>
            ${remove}
          </div>`;
      })
      .join('');

    el.drawerEdgesList.querySelectorAll('[data-jump-node]').forEach((jumpEl) => {
      jumpEl.addEventListener('click', () => {
        if (jumpEl.dataset.jumpNode) openDrawer(jumpEl.dataset.jumpNode);
      });
    });

    el.drawerEdgesList.querySelectorAll('[data-del-edge]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await callTool('app_manage_edge', {
          action: 'delete',
          edgeId: btn.dataset.delEdge,
        });
        if (res?.state) {
          applyState(res.state);
          renderDrawerEdges(nodeId);
          showToast('已删除图谱关系边');
        }
      });
    });
  }

  if (!readOnly) renderEdgeTargets();
}

function renderEdgeTargets() {
  const current = ui.state.nodes.find((n) => n.id === ui.selectedNodeId);
  const overrides = el.edgeRelationSelect.value === 'overrides';
  const others = ui.state.nodes.filter((n) =>
    n.id !== current.id && n.status === 'active' && n.source !== 'native_md' && inRelationScope(n) &&
    (!overrides || n.workspace === current.workspace)
  );
  el.edgeTargetSelect.innerHTML =
    others.length > 0
      ? others
          .map((n) => `<option value="${escapeHtml(n.id)}">[${escapeHtml(getProjectLabel(n.workspace) || '全局')}] ${escapeHtml(n.title)}</option>`)
          .join('')
      : '<option value="">无其他节点</option>';
  el.btnAddEdge.disabled = others.length === 0;
}

function closeDrawer() {
  if (ui.page.kind === 'relations') popPage();
  ui.selectedNodeId = null;
  el.drawer.classList.add('hidden');
}

function renderDrawerConflictBanner(nodeId) {
  const conflicts = (ui.activeConflicts.get(nodeId) || []).filter((c) =>
    ui.state.nodes.some((n) => n.id === c.targetId && n.status === 'active' && n.source !== 'native_md')
  );
  if (conflicts.length === 0) {
    ui.activeConflicts.delete(nodeId);
    el.drawerConflictBanner.classList.add('hidden');
    el.drawerConflictBanner.innerHTML = '';
    return;
  }

  const top = conflicts[0];
  el.drawerConflictBanner.classList.remove('hidden');
  el.drawerConflictBanner.innerHTML = `
    <div class="mg-conflict-banner-title">${escapeHtml(top.kindLabel || '疑似冲突')}：与旧记忆「${escapeHtml(
      top.targetTitle
    )}」可能冲突</div>
    <div>${escapeHtml((top.reasons || []).join(' · '))}</div>
    <div class="mg-conflict-banner-actions">
      <button type="button" class="mg-btn-secondary mg-btn-sm" id="btn-banner-override">用本条覆盖旧记忆</button>
      <button type="button" class="mg-btn-secondary mg-btn-sm" id="btn-banner-jump">查看旧记忆</button>
      <button type="button" class="mg-btn-secondary mg-btn-sm" id="btn-banner-ignore">忽略</button>
    </div>
  `;

  el.drawerConflictBanner.querySelector('#btn-banner-override')?.addEventListener('click', async () => {
    const res = await callTool('app_override_existing', { sourceId: nodeId, targetId: top.targetId });
    if (res?.state) {
      ui.activeConflicts.delete(nodeId);
      applyState(res.state);
      openDrawer(nodeId);
      showToast(`已用本条覆盖「${top.targetTitle}」并建立 overrides 边`);
    }
  });
  el.drawerConflictBanner.querySelector('#btn-banner-jump')?.addEventListener('click', () => {
    openDrawer(top.targetId);
  });
  el.drawerConflictBanner.querySelector('#btn-banner-ignore')?.addEventListener('click', () => {
    ui.activeConflicts.delete(nodeId);
    renderDrawerConflictBanner(nodeId);
  });
}

// Pending Memory Inbox Drawer
function syncInboxPill() {
  const total = Number(ui.state.pendingCount || 0);
  const conflicts = Number(ui.state.conflictPendingCount || 0);
  el.inboxBadge.textContent = String(total);
  el.inboxBadge.classList.toggle('hidden', total === 0);
  el.btnInbox.classList.toggle('has-items', total > 0 && conflicts === 0);
  el.btnInbox.classList.toggle('has-conflicts', conflicts > 0);
  el.btnInbox.title =
    total === 0
      ? '待审收件箱（当前为空）'
      : `待审收件箱：${total} 条待确认${conflicts > 0 ? `（含 ${conflicts} 条疑似冲突）` : ''}`;
  el.inboxDrawerCount.textContent = String(total);

  if (!el.inboxDrawer.classList.contains('hidden')) {
    renderInboxDrawer();
  }
}

function openInboxDrawer() {
  closeDrawer();
  renderGraph();
  hideNodeTooltip();
  renderInboxDrawer();
  el.workspace.inert = true;
  el.inboxBackdrop.classList.remove('hidden');
  el.inboxDrawer.classList.remove('hidden');
  el.btnCloseInbox.focus();
}

function closeInboxDrawer() {
  if (el.inboxDrawer.classList.contains('hidden')) return;
  el.inboxDrawer.classList.add('hidden');
  el.inboxBackdrop.classList.add('hidden');
  el.workspace.inert = false;
  el.btnInbox.focus();
}

function renderInboxDrawer() {
  const items = ui.state.pendingNodes || [];
  el.inboxDrawerCount.textContent = String(items.length);
  el.inboxToolbar.classList.toggle('hidden', items.length === 0);

  if (items.length === 0) {
    el.inboxList.innerHTML = `
      <div class="mg-inbox-empty">
        <div style="font-weight:600;color:var(--mg-text);margin-bottom:4px">收件箱已清空</div>
        <div>在 Codex 中提交消息后，可在这里审核自动提取的记忆。</div>
      </div>`;
    return;
  }

  const safeCount = items.filter((n) => (n.pendingMeta?.conflicts || []).length === 0).length;
  el.btnInboxApproveSafe.disabled = safeCount === 0;
  el.btnInboxApproveSafe.textContent = `批准无冲突项 (${safeCount})`;

  el.inboxList.innerHTML = items
    .map((n) => {
      const conflicts = n.pendingMeta?.conflicts || [];
      const topConflict = conflicts[0] || null;
      const isDup = topConflict?.kind === 'near_duplicate';
      const scopeLabel =
        n.scope === 'project' && n.workspace
          ? `项目 · ${getProjectLabel(n.workspace)}`
          : '全局';

      const conflictHtml = topConflict
        ? `
        <div class="mg-conflict-box ${isDup ? 'is-dup' : ''}">
          <div class="mg-conflict-head">
            <span>${escapeHtml(topConflict.kindLabel || '疑似冲突')}</span>
            <span>匹配度 ${Math.round((topConflict.score || 0) * 100)}%</span>
          </div>
          <div class="mg-conflict-reasons">
            ${(topConflict.reasons || [])
              .map((r) => `<span class="mg-conflict-reason-tag">${escapeHtml(r)}</span>`)
              .join('')}
          </div>
          <div class="mg-conflict-old">
            <div class="mg-conflict-old-title" data-jump-old="${escapeHtml(topConflict.targetId)}" title="点击查看现有节点">
              现有记忆：${escapeHtml(topConflict.targetTitle)}
            </div>
            <div>${escapeHtml(topConflict.targetContent || '')}</div>
          </div>
        </div>`
        : '';

      const canMerge = topConflict && ui.state.nodes.some((target) =>
        target.id === topConflict.targetId && target.source !== 'native_md' && target.workspace === n.workspace
      );
      const actionButtons = canMerge
        ? isDup
          ? `
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="dismiss">丢弃</button>
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="approve">仍作为新记忆</button>
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="merge" data-target="${escapeHtml(topConflict.targetId)}">合并到旧记忆</button>`
          : `
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="dismiss">丢弃</button>
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="merge" data-target="${escapeHtml(topConflict.targetId)}">合并</button>
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="approve">保留为新</button>
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="override" data-target="${escapeHtml(topConflict.targetId)}">覆盖旧记忆</button>`
        : `
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="dismiss">丢弃</button>
            <button type="button" class="mg-btn-secondary mg-btn-sm" data-act="approve">批准入库</button>`;

      return `
        <div class="mg-inbox-card ${topConflict ? 'has-conflict' : ''}" data-pending-id="${escapeHtml(n.id)}">
          <div class="mg-inbox-card-head">
            <div class="mg-inbox-meta-row">
              <span class="mg-tag">${escapeHtml(scopeLabel)}</span>
            </div>
            <select class="mg-inbox-select" data-field="category" title="调整记忆分类">
              ${HUB_SPECS.map(({ id, label }) =>
                `<option value="${id}" ${n.category === id ? 'selected' : ''}>${label}</option>`
              ).join('')}
            </select>
          </div>
          <input class="mg-inbox-title-input" data-field="title" type="text" maxlength="60" value="${escapeHtml(n.title || '')}" />
          <textarea class="mg-inbox-content-input" data-field="content" rows="3">${escapeHtml(n.content || '')}</textarea>
          ${conflictHtml}
          <div class="mg-inbox-actions">${actionButtons}</div>
        </div>`;
    })
    .join('');

  el.inboxList.querySelectorAll('[data-jump-old]').forEach((nodeEl) => {
    nodeEl.addEventListener('click', () => {
      if (nodeEl.dataset.jumpOld) openDrawer(nodeEl.dataset.jumpOld);
    });
  });

  el.inboxList.querySelectorAll('.mg-inbox-card').forEach((card) => {
    const id = card.dataset.pendingId;
    card.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.act;
        const targetId = btn.dataset.target || '';
        const patch = {
          title: card.querySelector('[data-field="title"]')?.value?.trim(),
          content: card.querySelector('[data-field="content"]')?.value?.trim(),
          category: card.querySelector('[data-field="category"]')?.value,
        };
        btn.disabled = true;
        try {
          const res = await callTool('app_review_pending', {
            action,
            id,
            targetId: targetId || undefined,
            patch: action === 'dismiss' ? undefined : patch,
          });
          if (res?.state) {
            applyState(res.state);
            const toastMap = {
              approve: '记忆已生效',
              override: '已覆盖旧记忆并建立 overrides 关系边',
              merge: '已合并到旧记忆',
              dismiss: '已丢弃并记录指纹，后续不再重复捕获',
            };
            showToast(toastMap[action] || '已处理');
          }
        } finally {
          btn.disabled = false;
        }
      });
    });
  });
}

// Settings Modal
function openSettings() {
  const c = ui.state.config;
  el.cfgSyncEnabled.checked = c.nativeSync?.enabled !== false;

  const projCount = ui.state.sync?.projects?.length || 0;
  const fileCount = ui.state.sync?.files?.length || 0;
  const lastSync = ui.state.sync?.lastSyncAt
    ? new Date(ui.state.sync.lastSyncAt).toLocaleTimeString()
    : '尚未读取';
  el.cfgSyncSummary.textContent = `${projCount} 个项目 · ${fileCount} 份规则文件 · 最近读取 ${lastSync}`;

  el.cfgAutoInject.checked = Boolean(c.autoInject);
  el.cfgAutoCapture.checked = c.autoCapture !== false;
  el.cfgInboxEnabled.checked = c.inbox?.enabled !== false;
  el.cfgInboxAutoCapture.checked = c.inbox?.routeAutoCapture !== false;
  el.cfgMaxInject.value = String(c.maxInjectNodes ?? 6);
  el.cfgMaxHops.value = String(c.maxHops ?? 2);

  const hs = ui.state.hookStatus || {};
  const fmtTs = (ts) => (ts ? new Date(ts).toLocaleTimeString() : '尚未触发');
  el.cfgHookStatus.textContent = `会话开始 ${fmtTs(hs.lastSessionStartAt)}   ·   消息提交 ${fmtTs(hs.lastUserPromptSubmitAt)}   ·   已召回 ${hs.totalInjections || 0} 条`;

  el.cfgEmbEnabled.checked = Boolean(c.embedding?.enabled);
  el.cfgEmbProvider.value = c.embedding?.provider || 'ollama';
  el.cfgEmbModel.value = c.embedding?.model || '';
  el.cfgEmbUrl.value = c.embedding?.baseUrl || '';
  el.cfgEmbKey.value = '';

  el.cfgDataDir.value = ui.state.dataDir;
  const source = ui.state.dataDirSource;
  el.cfgDataDir.readOnly = source === 'cli' || source === 'env';
  el.cfgDataHint.textContent = el.cfgDataDir.readOnly
    ? `存储位置由 ${source === 'cli' ? '--data-dir' : 'MEMGRAPH_DATA_DIR'} 指定。`
    : '填写新建或空文件夹的绝对路径。保存后会将图谱、配置（含已保存的密钥）和会话数据复制到新位置，原目录保留。';
  el.importBox.classList.add('hidden');
  el.workspace.inert = true;
  el.settingsModal.classList.remove('hidden');
  el.btnCloseSettings.focus();
  document.getElementById('settings-body').scrollTop = 0;
}

function closeSettings() {
  el.settingsModal.classList.add('hidden');
  el.workspace.inert = false;
  el.btnSettings.focus();
}

function syncStatusPill() {
  const on = Boolean(ui.state.config?.enabled);
  el.btnToggleEnabled.classList.toggle('is-on', on);
  el.btnToggleEnabled.classList.toggle('is-off', !on);
  el.statusLabel.textContent = on ? '记忆已开启' : '记忆已暂停';
  el.btnToggleEnabled.setAttribute('aria-pressed', String(on));
}

function applyState(nextState) {
  if (!nextState) return;
  ui.state = nextState;
  ui.incident = indexEdges(nextState.edges);
  if (ui.selectedNodeId && !nextState.nodes.some(n => n.id === ui.selectedNodeId)) closeDrawer();

  // Keep literal search results current during edits and silent refreshes.
  const search = ui.page.kind === 'relations' ? ui.page.parent : ui.page;
  if (search.kind === 'search' && !nextState.config.embedding?.enabled) {
    const eligible = scopedMemories(getVisibleActiveNodes(), search.parent);
    const ids = new Set(filterList(eligible, 'all', search.query).map(n => n.id));
    const ranked = search.ids.filter(id => ids.delete(id));
    search.ids = [...ranked, ...ids];
  }
  if (!ui.workspace) ui.workspace = nextState.workspace || '';
  if (nextState.config?.uiTheme) {
    ui.themePref = nextState.config.uiTheme;
  }
  applyResolvedTheme();
  syncStatusPill();
  syncInboxPill();
  syncScopeControls();
  syncFilterControls();
  renderGraph(true);
  if (ui.viewMode === 'list') {
    renderListView();
  }
}

function syncViews() {
  const list = ui.viewMode === 'list';
  const dashboard = !list && ui.page.kind === 'dashboard';
  const graph = !list && !dashboard;
  el.root.classList.toggle('is-graph', graph);
  el.dashboard.classList.toggle('hidden', !dashboard);
  el.stage.classList.toggle('hidden', !graph);
  el.zoomControls.classList.toggle('hidden', !graph);
  el.filterBar.classList.toggle('hidden', !graph);
  el.listStage.classList.toggle('hidden', !list);
  el.btnBack.classList.toggle('hidden', dashboard);
  el.btnModeSearch.classList.toggle('hidden', list);
  for (const [button, on] of [[el.btnDashboard, dashboard], [el.btnNetwork, graph], [el.btnViewToggle, list]]) {
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', String(on));
  }
}

function setViewMode(mode) {
  closeDrawer();
  closeInboxDrawer();
  ui.viewMode = mode;
  if (mode === 'list') {
    if (ui.searchMode) setSearchMode(false);
    syncViews();
    renderListView();
  } else {
    renderGraph(true);
  }
}

function showRoot(kind) {
  closeDrawer();
  ui.page = { kind, offset: 0 };
  ui.nodePositions.clear();
  if (kind === 'dashboard') {
    ui.visibleCategories = new Set(CATEGORY_IDS);
    syncFilterControls();
  }
  if (ui.searchMode) setSearchMode(false);
  setViewMode('graph');
}

function setSearchMode(enabled) {
  if (!enabled && ui.searchMode) clearSearch(false);
  ui.searchMode = enabled;
  el.btnModeSearch.classList.toggle('active', enabled);
  el.quickForm.classList.toggle('is-search-mode', enabled);
  el.quickInput.placeholder = enabled
    ? '搜索当前范围…'
    : '记录新记忆…';
}

let searchTicket = 0;

async function runSearch(query) {
  const ticket = ++searchTicket;
  const origin = ui.page;
  const previous = origin.kind === 'relations' ? origin.parent : origin;
  const base = previous.kind === 'search' ? previous.parent : previous;
  const res = await callTool('app_search_graph', {
    query,
    workspace: ui.scopeFilter === 'project' ? ui.selectedProjectPath : '',
    scope: ui.scopeFilter,
    categories: base.category ? [base.category] : [...ui.visibleCategories],
    ...(base.kind === 'topic' && { nodeIds: scopedMemories(getVisibleActiveNodes(), base).map(n => n.id) }),
  });
  if (!res || ticket !== searchTicket || origin !== ui.page || !ui.searchMode) return;
  const detail = ui.selectedNodeId
    ? { id: ui.selectedNodeId, offset: origin.offset, camera: { ...ui.camera } }
    : previous.detail;
  closeDrawer();
  if (previous.kind === 'search') popPage();
  enterPage({ kind: 'search', query, ids: res.matchedIds, detail });
  renderGraph(true);
}

function clearSearch(restoreDetail = true) {
  searchTicket++;
  if (ui.page.kind === 'relations' && ui.page.parent.kind === 'search') closeDrawer();
  const detail = ui.page.detail;
  if (ui.page.kind === 'search') popPage();
  el.quickInput.value = '';
  el.btnSubmit.classList.remove('ready');
  renderGraph();
  if (restoreDetail && detail && ui.state.nodes.some(n => n.id === detail.id)) {
    openDrawer(detail.id, { offset: detail.offset });
    ui.camera = detail.camera;
    applyCameraTransform();
  }
}

function resetScope() {
  closeDrawer();
  if (ui.searchMode) {
    el.quickInput.value = '';
    el.btnSubmit.classList.remove('ready');
  }
  ui.page = { kind: ui.page.kind === 'dashboard' ? 'dashboard' : 'overview', offset: 0 };
  ui.listOffset = 0;
  ui.nodePositions.clear();
  syncScopeControls();
  syncFilterControls();
  if (ui.viewMode === 'list') renderListView();
  else renderGraph(true);
}

// Pan & Wheel Zoom + Click Empty Canvas to Deselect/Close Drawer
let panState = null;
el.stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || el.graphNav.contains(e.target)) return;
  hideNodeTooltip();
  panState = {
    startX: e.clientX,
    startY: e.clientY,
    origX: ui.camera.x,
    origY: ui.camera.y,
    moved: false,
  };
  el.stage.classList.add('is-panning');
});

window.addEventListener('pointermove', (e) => {
  if (!panState) return;
  if ((e.buttons & 1) === 0) {
    panState = null;
    el.stage.classList.remove('is-panning');
    return;
  }
  const dx = e.clientX - panState.startX;
  const dy = e.clientY - panState.startY;
  if (Math.hypot(dx, dy) > 5) panState.moved = true;
  ui.camera.x = panState.origX + dx;
  ui.camera.y = panState.origY + dy;
  applyCameraTransform();
});

window.addEventListener('pointerup', () => {
  if (!panState) return;
  const wasClick = !panState.moved;
  panState = null;
  el.stage.classList.remove('is-panning');
  if (wasClick && (ui.selectedNodeId || !el.inboxDrawer.classList.contains('hidden'))) {
    closeDrawer();
    closeInboxDrawer();
    renderGraph();
  }
});

el.stage.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = el.stage.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextScale = Math.max(ui.camera.minScale, Math.min(2.4, ui.camera.scale * factor));
    const ratio = nextScale / ui.camera.scale;
    ui.camera.x = mx - (mx - ui.camera.x) * ratio;
    ui.camera.y = my - (my - ui.camera.y) * ratio;
    ui.camera.scale = nextScale;
    applyCameraTransform();
  },
  { passive: false }
);

// Hide floating menus when the next interaction starts outside them.
document.addEventListener('pointerdown', (event) => {
  if (!el.btnInfo.contains(event.target)) el.infoPopover.classList.add('hidden');
  if (!el.btnCatMenu.contains(event.target) && !el.catPicker.contains(event.target)) {
    el.catPicker.classList.add('hidden');
  }
});

el.btnBack.addEventListener('click', goBack);
el.graphUp.addEventListener('click', goBack);

el.btnInfo.addEventListener('click', (e) => {
  e.stopPropagation();
  el.infoPopover.classList.toggle('hidden');
});

el.btnDashboard.addEventListener('click', () => showRoot('dashboard'));
el.btnNetwork.addEventListener('click', () => showRoot('overview'));

el.btnViewToggle.addEventListener('click', () => {
  setViewMode(ui.viewMode === 'graph' ? 'list' : 'graph');
});

el.btnThemeToggle.addEventListener('click', async () => {
  const currentActive = resolveActiveTheme();
  const nextTheme = currentActive === 'dark' ? 'light' : 'dark';
  ui.themePref = nextTheme;
  applyResolvedTheme();
  showToast(nextTheme === 'light' ? '已切换至白日模式' : '已切换至暗夜模式');
  await callTool('app_update_config', { uiTheme: nextTheme });
});

el.btnSettings.addEventListener('click', openSettings);
el.btnCloseSettings.addEventListener('click', closeSettings);
el.btnCancelSettings.addEventListener('click', closeSettings);

el.btnInbox.addEventListener('click', () => {
  if (el.inboxDrawer.classList.contains('hidden')) {
    openInboxDrawer();
  } else {
    closeInboxDrawer();
  }
});
el.btnCloseInbox.addEventListener('click', closeInboxDrawer);
el.inboxBackdrop.addEventListener('click', closeInboxDrawer);

el.btnInboxApproveSafe.addEventListener('click', async () => {
  el.btnInboxApproveSafe.disabled = true;
  try {
    const res = await callTool('app_review_pending', { action: 'approve_safe' });
    if (res?.state) {
      applyState(res.state);
      const r = res.result || {};
      showToast(`已批准 ${r.processed || 0} 条无冲突记忆，剩余 ${r.remaining || 0} 条待审`);
    }
  } finally {
    el.btnInboxApproveSafe.disabled = false;
  }
});

el.btnInboxDismissAll.addEventListener('click', async () => {
  const res = await callTool('app_review_pending', { action: 'dismiss_all' });
  if (res?.state) {
    applyState(res.state);
    showToast(`已清空 ${res.result?.processed || 0} 条待审记忆`);
  }
});

// Scope Switcher (All / Global Memory / Project Memory)
el.scopeSwitcher.querySelectorAll('.mg-scope-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    ui.scopeFilter = btn.dataset.scope;
    if (ui.scopeFilter === 'global') {
      ui.inputScope = 'global';
    } else if (ui.scopeFilter === 'project') {
      ui.inputScope = 'project';
      if (!ui.selectedProjectPath && ui.workspace) {
        ui.selectedProjectPath = ui.workspace;
      }
    }
    resetScope();
  });
});

el.projectFilterSelect.addEventListener('change', () => {
  ui.selectedProjectPath = el.projectFilterSelect.value;
  ui.inputScope = 'project';
  resetScope();
});

el.btnInputScope.addEventListener('click', () => {
  if (ui.inputScope === 'global') {
    const target = getTargetProjectPath();
    if (!target) {
      showToast('未检测到可用项目目录，可在顶部切换到项目 选择');
      return;
    }
    ui.inputScope = 'project';
  } else {
    ui.inputScope = 'global';
  }
  syncScopeControls();
});

el.btnSyncNow.addEventListener('click', async () => {
  el.btnSyncNow.classList.add('is-syncing');
  try {
    const res = await callTool('app_sync_native', {
      workspace: ui.selectedProjectPath || ui.workspace || '',
    });
    if (res?.state) {
      applyState(res.state);
      const p = res.pull || {};
      showToast(`已刷新 AGENTS.md，新增 ${p.imported || 0} 条，清理 ${p.removed || 0} 条`);
    }
  } finally {
    el.btnSyncNow.classList.remove('is-syncing');
  }
});

el.editScope.addEventListener('change', () => {
  const isProj = el.editScope.value === 'project';
  el.editProjectSelect.disabled = !isProj;
  el.editWorkspace.disabled = !isProj;
  if (!isProj) {
    el.editProjectSelect.value = '';
    el.editWorkspace.value = '';
  } else if (!el.editWorkspace.value) {
    const fallback = getTargetProjectPath();
    if (fallback) {
      el.editWorkspace.value = fallback;
      el.editProjectSelect.value = fallback;
    }
  }
});

el.editProjectSelect.addEventListener('change', () => {
  if (el.editProjectSelect.value) {
    el.editScope.value = 'project';
    el.editWorkspace.disabled = false;
    el.editWorkspace.value = el.editProjectSelect.value;
  }
});

el.btnToggleEnabled.addEventListener('click', async () => {
  const res = await callTool('app_toggle_enabled', {});
  if (res?.state) {
    applyState(res.state);
    showToast(res.enabled ? 'MemGraph 已开启' : 'MemGraph 已暂停');
  }
});

el.btnZoomIn.addEventListener('click', () => {
  const rect = el.stage.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const next = Math.min(2.4, ui.camera.scale * 1.18);
  const ratio = next / ui.camera.scale;
  ui.camera.x = cx - (cx - ui.camera.x) * ratio;
  ui.camera.y = cy - (cy - ui.camera.y) * ratio;
  ui.camera.scale = next;
  applyCameraTransform();
});

el.btnZoomOut.addEventListener('click', () => {
  const rect = el.stage.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const next = Math.max(ui.camera.minScale, ui.camera.scale * 0.84);
  const ratio = next / ui.camera.scale;
  ui.camera.x = cx - (cx - ui.camera.x) * ratio;
  ui.camera.y = cy - (cy - ui.camera.y) * ratio;
  ui.camera.scale = next;
  applyCameraTransform();
});

el.btnZoomFit.addEventListener('click', () => {
  // Also release any manually dragged pin positions so layout snaps cleanly back
  for (const [id, p] of ui.nodePositions.entries()) {
    if (p.manual) ui.nodePositions.delete(id);
  }
  renderGraph();
  fitGraphToView();
});

// Category Color & Semantic Edge Filter Bar Events
el.colorFilterGroup.querySelectorAll('.mg-color-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const cat = chip.dataset.cat;
    if (ui.visibleCategories.has(cat)) {
      if (ui.visibleCategories.size === 1) {
        ui.visibleCategories = new Set(CATEGORY_IDS);
      } else {
        ui.visibleCategories.delete(cat);
      }
    } else {
      ui.visibleCategories.add(cat);
    }
    resetScope();
  });

  chip.addEventListener('dblclick', (e) => {
    e.preventDefault();
    ui.visibleCategories = new Set([chip.dataset.cat]);
    resetScope();
  });
});

el.btnEdgeMode.addEventListener('click', () => {
  const order = ['focus', 'all', 'hidden'];
  ui.edgeMode = order[(order.indexOf(ui.edgeMode) + 1) % order.length];
  syncFilterControls();
  renderGraph();
});

el.btnResetFilters.addEventListener('click', () => {
  ui.visibleCategories = new Set(CATEGORY_IDS);
  ui.edgeMode = 'focus';
  resetScope();
});

el.btnCatMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  el.catPicker.classList.toggle('hidden');
});

el.catPicker.querySelectorAll('.mg-cat-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    ui.selectedInputCategory = chip.dataset.cat;
    el.catPicker.querySelectorAll('.mg-cat-chip').forEach((c) => c.classList.toggle('active', c === chip));
    if (ui.selectedInputCategory === 'auto') {
      el.selectedCatBadge.classList.add('hidden');
    } else {
      el.selectedCatBadge.textContent = HUB_BY_ID[ui.selectedInputCategory]?.label || '';
      el.selectedCatBadge.classList.remove('hidden');
    }
    el.catPicker.classList.add('hidden');
    setSearchMode(false);
    el.quickInput.focus();
  });
});

el.btnModeSearch.addEventListener('click', () => {
  setSearchMode(!ui.searchMode);
  el.quickInput.focus();
});

el.quickInput.addEventListener('input', () => {
  el.btnSubmit.classList.toggle('ready', el.quickInput.value.trim().length > 0);
});

el.quickForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = el.quickInput.value.trim();
  if (!text) return;

  if (ui.searchMode) {
    await runSearch(text);
    return;
  }

  el.btnSubmit.disabled = true;
  try {
    const targetWorkspace = ui.inputScope === 'project' ? getTargetProjectPath() : '';
    if (ui.inputScope === 'project' && !targetWorkspace) {
      showToast('请先从顶部选择项目');
      return;
    }
    const res = await callTool('app_quick_add', {
      text,
      category: ui.selectedInputCategory,
      scope: ui.inputScope,
      workspace: targetWorkspace,
    });
    if (res?.state) {
      el.quickInput.value = '';
      el.btnSubmit.classList.remove('ready');
      applyState(res.state);
      const createdNode = res.created?.node;
      if (createdNode) {
        const conflicts = res.conflicts || [];
        const scopeLabel = getNodeScope(createdNode) === 'project' ? '项目Memory' : '全局Memory';
        const catLabel = HUB_BY_ID[createdNode.category]?.label || '';
        const edgeCnt = res.created?.createdEdges?.length || 0;
        if (conflicts.length > 0) {
          ui.activeConflicts.set(createdNode.id, conflicts);
          openDrawer(createdNode.id);
          showToast(`已记录「${createdNode.title}」，检测到与「${conflicts[0].targetTitle}」疑似冲突`);
        } else {
          showToast(
            `已写入[${scopeLabel}·${catLabel}]「${createdNode.title}」${
              edgeCnt > 0 ? ` · 自动连线 ${edgeCnt} 条` : ''
            }`
          );
        }
        fitGraphToView();
      }
    }
  } finally {
    el.btnSubmit.disabled = false;
  }
});

el.btnClearSearch.addEventListener('click', () => clearSearch());

// List View Controls
document.getElementById('list-tabs').querySelectorAll('.mg-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    ui.listCategory = tab.dataset.cat;
    ui.listOffset = 0;
    document.getElementById('list-tabs').querySelectorAll('.mg-tab').forEach((t) => t.classList.toggle('active', t === tab));
    renderListView();
  });
});

el.listSearchInput.addEventListener('input', () => {
  ui.listQuery = el.listSearchInput.value;
  ui.listOffset = 0;
  renderListView();
});

// Drawer Actions
el.btnCloseDrawer.addEventListener('click', () => {
  closeDrawer();
  renderGraph();
});
el.btnToggleEdit.addEventListener('click', () => setDrawerMode(!drawerEditMode));
el.btnOpenEdit.addEventListener('click', () => setDrawerMode(true));
el.btnCancelEdit.addEventListener('click', () => setDrawerMode(false));

el.btnSaveNode.addEventListener('click', async () => {
  if (!ui.selectedNodeId) return;
  const entities = el.editEntities.value
    .split(/[,，、]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const nextScope = el.editScope.value;
  const nextWs = nextScope === 'project' ? el.editWorkspace.value.trim() : '';
  if (nextScope === 'project' && !nextWs) {
    showToast('请选择项目或填写工作区路径');
    return;
  }
  const res = await callTool('app_update_node', {
    id: ui.selectedNodeId,
    title: el.editTitle.value.trim(),
    category: el.editCategory.value,
    scope: nextScope,
    importance: Number(el.editImportance.value),
    content: el.editContent.value.trim(),
    entities,
    workspace: nextWs,
  });
  if (res?.state) {
    applyState(res.state);
    openDrawer(ui.selectedNodeId);
    showToast('记忆已保存');
  }
});

el.btnDeleteNode.addEventListener('click', async () => {
  if (!ui.selectedNodeId) return;
  const id = ui.selectedNodeId;
  const res = await callTool('app_delete_node', { id, hard: true });
  if (res?.state) {
    ui.nodePositions.delete(id);
    closeDrawer();
    applyState(res.state);
    showToast('已删除记忆节点');
  }
});

el.edgeRelationSelect.addEventListener('change', renderEdgeTargets);

el.btnAddEdge.addEventListener('click', async () => {
  const target = el.edgeTargetSelect.value;
  if (!ui.selectedNodeId || !target) return;
  const res = await callTool('app_manage_edge', {
    action: 'create',
    source: ui.selectedNodeId,
    target,
    relation: el.edgeRelationSelect.value,
  });
  if (res?.state) {
    applyState(res.state);
    renderDrawerEdges(ui.selectedNodeId);
    showToast('已建立图谱关系边');
  }
});

el.btnAttachContext.addEventListener('click', async () => {
  const node = ui.state.nodes.find((n) => n.id === ui.selectedNodeId);
  if (!node || !ui.capabilities?.updateModelContext) return;
  const label = `${HUB_BY_ID[node.category]?.label || '记忆'}·${node.title}`;
  await app.updateModelContext({
    content: [
      {
        type: 'text',
        text: `[个人记忆 · ${label}]\n${node.content}`,
      },
    ],
  });
  showToast(`已将「${node.title}」附带到下轮对话上下文`);
});

el.btnSendChat.addEventListener('click', async () => {
  const node = ui.state.nodes.find((n) => n.id === ui.selectedNodeId);
  if (!node || !ui.capabilities?.message) return;
  await app.sendMessage({
    role: 'user',
    content: [
      {
        type: 'text',
        text: `请结合我的这条个人记忆来协助我：[${HUB_BY_ID[node.category]?.label}] ${node.title} — ${node.content}`,
      },
    ],
  });
  showToast('已发送到当前对话');
});

// Settings Save & Export/Import
el.btnSaveSettings.addEventListener('click', async () => {
  const dataDir = el.cfgDataDir.value.trim();
  const switching = !el.cfgDataDir.readOnly && dataDir !== ui.state.dataDir;
  if (switching && !dataDir) {
    el.cfgDataDir.focus();
    showToast('请填写本地文件夹的绝对路径');
    return;
  }
  const patch = {
    ...(switching && { dataDir }),
    autoInject: el.cfgAutoInject.checked,
    autoCapture: el.cfgAutoCapture.checked,
    maxInjectNodes: Number(el.cfgMaxInject.value) || 6,
    maxHops: Number(el.cfgMaxHops.value),
    inbox: {
      enabled: el.cfgInboxEnabled.checked,
      routeAutoCapture: el.cfgInboxAutoCapture.checked,
    },
    nativeSync: {
      enabled: el.cfgSyncEnabled.checked,
    },
    embedding: {
      enabled: el.cfgEmbEnabled.checked,
      provider: el.cfgEmbProvider.value,
      model: el.cfgEmbModel.value.trim(),
      baseUrl: el.cfgEmbUrl.value.trim(),
      ...(el.cfgEmbKey.value.trim() && { apiKey: el.cfgEmbKey.value.trim() }),
    },
  };
  el.btnSaveSettings.disabled = true;
  try {
    const res = await callTool('app_update_config', patch);
    if (res?.state) {
      applyState(res.state);
      closeSettings();
      showToast(switching ? '配置已保存，正在使用新目录' : '配置已保存');
    }
  } finally {
    el.btnSaveSettings.disabled = false;
  }
});

el.btnExportJson.addEventListener('click', async () => {
  const res = await callTool('app_export_import', { action: 'export' });
  if (res?.exportedJson) {
    try {
      await navigator.clipboard.writeText(res.exportedJson);
      showToast('已复制完整记忆图谱 JSON 到剪贴板');
    } catch {
      el.importBox.classList.remove('hidden');
      el.importTextarea.value = res.exportedJson;
      showToast('已生成导出 JSON，可手动复制');
    }
  }
});

el.btnImportToggle.addEventListener('click', () => {
  el.importBox.classList.toggle('hidden');
});

el.btnImportConfirm.addEventListener('click', async () => {
  const jsonText = el.importTextarea.value.trim();
  if (!jsonText) return;
  try {
    const res = await callTool('app_export_import', {
      action: 'import',
      mode: 'merge',
      jsonText,
    });
    if (res?.state) {
      applyState(res.state);
      el.importTextarea.value = '';
      el.importBox.classList.add('hidden');
      showToast(`导入成功：${res.summary?.importedNodes || 0} 条记忆`);
    }
  } catch {
    showToast('JSON 格式有误，导入失败');
  }
});

window.addEventListener('resize', () => renderGraph(true));

// Register MCP Apps lifecycle handlers BEFORE connecting
app.ontoolinput = ({ arguments: args }) => {
  if (args?.workspace) ui.workspace = args.workspace;
};

app.ontoolresult = (result) => {
  const init = result?.structuredContent?.initialFocus;
  if (init) {
    if (init.workspace) {
      ui.workspace = init.workspace;
      ui.selectedProjectPath = init.workspace;
    }
    if (init.scope && ['all', 'global', 'project'].includes(init.scope)) {
      ui.scopeFilter = init.scope;
      if (init.scope === 'project') ui.inputScope = 'project';
      if (init.scope === 'global') ui.inputScope = 'global';
    }
    closeDrawer();
    ui.page = { kind: init.viewMode === 'graph' ? 'overview' : 'dashboard', offset: 0 };
    if (init.focusCategory) openCategory(init.focusCategory);
  }
  applyState(result?._meta?.state || ui.state);
  if (init) {
    if (init.viewMode === 'list') {
      const tab = document.querySelector(`#list-tabs [data-cat="${init.focusCategory || 'all'}"]`);
      tab.click();
      el.listSearchInput.value = ui.listQuery = init.query || '';
      setViewMode('list');
    }
    if (init.highlightNodeId && ui.state.nodes.some(n => n.id === init.highlightNodeId && inScope(n))) {
      openDrawer(init.highlightNodeId);
    }
    if (init.query && init.viewMode !== 'list') {
      setSearchMode(true);
      el.quickInput.value = init.query;
      el.quickForm.dispatchEvent(new Event('submit'));
    }
  }
  fitGraphToView();
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) {
    ui.hostTheme = ctx.theme === 'light' ? 'light' : 'dark';
    applyDocumentTheme(ctx.theme);
    applyResolvedTheme();
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

let refreshInFlight = false;
async function silentRefresh() {
  if (!ui.connected || refreshInFlight || document.hidden) return;
  if (
    !el.drawer.classList.contains('hidden') ||
    !el.inboxDrawer.classList.contains('hidden') ||
    !el.settingsModal.classList.contains('hidden')
  ) {
    return;
  }
  refreshInFlight = true;
  try {
    const res = await callTool('app_get_state', { workspace: ui.workspace || '' });
    if (res?.state && (res.state.updatedAt !== ui.state.updatedAt || res.state.dataDir !== ui.state.dataDir)) {
      applyState(res.state);
    }
  } catch {
    // Ignore transient refresh errors
  } finally {
    refreshInFlight = false;
  }
}

window.addEventListener('focus', silentRefresh);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) silentRefresh();
});

async function boot() {
  // Respect system preference as standalone fallback before host connects
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
    ui.hostTheme = 'light';
  }
  applyResolvedTheme();
  syncFilterControls();
  centerCamera(1);
  renderGraph();

  try {
    await app.connect();
    ui.connected = true;
    ui.capabilities = app.getHostCapabilities() || {};
    const ctx = app.getHostContext();
    if (ctx?.theme) {
      ui.hostTheme = ctx.theme === 'light' ? 'light' : 'dark';
      applyDocumentTheme(ctx.theme);
      applyResolvedTheme();
    }
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

    // Fetch live state eagerly (in case entrypoint opened before tool result arrived)
    const res = await callTool('app_get_state', { workspace: ui.workspace });
    if (res?.state) {
      applyState(res.state);
      fitGraphToView();
    }

    // Light live-sync polling so memories written by other conversations appear automatically
    setInterval(silentRefresh, 6000);
  } catch {
    // Standalone browser preview fallback
    ui.connected = false;
    renderGraph();
  }
}

boot();
