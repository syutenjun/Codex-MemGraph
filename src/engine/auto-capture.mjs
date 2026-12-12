import { decisionOrExperience, parseMemoryLocally } from './external-ai.mjs';
import { normalizeWorkspace, workspaceKey } from './schema.mjs';
import { isDuplicateMemory, normalizeFingerprint } from './conflict-detector.mjs';

export const SECRET_RE =
  /(sk-[a-z0-9_-]{16,}|ghp_[a-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|(?:api[_-]?key|password|secret|token|密钥|密码)\s*[:：=]|bearer\s+[a-z0-9._-]{16,}|-----BEGIN\s+[A-Z ]*PRIVATE KEY-----)/i;

const TRANSIENT_NOISE_RE =
  /(帮我看|看一下|帮我查|查一下|为什么|怎么回事|报错|出错了|刚才|刚刚|这份|这个文件|这个ppt|这张图|这张截图|提取一下|总结一下|分析一下|写一个|生成一个|运行一下|跑一下|打开一下|测试一下|谢谢|好的|继续|可以吗|懂我意思|能帮我)/i;

const CORRECTION_SIGNAL_RE =
  /((?:以后|下次|之后|今后|永远|务必|千万|绝对|切忌|统一|一律)(?:不要|别再|别|避免|禁止|必须|都要|优先|改用|改为|换成|先)|(?:记住|请记住|记下来|牢记|切记)[:：，,\s]?|不要再.{1,24}|别再.{1,24}|千万别.{1,24}|禁止.{2,24}|不要用.{1,16}(?:改用|换成|而是)|\b(?:never|from now on|remember to|always use|do not ever|don't ever|prefer .+ over)\b)/i;

const USER_PROFILE_SIGNAL_RE =
  /((?:我是做|我是一个|我是一名|我的职业是|我的角色是|我目前负责|我主要负责|我平时主要|我擅长|将我的.{1,8}(?:设为|改为|设置为)|以后叫我|可以叫我|称呼我为)|\b(?:i am a |my role is |my profession is |i work as |call me )\b)/i;

const WORKFLOW_SIGNAL_RE =
  /((?:我习惯|我偏好|我喜欢用|回复(?:请|要|尽量|一律|统一)|回答(?:请|要|尽量|一律|统一)|输出(?:请|要|尽量|统一)|写作风格|代码风格|工作流(?:偏好|要求|固定)|汇报风格|每次.{1,12}(?:都要|先|必须|统一))|\b(?:my workflow|my style|always respond|prefer concise|output format)\b)/i;

const PROJECT_CONTEXT_RE = /(?:这个|本|当前|该|此)(?:项目|仓库|工程|工作区|代码库)|\b(?:this|current) (?:project|repo|repository|workspace)\b/i;
const PROJECT_SIGNAL_RE = /使用|采用|基于|是做|主要|要求|不能|必须|构建|编译|部署|技术栈|架构|统一|改用|\b(?:uses?|requires?)\b/i;
const GLOBAL_CONTEXT_RE = /全局(?:通用|决策|经验|[:：，,\s])|所有项目|跨项目通用|\b(?:globally|global (?:decision|experience)|global:|all projects\b)/i;
const TENTATIVE_RE = /[？?]|[吗呢]$|是否|要不要|能否|建议|考虑一下|如果(?:我们|我|团队)?决定|临时|尚未|未经验证|\b(?:should we|what if|suggest|temporarily|for now)\b/i;
const FOLLOWUP_RE = /^(?:因为|原因|理由|解决方案|解决方法|验证结果|已(?:经)?(?:在|用|通过|验证)|(?:because|reason|verified|solution)\b)/i;

export function cleanUserMessage(raw) {
  if (!raw || typeof raw !== 'string') return '';
  // Strip code blocks, attachment tags, mentions, URLs
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[(?:Image|Document|File|Audio|Video)\s*#\d+[^\]]*\]/gi, ' ')
    .replace(/@\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\r/g, '\n')
    .trim();
}

function splitCandidateSentences(text) {
  const sentences = [];
  for (const part of text.split(/(?<=[\n。！？!?；;])/)) {
    const sent = part.replace(/^[-*•\d.)、\s]+/, '').trim();
    if (!sent) continue;
    const previous = sentences.at(-1);
    // Keep a choice with its reason, or a fix with its verification conditions.
    if (previous && FOLLOWUP_RE.test(sent) && decisionOrExperience(previous + sent)) {
      sentences[sentences.length - 1] += sent;
    } else {
      sentences.push(sent);
    }
  }
  return sentences
    .map((s) => s.replace(/[。！!；;]$/, ''))
    .filter((s) => s.length >= 8 && s.length <= 200);
}

/**
 * Extracts ONLY high-signal, durable personal/project memories from a user message.
 * Designed for high precision (zero casual-chat spam).
 */
export function extractHighSignalMemories(rawText, { workspace = '', maxItems = 2 } = {}) {
  const cleaned = cleanUserMessage(rawText);
  if (!cleaned || cleaned.length < 8 || cleaned.length > 900) return [];
  if (SECRET_RE.test(cleaned)) return [];
  // Skip pasted multi-section Markdown documents/specs
  if ((cleaned.match(/^#{1,4}\s+/gm) || []).length >= 2) return [];

  const sentences = splitCandidateSentences(cleaned);
  const results = [];

  for (const sent of sentences) {
    if (results.length >= maxItems) break;
    if (SECRET_RE.test(sent)) continue;
    // Skip Markdown headings or fragments from pasted docs
    if (/^#{1,6}\s/.test(sent) || /\*\*[^*]*$/.test(sent) || /^[^*]*\*\*/.test(sent)) continue;
    if (TENTATIVE_RE.test(sent)) continue;

    const record = decisionOrExperience(sent);
    const isProjectScoped = !GLOBAL_CONTEXT_RE.test(sent) && (record === 'decision' || PROJECT_CONTEXT_RE.test(sent));
    if (isProjectScoped && !workspace) continue;

    let detectedCat = null;
    if (record) {
      detectedCat = record;
    } else if (CORRECTION_SIGNAL_RE.test(sent) || /^(?:纠正|correction)\s*[:：]/i.test(sent)) {
      detectedCat = 'correction';
    } else if (USER_PROFILE_SIGNAL_RE.test(sent)) {
      detectedCat = 'user';
    } else if (isProjectScoped && PROJECT_SIGNAL_RE.test(sent)) {
      detectedCat = 'project';
    } else if (WORKFLOW_SIGNAL_RE.test(sent)) {
      detectedCat = 'workflow';
    } else {
      continue;
    }

    // Reject sentences that are primarily one-off task/debug requests unless it's a strong correction/profile
    if (record && /刚才|刚刚|这次调试/i.test(sent)) continue;
    if (
      TRANSIENT_NOISE_RE.test(sent) &&
      detectedCat !== 'user' && detectedCat !== 'experience' &&
      !/(以后|下次|永远|记住|每次|一律|统一|绝不|千万别)/.test(sent)
    ) {
      continue;
    }

    const parsed = parseMemoryLocally(sent, {
      defaultCategory: detectedCat,
      workspace,
    });

    results.push({
      category: detectedCat,
      scope: isProjectScoped ? 'project' : 'global',
      workspace: isProjectScoped ? normalizeWorkspace(workspace) : '',
      title: parsed.title,
      content: sent,
      entities: parsed.entities,
      importance: detectedCat === 'workflow' || detectedCat === 'project' ? 4 : parsed.importance,
    });
  }

  return results;
}

export function captureFromTurn(
  store,
  { userInput = '', workspace = '', source = 'auto_hook', routeToInbox = null } = {}
) {
  const candidates = extractHighSignalMemories(userInput, { workspace, maxItems: 2 });
  if (candidates.length === 0) return { captured: [], pending: [], routedToInbox: false };

  const config = store.loadConfig();
  const useInbox =
    typeof routeToInbox === 'boolean'
      ? routeToInbox
      : Boolean(config.inbox?.enabled && config.inbox?.routeAutoCapture);

  const graph = store.loadGraph();
  const dismissedSet = new Set(Array.isArray(graph.dismissedHashes) ? graph.dismissedHashes : []);
  const existing = graph.nodes.filter((n) =>
    n.source !== 'native_md' && (n.status === 'active' || n.status === 'pending')
  );

  const captured = [];
  const pending = [];

  for (const item of candidates) {
    const fp = normalizeFingerprint(item.content, item.workspace);
    if (fp && dismissedSet.has(fp)) continue;

    const key = workspaceKey(item.workspace);
    const isDup = existing.some((n) =>
      workspaceKey(n.workspace) === key && isDuplicateMemory(n, item, 0.65)
    );
    if (isDup) continue;

    if (useInbox) {
      const res = store.enqueuePendingNode(
        {
          ...item,
          source,
          rawSnippet: item.content,
        },
        { maxPending: config.inbox?.maxPending || 30 }
      );
      if (res.action === 'pending' && res.node) {
        existing.push(res.node);
        pending.push(res.node);
      }
    } else {
      const res = store.upsertNode({
        ...item,
        source,
      });
      existing.push(res.node);
      captured.push(res.node);
    }
  }

  return { captured, pending, routedToInbox: useInbox };
}
