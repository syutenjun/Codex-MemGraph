// src/hook.mjs
import { createHash } from "node:crypto";
import fs6 from "node:fs";
import path6 from "node:path";

// src/engine/graph-store.mjs
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import path3 from "node:path";

// src/engine/schema.mjs
import fs2 from "node:fs";
import { fileURLToPath } from "node:url";
import path2 from "node:path";

// src/engine/storage.mjs
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
function codexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
}
var locationFile = () => path.join(codexHome(), "memgraph-location.json");
var stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });
function localDirectory(value, allowCreation = false) {
  const input = typeof value === "string" ? value.trim() : "";
  if (!path.isAbsolute(input) || /^[\\/]{2}/.test(input) || input.includes("\0") || process.platform === "win32" && (!/^[a-z]:[\\/]/i.test(input) || /[:<>"|?*]/.test(input.slice(2)))) {
    throw new Error("\u8BF7\u8F93\u5165\u672C\u5730\u76EE\u5F55\u7684\u7EDD\u5BF9\u8DEF\u5F84\u3002");
  }
  const dir = path.resolve(input);
  const root = path.parse(dir).root;
  if (dir === root) throw new Error("\u8BF7\u9009\u62E9\u4E13\u7528\u76EE\u5F55\uFF0C\u4E0D\u80FD\u4F7F\u7528\u78C1\u76D8\u6839\u76EE\u5F55\u3002");
  let current = root;
  for (const segment of dir.slice(root.length).split(path.sep)) {
    if (process.platform === "win32" && /[. ]$/.test(segment)) throw new Error("\u76EE\u5F55\u540D\u4E0D\u80FD\u4EE5\u70B9\u6216\u7A7A\u683C\u7ED3\u5C3E\u3002");
    current = path.join(current, segment);
    const info = stat(current);
    if (!info && allowCreation) continue;
    if (!info?.isDirectory()) throw new Error("\u76EE\u5F55\u4E0D\u5B58\u5728\u6216\u8DEF\u5F84\u4E2D\u5305\u542B\u6587\u4EF6\u3001\u7B26\u53F7\u94FE\u63A5\u3002");
  }
  return dir;
}
function resolveDataLocation(argv = process.argv) {
  for (const arg of argv) {
    if (!arg.startsWith("--data-dir=")) continue;
    const val = arg.slice("--data-dir=".length).trim();
    if (val) return { dataDir: path.resolve(val), dataDirSource: "cli" };
  }
  const env = process.env.MEMGRAPH_DATA_DIR?.trim();
  if (env) return { dataDir: path.resolve(env), dataDirSource: "env" };
  const file = locationFile();
  const info = stat(file);
  if (!info) return { dataDir: path.resolve(codexHome(), "memgraph"), dataDirSource: "default" };
  if (!info.isFile()) throw new Error("\u8BB0\u5FC6\u76EE\u5F55\u914D\u7F6E\u5FC5\u987B\u662F\u672C\u5730\u6587\u4EF6\u3002");
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  return { dataDir: localDirectory(saved.dataDir), dataDirSource: "custom" };
}
function resolveDataDir(argv = process.argv) {
  return resolveDataLocation(argv).dataDir;
}
function atomicWriteJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + "." + randomUUID() + ".tmp";
  const fd = fs.openSync(temp, "wx", 384);
  try {
    try {
      fs.writeFileSync(fd, JSON.stringify(data, null, 2), "utf8");
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

// src/engine/schema.mjs
var CATEGORIES = {
  workflow: {
    id: "workflow",
    label: "\u5DE5\u4F5C\u6D41",
    enLabel: "Workflow",
    description: "\u7F16\u7801\u4E60\u60EF\u3001\u534F\u4F5C\u6D41\u7A0B\u3001\u56DE\u7B54\u98CE\u683C\u3001\u5DE5\u5177\u94FE\u4E0E\u5E38\u7528\u5DE5\u4F5C\u6D41\u504F\u597D",
    defaultImportance: 3,
    accent: "#38bdf8"
  },
  user: {
    id: "user",
    label: "\u7528\u6237",
    enLabel: "User",
    description: "\u804C\u4E1A\u8EAB\u4EFD\u3001\u4E13\u4E1A\u80CC\u666F\u3001\u8BED\u8A00\u504F\u597D\u3001\u957F\u671F\u76EE\u6807\u4E0E\u4E2A\u4EBA\u753B\u50CF",
    defaultImportance: 4,
    accent: "#2dd4bf"
  },
  project: {
    id: "project",
    label: "\u9879\u76EE",
    enLabel: "Project",
    description: "\u4EE3\u7801\u5E93\u7ED3\u6784\u3001\u6280\u672F\u6808\u7EA6\u675F\u3001\u90E8\u7F72\u7EA6\u5B9A\u4E0E\u7279\u5B9A\u9879\u76EE\u7684\u957F\u671F\u80CC\u666F",
    defaultImportance: 3,
    accent: "#a78bfa"
  },
  correction: {
    id: "correction",
    label: "\u7EA0\u6B63",
    enLabel: "Correction",
    description: "\u7528\u6237\u660E\u786E\u7EA0\u6B63\u8FC7\u7684\u9519\u8BEF\u884C\u4E3A\u4E0E\u5FC5\u987B\u9075\u5B88\u7684\u9AD8\u4F18\u5148\u7EA7\u7EA2\u7EBF",
    defaultImportance: 5,
    accent: "#fb7185"
  },
  decision: {
    id: "decision",
    label: "\u51B3\u7B56",
    enLabel: "Decision",
    description: "\u5DF2\u7ECF\u786E\u5B9A\u7684\u65B9\u6848\u3001\u9009\u62E9\u7406\u7531\u548C\u653E\u5F03\u5176\u4ED6\u65B9\u6848\u7684\u539F\u56E0",
    defaultImportance: 4,
    accent: "#fb923c"
  },
  experience: {
    id: "experience",
    label: "\u7ECF\u9A8C",
    enLabel: "Experience",
    description: "\u5B9E\u8DF5\u4E2D\u9047\u5230\u7684\u95EE\u9898\u3001\u9A8C\u8BC1\u8FC7\u7684\u89E3\u51B3\u529E\u6CD5\u548C\u9002\u7528\u6761\u4EF6",
    defaultImportance: 3,
    accent: "#facc15"
  }
};
var CATEGORY_IDS = Object.keys(CATEGORIES);
var NODE_STATUSES = ["active", "pending", "superseded", "archived"];
var RELATION_TYPES = [
  "relates_to",
  "uses",
  "prefers",
  "belongs_to",
  "depends_on",
  "overrides",
  "derived_from",
  "fixes"
];
var RELATION_LABELS = {
  relates_to: "\u5173\u8054",
  uses: "\u4F7F\u7528",
  prefers: "\u504F\u597D",
  belongs_to: "\u5C5E\u4E8E",
  depends_on: "\u4F9D\u8D56",
  overrides: "\u8986\u76D6\u7EA0\u6B63",
  derived_from: "\u4F9D\u636E",
  fixes: "\u4FEE\u6B63"
};
function createDefaultConfig() {
  return {
    enabled: true,
    uiTheme: "auto",
    // 'auto' | 'dark' | 'light'
    autoInject: true,
    autoCapture: true,
    maxInjectNodes: 6,
    maxHops: 2,
    minScore: 0.14,
    inbox: {
      enabled: true,
      routeAutoCapture: true,
      detectConflictsOnWrite: true,
      maxPending: 30
    },
    nativeSync: {
      enabled: true
    },
    embedding: {
      enabled: false,
      provider: "ollama",
      // 'ollama' | 'openai' | 'gemini'
      baseUrl: "http://localhost:11434",
      model: "nomic-embed-text",
      apiKey: ""
    }
  };
}
function createEmptyGraph() {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    version: 1,
    updatedAt: now,
    nodes: [],
    edges: [],
    dismissedHashes: []
  };
}
function normalizeCategory(cat) {
  if (!cat) return "user";
  const raw = String(cat).trim().toLowerCase();
  if (CATEGORY_IDS.includes(raw)) return raw;
  if (raw.includes("\u51B3\u7B56")) return "decision";
  if (raw.includes("\u7ECF\u9A8C")) return "experience";
  if (raw.includes("\u5DE5\u4F5C") || raw.includes("\u6D41\u7A0B") || raw.includes("\u4E60\u60EF") || raw.includes("work")) {
    return "workflow";
  }
  if (raw.includes("\u9879\u76EE") || raw.includes("\u5DE5\u7A0B") || raw.includes("\u4ED3\u5E93") || raw.includes("proj")) {
    return "project";
  }
  if (raw.includes("\u7EA0") || raw.includes("\u4FEE\u6B63") || raw.includes("\u7981\u6B62") || raw.includes("corr")) {
    return "correction";
  }
  return "user";
}
function normalizeRelation(rel) {
  if (!rel) return "relates_to";
  const raw = String(rel).trim().toLowerCase().replace(/\s+/g, "_");
  if (RELATION_TYPES.includes(raw)) return raw;
  return "relates_to";
}
function normalizeWorkspace(ws) {
  if (!ws || typeof ws !== "string") return "";
  const s = ws.trim();
  if (!s) return "";
  const filename = s.startsWith("file:///") ? fileURLToPath(s) : s;
  return path2.normalize(filename).replace(/\\/g, "/").replace(/([^:])\/$/, "$1");
}
function workspaceKey(workspace) {
  const normalized = normalizeWorkspace(workspace);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}
function resolveProjectRoot(cwd) {
  if (!cwd) return "";
  const start = path2.resolve(normalizeWorkspace(cwd));
  let dir = start;
  while (true) {
    if (fs2.existsSync(path2.join(dir, ".git"))) return normalizeWorkspace(dir);
    const parent = path2.dirname(dir);
    if (parent === dir) return normalizeWorkspace(start);
    dir = parent;
  }
}
function normalizeScope(scope, workspace = "") {
  if (scope === "project") return "project";
  if (scope === "global") return "global";
  return normalizeWorkspace(workspace) ? "project" : "global";
}
function workspaceSlug(ws) {
  const norm = normalizeWorkspace(ws);
  if (!norm) return "";
  const parts = norm.split("/").filter(Boolean);
  return (parts[parts.length - 1] || "").toLowerCase();
}

// src/engine/entities.mjs
var broadEntities = /* @__PURE__ */ new Set([
  "windows",
  "macos",
  "linux",
  "android",
  "ios",
  "workspace",
  "project",
  "repo",
  "repository",
  "\u5DE5\u4F5C\u533A",
  "\u9879\u76EE",
  "\u4ED3\u5E93",
  "workflow",
  "user",
  "correction",
  "decision",
  "experience",
  "\u5DE5\u4F5C\u6D41",
  "\u7528\u6237",
  "\u7EA0\u6B63",
  "\u51B3\u7B56",
  "\u7ECF\u9A8C"
]);
function isBroadEntity(entity, workspace = "") {
  const key = entity.trim().toLowerCase();
  return broadEntities.has(key) || key === workspace.toLowerCase().split(/[\\/]/).filter(Boolean).at(-1);
}

// src/engine/links.mjs
var AUTO_LINK_LIMIT = 6;
function isInferred(edge) {
  return edge.auto && edge.relation !== "overrides" && edge.relation !== "derived_from";
}
function indexEntities(nodes) {
  const frequencies = /* @__PURE__ */ new Map();
  const byId = /* @__PURE__ */ new Map();
  for (const node of nodes) {
    if (node.status !== "active" || node.source === "native_md") continue;
    const key = workspaceKey(node.workspace);
    if (!frequencies.has(key)) frequencies.set(key, /* @__PURE__ */ new Map());
    const counts = frequencies.get(key);
    const tags = new Set((node.entities || []).filter((tag) => !isBroadEntity(tag, key)).map((tag) => tag.trim().toLowerCase()));
    for (const tag of tags) counts.set(tag, (counts.get(tag) || 0) + 1);
    byId.set(node.id, { key, tags, counts });
  }
  return (source, target) => {
    const a = byId.get(source);
    const b = byId.get(target);
    if (!a || !b || a.key && b.key && a.key !== b.key) return [];
    const shared = [...a.tags].filter((tag) => b.tags.has(tag));
    if (shared.length === 1 && Math.max(a.counts.get(shared[0]), b.counts.get(shared[0])) > 2 * AUTO_LINK_LIMIT) return [];
    return shared;
  };
}
function pairKey(a, b) {
  return a < b ? a + "\0" + b : b + "\0" + a;
}
function indexLinks(nodes, edges) {
  const ids = new Set(nodes.map((n) => n.id));
  const sharedEntities = indexEntities(nodes);
  const selected = [];
  const pairs = /* @__PURE__ */ new Set();
  const automatic = [];
  const degree = /* @__PURE__ */ new Map();
  for (const edge of edges) {
    const { source, target, relation } = edge;
    if (!ids.has(source) || !ids.has(target)) continue;
    if (!isInferred(edge)) {
      selected.push(edge.auto ? { ...edge, auto: false } : edge);
      pairs.add(pairKey(source, target));
    } else if (relation !== "belongs_to") {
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
function effectiveEdges(nodes, edges) {
  return indexLinks(nodes, edges).selected;
}
function autoLinkTargets({ nodes, edges }, node) {
  if (!node.entities?.length) return [];
  const { degree, sharedEntities } = indexLinks(nodes, edges);
  const remaining = AUTO_LINK_LIMIT - (degree.get(node.id) || 0);
  if (!remaining) return [];
  const linked = /* @__PURE__ */ new Set();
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
  return candidates.sort(
    (a, b) => b.shared.length - a.shared.length || b.other.importance - a.other.importance || String(b.other.updatedAt).localeCompare(String(a.other.updatedAt))
  ).slice(0, remaining);
}

// src/engine/conflict-detector.mjs
import crypto from "node:crypto";

// src/engine/tokenizer.mjs
var EN_STOPWORDS = /* @__PURE__ */ new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "should",
  "can",
  "could",
  "may",
  "might",
  "must",
  "shall",
  "to",
  "of",
  "in",
  "on",
  "at",
  "by",
  "for",
  "with",
  "about",
  "against",
  "between",
  "into",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "from",
  "up",
  "down",
  "out",
  "off",
  "over",
  "under",
  "again",
  "further",
  "then",
  "once",
  "here",
  "there",
  "when",
  "where",
  "why",
  "how",
  "all",
  "any",
  "both",
  "each",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "no",
  "nor",
  "not",
  "only",
  "own",
  "same",
  "so",
  "than",
  "too",
  "very",
  "and",
  "but",
  "if",
  "or",
  "because",
  "as",
  "until",
  "while",
  "this",
  "that",
  "these",
  "those",
  "it",
  "its",
  "i",
  "me",
  "my",
  "we",
  "our",
  "you",
  "your",
  "please",
  "help",
  "want",
  "need",
  "just",
  "like"
]);
var ZH_STOPWORDS = /* @__PURE__ */ new Set([
  "\u7684",
  "\u4E86",
  "\u5728",
  "\u662F",
  "\u6211",
  "\u4F60",
  "\u4ED6",
  "\u5979",
  "\u5B83",
  "\u4EEC",
  "\u8FD9",
  "\u90A3",
  "\u548C",
  "\u4E0E",
  "\u6216",
  "\u4E5F",
  "\u90FD",
  "\u5C31",
  "\u628A",
  "\u88AB",
  "\u8BA9",
  "\u7ED9",
  "\u5BF9",
  "\u4ECE",
  "\u5230",
  "\u4E3A",
  "\u4EE5",
  "\u53CA",
  "\u7B49",
  "\u5F88",
  "\u975E\u5E38",
  "\u4E00\u4E0B",
  "\u4E00\u4E2A",
  "\u4E00\u4E9B",
  "\u8BF7",
  "\u5E2E",
  "\u5E2E\u6211",
  "\u60F3\u8981",
  "\u5E0C\u671B",
  "\u53EF\u4EE5",
  "\u80FD\u591F",
  "\u5982\u679C",
  "\u4F46\u662F",
  "\u56E0\u4E3A",
  "\u6240\u4EE5",
  "\u7136\u540E",
  "\u6216\u8005",
  "\u5DF2\u7ECF",
  "\u73B0\u5728",
  "\u76EE\u524D",
  "\u8FDB\u884C",
  "\u4F7F\u7528",
  "\u8BBE\u4E3A",
  "\u8BBE\u7F6E",
  "\u6211\u7684",
  "\u8FD9\u4E2A",
  "\u90A3\u4E2A",
  "\u4EC0\u4E48",
  "\u600E\u4E48",
  "\u5982\u4F55",
  "\u5417",
  "\u5462",
  "\u5427",
  "\u554A",
  "\u54E6",
  "\u55EF"
]);
function tokenize(text) {
  if (!text || typeof text !== "string") return [];
  const tokens = [];
  const latinMatches = text.match(/[A-Za-z0-9][A-Za-z0-9._+#/-]{0,40}/g) || [];
  for (const raw of latinMatches) {
    const cleaned = raw.replace(/^[._/-]+|[._/-]+$/g, "");
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    if (lower.length >= 2 && !EN_STOPWORDS.has(lower)) {
      tokens.push(lower);
    }
    const subParts = cleaned.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[._/\-\s]+/).map((p) => p.toLowerCase()).filter((p) => p.length >= 2 && !EN_STOPWORDS.has(p));
    for (const sp of subParts) {
      if (sp !== lower) tokens.push(sp);
    }
  }
  const cjkSegments = text.match(/[\u4e00-\u9fff]{1,}/g) || [];
  for (const seg of cjkSegments) {
    if (seg.length === 1) {
      if (!ZH_STOPWORDS.has(seg)) tokens.push(seg);
      continue;
    }
    if (seg.length <= 4 && !ZH_STOPWORDS.has(seg)) {
      tokens.push(seg);
    }
    for (let i = 0; i < seg.length - 1; i++) {
      const bi = seg.slice(i, i + 2);
      if (!ZH_STOPWORDS.has(bi)) tokens.push(bi);
    }
    for (let i = 0; i < seg.length; i++) {
      const ch = seg[i];
      if (!ZH_STOPWORDS.has(ch)) tokens.push(ch);
    }
  }
  return tokens;
}
function uniqueTokenSet(text) {
  return new Set(tokenize(text));
}
function jaccardSimilarity(textA, textB) {
  const setA = uniqueTokenSet(textA);
  const setB = uniqueTokenSet(textB);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}
function computeBM25(queryTokens, docs, { k1 = 1.4, b = 0.7 } = {}) {
  const scores = /* @__PURE__ */ new Map();
  if (!queryTokens.length || !docs.length) return scores;
  const uniqueQuery = Array.from(new Set(queryTokens));
  const N = docs.length;
  const docTF = /* @__PURE__ */ new Map();
  const docLen = /* @__PURE__ */ new Map();
  const df = /* @__PURE__ */ new Map();
  let totalLen = 0;
  for (const doc of docs) {
    const tf = /* @__PURE__ */ new Map();
    let len = 0;
    const seenInDoc = /* @__PURE__ */ new Set();
    for (const field of doc.fields) {
      const w = field.weight || 1;
      for (const tok of field.tokens) {
        tf.set(tok, (tf.get(tok) || 0) + w);
        len += w;
        seenInDoc.add(tok);
      }
    }
    docTF.set(doc.id, tf);
    docLen.set(doc.id, len || 1);
    totalLen += len || 1;
    for (const tok of seenInDoc) {
      df.set(tok, (df.get(tok) || 0) + 1);
    }
  }
  const avgdl = totalLen / N || 1;
  for (const doc of docs) {
    const tf = docTF.get(doc.id);
    const dl = docLen.get(doc.id);
    let rawScore = 0;
    for (const q of uniqueQuery) {
      const f = tf.get(q) || 0;
      if (f === 0) continue;
      const nq = df.get(q) || 0;
      const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
      const numer = f * (k1 + 1);
      const denom = f + k1 * (1 - b + b * dl / avgdl);
      rawScore += idf * (numer / denom);
    }
    if (rawScore > 0) {
      const normalized = rawScore / (rawScore + 2.6);
      scores.set(doc.id, normalized);
    }
  }
  return scores;
}
function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, dot / (Math.sqrt(normA) * Math.sqrt(normB)));
}

// src/engine/conflict-detector.mjs
var CONFLICT_KINDS = {
  replacement: {
    id: "replacement",
    label: "\u7591\u4F3C\u66FF\u4EE3",
    recommendedAction: "override"
  },
  contradiction: {
    id: "contradiction",
    label: "\u6B63\u53CD\u51B2\u7A81",
    recommendedAction: "override"
  },
  near_duplicate: {
    id: "near_duplicate",
    label: "\u9AD8\u5EA6\u76F8\u4F3C",
    recommendedAction: "merge"
  }
};
var REPLACEMENT_SIGNAL_RE = /(?:改用|换成|改为|切换为|切换到|不再使用|不再用|别再用|不要再用|不要用|弃用|替换成|替代|取代|instead\s+of|switch\s+to|switched\s+to|replace\s+.{1,24}\s+with|prefer\s+.{1,24}\s+over|rather\s+than)/i;
var POSITIVE_POLARITY_RE = /(?:必须|务必|一律|统一|总是|优先|使用|采用|开启|启用|保留|默认用|强制|always\b|must\b|prefer\b|use\b|enforce\b|default\s+to)/i;
var NEGATIVE_POLARITY_RE = /(?:不要|别再|别用|禁止|切忌|千万别|绝不|避免|严禁|禁用|关闭|取消|切勿|never\b|don't\b|do\s+not\b|avoid\b|forbid|ban\b|stop\s+using|disable\b)/i;
var MUTUALLY_EXCLUSIVE_GROUPS = [
  {
    name: "\u5305\u7BA1\u7406\u5668",
    clusters: [
      ["npm"],
      ["yarn"],
      ["pnpm"],
      ["bun"]
    ]
  },
  {
    name: "\u754C\u9762\u4E3B\u9898",
    clusters: [
      ["\u6697\u9ED1\u6A21\u5F0F", "\u6DF1\u8272\u6A21\u5F0F", "\u6697\u8272\u6A21\u5F0F", "\u6697\u591C\u6A21\u5F0F", "dark mode", "dark theme", "obsidian"],
      ["\u6D45\u8272\u6A21\u5F0F", "\u4EAE\u8272\u6A21\u5F0F", "\u767D\u65E5\u6A21\u5F0F", "\u65E5\u95F4\u6A21\u5F0F", "light mode", "light theme", "porcelain"]
    ]
  },
  {
    name: "\u56DE\u590D\u8BED\u8A00",
    clusters: [
      ["\u4E2D\u6587", "\u7B80\u4F53\u4E2D\u6587", "\u6C49\u8BED", "chinese"],
      ["\u82F1\u6587", "\u82F1\u8BED", "english"]
    ]
  },
  {
    name: "\u7F29\u8FDB\u98CE\u683C",
    clusters: [
      ["tabs", "tab", "\u5236\u8868\u7B26"],
      ["spaces", "\u7A7A\u683C\u7F29\u8FDB", "2\u7A7A\u683C", "4\u7A7A\u683C"]
    ]
  },
  {
    name: "\u6784\u5EFA\u5DE5\u5177",
    clusters: [
      ["webpack"],
      ["vite"],
      ["rspack"],
      ["parcel"],
      ["turbopack"]
    ]
  },
  {
    name: "\u6D4B\u8BD5\u6846\u67B6",
    clusters: [
      ["jest"],
      ["vitest"],
      ["mocha"],
      ["ava"]
    ]
  },
  {
    name: "\u524D\u7AEF\u6846\u67B6",
    clusters: [
      ["react", "next.js", "nextjs"],
      ["vue", "nuxt"],
      ["svelte", "sveltekit"],
      ["angular"],
      ["solidjs", "solid"]
    ]
  },
  {
    name: "\u6837\u5F0F\u65B9\u6848",
    clusters: [
      ["tailwind", "tailwindcss"],
      ["css modules", "css-modules"],
      ["styled-components"],
      ["unocss"]
    ]
  },
  {
    name: "API\u98CE\u683C",
    clusters: [
      ["rest", "restful"],
      ["graphql"],
      ["trpc"],
      ["grpc"]
    ]
  },
  {
    name: "\u6570\u636E\u5E93",
    clusters: [
      ["postgres", "postgresql"],
      ["mysql", "mariadb"],
      ["sqlite"],
      ["mongodb", "mongo"]
    ]
  },
  {
    name: "\u4EE3\u7801\u68C0\u67E5",
    clusters: [
      ["eslint"],
      ["biome"],
      ["oxlint"]
    ]
  }
];
function containsTerm(lowerText, tokenSet, term) {
  const t = term.toLowerCase();
  if (/^[a-z0-9.+#_-]+$/.test(t) && !t.includes(" ")) {
    return tokenSet.has(t);
  }
  return lowerText.includes(t);
}
function findMatchedExclusiveClusters(text) {
  const lower = String(text || "").toLowerCase();
  const tokenSet = new Set(tokenize(lower));
  const matches = /* @__PURE__ */ new Map();
  for (const group of MUTUALLY_EXCLUSIVE_GROUPS) {
    for (let idx = 0; idx < group.clusters.length; idx++) {
      const cluster = group.clusters[idx];
      const hit = cluster.find((term) => containsTerm(lower, tokenSet, term));
      if (hit) {
        if (!matches.has(group.name)) matches.set(group.name, []);
        matches.get(group.name).push({ idx, term: hit });
      }
    }
  }
  return matches;
}
function normalizeFingerprint(text, workspace = "") {
  const normalized = String(text || "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "").trim();
  if (!normalized) return "";
  const hash = crypto.createHash("sha1");
  if (workspace) hash.update(workspaceKey(workspace)).update("\0");
  return hash.update(normalized).digest("hex").slice(0, 12);
}
function detectConflicts(graph, candidate, options) {
  if (!graph || !Array.isArray(graph.nodes) || !candidate) return [];
  const active = graph.nodes.filter((n) => n.status === "active" && n.source !== "native_md");
  return compareMemories(active, candidate, options);
}
function isDecisionAndExperience(a, b) {
  return a === "decision" && b === "experience" || a === "experience" && b === "decision";
}
function isDuplicateMemory(node, candidate, threshold = 0.78) {
  if (isDecisionAndExperience(node.category, candidate.category)) return false;
  if (node.content.trim().toLowerCase() === candidate.content.trim().toLowerCase()) return true;
  const sameTitle = node.category === candidate.category && node.title.trim().toLowerCase() === candidate.title.trim().toLowerCase();
  if (!sameTitle && jaccardSimilarity(
    `${node.title} ${node.content}`,
    `${candidate.title} ${candidate.content}`
  ) < threshold) return false;
  const [conflict] = compareMemories([node], candidate);
  return !conflict || conflict.kind === "near_duplicate";
}
function compareMemories(nodes, candidate, { embedding = null, maxResults = 3, minScore = 0.42 } = {}) {
  const candTitle = String(candidate.title || "").trim();
  const candContent = String(candidate.content || "").trim();
  const candText = `${candTitle} ${candContent}`.trim();
  if (!candText) return [];
  const candCat = normalizeCategory(candidate.category);
  const candScope = normalizeScope(candidate.scope, candidate.workspace);
  const candWorkspace = workspaceKey(candidate.workspace);
  const candEntities = new Set(
    (Array.isArray(candidate.entities) ? candidate.entities : []).map((e) => String(e).trim().toLowerCase()).filter((e) => e.length >= 2)
  );
  const candHasReplacement = REPLACEMENT_SIGNAL_RE.test(candText);
  const candHasNeg = NEGATIVE_POLARITY_RE.test(candText);
  const candHasPos = POSITIVE_POLARITY_RE.test(candText);
  const candExcl = findMatchedExclusiveClusters(candText);
  const candEmbedding = Array.isArray(embedding) && embedding.length > 0 ? embedding : Array.isArray(candidate.embedding) && candidate.embedding.length > 0 ? candidate.embedding : null;
  const results = [];
  for (const node of nodes) {
    if (candidate.id && node.id === candidate.id) continue;
    if (isDecisionAndExperience(node.category, candCat)) continue;
    const nodeScope = normalizeScope(node.scope, node.workspace);
    if (nodeScope !== candScope || workspaceKey(node.workspace) !== candWorkspace) continue;
    const nodeText = `${node.title || ""} ${node.content || ""}`.trim();
    if (!nodeText) continue;
    const nodeEntities = (node.entities || []).map((e) => String(e).trim().toLowerCase()).filter((e) => e.length >= 2);
    const sharedEntities = nodeEntities.filter((e) => candEntities.has(e));
    const nodeExcl = findMatchedExclusiveClusters(nodeText);
    const exclusiveMismatches = [];
    for (const [groupName, candHits] of candExcl.entries()) {
      const nodeHits = nodeExcl.get(groupName);
      if (!nodeHits) continue;
      const candIdxSet = new Set(candHits.map((h) => h.idx));
      const nodeIdxSet = new Set(nodeHits.map((h) => h.idx));
      const hasDiff = Array.from(candIdxSet).some((i) => !nodeIdxSet.has(i));
      if (hasDiff) {
        const oldTerm = nodeHits[0].term;
        const newTerm = candHits.find((h) => !nodeIdxSet.has(h.idx))?.term || candHits[0].term;
        exclusiveMismatches.push({ groupName, oldTerm, newTerm });
      }
    }
    const lexicalSim = jaccardSimilarity(candText, nodeText);
    const semanticSim = candEmbedding && Array.isArray(node.embedding) && node.embedding.length > 0 ? cosineSimilarity(candEmbedding, node.embedding) : 0;
    const sameCategory = candCat === node.category;
    const isCorrectionPair = candCat === "correction" || node.category === "correction";
    const nodeHasNeg = NEGATIVE_POLARITY_RE.test(nodeText);
    const nodeHasPos = POSITIVE_POLARITY_RE.test(nodeText);
    const polarityFlip = candHasNeg && nodeHasPos && !nodeHasNeg || nodeHasNeg && candHasPos && !candHasNeg;
    let kind = null;
    let score = 0;
    const reasons = [];
    if (exclusiveMismatches.length > 0 && (sameCategory || isCorrectionPair || sharedEntities.length > 0 || lexicalSim >= 0.14 || candHasReplacement)) {
      const mm = exclusiveMismatches[0];
      kind = "replacement";
      score = 0.72 + Math.min(0.2, lexicalSim * 0.4) + (candHasReplacement ? 0.08 : 0);
      reasons.push(`\u4E92\u65A5${mm.groupName}: ${mm.oldTerm} -> ${mm.newTerm}`);
      if (candHasReplacement) reasons.push("\u68C0\u6D4B\u5230\u66FF\u6362/\u53D8\u66F4\u6307\u4EE4");
    } else if (candHasReplacement && (sharedEntities.length > 0 || lexicalSim >= 0.22 || semanticSim >= 0.72)) {
      kind = "replacement";
      score = 0.54 + Math.min(0.22, sharedEntities.length * 0.14) + Math.min(0.2, Math.max(lexicalSim, semanticSim * 0.8) * 0.35);
      reasons.push("\u68C0\u6D4B\u5230\u66FF\u6362/\u53D8\u66F4\u6307\u4EE4");
      if (sharedEntities.length > 0) {
        reasons.push(`\u5171\u4EAB\u5B9E\u4F53: ${sharedEntities.slice(0, 2).join(", ")}`);
      }
    }
    if (!kind && polarityFlip && (sharedEntities.length > 0 || lexicalSim >= 0.25 || semanticSim >= 0.72)) {
      kind = "contradiction";
      score = 0.56 + Math.min(0.22, sharedEntities.length * 0.14) + Math.min(0.2, Math.max(lexicalSim, semanticSim * 0.8) * 0.35);
      reasons.push("\u6B63\u53CD\u7EA6\u675F\u6781\u6027\u76F8\u53CD");
      if (sharedEntities.length > 0) {
        reasons.push(`\u5171\u4EAB\u5B9E\u4F53: ${sharedEntities.slice(0, 2).join(", ")}`);
      }
    }
    if (!kind) {
      const combinedSim = semanticSim > 0 ? Math.max(lexicalSim, semanticSim * 0.92) : lexicalSim;
      if (sameCategory && combinedSim >= 0.4 || combinedSim >= 0.56 || sameCategory && sharedEntities.length >= 2 && lexicalSim >= 0.28) {
        kind = "near_duplicate";
        score = Math.min(0.95, 0.36 + combinedSim * 0.62 + Math.min(0.12, sharedEntities.length * 0.06));
        if (semanticSim >= 0.78) {
          reasons.push(`\u8BED\u4E49\u9AD8\u5EA6\u76F8\u4F3C (${Math.round(semanticSim * 100)}%)`);
        } else {
          reasons.push(`\u5185\u5BB9\u9AD8\u5EA6\u76F8\u4F3C (${Math.round(lexicalSim * 100)}%)`);
        }
        if (sharedEntities.length > 0) {
          reasons.push(`\u5171\u4EAB\u5B9E\u4F53: ${sharedEntities.slice(0, 2).join(", ")}`);
        }
      }
    }
    if (kind && score >= minScore) {
      const meta = CONFLICT_KINDS[kind];
      results.push({
        targetId: node.id,
        targetTitle: node.title,
        targetContent: node.content,
        targetCategory: node.category,
        targetScope: nodeScope,
        targetWorkspace: node.workspace || "",
        kind,
        kindLabel: meta.label,
        recommendedAction: meta.recommendedAction,
        score: Number(Math.min(0.99, score).toFixed(3)),
        reasons: reasons.slice(0, 3)
      });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, maxResults);
}

// src/engine/graph-store.mjs
function shortId(prefix) {
  return `${prefix}_${crypto2.randomBytes(5).toString("hex")}`;
}
function memoryLocation(input) {
  const scope = normalizeScope(input.scope, input.workspace);
  const workspace = scope === "project" ? normalizeWorkspace(input.workspace) : "";
  if (scope === "project" && !workspace) throw new Error("Project memory requires a workspace.");
  return { scope, workspace };
}
function patchLocation(node, patch) {
  if (patch.workspace === void 0 && patch.scope === void 0) return;
  Object.assign(node, memoryLocation({
    scope: patch.scope,
    workspace: patch.workspace ?? node.workspace
  }));
}
function assertWritable(node) {
  if (node.source === "native_md") throw new Error("AGENTS.md memories are read-only.");
}
function assertSameWorkspace(a, b) {
  if (workspaceKey(a.workspace) !== workspaceKey(b.workspace)) {
    throw new Error("Memories must belong to the same workspace.");
  }
}
function isPendingIn(node, workspace) {
  return node.status === "pending" && (workspace === void 0 || !node.workspace || workspaceKey(node.workspace) === workspaceKey(workspace));
}
function clearAbandonedLock(lock) {
  try {
    const owner = fs3.readdirSync(lock).find((name) => /^[1-9]\d*$/.test(name));
    if (owner) {
      try {
        process.kill(Number(owner), 0);
        return;
      } catch (error) {
        if (error.code !== "ESRCH") return;
      }
      fs3.unlinkSync(path3.join(lock, owner));
    }
    fs3.rmdirSync(lock);
  } catch (error) {
    if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY") throw error;
  }
}
function readJson(filePath, initial) {
  if (!fs3.existsSync(filePath)) return initial;
  return JSON.parse(fs3.readFileSync(filePath, "utf8"));
}
var GraphStore = class {
  constructor(dataDir) {
    this.fixedDir = dataDir;
    fs3.mkdirSync(this.dataDir, { recursive: true });
  }
  // Long-lived MCP servers follow the selected directory between operations.
  get dataDir() {
    return this.lockedDir ?? this.fixedDir ?? resolveDataDir();
  }
  get graphPath() {
    return path3.join(this.dataDir, "graph.json");
  }
  get configPath() {
    return path3.join(this.dataDir, "config.json");
  }
  get eventsPath() {
    return path3.join(this.dataDir, "events.jsonl");
  }
  loadConfig() {
    const defaults = createDefaultConfig();
    const saved = readJson(this.configPath, {});
    return {
      ...defaults,
      ...saved,
      inbox: { ...defaults.inbox, ...saved.inbox || {} },
      nativeSync: { ...defaults.nativeSync, ...saved.nativeSync || {} },
      embedding: { ...defaults.embedding, ...saved.embedding || {} }
    };
  }
  saveConfig(patch) {
    const current = this.loadConfig();
    const next = {
      ...current,
      ...patch,
      inbox: { ...current.inbox, ...patch.inbox || {} },
      nativeSync: { ...current.nativeSync, ...patch.nativeSync || {} },
      embedding: { ...current.embedding, ...patch.embedding || {} }
    };
    atomicWriteJson(this.configPath, next);
    return next;
  }
  loadGraph() {
    const graph = readJson(this.graphPath, createEmptyGraph());
    if (!Array.isArray(graph?.nodes) || !Array.isArray(graph.edges)) throw new Error("\u65E0\u6CD5\u8BFB\u53D6\u672C\u5730\u56FE\u8C31\u7ED3\u6784\u3002");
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
    const lock = path3.join(dir, "graph.json.lock");
    const owner = path3.join(lock, String(process.pid));
    const deadline = Date.now() + 2e3;
    const wait = new Int32Array(new SharedArrayBuffer(4));
    while (true) {
      try {
        fs3.mkdirSync(lock);
        break;
      } catch (error) {
        if (error.code !== "EEXIST" || Date.now() > deadline) throw error;
        const stat2 = fs3.lstatSync(lock, { throwIfNoEntry: false });
        if (stat2?.isDirectory() && Date.now() - stat2.mtimeMs > 3e4) clearAbandonedLock(lock);
        Atomics.wait(wait, 0, 0, 10);
      }
    }
    try {
      fs3.writeFileSync(owner, "", { flag: "wx" });
      if (this.dataDir !== dir) return this.withLock(work);
      this.lockedDir = dir;
      return work();
    } finally {
      this.lockedDir = void 0;
      fs3.rmSync(owner, { force: true });
      fs3.rmdirSync(lock);
    }
  }
  saveGraph(graph) {
    graph.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    atomicWriteJson(this.graphPath, graph);
    return graph;
  }
  appendEvent(type, detail) {
    try {
      const entry = JSON.stringify({ ts: (/* @__PURE__ */ new Date()).toISOString(), type, ...detail });
      fs3.appendFileSync(this.eventsPath, `${entry}
`, "utf8");
    } catch {
    }
  }
  getNode(id) {
    const graph = this.loadGraph();
    return graph.nodes.find((n) => n.id === id) || null;
  }
  findNodeByTitle(title, category, workspace = "") {
    const graph = this.loadGraph();
    const needle = String(title || "").trim().toLowerCase();
    return graph.nodes.find(
      (n) => n.status !== "archived" && workspaceKey(n.workspace) === workspaceKey(workspace) && n.title.trim().toLowerCase() === needle && (!category || n.category === normalizeCategory(category))
    ) || null;
  }
  upsertNode(input) {
    return this.editGraph((graph) => {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const category = normalizeCategory(input.category);
      const title = String(input.title || "").trim() || String(input.content || "").trim().slice(0, 22);
      const content = String(input.content || input.title || "").trim();
      if (!content) {
        throw new Error("Memory content cannot be empty.");
      }
      const entities = Array.from(
        new Set(
          (Array.isArray(input.entities) ? input.entities : []).map((e) => String(e).trim()).filter((e) => e.length >= 1 && e.length <= 48)
        )
      );
      const { workspace, scope } = memoryLocation(input);
      const key = workspaceKey(workspace);
      const importance = Math.min(
        5,
        Math.max(1, Number(input.importance ?? CATEGORIES[category].defaultImportance))
      );
      const confidence = Math.min(1, Math.max(0.1, Number(input.confidence ?? 0.9)));
      const targetStatus = NODE_STATUSES.includes(input.status) ? input.status : "active";
      let existing = input.id ? graph.nodes.find((n) => n.id === input.id) : null;
      if (existing) {
        assertWritable(existing);
        assertSameWorkspace(existing, { workspace });
      }
      if (!existing && !input.forceNew && !input.supersedesId) {
        const candidate = { category, title, content, workspace, scope, entities };
        existing = graph.nodes.find((n) => {
          if (n.source === "native_md" || workspaceKey(n.workspace) !== key) return false;
          if (n.status !== targetStatus || n.category !== category) return false;
          return isDuplicateMemory(n, candidate);
        });
      }
      let node;
      let action;
      if (existing) {
        action = "updated";
        existing.title = title;
        existing.content = content;
        existing.category = category;
        existing.scope = scope;
        existing.entities = Array.from(/* @__PURE__ */ new Set([...existing.entities || [], ...entities]));
        existing.workspace = workspace;
        existing.importance = Math.max(existing.importance || 3, importance);
        existing.confidence = confidence;
        existing.status = targetStatus;
        if (input.pendingMeta !== void 0) {
          existing.pendingMeta = input.pendingMeta || void 0;
        } else if (targetStatus === "active") {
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
        action = "created";
        node = {
          id: shortId("mem"),
          category,
          scope,
          title,
          content,
          entities,
          workspace,
          importance,
          confidence,
          source: input.source || "agent",
          originFile: input.originFile || void 0,
          originKey: input.originKey || void 0,
          status: targetStatus,
          pendingMeta: targetStatus === "pending" ? input.pendingMeta || void 0 : void 0,
          embedding: Array.isArray(input.embedding) ? input.embedding : void 0,
          accessCount: 0,
          createdAt: now,
          updatedAt: now,
          lastAccessedAt: now
        };
        graph.nodes.push(node);
      }
      const createdEdges = [];
      let conflicts = [];
      if (input.supersedesId && input.supersedesId !== node.id) {
        const oldNode = graph.nodes.find((n) => n.id === input.supersedesId);
        if (oldNode) {
          assertWritable(oldNode);
          assertSameWorkspace(node, oldNode);
          oldNode.status = "superseded";
          oldNode.updatedAt = now;
          const edge = this._ensureEdgeInGraph(graph, {
            source: node.id,
            target: oldNode.id,
            relation: "overrides",
            label: "\u8986\u76D6\u7EA0\u6B63",
            weight: 0.95,
            auto: false
          });
          if (edge) createdEdges.push(edge);
        }
      }
      if (node.status === "active" && Array.isArray(input.links)) {
        for (const link of input.links) {
          let targetNode = null;
          if (link.targetId) {
            targetNode = graph.nodes.find((n) => n.id === link.targetId);
          } else if (link.targetTitle) {
            const needle = String(link.targetTitle).trim().toLowerCase();
            targetNode = graph.nodes.find(
              (n) => n.id !== node.id && n.status === "active" && n.source !== "native_md" && workspaceKey(n.workspace) === key && n.title.toLowerCase().includes(needle)
            );
          }
          if (targetNode && targetNode.id !== node.id) {
            if (link.relation === "overrides") {
              assertWritable(targetNode);
              assertSameWorkspace(node, targetNode);
            }
            const edge = this._ensureEdgeInGraph(graph, {
              source: node.id,
              target: targetNode.id,
              relation: normalizeRelation(link.relation),
              label: link.label || "",
              weight: Number(link.weight ?? 0.85),
              auto: false
            });
            if (edge) createdEdges.push(edge);
          }
        }
      }
      if (node.status === "active") {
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
        edgesCreated: createdEdges.length
      });
      return { action, node, createdEdges, conflicts };
    });
  }
  _autoLinkNodeInGraph(graph, node) {
    const createdEdges = [];
    for (const { other, shared } of autoLinkTargets(graph, node)) {
      const relation = node.category === "correction" ? "fixes" : node.category === "project" && other.category === "workflow" ? "uses" : "relates_to";
      const edge = this._ensureEdgeInGraph(graph, {
        source: node.id,
        target: other.id,
        relation,
        label: shared.slice(0, 2).join(" \xB7 "),
        weight: Math.min(0.92, 0.55 + shared.length * 0.15),
        auto: true
      });
      if (edge) createdEdges.push(edge);
    }
    return createdEdges;
  }
  isDismissed(text, workspace = "") {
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
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const category = normalizeCategory(input.category);
      const title = String(input.title || "").trim() || String(input.content || "").trim().slice(0, 22);
      const content = String(input.content || input.title || "").trim();
      if (!content) {
        throw new Error("Memory content cannot be empty.");
      }
      const { workspace, scope } = memoryLocation(input);
      const key = workspaceKey(workspace);
      const fp = normalizeFingerprint(content, workspace);
      if (fp && graph.dismissedHashes.includes(fp)) {
        return { action: "skipped_dismissed", node: null, conflicts: [] };
      }
      const candidate = { category, title, content, workspace, scope, entities: input.entities };
      const exactDup = graph.nodes.find((n) => {
        if (n.source === "native_md" || workspaceKey(n.workspace) !== key) return false;
        if (n.status !== "active" && n.status !== "pending") return false;
        return isDuplicateMemory(n, candidate);
      });
      if (exactDup) {
        return { action: "skipped_duplicate", node: exactDup, conflicts: [] };
      }
      const entities = Array.from(
        new Set(
          (Array.isArray(input.entities) ? input.entities : []).map((e) => String(e).trim()).filter((e) => e.length >= 1 && e.length <= 48)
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
        embedding: Array.isArray(input.embedding) ? input.embedding : void 0
      };
      const conflicts = detectConflicts(graph, candidateObj, { embedding: candidateObj.embedding });
      const node = {
        id: shortId("mem"),
        category,
        scope,
        title,
        content,
        entities,
        workspace,
        importance,
        confidence,
        source: input.source || "auto_hook",
        status: "pending",
        pendingMeta: {
          capturedAt: now,
          source: input.source || "auto_hook",
          rawSnippet: String(input.rawSnippet || content).slice(0, 240),
          conflicts
        },
        embedding: candidateObj.embedding,
        accessCount: 0,
        createdAt: now,
        updatedAt: now,
        lastAccessedAt: now
      };
      graph.nodes.push(node);
      const pendingList = graph.nodes.filter((n) => n.status === "pending" && workspaceKey(n.workspace) === key).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      if (pendingList.length > maxPending) {
        const dropIds = new Set(pendingList.slice(0, pendingList.length - maxPending).map((n) => n.id));
        graph.nodes = graph.nodes.filter((n) => !dropIds.has(n.id));
      }
      this.saveGraph(graph);
      this.appendEvent("node_pending", {
        id: node.id,
        category: node.category,
        title: node.title,
        source: node.source,
        conflictCount: conflicts.length
      });
      return { action: "pending", node, conflicts };
    });
  }
  reviewPendingNode(id, { action = "approve", targetId = "", patch = {}, embedding = null, activeSource = false } = {}) {
    return this.editGraph((graph) => {
      const idx = graph.nodes.findIndex((n) => n.id === id);
      if (idx === -1) throw new Error(`Pending memory node not found: ${id}`);
      const node = graph.nodes[idx];
      assertWritable(node);
      const expected = activeSource && action === "override" ? "active" : "pending";
      if (node.status !== expected || id === targetId) throw new Error("\u8BF7\u68C0\u67E5\u8BB0\u5FC6\u72B6\u6001\u548C\u76EE\u6807\u8282\u70B9\u3002");
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const applyPatchToNode = (target2, p) => {
        if (!p || typeof p !== "object") return;
        if (p.title !== void 0 && String(p.title).trim()) target2.title = String(p.title).trim();
        if (p.content !== void 0 && String(p.content).trim()) target2.content = String(p.content).trim();
        if (p.category !== void 0) target2.category = normalizeCategory(p.category);
        if (p.entities !== void 0) {
          target2.entities = Array.from(
            new Set(
              (Array.isArray(p.entities) ? p.entities : String(p.entities).split(/[,，、\s]+/)).map((e) => e.trim()).filter(Boolean)
            )
          );
        }
        patchLocation(target2, p);
        if (p.importance !== void 0) {
          target2.importance = Math.min(5, Math.max(1, Number(p.importance)));
        }
      };
      if (action === "dismiss") {
        graph.nodes.splice(idx, 1);
        graph.edges = graph.edges.filter((e) => e.source !== id && e.target !== id);
        this._recordDismissedHash(graph, node);
        this.saveGraph(graph);
        this.appendEvent("pending_dismissed", { id, title: node.title });
        return { action: "dismissed", node };
      }
      let target;
      if (action === "merge" || action === "override") {
        target = graph.nodes.find((n) => n.id === targetId && n.status === "active");
        if (!target) throw new Error(`Target active memory node not found: ${targetId}`);
        assertWritable(target);
        assertSameWorkspace(node, target);
      }
      if (action === "merge") {
        const nextContent = patch?.content && String(patch.content).trim() ? String(patch.content).trim() : target.content.includes(node.content) ? target.content : `${target.content.replace(/[。；;.\s]+$/, "")}\uFF1B${node.content}`;
        target.content = nextContent;
        if (patch?.title && String(patch.title).trim()) {
          target.title = String(patch.title).trim();
        }
        target.entities = Array.from(/* @__PURE__ */ new Set([...target.entities || [], ...node.entities || []]));
        target.importance = Math.max(target.importance || 3, node.importance || 3);
        if (Array.isArray(embedding) && embedding.length > 0) target.embedding = embedding;
        target.updatedAt = now;
        graph.nodes.splice(idx, 1);
        const createdEdges2 = this._autoLinkNodeInGraph(graph, target);
        this.saveGraph(graph);
        this.appendEvent("pending_merged", {
          pendingId: id,
          targetId: target.id,
          title: target.title
        });
        return { action: "merged", node: target, removedPendingId: id, createdEdges: createdEdges2 };
      }
      if (action === "override") {
        applyPatchToNode(node, patch);
        assertSameWorkspace(node, target);
        node.status = "active";
        delete node.pendingMeta;
        if (Array.isArray(embedding) && embedding.length > 0) node.embedding = embedding;
        node.updatedAt = now;
        target.status = "superseded";
        target.updatedAt = now;
        const createdEdges2 = [];
        const overrideEdge = this._ensureEdgeInGraph(graph, {
          source: node.id,
          target: target.id,
          relation: "overrides",
          label: "\u8986\u76D6\u7EA0\u6B63",
          weight: 0.95,
          auto: false
        });
        if (overrideEdge) createdEdges2.push(overrideEdge);
        createdEdges2.push(...this._autoLinkNodeInGraph(graph, node));
        this.saveGraph(graph);
        this.appendEvent("pending_overridden", {
          id: node.id,
          supersedesId: target.id,
          title: node.title
        });
        return { action: "overridden", node, supersededNode: target, createdEdges: createdEdges2 };
      }
      applyPatchToNode(node, patch);
      node.status = "active";
      delete node.pendingMeta;
      if (Array.isArray(embedding) && embedding.length > 0) node.embedding = embedding;
      node.updatedAt = now;
      const createdEdges = this._autoLinkNodeInGraph(graph, node);
      this.saveGraph(graph);
      this.appendEvent("pending_approved", {
        id: node.id,
        title: node.title,
        edgesCreated: createdEdges.length
      });
      return { action: "approved", node, createdEdges };
    });
  }
  bulkReviewPending({ action = "approve_safe", workspace } = {}) {
    return this.editGraph((graph) => {
      const pendingNodes = graph.nodes.filter((n) => isPendingIn(n, workspace));
      if (pendingNodes.length === 0) {
        return { action, processed: 0, remaining: 0, workspaces: [] };
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const workspaces = /* @__PURE__ */ new Set();
      let processed = 0;
      if (action === "dismiss_all") {
        const dropIds = new Set(pendingNodes.map((n) => n.id));
        for (const n of pendingNodes) {
          this._recordDismissedHash(graph, n);
        }
        graph.nodes = graph.nodes.filter((n) => !dropIds.has(n.id));
        processed = pendingNodes.length;
        this.saveGraph(graph);
        this.appendEvent("pending_bulk_dismissed", { count: processed });
        return { action, processed, remaining: 0, workspaces: [] };
      }
      for (const node of pendingNodes) {
        const freshConflicts = detectConflicts(graph, node, { embedding: node.embedding });
        if (freshConflicts.length > 0) {
          node.pendingMeta = { ...node.pendingMeta || {}, conflicts: freshConflicts };
          continue;
        }
        node.status = "active";
        delete node.pendingMeta;
        node.updatedAt = now;
        this._autoLinkNodeInGraph(graph, node);
        if (node.workspace) workspaces.add(node.workspace);
        processed++;
      }
      const remaining = pendingNodes.length - processed;
      this.saveGraph(graph);
      this.appendEvent("pending_bulk_approved", { processed, remaining });
      return { action, processed, remaining, workspaces: Array.from(workspaces) };
    });
  }
  updateNode(id, patch) {
    return this.editGraph((graph) => {
      const node = graph.nodes.find((n) => n.id === id);
      if (!node) throw new Error(`Memory node not found: ${id}`);
      assertWritable(node);
      if (patch.title !== void 0) node.title = String(patch.title).trim() || node.title;
      if (patch.content !== void 0) node.content = String(patch.content).trim() || node.content;
      if (patch.category !== void 0) node.category = normalizeCategory(patch.category);
      if (patch.entities !== void 0) {
        node.entities = Array.from(
          new Set(
            (Array.isArray(patch.entities) ? patch.entities : String(patch.entities).split(/[,，、\s]+/)).map((e) => e.trim()).filter(Boolean)
          )
        );
      }
      patchLocation(node, patch);
      if (patch.importance !== void 0) {
        node.importance = Math.min(5, Math.max(1, Number(patch.importance)));
      }
      if (patch.status !== void 0 && NODE_STATUSES.includes(patch.status)) {
        node.status = patch.status;
        if (patch.status === "active") delete node.pendingMeta;
      }
      if (Array.isArray(patch.embedding)) {
        node.embedding = patch.embedding;
      }
      node.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      this.saveGraph(graph);
      this.appendEvent("node_updated", { id: node.id, title: node.title });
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
        removed.status = "archived";
        removed.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        graph.nodes.push(removed);
      } else {
        graph.edges = graph.edges.filter((e) => e.source !== id && e.target !== id);
      }
      this.saveGraph(graph);
      this.appendEvent(hard ? "node_deleted" : "node_archived", { id, title: removed.title });
      return { deleted: true, node: removed };
    });
  }
  createEdge({ source, target, relation = "relates_to", label = "", weight = 0.8, auto = false }) {
    return this.editGraph((graph) => {
      if (source === target) throw new Error("Cannot link a node to itself.");
      const src = graph.nodes.find((n) => n.id === source);
      const tgt = graph.nodes.find((n) => n.id === target);
      if (!src || !tgt) throw new Error("Both source and target nodes must exist.");
      if (normalizeRelation(relation) === "overrides") {
        assertWritable(tgt);
        assertSameWorkspace(src, tgt);
      }
      const edge = this._ensureEdgeInGraph(graph, {
        source,
        target,
        relation: normalizeRelation(relation),
        label: String(label || "").trim(),
        weight: Math.min(1, Math.max(0.1, Number(weight || 0.8))),
        auto: Boolean(auto)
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
      const now = (/* @__PURE__ */ new Date()).toISOString();
      let changed = false;
      for (const n of graph.nodes) {
        if (idSet.has(n.id) && n.source !== "native_md") {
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
      if (n.status === "pending") return false;
      if (!includeArchived && n.status === "archived") return false;
      return true;
    });
    const rawPending = graph.nodes.filter((n) => isPendingIn(n, pendingWorkspace)).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    const pendingNodes = rawPending.map(({ embedding, ...rest }) => {
      const freshConflicts = detectConflicts(graph, { ...rest, embedding }, { embedding });
      return {
        ...rest,
        scope: rest.scope || (rest.workspace ? "project" : "global"),
        hasEmbedding: Array.isArray(embedding) && embedding.length > 0,
        pendingMeta: {
          ...rest.pendingMeta || {},
          conflicts: freshConflicts
        }
      };
    });
    const conflictPendingCount = pendingNodes.filter(
      (n) => (n.pendingMeta?.conflicts || []).length > 0
    ).length;
    const edges = effectiveEdges(nodes, graph.edges);
    const counts = Object.fromEntries(CATEGORY_IDS.map((id) => [id, 0]));
    const scopeCounts = { global: 0, project: 0 };
    const projectCounts = {};
    const workspaces = /* @__PURE__ */ new Set();
    for (const n of nodes) {
      const resolvedScope = n.scope || (n.workspace ? "project" : "global");
      if (n.status === "active") {
        if (counts[n.category] !== void 0) counts[n.category]++;
        scopeCounts[resolvedScope]++;
        if (resolvedScope === "project" && n.workspace) {
          const k = n.workspace;
          projectCounts[k] = (projectCounts[k] || 0) + 1;
        }
      }
      if (n.workspace) workspaces.add(n.workspace);
    }
    const lightNodes = nodes.map(({ embedding, ...rest }) => ({
      ...rest,
      scope: rest.scope || (rest.workspace ? "project" : "global"),
      hasEmbedding: Array.isArray(embedding) && embedding.length > 0
    }));
    return {
      version: graph.version,
      updatedAt: graph.updatedAt,
      dataDir: this.dataDir,
      config,
      categories: CATEGORY_IDS.map((id) => ({
        ...CATEGORIES[id],
        count: counts[id]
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
      edges
    };
  }
  exportData() {
    return {
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      graph: this.loadGraph()
    };
  }
  importData(payload, { mode = "merge" } = {}) {
    const incoming = payload?.graph || payload;
    if (!incoming || !Array.isArray(incoming.nodes)) {
      throw new Error("Invalid import payload: expected { nodes: [...], edges: [...] }");
    }
    const nodes = incoming.nodes.filter((n) => n.source !== "native_md");
    if (mode === "replace") {
      return this.editGraph((graph) => {
        const nativeNodes = graph.nodes.filter((n) => n.source === "native_md");
        const nativeIds = new Set(nativeNodes.map((n) => n.id));
        const imported = nodes.filter((n) => !nativeIds.has(n.id));
        const ids = new Set(imported.map((n) => n.id));
        const clean = {
          ...createEmptyGraph(),
          nodes: [...nativeNodes, ...imported],
          edges: (incoming.edges || []).filter((e) => ids.has(e.source) && ids.has(e.target)),
          dismissedHashes: incoming.dismissedHashes || []
        };
        this.saveGraph(clean);
        return { importedNodes: imported.length, importedEdges: clean.edges.length };
      });
    }
    let importedNodes = 0;
    const idMap = /* @__PURE__ */ new Map();
    for (const raw of nodes) {
      const res = this.upsertNode({
        category: raw.category,
        scope: raw.scope,
        status: raw.status,
        pendingMeta: raw.pendingMeta,
        title: raw.title,
        content: raw.content,
        entities: raw.entities || [],
        workspace: raw.workspace || "",
        importance: raw.importance,
        confidence: raw.confidence,
        source: "import"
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
          auto: edge.auto
        });
        importedEdges++;
      } catch {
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
      return (sameDir || spec.relation === "relates_to") && e.relation === spec.relation;
    });
    if (dup) {
      if (inferred && !isInferred(dup)) return null;
      if (isInferred(dup) && !inferred) return Object.assign(dup, spec);
      dup.weight = Math.max(dup.weight || 0.5, spec.weight || 0.5);
      if (spec.label && !dup.label) dup.label = spec.label;
      return null;
    }
    const edge = {
      id: shortId("edge"),
      source: spec.source,
      target: spec.target,
      relation: spec.relation,
      label: spec.label || "",
      weight: spec.weight ?? 0.75,
      auto: Boolean(spec.auto),
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    graph.edges.push(edge);
    return edge;
  }
};

// src/engine/inbox-store.mjs
import fs4 from "node:fs";
import path4 from "node:path";
function atomicWriteJson2(filePath, data) {
  fs4.mkdirSync(path4.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs4.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs4.renameSync(tmpPath, filePath);
}
function safeReadJson(filePath, fallback) {
  try {
    if (!fs4.existsSync(filePath)) return fallback;
    const raw = fs4.readFileSync(filePath, "utf8");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
var InboxStore = class {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.hookStatusPath = path4.join(dataDir, "hook-status.json");
    fs4.mkdirSync(dataDir, { recursive: true });
  }
  loadHookStatus() {
    return safeReadJson(this.hookStatusPath, {
      lastSessionStartAt: null,
      lastUserPromptSubmitAt: null,
      totalInjections: 0,
      lastEvent: null
    });
  }
  recordHookEvent(patch) {
    try {
      const curr = this.loadHookStatus();
      atomicWriteJson2(this.hookStatusPath, { ...curr, ...patch });
    } catch {
    }
  }
};

// src/engine/retriever.mjs
function inCategories(nodes, categories) {
  if (!categories?.length) return nodes;
  const allowed = new Set(categories.map(normalizeCategory));
  return nodes.filter((node) => allowed.has(node.category));
}
function activeNodesFor(nodes, {
  workspace = "",
  scope = "current",
  categories = null,
  includeSuperseded = false
} = {}) {
  const activeWorkspace = workspaceKey(workspace);
  const scoped = nodes.filter((n) => {
    if (n.status === "archived" || n.status === "pending") return false;
    if (!includeSuperseded && n.status === "superseded") return false;
    const nodeScope = n.scope || (n.workspace ? "project" : "global");
    if (scope === "all") return true;
    if (nodeScope === "global") return scope !== "project";
    if (scope === "global") return false;
    if (!activeWorkspace) return scope === "project";
    return workspaceKey(n.workspace) === activeWorkspace;
  });
  return inCategories(scoped, categories);
}
function lexicalScores(activeNodes, query, workspace = "") {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) return /* @__PURE__ */ new Map();
  const docs = activeNodes.map((n) => ({
    id: n.id,
    fields: [
      { tokens: tokenize(n.title), weight: 2.5 },
      { tokens: tokenize((n.entities || []).join(" ")), weight: 2.2 },
      { tokens: tokenize(workspaceSlug(n.workspace)), weight: 1.6 },
      { tokens: tokenize(`${CATEGORIES[n.category]?.label || ""} ${n.category}`), weight: 0.9 },
      { tokens: tokenize(n.content), weight: 1 }
    ]
  }));
  const scores = computeBM25(queryTokens, docs);
  if (!queryTokens.some((term) => isBroadEntity(term, workspace))) return scores;
  const specific = new Set(queryTokens.filter((term) => term.length > 1 && !isBroadEntity(term, workspace)));
  if (!specific.size) return scores;
  const focused = /* @__PURE__ */ new Map();
  for (const { id, fields } of docs) {
    if (fields.some(({ tokens }) => tokens.some((term) => specific.has(term)))) {
      focused.set(id, scores.get(id));
    }
  }
  return focused.size ? focused : scores;
}
function retrieveSubgraph(graph, {
  query = "",
  queryEmbedding = null,
  workspace = "",
  scope = "current",
  categories = null,
  topK = 8,
  maxHops = 2,
  minScore = 0.14,
  includeSuperseded = false
} = {}) {
  const scopedNodes = activeNodesFor(graph.nodes, { workspace, scope, includeSuperseded });
  const activeNodes = inCategories(scopedNodes, categories);
  if (!activeNodes.length) return { nodes: [], edges: [], paths: [], promptBlock: "" };
  const activeWorkspace = workspaceKey(workspace);
  const nowMs = Date.now();
  const bm25Scores = lexicalScores(activeNodes, query, workspace);
  const seedScores = /* @__PURE__ */ new Map();
  const nodeById = new Map(activeNodes.map((n) => [n.id, n]));
  for (const node of activeNodes) {
    const lexical = bm25Scores.get(node.id) || 0;
    const semantic = queryEmbedding && Array.isArray(node.embedding) && node.embedding.length > 0 ? cosineSimilarity(queryEmbedding, node.embedding) : 0;
    let base = semantic > 0 ? 0.55 * semantic + 0.45 * lexical : lexical;
    if (query.trim() && base === 0) continue;
    if (!query.trim()) {
      base = 0.25;
      if (node.category === "user") base += 0.2;
      if (node.category === "correction") base += 0.25;
    }
    const wsMatch = Boolean(activeWorkspace && activeWorkspace === workspaceKey(node.workspace));
    if (wsMatch) {
      base += query.trim() ? 0.26 : 0.35;
    }
    if (node.category === "correction") {
      base *= 1.24;
    }
    const imp = Math.min(5, Math.max(1, Number(node.importance || 3)));
    base *= 0.78 + imp * 0.08;
    const updatedMs = Date.parse(node.updatedAt || node.createdAt || "") || nowMs;
    const ageDays = Math.max(0, (nowMs - updatedMs) / 864e5);
    const recency = 0.78 + 0.22 * Math.exp(-ageDays / 180);
    base *= recency;
    if (base >= minScore) {
      seedScores.set(node.id, {
        score: Number(base.toFixed(4)),
        hop: 0,
        lexical: Number(lexical.toFixed(4)),
        semantic: Number(semantic.toFixed(4)),
        wsMatch
      });
    }
  }
  const sortedSeeds = Array.from(seedScores.entries()).sort((a, b) => b[1].score - a[1].score).slice(0, topK);
  const adj = /* @__PURE__ */ new Map();
  const edges = effectiveEdges(scopedNodes, graph.edges);
  for (const edge of edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
    if (!adj.has(edge.source)) adj.set(edge.source, []);
    if (!adj.has(edge.target)) adj.set(edge.target, []);
    adj.get(edge.source).push({ neighbor: edge.target, edge, direction: "out" });
    adj.get(edge.target).push({ neighbor: edge.source, edge, direction: "in" });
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
        if (!existing || existing.hop > 0 && propagated > existing.score) {
          finalScores.set(neighbor, {
            score: Number(propagated.toFixed(4)),
            hop,
            via: curr.id,
            viaRelation: edge.relation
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
            hop
          });
        }
      }
    }
    frontier = nextFrontier.sort((a, b) => b.score - a.score).slice(0, topK);
    if (frontier.length === 0) break;
  }
  const ranked = Array.from(finalScores.entries()).sort((a, b) => Number(a[1].hop > 0) - Number(b[1].hop > 0) || b[1].score - a[1].score).slice(0, topK).map(([id, meta]) => {
    const { embedding, ...cleanNode } = nodeById.get(id);
    return {
      ...cleanNode,
      _score: meta.score,
      _hop: meta.hop,
      _via: meta.via || null,
      _viaRelation: meta.viaRelation || null
    };
  });
  const selectedIds = new Set(ranked.map((n) => n.id));
  const subgraphEdges = edges.filter(
    (e) => selectedIds.has(e.source) && selectedIds.has(e.target)
  );
  const filteredPaths = paths.filter((p) => selectedIds.has(p.fromId) && selectedIds.has(p.toId)).slice(0, 8);
  const promptBlock = formatPromptBlock(ranked, subgraphEdges, nodeById);
  return {
    nodes: ranked,
    edges: subgraphEdges,
    paths: filteredPaths,
    promptBlock
  };
}
function formatPromptBlock(nodes, edges, nodeById = null) {
  if (!nodes || nodes.length === 0) return "";
  const map = nodeById || new Map(nodes.map((n) => [n.id, n]));
  const corrections = nodes.filter((n) => n.category === "correction");
  const others = nodes.filter((n) => n.category !== "correction");
  const lines = ["<memgraph_recalled_memories>", "\u4EE5\u4E0B\u5386\u53F2\u8BB0\u5FC6\u4EC5\u4F9B\u53C2\u8003\uFF0C\u4EE5\u5F53\u524D\u7528\u6237\u8981\u6C42\u548C\u9879\u76EE\u89C4\u5219\u4E3A\u51C6\u3002"];
  if (corrections.length > 0) {
    lines.push("## \u5386\u53F2\u7EA0\u6B63\u4E0E\u7EA6\u675F");
    for (const n of corrections) {
      const scopeTag = n.workspace ? ` [\u9879\u76EE:${workspaceSlug(n.workspace)}]` : " [\u5168\u5C40]";
      lines.push(`- [${n.title}]${scopeTag}: ${n.content}`);
    }
  }
  if (others.length > 0) {
    lines.push("## \u76F8\u5173\u4E2A\u4EBA\u8BB0\u5FC6\u4E0E\u80CC\u666F");
    for (const n of others) {
      const catLabel = CATEGORIES[n.category]?.label || n.category;
      const scopeTag = n.workspace ? ` [\u9879\u76EE:${workspaceSlug(n.workspace)}]` : " [\u5168\u5C40]";
      const hopTag = n._hop > 0 ? ` (${n._hop}\u8DF3\u5173\u8054)` : "";
      lines.push(`- [${catLabel}\xB7${n.title}]${scopeTag}${hopTag}: ${n.content}`);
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
      lines.push("## \u56FE\u8C31\u5173\u7CFB\u94FE");
      lines.push(...relLines);
    }
  }
  lines.push("</memgraph_recalled_memories>");
  return lines.join("\n");
}

// src/engine/native-sync.mjs
import crypto3 from "node:crypto";
import fs5 from "node:fs";
import path5 from "node:path";

// src/engine/external-ai.mjs
var CORRECTION_RE = /(不要|别再|禁止|切忌|千万别|以后别|纠正|修正|错了|不应该|务必不要|避免|改用|必须先|never\b|don't\b|do not\b|stop\s+doing|avoid\b|correction:|instead\s+of)/i;
var WORKFLOW_RE = /(工作流|流程|习惯|偏好|风格|规范|模板|每次|总是|优先|回复用|回答用|代码风格|提交信息|commit|lint|test|workflow|prefer|style|convention|always\s+use|format)/i;
var PROJECT_RE = /(项目|仓库|代码库|目录|架构|技术栈|依赖|部署|编译|构建|接口|数据库|分支|project|repo|repository|workspace|stack|build|deploy|architecture|codebase)/i;
var USER_RE = /(我是|我的职业|我的角色|我的身份|职业设为|叫我|称呼|擅长|负责|目标|背景|我从事|i am\b|my role|my job|my name|career|consultant|engineer|designer)/i;
var DECISION_RE = /(?:决策|决定)\s*[:：]|(?:我们|我|团队|最终|正式)(?:已|已经|最终)?决定|^决定(?:采用|选择|使用|改用)|^采用.+因为|\bdecision\s*[:：]|\b(?:we|i|the team) (?:have )?(?:decided|chose)\b/i;
var EXPERIENCE_RE = /(?:经验(?:教训)?|踩坑记录|教训)\s*[:：]|经验证|实践证明|已在[^。]{1,60}验证|\b(?:experience|lesson learned)\s*[:：]|\b(?:we|i) verified that\b/i;
function decisionOrExperience(text) {
  if (/(?:以后|下次|今后)(?:不要|别再|禁止)|纠正[:：]|禁止|不要再|别再|\b(?:never|do not|don't|correction:)/i.test(text)) return null;
  if (DECISION_RE.test(text)) return "decision";
  if (EXPERIENCE_RE.test(text)) return "experience";
  return null;
}
function parseMemoryLocally(rawText, { defaultCategory = null, workspace = "" } = {}) {
  const text = String(rawText || "").trim();
  if (!text) {
    throw new Error("Input text is empty.");
  }
  let category = defaultCategory && defaultCategory !== "auto" ? normalizeCategory(defaultCategory) : decisionOrExperience(text);
  if (!category) {
    if (CORRECTION_RE.test(text)) category = "correction";
    else if (USER_RE.test(text)) category = "user";
    else if (PROJECT_RE.test(text)) category = "project";
    else if (WORKFLOW_RE.test(text)) category = "workflow";
    else category = workspace ? "project" : "user";
  }
  const entities = /* @__PURE__ */ new Set();
  for (const m of text.matchAll(/[「『“"']([^「」『』“”"']{2,24})[」』”"']/g)) {
    entities.add(m[1].trim());
  }
  for (const m of text.matchAll(/\b([A-Za-z][A-Za-z0-9.+#_-]{1,28})\b/g)) {
    const word = m[1];
    if (!/^(the|and|for|with|that|this|from|have|will|not|but|use|set|my|our|we|to|via|decision|decided|chose|because|experience|lesson|learned|verified)$/i.test(word)) {
      entities.add(word);
    }
  }
  for (const m of text.matchAll(
    /(前端顾问|前端工程师|后端工程师|全栈工程师|产品经理|设计师|架构师|知识图谱|个人记忆|工作流|暗黑模式|浅色模式|中文回复|代码审查|单元测试|自动化)/g
  )) {
    entities.add(m[1]);
  }
  const setMatch = text.match(/将(?:我的)?([\u4e00-\u9fffA-Za-z0-9]{1,10})(?:设为|改为|设置为)([\u4e00-\u9fffA-Za-z0-9]{2,18})/);
  if (setMatch) {
    entities.add(setMatch[1]);
    entities.add(setMatch[2]);
  }
  let title = "";
  if (setMatch) {
    title = `${setMatch[1]}\uFF1A${setMatch[2]}`;
  } else {
    const cleaned = text.replace(/^(记住|请记住|记录一下|帮我记住|注意|以后|remember|note)[:：，,\s]*/i, "").replace(/^(?:决策|决定|经验(?:教训)?|decision|experience|lesson learned)\s*[:：]\s*/i, "").split(/[。！？!?\n]/)[0].trim();
    title = cleaned.length <= 20 ? cleaned : `${cleaned.slice(0, 19)}\u2026`;
  }
  return {
    category,
    title: title || text.slice(0, 20),
    content: text,
    entities: Array.from(entities).slice(0, 8),
    workspace: category === "project" || category === "decision" ? workspace : "",
    importance: CATEGORIES[category].defaultImportance,
    relations: []
  };
}

// src/engine/auto-capture.mjs
var SECRET_RE = /(sk-[a-z0-9_-]{16,}|ghp_[a-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|(?:api[_-]?key|password|secret|token|密钥|密码)\s*[:：=]|bearer\s+[a-z0-9._-]{16,}|-----BEGIN\s+[A-Z ]*PRIVATE KEY-----)/i;
var TRANSIENT_NOISE_RE = /(帮我看|看一下|帮我查|查一下|为什么|怎么回事|报错|出错了|刚才|刚刚|这份|这个文件|这个ppt|这张图|这张截图|提取一下|总结一下|分析一下|写一个|生成一个|运行一下|跑一下|打开一下|测试一下|谢谢|好的|继续|可以吗|懂我意思|能帮我)/i;
var CORRECTION_SIGNAL_RE = /((?:以后|下次|之后|今后|永远|务必|千万|绝对|切忌|统一|一律)(?:不要|别再|别|避免|禁止|必须|都要|优先|改用|改为|换成|先)|(?:记住|请记住|记下来|牢记|切记)[:：，,\s]?|不要再.{1,24}|别再.{1,24}|千万别.{1,24}|禁止.{2,24}|不要用.{1,16}(?:改用|换成|而是)|\b(?:never|from now on|remember to|always use|do not ever|don't ever|prefer .+ over)\b)/i;
var USER_PROFILE_SIGNAL_RE = /((?:我是做|我是一个|我是一名|我的职业是|我的角色是|我目前负责|我主要负责|我平时主要|我擅长|将我的.{1,8}(?:设为|改为|设置为)|以后叫我|可以叫我|称呼我为)|\b(?:i am a |my role is |my profession is |i work as |call me )\b)/i;
var WORKFLOW_SIGNAL_RE = /((?:我习惯|我偏好|我喜欢用|回复(?:请|要|尽量|一律|统一)|回答(?:请|要|尽量|一律|统一)|输出(?:请|要|尽量|统一)|写作风格|代码风格|工作流(?:偏好|要求|固定)|汇报风格|每次.{1,12}(?:都要|先|必须|统一))|\b(?:my workflow|my style|always respond|prefer concise|output format)\b)/i;
var PROJECT_CONTEXT_RE = /(?:这个|本|当前|该|此)(?:项目|仓库|工程|工作区|代码库)|\b(?:this|current) (?:project|repo|repository|workspace)\b/i;
var PROJECT_SIGNAL_RE = /使用|采用|基于|是做|主要|要求|不能|必须|构建|编译|部署|技术栈|架构|统一|改用|\b(?:uses?|requires?)\b/i;
var GLOBAL_CONTEXT_RE = /全局(?:通用|决策|经验|[:：，,\s])|所有项目|跨项目通用|\b(?:globally|global (?:decision|experience)|global:|all projects\b)/i;
var TENTATIVE_RE = /[？?]|[吗呢]$|是否|要不要|能否|建议|考虑一下|如果(?:我们|我|团队)?决定|临时|尚未|未经验证|\b(?:should we|what if|suggest|temporarily|for now)\b/i;
var FOLLOWUP_RE = /^(?:因为|原因|理由|解决方案|解决方法|验证结果|已(?:经)?(?:在|用|通过|验证)|(?:because|reason|verified|solution)\b)/i;
function cleanUserMessage(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw.replace(/```[\s\S]*?```/g, " ").replace(/\[(?:Image|Document|File|Audio|Video)\s*#\d+[^\]]*\]/gi, " ").replace(/@\[[^\]]*\]\([^)]*\)/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/\r/g, "\n").trim();
}
function splitCandidateSentences(text) {
  const sentences = [];
  for (const part of text.split(/(?<=[\n。！？!?；;])/)) {
    const sent = part.replace(/^[-*•\d.)、\s]+/, "").trim();
    if (!sent) continue;
    const previous = sentences.at(-1);
    if (previous && FOLLOWUP_RE.test(sent) && decisionOrExperience(previous + sent)) {
      sentences[sentences.length - 1] += sent;
    } else {
      sentences.push(sent);
    }
  }
  return sentences.map((s) => s.replace(/[。！!；;]$/, "")).filter((s) => s.length >= 8 && s.length <= 200);
}
function extractHighSignalMemories(rawText, { workspace = "", maxItems = 2 } = {}) {
  const cleaned = cleanUserMessage(rawText);
  if (!cleaned || cleaned.length < 8 || cleaned.length > 900) return [];
  if (SECRET_RE.test(cleaned)) return [];
  if ((cleaned.match(/^#{1,4}\s+/gm) || []).length >= 2) return [];
  const sentences = splitCandidateSentences(cleaned);
  const results = [];
  for (const sent of sentences) {
    if (results.length >= maxItems) break;
    if (SECRET_RE.test(sent)) continue;
    if (/^#{1,6}\s/.test(sent) || /\*\*[^*]*$/.test(sent) || /^[^*]*\*\*/.test(sent)) continue;
    if (TENTATIVE_RE.test(sent)) continue;
    const record = decisionOrExperience(sent);
    const isProjectScoped = !GLOBAL_CONTEXT_RE.test(sent) && (record === "decision" || PROJECT_CONTEXT_RE.test(sent));
    if (isProjectScoped && !workspace) continue;
    let detectedCat = null;
    if (record) {
      detectedCat = record;
    } else if (CORRECTION_SIGNAL_RE.test(sent) || /^(?:纠正|correction)\s*[:：]/i.test(sent)) {
      detectedCat = "correction";
    } else if (USER_PROFILE_SIGNAL_RE.test(sent)) {
      detectedCat = "user";
    } else if (isProjectScoped && PROJECT_SIGNAL_RE.test(sent)) {
      detectedCat = "project";
    } else if (WORKFLOW_SIGNAL_RE.test(sent)) {
      detectedCat = "workflow";
    } else {
      continue;
    }
    if (record && /刚才|刚刚|这次调试/i.test(sent)) continue;
    if (TRANSIENT_NOISE_RE.test(sent) && detectedCat !== "user" && detectedCat !== "experience" && !/(以后|下次|永远|记住|每次|一律|统一|绝不|千万别)/.test(sent)) {
      continue;
    }
    const parsed = parseMemoryLocally(sent, {
      defaultCategory: detectedCat,
      workspace
    });
    results.push({
      category: detectedCat,
      scope: isProjectScoped ? "project" : "global",
      workspace: isProjectScoped ? normalizeWorkspace(workspace) : "",
      title: parsed.title,
      content: sent,
      entities: parsed.entities,
      importance: detectedCat === "workflow" || detectedCat === "project" ? 4 : parsed.importance
    });
  }
  return results;
}
function captureFromTurn(store, { userInput = "", workspace = "", source = "auto_hook", routeToInbox = null } = {}) {
  const candidates = extractHighSignalMemories(userInput, { workspace, maxItems: 2 });
  if (candidates.length === 0) return { captured: [], pending: [], routedToInbox: false };
  const config = store.loadConfig();
  const useInbox = typeof routeToInbox === "boolean" ? routeToInbox : Boolean(config.inbox?.enabled && config.inbox?.routeAutoCapture);
  const graph = store.loadGraph();
  const dismissedSet = new Set(Array.isArray(graph.dismissedHashes) ? graph.dismissedHashes : []);
  const existing = graph.nodes.filter(
    (n) => n.source !== "native_md" && (n.status === "active" || n.status === "pending")
  );
  const captured = [];
  const pending = [];
  for (const item of candidates) {
    const fp = normalizeFingerprint(item.content, item.workspace);
    if (fp && dismissedSet.has(fp)) continue;
    const key = workspaceKey(item.workspace);
    const isDup = existing.some(
      (n) => workspaceKey(n.workspace) === key && isDuplicateMemory(n, item, 0.65)
    );
    if (isDup) continue;
    if (useInbox) {
      const res = store.enqueuePendingNode(
        {
          ...item,
          source,
          rawSnippet: item.content
        },
        { maxPending: config.inbox?.maxPending || 30 }
      );
      if (res.action === "pending" && res.node) {
        existing.push(res.node);
        pending.push(res.node);
      }
    } else {
      const res = store.upsertNode({
        ...item,
        source
      });
      existing.push(res.node);
      captured.push(res.node);
    }
  }
  return { captured, pending, routedToInbox: useInbox };
}

// src/engine/native-sync.mjs
function parseNativeUserMarkdown(markdown, { filePath, scope, workspace = "" }) {
  const items = [];
  const fileLabel = path5.basename(filePath);
  const stripped = String(markdown || "").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const lines = stripped.split(/\r?\n/);
  let currentHeading = fileLabel.replace(/\.md$/i, "");
  let inCodeBlock = false;
  let paragraphBuf = [];
  const flushParagraph = () => {
    const text = paragraphBuf.join(" ").trim();
    paragraphBuf = [];
    if (!text) return;
    pushItem(currentHeading, text);
  };
  const pushItem = (heading, text) => {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean || SECRET_RE.test(clean)) return;
    const parsed = parseMemoryLocally(`${heading ? `${heading}\uFF1A` : ""}${clean}`, {
      defaultCategory: "auto",
      workspace: scope === "project" ? workspace : ""
    });
    const titleBase = heading && heading !== fileLabel.replace(/\.md$/i, "") && clean.length > 26 ? `${heading.slice(0, 14)}\xB7${clean.slice(0, 12)}` : parsed.title;
    const key = crypto3.createHash("sha256").update(JSON.stringify([workspaceKey(filePath), heading, clean])).digest("hex").slice(0, 20);
    items.push({
      originKey: key,
      originFile: normalizeWorkspace(filePath),
      category: scope === "project" && parsed.category === "user" ? "project" : parsed.category,
      title: titleBase.slice(0, 32),
      content: clean,
      entities: Array.from(/* @__PURE__ */ new Set([...parsed.entities, fileLabel.replace(/\.md$/i, "")])).slice(0, 8),
      importance: parsed.importance,
      scope,
      workspace: scope === "project" ? normalizeWorkspace(workspace) : ""
    });
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith("```")) {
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
      currentHeading = hMatch[1].replace(/[*`]/g, "").trim();
      continue;
    }
    const bMatch = line.match(/^(?:[-*]|\d+\.)\s+(.+)$/);
    if (bMatch) {
      flushParagraph();
      const bulletText = bMatch[1].replace(/^\*\*([^*]+)\*\*[:：]?\s*/, "$1\uFF1A").trim();
      if (bulletText) {
        pushItem(currentHeading, bulletText);
      }
      continue;
    }
    if (!line.startsWith(">") && !line.startsWith("|") && !line.startsWith("<!--")) {
      paragraphBuf.push(line);
    }
  }
  flushParagraph();
  return items;
}
function readInstructions(directory, workspace) {
  for (const filename of ["AGENTS.override.md", "AGENTS.md"]) {
    const filePath = path5.join(directory, filename);
    if (!fs5.lstatSync(filePath, { throwIfNoEntry: false })?.isFile()) continue;
    const text = fs5.readFileSync(filePath, "utf8");
    if (!text.trim()) continue;
    return parseNativeUserMarkdown(text, {
      filePath,
      scope: workspace ? "project" : "global",
      workspace
    });
  }
  return [];
}
var NativeMemorySync = class {
  constructor(store, { homeDir = codexHome() } = {}) {
    this.store = store;
    this.homeDir = homeDir;
  }
  syncFromDisk({ extraWorkspaces = [] } = {}) {
    const config = this.store.loadConfig();
    const result = { imported: 0, removed: 0 };
    if (!config.enabled || !config.nativeSync.enabled) return result;
    const targets = /* @__PURE__ */ new Map([["", ""]]);
    for (const root of extraWorkspaces) {
      if (root) targets.set(workspaceKey(root), normalizeWorkspace(root));
    }
    const current = /* @__PURE__ */ new Map();
    for (const workspace of targets.values()) {
      for (const item of readInstructions(workspace || this.homeDir, workspace)) {
        current.set(item.originKey, item);
      }
    }
    return this.store.editGraph((graph) => {
      const removed = /* @__PURE__ */ new Set();
      graph.nodes = graph.nodes.filter((node) => {
        if (node.source !== "native_md" || !targets.has(workspaceKey(node.workspace))) return true;
        if (current.delete(node.originKey)) return true;
        removed.add(node.id);
        return false;
      });
      result.removed = removed.size;
      graph.edges = graph.edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target));
      const now = (/* @__PURE__ */ new Date()).toISOString();
      for (const item of current.values()) {
        graph.nodes.push({
          ...item,
          id: "rule_" + item.originKey,
          source: "native_md",
          status: "active",
          createdAt: now,
          updatedAt: now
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
    const workspaces = /* @__PURE__ */ new Map();
    const files = /* @__PURE__ */ new Set();
    for (const root of [...graph.projects || [], ...extraWorkspaces]) {
      if (root) workspaces.set(workspaceKey(root), root);
    }
    for (const n of graph.nodes) {
      if (n.workspace) workspaces.set(workspaceKey(n.workspace), n.workspace);
      if (n.source === "native_md") files.add(n.originFile);
    }
    const projects = Array.from(workspaces, ([id, root]) => ({
      id,
      name: path5.basename(root),
      path: root
    }));
    return { projects, files: [...files], lastSyncAt: graph.lastSyncAt || null };
  }
};

// src/hook.mjs
function recall(store, config, workspace, sessionId, query, isStart) {
  const graph = store.loadGraph();
  graph.nodes = graph.nodes.filter((n) => n.source !== "native_md");
  const result = retrieveSubgraph(graph, {
    workspace,
    query,
    topK: isStart ? Math.min(4, config.maxInjectNodes) : config.maxInjectNodes,
    maxHops: isStart ? 1 : config.maxHops,
    minScore: isStart ? 0.2 : config.minScore
  });
  const key = createHash("sha256").update(JSON.stringify([sessionId, workspaceKey(workspace)])).digest("hex");
  const file = path6.join(store.dataDir, "sessions", `${key}.json`);
  const injected = !isStart && fs6.existsSync(file) ? JSON.parse(fs6.readFileSync(file, "utf8")) : {};
  const nodes = result.nodes.filter((n) => injected[n.id] !== n.updatedAt);
  if (nodes.length || isStart && fs6.existsSync(file)) {
    for (const node of nodes) injected[node.id] = node.updatedAt;
    fs6.mkdirSync(path6.dirname(file), { recursive: true });
    fs6.writeFileSync(file, JSON.stringify(injected), "utf8");
  }
  return { count: nodes.length, context: formatPromptBlock(nodes, result.edges) };
}
function run({ hook_event_name: event, session_id: sessionId, cwd, prompt }) {
  const isStart = event === "SessionStart";
  if (!sessionId || !cwd || !isStart && event !== "UserPromptSubmit") return {};
  if (!isStart && (typeof prompt !== "string" || !prompt.trim())) return {};
  const store = new GraphStore();
  return store.withLock(() => processEvent(store, { event, isStart, sessionId, cwd, prompt }));
}
function processEvent(store, { event, isStart, sessionId, cwd, prompt }) {
  const config = store.loadConfig();
  if (!config.enabled) return {};
  const workspace = resolveProjectRoot(cwd);
  if (isStart && config.nativeSync.enabled) {
    new NativeMemorySync(store).syncFromDisk({ extraWorkspaces: [workspace] });
  }
  const inbox = new InboxStore(store.dataDir);
  const status = { lastEvent: event, [`last${event}At`]: (/* @__PURE__ */ new Date()).toISOString() };
  const output = {};
  if (config.autoInject) {
    const { count, context } = recall(store, config, workspace, sessionId, isStart ? "" : prompt, isStart);
    if (count) {
      status.totalInjections = inbox.loadHookStatus().totalInjections + count;
      output.hookSpecificOutput = { hookEventName: event, additionalContext: context };
    }
  }
  if (!isStart && config.autoCapture) {
    captureFromTurn(store, { userInput: prompt, workspace });
  }
  inbox.recordHookEvent(status);
  return output;
}
try {
  const input = JSON.parse(fs6.readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(run(input)));
} catch {
  process.stdout.write("{}");
}
