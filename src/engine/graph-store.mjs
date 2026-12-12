import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATEGORIES,
  CATEGORY_IDS,
  NODE_STATUSES,
  createDefaultConfig,
  createEmptyGraph,
  normalizeCategory,
  normalizeRelation,
  normalizeScope,
  normalizeWorkspace,
  resolveDataDir,
  workspaceKey,
} from './schema.mjs';
import { autoLinkTargets, effectiveEdges, isInferred } from './links.mjs';
import { atomicWriteJson } from './storage.mjs';
import { detectConflicts, isDuplicateMemory, normalizeFingerprint } from './conflict-detector.mjs';

function shortId(prefix) {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function memoryLocation(input) {
  const scope = normalizeScope(input.scope, input.workspace);
  const workspace = scope === 'project' ? normalizeWorkspace(input.workspace) : '';
  if (scope === 'project' && !workspace) throw new Error('Project memory requires a workspace.');
  return { scope, workspace };
}

function patchLocation(node, patch) {
  if (patch.workspace === undefined && patch.scope === undefined) return;
  Object.assign(node, memoryLocation({
    scope: patch.scope,
    workspace: patch.workspace ?? node.workspace,
  }));
}

function assertWritable(node) {
  if (node.source === 'native_md') throw new Error('AGENTS.md memories are read-only.');
}

function assertSameWorkspace(a, b) {
  if (workspaceKey(a.workspace) !== workspaceKey(b.workspace)) {
    throw new Error('Memories must belong to the same workspace.');
  }
}

function isPendingIn(node, workspace) {
  return node.status === 'pending' &&
    (workspace === undefined || !node.workspace || workspaceKey(node.workspace) === workspaceKey(workspace));
}

function clearAbandonedLock(lock) {
  try {
    // A session migration can outlast the stale-lock timeout. Signal 0 only probes liveness.
    const owner = fs.readdirSync(lock).find((name) => /^[1-9]\d*$/.test(name));
    if (owner) {
      try {
        process.kill(Number(owner), 0);
        return;
      } catch (error) {
        if (error.code !== 'ESRCH') return;
      }
      fs.unlinkSync(path.join(lock, owner));
    }
    fs.rmdirSync(lock);
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTEMPTY') throw error;
  }
}

function readJson(filePath, initial) {
  if (!fs.existsSync(filePath)) return initial;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export class GraphStore {
  constructor(dataDir) {
    this.fixedDir = dataDir;
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  // Long-lived MCP servers follow the selected directory between operations.
  get dataDir() { return this.lockedDir ?? this.fixedDir ?? resolveDataDir(); }
  get graphPath() { return path.join(this.dataDir, 'graph.json'); }
  get configPath() { return path.join(this.dataDir, 'config.json'); }
  get eventsPath() { return path.join(this.dataDir, 'events.jsonl'); }

  loadConfig() {
    const defaults = createDefaultConfig();
    const saved = readJson(this.configPath, {});
    return {
      ...defaults,
      ...saved,
      inbox: { ...defaults.inbox, ...(saved.inbox || {}) },
      nativeSync: { ...defaults.nativeSync, ...(saved.nativeSync || {}) },
      embedding: { ...defaults.embedding, ...(saved.embedding || {}) },
    };
  }

  saveConfig(patch) {
    const current = this.loadConfig();
    const next = {
      ...current,
      ...patch,
      inbox: { ...current.inbox, ...(patch.inbox || {}) },
      nativeSync: { ...current.nativeSync, ...(patch.nativeSync || {}) },
      embedding: { ...current.embedding, ...(patch.embedding || {}) },
    };
    atomicWriteJson(this.configPath, next);
    return next;
  }

  loadGraph() {
    const graph = readJson(this.graphPath, createEmptyGraph());
    if (!Array.isArray(graph?.nodes) || !Array.isArray(graph.edges)) throw new Error('无法读取本地图谱结构。');
    if (!Array.isArray(graph.dismissedHashes)) {
      graph.dismissedHashes = [];
    }
    return graph;
  }

  // Hook processes and MCP servers share one graph. Hold the lock across read/modify/write.
  editGraph(edit) {
    return this.withLock(() => edit(this.loadGraph()));
  }

  withLock(work) {
    if (this.lockedDir) return work();
    const dir = this.dataDir;
    const lock = path.join(dir, 'graph.json.lock');
    const owner = path.join(lock, String(process.pid));
    const deadline = Date.now() + 2000;
    const wait = new Int32Array(new SharedArrayBuffer(4));
    while (true) {
      try {
        fs.mkdirSync(lock);
        break;
      } catch (error) {
        if (error.code !== 'EEXIST' || Date.now() > deadline) throw error;
        const stat = fs.lstatSync(lock, { throwIfNoEntry: false });
        if (stat?.isDirectory() && Date.now() - stat.mtimeMs > 30000) clearAbandonedLock(lock);
        Atomics.wait(wait, 0, 0, 10);
      }
    }
    try {
      fs.writeFileSync(owner, '', { flag: 'wx' });
      // A concurrent migration may have finished while this process waited.
      if (this.dataDir !== dir) return this.withLock(work);
      this.lockedDir = dir;
      return work();
    } finally {
      this.lockedDir = undefined;
      fs.rmSync(owner, { force: true });
      fs.rmdirSync(lock);
    }
  }

  saveGraph(graph) {
    graph.updatedAt = new Date().toISOString();
    atomicWriteJson(this.graphPath, graph);
    return graph;
  }

  appendEvent(type, detail) {
    try {
      const entry = JSON.stringify({ ts: new Date().toISOString(), type, ...detail });
      fs.appendFileSync(this.eventsPath, `${entry}\n`, 'utf8');
    } catch {
      // Audit log is best-effort
    }
  }

  getNode(id) {
    const graph = this.loadGraph();
    return graph.nodes.find((n) => n.id === id) || null;
  }

  findNodeByTitle(title, category, workspace = '') {
    const graph = this.loadGraph();
    const needle = String(title || '').trim().toLowerCase();
    return (
      graph.nodes.find(
        (n) =>
          n.status !== 'archived' &&
          workspaceKey(n.workspace) === workspaceKey(workspace) &&
          n.title.trim().toLowerCase() === needle &&
          (!category || n.category === normalizeCategory(category))
      ) || null
    );
  }

  upsertNode(input) {
    return this.editGraph((graph) => {
      const now = new Date().toISOString();
      const category = normalizeCategory(input.category);
      const title = String(input.title || '').trim() || String(input.content || '').trim().slice(0, 22);
      const content = String(input.content || input.title || '').trim();
      if (!content) {
        throw new Error('Memory content cannot be empty.');
      }

      const entities = Array.from(
        new Set(
          (Array.isArray(input.entities) ? input.entities : [])
            .map((e) => String(e).trim())
            .filter((e) => e.length >= 1 && e.length <= 48)
        )
      );
      const { workspace, scope } = memoryLocation(input);
      const key = workspaceKey(workspace);
      const importance = Math.min(
        5,
        Math.max(1, Number(input.importance ?? CATEGORIES[category].defaultImportance))
      );
      const confidence = Math.min(1, Math.max(0.1, Number(input.confidence ?? 0.9)));

      const targetStatus = NODE_STATUSES.includes(input.status) ? input.status : 'active';

      // 1. Check explicit id match or near-duplicate node in same category
      let existing = input.id ? graph.nodes.find((n) => n.id === input.id) : null;
      if (existing) {
        assertWritable(existing);
        assertSameWorkspace(existing, { workspace });
      }
      if (!existing && !input.forceNew && !input.supersedesId) {
        const candidate = { category, title, content, workspace, scope, entities };
        existing = graph.nodes.find((n) => {
          if (n.source === 'native_md' || workspaceKey(n.workspace) !== key) return false;
          if (n.status !== targetStatus || n.category !== category) return false;
          return isDuplicateMemory(n, candidate);
        });
      }

      let node;
      let action;
      if (existing) {
        action = 'updated';
        existing.title = title;
        existing.content = content;
        existing.category = category;
        existing.scope = scope;
        existing.entities = Array.from(new Set([...(existing.entities || []), ...entities]));
        existing.workspace = workspace;
        existing.importance = Math.max(existing.importance || 3, importance);
        existing.confidence = confidence;
        existing.status = targetStatus;
        if (input.pendingMeta !== undefined) {
          existing.pendingMeta = input.pendingMeta || undefined;
        } else if (targetStatus === 'active') {
          delete existing.pendingMeta;
        }
        if (input.originFile) existing.originFile = input.originFile;
        if (input.originKey) existing.originKey = input.originKey;
        if (Array.isArray(input.embedding) && input.embedding.length > 0) {
          existing.embedding = input.embedding;
        }
        existing.updatedAt = now;
        node = existing;
      } else {
        action = 'created';
        node = {
          id: shortId('mem'),
          category,
          scope,
          title,
          content,
          entities,
          workspace,
          importance,
          confidence,
          source: input.source || 'agent',
          originFile: input.originFile || undefined,
          originKey: input.originKey || undefined,
          status: targetStatus,
          pendingMeta: targetStatus === 'pending' ? input.pendingMeta || undefined : undefined,
          embedding: Array.isArray(input.embedding) ? input.embedding : undefined,
          accessCount: 0,
          createdAt: now,
          updatedAt: now,
          lastAccessedAt: now,
        };
        graph.nodes.push(node);
      }

      const createdEdges = [];
      let conflicts = [];

      // 2. Handle explicit superseding (conflict resolution / correction)
      if (input.supersedesId && input.supersedesId !== node.id) {
        const oldNode = graph.nodes.find((n) => n.id === input.supersedesId);
        if (oldNode) {
          assertWritable(oldNode);
          assertSameWorkspace(node, oldNode);
          oldNode.status = 'superseded';
          oldNode.updatedAt = now;
          const edge = this._ensureEdgeInGraph(graph, {
            source: node.id,
            target: oldNode.id,
            relation: 'overrides',
            label: '覆盖纠正',
            weight: 0.95,
            auto: false,
          });
          if (edge) createdEdges.push(edge);
        }
      }

      // 3. Explicit links requested by caller (only for non-pending nodes)
      if (node.status === 'active' && Array.isArray(input.links)) {
        for (const link of input.links) {
          let targetNode = null;
          if (link.targetId) {
            targetNode = graph.nodes.find((n) => n.id === link.targetId);
          } else if (link.targetTitle) {
            const needle = String(link.targetTitle).trim().toLowerCase();
            targetNode = graph.nodes.find(
              (n) => n.id !== node.id && n.status === 'active' && n.source !== 'native_md' &&
                workspaceKey(n.workspace) === key && n.title.toLowerCase().includes(needle)
            );
          }
          if (targetNode && targetNode.id !== node.id) {
            if (link.relation === 'overrides') {
              assertWritable(targetNode);
              assertSameWorkspace(node, targetNode);
            }
            const edge = this._ensureEdgeInGraph(graph, {
              source: node.id,
              target: targetNode.id,
              relation: normalizeRelation(link.relation),
              label: link.label || '',
              weight: Number(link.weight ?? 0.85),
              auto: false,
            });
            if (edge) createdEdges.push(edge);
          }
        }
      }

      // 4. Link active memories by shared entities.
      if (node.status === 'active') {
        createdEdges.push(...this._autoLinkNodeInGraph(graph, node));
        if (input.detectConflicts && !input.supersedesId) {
          conflicts = detectConflicts(graph, node, { embedding: node.embedding });
        }
      }

      this.saveGraph(graph);
      this.appendEvent(`node_${action}`, {
        id: node.id,
        category: node.category,
        status: node.status,
        title: node.title,
        edgesCreated: createdEdges.length,
      });

      return { action, node, createdEdges, conflicts };
    });
  }

  _autoLinkNodeInGraph(graph, node) {
    const createdEdges = [];
    for (const { other, shared } of autoLinkTargets(graph, node)) {
      const relation = node.category === 'correction'
        ? 'fixes'
        : node.category === 'project' && other.category === 'workflow' ? 'uses' : 'relates_to';
      const edge = this._ensureEdgeInGraph(graph, {
        source: node.id,
        target: other.id,
        relation,
        label: shared.slice(0, 2).join(' · '),
        weight: Math.min(0.92, 0.55 + shared.length * 0.15),
        auto: true,
      });
      if (edge) createdEdges.push(edge);
    }

    return createdEdges;
  }

  isDismissed(text, workspace = '') {
    const fp = normalizeFingerprint(text, workspace);
    if (!fp) return false;
    const graph = this.loadGraph();
    return Array.isArray(graph.dismissedHashes) && graph.dismissedHashes.includes(fp);
  }

  _recordDismissedHash(graph, node) {
    const fp = normalizeFingerprint(node.content || node.title, node.workspace);
    if (!fp) return;
    if (!Array.isArray(graph.dismissedHashes)) graph.dismissedHashes = [];
    graph.dismissedHashes = graph.dismissedHashes.filter((h) => h !== fp);
    graph.dismissedHashes.push(fp);
    if (graph.dismissedHashes.length > 200) {
      graph.dismissedHashes = graph.dismissedHashes.slice(-200);
    }
  }

  checkConflicts(candidate, { embedding = null, maxResults = 3 } = {}) {
    const graph = this.loadGraph();
    return detectConflicts(graph, candidate, { embedding, maxResults });
  }

  enqueuePendingNode(input, { maxPending = 30 } = {}) {
    return this.editGraph((graph) => {
      const now = new Date().toISOString();
      const category = normalizeCategory(input.category);
      const title = String(input.title || '').trim() || String(input.content || '').trim().slice(0, 22);
      const content = String(input.content || input.title || '').trim();
      if (!content) {
        throw new Error('Memory content cannot be empty.');
      }

      const { workspace, scope } = memoryLocation(input);
      const key = workspaceKey(workspace);
      const fp = normalizeFingerprint(content, workspace);
      if (fp && graph.dismissedHashes.includes(fp)) {
        return { action: 'skipped_dismissed', node: null, conflicts: [] };
      }

      const candidate = { category, title, content, workspace, scope, entities: input.entities };
      const exactDup = graph.nodes.find((n) => {
        if (n.source === 'native_md' || workspaceKey(n.workspace) !== key) return false;
        if (n.status !== 'active' && n.status !== 'pending') return false;
        return isDuplicateMemory(n, candidate);
      });
      if (exactDup) {
        return { action: 'skipped_duplicate', node: exactDup, conflicts: [] };
      }

      const entities = Array.from(
        new Set(
          (Array.isArray(input.entities) ? input.entities : [])
            .map((e) => String(e).trim())
            .filter((e) => e.length >= 1 && e.length <= 48)
        )
      );
      const importance = Math.min(
        5,
        Math.max(1, Number(input.importance ?? CATEGORIES[category].defaultImportance))
      );
      const confidence = Math.min(1, Math.max(0.1, Number(input.confidence ?? 0.85)));

      const candidateObj = {
        category,
        scope,
        title,
        content,
        entities,
        workspace,
        embedding: Array.isArray(input.embedding) ? input.embedding : undefined,
      };
      const conflicts = detectConflicts(graph, candidateObj, { embedding: candidateObj.embedding });

      const node = {
        id: shortId('mem'),
        category,
        scope,
        title,
        content,
        entities,
        workspace,
        importance,
        confidence,
        source: input.source || 'auto_hook',
        status: 'pending',
        pendingMeta: {
          capturedAt: now,
          source: input.source || 'auto_hook',
          rawSnippet: String(input.rawSnippet || content).slice(0, 240),
          conflicts,
        },
        embedding: candidateObj.embedding,
        accessCount: 0,
        createdAt: now,
        updatedAt: now,
        lastAccessedAt: now,
      };

      graph.nodes.push(node);

      // Enforce maxPending FIFO cap on oldest pending items
      const pendingList = graph.nodes
        .filter((n) => n.status === 'pending' && workspaceKey(n.workspace) === key)
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      if (pendingList.length > maxPending) {
        const dropIds = new Set(pendingList.slice(0, pendingList.length - maxPending).map((n) => n.id));
        graph.nodes = graph.nodes.filter((n) => !dropIds.has(n.id));
      }

      this.saveGraph(graph);
      this.appendEvent('node_pending', {
        id: node.id,
        category: node.category,
        title: node.title,
        source: node.source,
        conflictCount: conflicts.length,
      });

      return { action: 'pending', node, conflicts };
    });
  }

  reviewPendingNode(id, { action = 'approve', targetId = '', patch = {}, embedding = null, activeSource = false } = {}) {
    return this.editGraph((graph) => {
      const idx = graph.nodes.findIndex((n) => n.id === id);
      if (idx === -1) throw new Error(`Pending memory node not found: ${id}`);

      const node = graph.nodes[idx];
      assertWritable(node);
      const expected = activeSource && action === 'override' ? 'active' : 'pending';
      if (node.status !== expected || id === targetId) throw new Error('请检查记忆状态和目标节点。');
      const now = new Date().toISOString();

      const applyPatchToNode = (target, p) => {
        if (!p || typeof p !== 'object') return;
        if (p.title !== undefined && String(p.title).trim()) target.title = String(p.title).trim();
        if (p.content !== undefined && String(p.content).trim()) target.content = String(p.content).trim();
        if (p.category !== undefined) target.category = normalizeCategory(p.category);
        if (p.entities !== undefined) {
          target.entities = Array.from(
            new Set(
              (Array.isArray(p.entities) ? p.entities : String(p.entities).split(/[,，、\s]+/))
                .map((e) => e.trim())
                .filter(Boolean)
            )
          );
        }
        patchLocation(target, p);
        if (p.importance !== undefined) {
          target.importance = Math.min(5, Math.max(1, Number(p.importance)));
        }
      };

      if (action === 'dismiss') {
        graph.nodes.splice(idx, 1);
        graph.edges = graph.edges.filter((e) => e.source !== id && e.target !== id);
        this._recordDismissedHash(graph, node);
        this.saveGraph(graph);
        this.appendEvent('pending_dismissed', { id, title: node.title });
        return { action: 'dismissed', node };
      }

      let target;
      if (action === 'merge' || action === 'override') {
        target = graph.nodes.find((n) => n.id === targetId && n.status === 'active');
        if (!target) throw new Error(`Target active memory node not found: ${targetId}`);
        assertWritable(target);
        assertSameWorkspace(node, target);
      }

      if (action === 'merge') {
        const nextContent =
          patch?.content && String(patch.content).trim()
            ? String(patch.content).trim()
            : target.content.includes(node.content)
            ? target.content
            : `${target.content.replace(/[。；;.\s]+$/, '')}；${node.content}`;

        target.content = nextContent;
        if (patch?.title && String(patch.title).trim()) {
          target.title = String(patch.title).trim();
        }
        target.entities = Array.from(new Set([...(target.entities || []), ...(node.entities || [])]));
        target.importance = Math.max(target.importance || 3, node.importance || 3);
        if (Array.isArray(embedding) && embedding.length > 0) target.embedding = embedding;
        target.updatedAt = now;

        graph.nodes.splice(idx, 1);
        const createdEdges = this._autoLinkNodeInGraph(graph, target);
        this.saveGraph(graph);
        this.appendEvent('pending_merged', {
          pendingId: id,
          targetId: target.id,
          title: target.title,
        });
        return { action: 'merged', node: target, removedPendingId: id, createdEdges };
      }

      if (action === 'override') {
        applyPatchToNode(node, patch);
        assertSameWorkspace(node, target);
        node.status = 'active';
        delete node.pendingMeta;
        if (Array.isArray(embedding) && embedding.length > 0) node.embedding = embedding;
        node.updatedAt = now;

        target.status = 'superseded';
        target.updatedAt = now;

        const createdEdges = [];
        const overrideEdge = this._ensureEdgeInGraph(graph, {
          source: node.id,
          target: target.id,
          relation: 'overrides',
          label: '覆盖纠正',
          weight: 0.95,
          auto: false,
        });
        if (overrideEdge) createdEdges.push(overrideEdge);
        createdEdges.push(...this._autoLinkNodeInGraph(graph, node));

        this.saveGraph(graph);
        this.appendEvent('pending_overridden', {
          id: node.id,
          supersedesId: target.id,
          title: node.title,
        });
        return { action: 'overridden', node, supersededNode: target, createdEdges };
      }

      // Default: approve
      applyPatchToNode(node, patch);
      node.status = 'active';
      delete node.pendingMeta;
      if (Array.isArray(embedding) && embedding.length > 0) node.embedding = embedding;
      node.updatedAt = now;

      const createdEdges = this._autoLinkNodeInGraph(graph, node);
      this.saveGraph(graph);
      this.appendEvent('pending_approved', {
        id: node.id,
        title: node.title,
        edgesCreated: createdEdges.length,
      });
      return { action: 'approved', node, createdEdges };
    });
  }

  bulkReviewPending({ action = 'approve_safe', workspace } = {}) {
    return this.editGraph((graph) => {
      const pendingNodes = graph.nodes.filter((n) => isPendingIn(n, workspace));
      if (pendingNodes.length === 0) {
        return { action, processed: 0, remaining: 0, workspaces: [] };
      }

      const now = new Date().toISOString();
      const workspaces = new Set();
      let processed = 0;

      if (action === 'dismiss_all') {
        const dropIds = new Set(pendingNodes.map((n) => n.id));
        for (const n of pendingNodes) {
          this._recordDismissedHash(graph, n);
        }
        graph.nodes = graph.nodes.filter((n) => !dropIds.has(n.id));
        processed = pendingNodes.length;
        this.saveGraph(graph);
        this.appendEvent('pending_bulk_dismissed', { count: processed });
        return { action, processed, remaining: 0, workspaces: [] };
      }

      // approve_safe: approve only pending nodes without active conflicts
      for (const node of pendingNodes) {
        const freshConflicts = detectConflicts(graph, node, { embedding: node.embedding });
        if (freshConflicts.length > 0) {
          node.pendingMeta = { ...(node.pendingMeta || {}), conflicts: freshConflicts };
          continue;
        }
        node.status = 'active';
        delete node.pendingMeta;
        node.updatedAt = now;
        this._autoLinkNodeInGraph(graph, node);
        if (node.workspace) workspaces.add(node.workspace);
        processed++;
      }

      const remaining = pendingNodes.length - processed;
      this.saveGraph(graph);
      this.appendEvent('pending_bulk_approved', { processed, remaining });
      return { action, processed, remaining, workspaces: Array.from(workspaces) };
    });
  }

  updateNode(id, patch) {
    return this.editGraph((graph) => {
      const node = graph.nodes.find((n) => n.id === id);
      if (!node) throw new Error(`Memory node not found: ${id}`);
      assertWritable(node);

      if (patch.title !== undefined) node.title = String(patch.title).trim() || node.title;
      if (patch.content !== undefined) node.content = String(patch.content).trim() || node.content;
      if (patch.category !== undefined) node.category = normalizeCategory(patch.category);
      if (patch.entities !== undefined) {
        node.entities = Array.from(
          new Set(
            (Array.isArray(patch.entities) ? patch.entities : String(patch.entities).split(/[,，、\s]+/))
              .map((e) => e.trim())
              .filter(Boolean)
          )
        );
      }
      patchLocation(node, patch);
      if (patch.importance !== undefined) {
        node.importance = Math.min(5, Math.max(1, Number(patch.importance)));
      }
      if (patch.status !== undefined && NODE_STATUSES.includes(patch.status)) {
        node.status = patch.status;
        if (patch.status === 'active') delete node.pendingMeta;
      }
      if (Array.isArray(patch.embedding)) {
        node.embedding = patch.embedding;
      }
      node.updatedAt = new Date().toISOString();

      this.saveGraph(graph);
      this.appendEvent('node_updated', { id: node.id, title: node.title });
      return node;
    });
  }

  deleteNode(id, { hard = true } = {}) {
    return this.editGraph((graph) => {
      const idx = graph.nodes.findIndex((n) => n.id === id);
      if (idx === -1) return { deleted: false };

      assertWritable(graph.nodes[idx]);
      const [removed] = graph.nodes.splice(idx, 1);
      if (!hard) {
        removed.status = 'archived';
        removed.updatedAt = new Date().toISOString();
        graph.nodes.push(removed);
      } else {
        graph.edges = graph.edges.filter((e) => e.source !== id && e.target !== id);
      }

      this.saveGraph(graph);
      this.appendEvent(hard ? 'node_deleted' : 'node_archived', { id, title: removed.title });
      return { deleted: true, node: removed };
    });
  }

  createEdge({ source, target, relation = 'relates_to', label = '', weight = 0.8, auto = false }) {
    return this.editGraph((graph) => {
      if (source === target) throw new Error('Cannot link a node to itself.');
      const src = graph.nodes.find((n) => n.id === source);
      const tgt = graph.nodes.find((n) => n.id === target);
      if (!src || !tgt) throw new Error('Both source and target nodes must exist.');
      if (normalizeRelation(relation) === 'overrides') {
        assertWritable(tgt);
        assertSameWorkspace(src, tgt);
      }

      const edge = this._ensureEdgeInGraph(graph, {
        source,
        target,
        relation: normalizeRelation(relation),
        label: String(label || '').trim(),
        weight: Math.min(1, Math.max(0.1, Number(weight || 0.8))),
        auto: Boolean(auto),
      });
      this.saveGraph(graph);
      return edge;
    });
  }

  deleteEdge(edgeId) {
    return this.editGraph((graph) => {
      const before = graph.edges.length;
      graph.edges = graph.edges.filter((e) => e.id !== edgeId);
      if (graph.edges.length !== before) {
        this.saveGraph(graph);
        return { deleted: true };
      }
      return { deleted: false };
    });
  }

  touchNodes(ids) {
    if (!ids || !ids.length) return;
    return this.editGraph((graph) => {
      const idSet = new Set(ids);
      const now = new Date().toISOString();
      let changed = false;
      for (const n of graph.nodes) {
        if (idSet.has(n.id) && n.source !== 'native_md') {
          n.accessCount = (n.accessCount || 0) + 1;
          n.lastAccessedAt = now;
          changed = true;
        }
      }
      if (changed) this.saveGraph(graph);
    });
  }

  getState({ includeArchived = false, pendingWorkspace } = {}) {
    const graph = this.loadGraph();
    const config = this.loadConfig();
    delete config.embedding.apiKey;
    const nodes = graph.nodes.filter((n) => {
      if (n.status === 'pending') return false;
      if (!includeArchived && n.status === 'archived') return false;
      return true;
    });

    const rawPending = graph.nodes
      .filter((n) => isPendingIn(n, pendingWorkspace))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const pendingNodes = rawPending.map(({ embedding, ...rest }) => {
      const freshConflicts = detectConflicts(graph, { ...rest, embedding }, { embedding });
      return {
        ...rest,
        scope: rest.scope || (rest.workspace ? 'project' : 'global'),
        hasEmbedding: Array.isArray(embedding) && embedding.length > 0,
        pendingMeta: {
          ...(rest.pendingMeta || {}),
          conflicts: freshConflicts,
        },
      };
    });

    const conflictPendingCount = pendingNodes.filter(
      (n) => (n.pendingMeta?.conflicts || []).length > 0
    ).length;

    const edges = effectiveEdges(nodes, graph.edges);

    const counts = Object.fromEntries(CATEGORY_IDS.map((id) => [id, 0]));
    const scopeCounts = { global: 0, project: 0 };
    const projectCounts = {};
    const workspaces = new Set();
    for (const n of nodes) {
      const resolvedScope = n.scope || (n.workspace ? 'project' : 'global');
      if (n.status === 'active') {
        if (counts[n.category] !== undefined) counts[n.category]++;
        scopeCounts[resolvedScope]++;
        if (resolvedScope === 'project' && n.workspace) {
          const k = n.workspace;
          projectCounts[k] = (projectCounts[k] || 0) + 1;
        }
      }
      if (n.workspace) workspaces.add(n.workspace);
    }

    // Strip heavy embeddings before sending to UI/model payloads
    const lightNodes = nodes.map(({ embedding, ...rest }) => ({
      ...rest,
      scope: rest.scope || (rest.workspace ? 'project' : 'global'),
      hasEmbedding: Array.isArray(embedding) && embedding.length > 0,
    }));

    return {
      version: graph.version,
      updatedAt: graph.updatedAt,
      dataDir: this.dataDir,
      config,
      categories: CATEGORY_IDS.map((id) => ({
        ...CATEGORIES[id],
        count: counts[id],
      })),
      counts,
      scopeCounts,
      projectCounts,
      totalActive: Object.values(counts).reduce((a, b) => a + b, 0),
      totalEdges: edges.length,
      pendingCount: pendingNodes.length,
      conflictPendingCount,
      pendingNodes,
      workspaces: Array.from(workspaces),
      nodes: lightNodes,
      edges,
    };
  }

  exportData() {
    return {
      exportedAt: new Date().toISOString(),
      graph: this.loadGraph(),
    };
  }

  importData(payload, { mode = 'merge' } = {}) {
    const incoming = payload?.graph || payload;
    if (!incoming || !Array.isArray(incoming.nodes)) {
      throw new Error('Invalid import payload: expected { nodes: [...], edges: [...] }');
    }
    const nodes = incoming.nodes.filter((n) => n.source !== 'native_md');
    if (mode === 'replace') {
      return this.editGraph((graph) => {
        const nativeNodes = graph.nodes.filter((n) => n.source === 'native_md');
        const nativeIds = new Set(nativeNodes.map((n) => n.id));
        const imported = nodes.filter((n) => !nativeIds.has(n.id));
        const ids = new Set(imported.map((n) => n.id));
        const clean = {
          ...createEmptyGraph(),
          nodes: [...nativeNodes, ...imported],
          edges: (incoming.edges || []).filter((e) => ids.has(e.source) && ids.has(e.target)),
          dismissedHashes: incoming.dismissedHashes || [],
        };
        this.saveGraph(clean);
        return { importedNodes: imported.length, importedEdges: clean.edges.length };
      });
    }
    let importedNodes = 0;
    const idMap = new Map();
    for (const raw of nodes) {
      const res = this.upsertNode({
        category: raw.category,
        scope: raw.scope,
        status: raw.status,
        pendingMeta: raw.pendingMeta,
        title: raw.title,
        content: raw.content,
        entities: raw.entities || [],
        workspace: raw.workspace || '',
        importance: raw.importance,
        confidence: raw.confidence,
        source: 'import',
      });
      if (raw.id) idMap.set(raw.id, res.node.id);
      importedNodes++;
    }
    let importedEdges = 0;
    for (const edge of incoming.edges || []) {
      const s = idMap.get(edge.source);
      const t = idMap.get(edge.target);
      if (!s || !t) continue;
      try {
        this.createEdge({
          source: s,
          target: t,
          relation: edge.relation,
          label: edge.label,
          weight: edge.weight,
          auto: edge.auto,
        });
        importedEdges++;
      } catch {
        // Ignore edges whose endpoints were skipped
      }
    }
    return { importedNodes, importedEdges };
  }

  _ensureEdgeInGraph(graph, spec) {
    const inferred = isInferred(spec);
    const dup = graph.edges.find((e) => {
      const sameDir = e.source === spec.source && e.target === spec.target;
      const revDir = e.source === spec.target && e.target === spec.source;
      if (!sameDir && !revDir) return false;
      if (inferred || isInferred(e)) return true;
      return (sameDir || spec.relation === 'relates_to') && e.relation === spec.relation;
    });
    if (dup) {
      // Explicit relationships take precedence over inferred links in either direction.
      if (inferred && !isInferred(dup)) return null;
      if (isInferred(dup) && !inferred) return Object.assign(dup, spec);
      dup.weight = Math.max(dup.weight || 0.5, spec.weight || 0.5);
      if (spec.label && !dup.label) dup.label = spec.label;
      return null;
    }
    const edge = {
      id: shortId('edge'),
      source: spec.source,
      target: spec.target,
      relation: spec.relation,
      label: spec.label || '',
      weight: spec.weight ?? 0.75,
      auto: Boolean(spec.auto),
      createdAt: new Date().toISOString(),
    };
    graph.edges.push(edge);
    return edge;
  }
}
