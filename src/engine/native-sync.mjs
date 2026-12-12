import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { codexHome, normalizeWorkspace, workspaceKey } from './schema.mjs';
import { parseMemoryLocally } from './external-ai.mjs';
import { SECRET_RE } from './auto-capture.mjs';

export function parseNativeUserMarkdown(markdown, { filePath, scope, workspace = '' }) {
  const items = [];
  const fileLabel = path.basename(filePath);
  // Strip optional YAML frontmatter
  const stripped = String(markdown || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const lines = stripped.split(/\r?\n/);

  let currentHeading = fileLabel.replace(/\.md$/i, '');
  let inCodeBlock = false;
  let paragraphBuf = [];

  const flushParagraph = () => {
    const text = paragraphBuf.join(' ').trim();
    paragraphBuf = [];
    if (!text) return;
    pushItem(currentHeading, text);
  };

  const pushItem = (heading, text) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean || SECRET_RE.test(clean)) return;
    const parsed = parseMemoryLocally(`${heading ? `${heading}：` : ''}${clean}`, {
      defaultCategory: 'auto',
      workspace: scope === 'project' ? workspace : '',
    });
    const titleBase =
      heading && heading !== fileLabel.replace(/\.md$/i, '') && clean.length > 26
        ? `${heading.slice(0, 14)}·${clean.slice(0, 12)}`
        : parsed.title;
    const key = crypto.createHash('sha256').update(JSON.stringify([workspaceKey(filePath), heading, clean])).digest('hex').slice(0, 20);
    items.push({
      originKey: key,
      originFile: normalizeWorkspace(filePath),
      category:
        scope === 'project' && parsed.category === 'user' ? 'project' : parsed.category,
      title: titleBase.slice(0, 32),
      content: clean,
      entities: Array.from(new Set([...parsed.entities, fileLabel.replace(/\.md$/i, '')])).slice(0, 8),
      importance: parsed.importance,
      scope,
      workspace: scope === 'project' ? normalizeWorkspace(workspace) : '',
    });
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    if (!line) {
      flushParagraph();
      continue;
    }

    const hMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (hMatch) {
      flushParagraph();
      currentHeading = hMatch[1].replace(/[*`]/g, '').trim();
      continue;
    }

    const bMatch = line.match(/^(?:[-*]|\d+\.)\s+(.+)$/);
    if (bMatch) {
      flushParagraph();
      const bulletText = bMatch[1].replace(/^\*\*([^*]+)\*\*[:：]?\s*/, '$1：').trim();
      if (bulletText) {
        pushItem(currentHeading, bulletText);
      }
      continue;
    }

    if (!line.startsWith('>') && !line.startsWith('|') && !line.startsWith('<!--')) {
      paragraphBuf.push(line);
    }
  }
  flushParagraph();

  return items;
}

// Index only the global and repository-root instructions. Codex resolves nested rules for each task.
function readInstructions(directory, workspace) {
  for (const filename of ['AGENTS.override.md', 'AGENTS.md']) {
    const filePath = path.join(directory, filename);
    if (!fs.lstatSync(filePath, { throwIfNoEntry: false })?.isFile()) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    if (!text.trim()) continue;
    return parseNativeUserMarkdown(text, {
      filePath, scope: workspace ? 'project' : 'global', workspace,
    });
  }
  return [];
}

export class NativeMemorySync {
  constructor(store, { homeDir = codexHome() } = {}) {
    this.store = store;
    this.homeDir = homeDir;
  }

  syncFromDisk({ extraWorkspaces = [] } = {}) {
    const config = this.store.loadConfig();
    const result = { imported: 0, removed: 0 };
    if (!config.enabled || !config.nativeSync.enabled) return result;

    const targets = new Map([['', '']]);
    for (const root of extraWorkspaces) {
      if (root) targets.set(workspaceKey(root), normalizeWorkspace(root));
    }
    const current = new Map();
    for (const workspace of targets.values()) {
      for (const item of readInstructions(workspace || this.homeDir, workspace)) {
        current.set(item.originKey, item);
      }
    }
    return this.store.editGraph((graph) => {
      const removed = new Set();
      graph.nodes = graph.nodes.filter((node) => {
        if (node.source !== 'native_md' || !targets.has(workspaceKey(node.workspace))) return true;
        if (current.delete(node.originKey)) return true;
        removed.add(node.id);
        return false;
      });
      result.removed = removed.size;
      graph.edges = graph.edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target));

      const now = new Date().toISOString();
      for (const item of current.values()) {
        graph.nodes.push({
          ...item, id: 'rule_' + item.originKey, source: 'native_md',
          status: 'active', createdAt: now, updatedAt: now,
        });
        result.imported++;
      }
      const projects = new Map((graph.projects || []).map((p) => [workspaceKey(p), p]));
      const before = projects.size;
      for (const [key, root] of targets) if (root) projects.set(key, root);
      if (result.imported || result.removed || projects.size !== before || !graph.lastSyncAt) {
        graph.lastSyncAt = now;
        graph.projects = [...projects.values()];
        this.store.saveGraph(graph);
      }
      return result;
    });
  }

  getSyncSummary(extraWorkspaces = []) {
    const graph = this.store.loadGraph();
    const workspaces = new Map();
    const files = new Set();
    for (const root of [...(graph.projects || []), ...extraWorkspaces]) {
      if (root) workspaces.set(workspaceKey(root), root);
    }
    for (const n of graph.nodes) {
      if (n.workspace) workspaces.set(workspaceKey(n.workspace), n.workspace);
      if (n.source === 'native_md') files.add(n.originFile);
    }
    const projects = Array.from(workspaces, ([id, root]) => ({
      id, name: path.basename(root), path: root,
    }));
    return { projects, files: [...files], lastSyncAt: graph.lastSyncAt || null };
  }
}
