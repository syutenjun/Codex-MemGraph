import { CATEGORIES, normalizeCategory } from './schema.mjs';

const CORRECTION_RE =
  /(不要|别再|禁止|切忌|千万别|以后别|纠正|修正|错了|不应该|务必不要|避免|改用|必须先|never\b|don't\b|do not\b|stop\s+doing|avoid\b|correction:|instead\s+of)/i;
const WORKFLOW_RE =
  /(工作流|流程|习惯|偏好|风格|规范|模板|每次|总是|优先|回复用|回答用|代码风格|提交信息|commit|lint|test|workflow|prefer|style|convention|always\s+use|format)/i;
const PROJECT_RE =
  /(项目|仓库|代码库|目录|架构|技术栈|依赖|部署|编译|构建|接口|数据库|分支|project|repo|repository|workspace|stack|build|deploy|architecture|codebase)/i;
const USER_RE =
  /(我是|我的职业|我的角色|我的身份|职业设为|叫我|称呼|擅长|负责|目标|背景|我从事|i am\b|my role|my job|my name|career|consultant|engineer|designer)/i;

const DECISION_RE = /(?:决策|决定)\s*[:：]|(?:我们|我|团队|最终|正式)(?:已|已经|最终)?决定|^决定(?:采用|选择|使用|改用)|^采用.+因为|\bdecision\s*[:：]|\b(?:we|i|the team) (?:have )?(?:decided|chose)\b/i;
const EXPERIENCE_RE = /(?:经验(?:教训)?|踩坑记录|教训)\s*[:：]|经验证|实践证明|已在[^。]{1,60}验证|\b(?:experience|lesson learned)\s*[:：]|\b(?:we|i) verified that\b/i;

export function decisionOrExperience(text) {
  if (/(?:以后|下次|今后)(?:不要|别再|禁止)|纠正[:：]|禁止|不要再|别再|\b(?:never|do not|don't|correction:)/i.test(text)) return null;
  if (DECISION_RE.test(text)) return 'decision';
  if (EXPERIENCE_RE.test(text)) return 'experience';
  return null;
}

/**
 * Zero-API bilingual heuristic extractor for quick-add sentences.
 */
export function parseMemoryLocally(rawText, { defaultCategory = null, workspace = '' } = {}) {
  const text = String(rawText || '').trim();
  if (!text) {
    throw new Error('Input text is empty.');
  }

  let category = defaultCategory && defaultCategory !== 'auto'
    ? normalizeCategory(defaultCategory)
    : decisionOrExperience(text);
  if (!category) {
    if (CORRECTION_RE.test(text)) category = 'correction';
    else if (USER_RE.test(text)) category = 'user';
    else if (PROJECT_RE.test(text)) category = 'project';
    else if (WORKFLOW_RE.test(text)) category = 'workflow';
    else category = workspace ? 'project' : 'user';
  }

  // 2. Entity extraction (quoted phrases + technical identifiers + concise noun chunks)
  const entities = new Set();

  // Quoted Chinese/English terms
  for (const m of text.matchAll(/[「『“"']([^「」『』“”"']{2,24})[」』”"']/g)) {
    entities.add(m[1].trim());
  }

  // Technical words / CamelCase / product names / extensions
  for (const m of text.matchAll(/\b([A-Za-z][A-Za-z0-9.+#_-]{1,28})\b/g)) {
    const word = m[1];
    if (!/^(the|and|for|with|that|this|from|have|will|not|but|use|set|my|our|we|to|via|decision|decided|chose|because|experience|lesson|learned|verified)$/i.test(word)) {
      entities.add(word);
    }
  }

  // Common role/domain phrases in Chinese
  for (const m of text.matchAll(
    /(前端顾问|前端工程师|后端工程师|全栈工程师|产品经理|设计师|架构师|知识图谱|个人记忆|工作流|暗黑模式|浅色模式|中文回复|代码审查|单元测试|自动化)/g
  )) {
    entities.add(m[1]);
  }

  // Extract pattern: 将我的X设为Y -> entity X, Y
  const setMatch = text.match(/将(?:我的)?([\u4e00-\u9fffA-Za-z0-9]{1,10})(?:设为|改为|设置为)([\u4e00-\u9fffA-Za-z0-9]{2,18})/);
  if (setMatch) {
    entities.add(setMatch[1]);
    entities.add(setMatch[2]);
  }

  // 3. Clean concise title
  let title = '';
  if (setMatch) {
    title = `${setMatch[1]}：${setMatch[2]}`;
  } else {
    const cleaned = text
      .replace(/^(记住|请记住|记录一下|帮我记住|注意|以后|remember|note)[:：，,\s]*/i, '')
      .replace(/^(?:决策|决定|经验(?:教训)?|decision|experience|lesson learned)\s*[:：]\s*/i, '')
      .split(/[。！？!?\n]/)[0]
      .trim();
    title = cleaned.length <= 20 ? cleaned : `${cleaned.slice(0, 19)}…`;
  }

  return {
    category,
    title: title || text.slice(0, 20),
    content: text,
    entities: Array.from(entities).slice(0, 8),
    workspace: category === 'project' || category === 'decision' ? workspace : '',
    importance: CATEGORIES[category].defaultImportance,
    relations: [],
  };
}

/**
 * Optional external Embedding API caller (Ollama / OpenAI-compatible / Gemini).
 * Fails softly (returns null) so local Graph RAG never breaks.
 */
export async function computeExternalEmbedding(text, embeddingConfig) {
  if (!embeddingConfig?.enabled || !text?.trim()) return null;
  const provider = embeddingConfig.provider || 'ollama';
  const baseUrl = String(embeddingConfig.baseUrl || '').replace(/\/+$/, '');
  const model = embeddingConfig.model || '';
  const apiKey = embeddingConfig.apiKey || '';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    if (provider === 'ollama') {
      const url = `${baseUrl || 'http://localhost:11434'}/api/embed`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: model || 'nomic-embed-text', input: text }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (Array.isArray(data.embeddings?.[0])) return data.embeddings[0];
      if (Array.isArray(data.embedding)) return data.embedding;
      return null;
    }

    if (provider === 'openai') {
      const url = `${baseUrl || 'https://api.openai.com/v1'}/embeddings`;
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: model || 'text-embedding-3-small', input: text }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.data?.[0]?.embedding || null;
    }

    if (provider === 'gemini') {
      const m = model || 'text-embedding-004';
      const root = baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
      const url = `${root}/models/${encodeURIComponent(m)}:embedContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: `models/${m}`,
          content: { parts: [{ text }] },
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.embedding?.values || null;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
  return null;
}
