import { db } from './lib/db';
import { ai } from './lib/ai';
import { isJokerEligible, normalizeArabicText as normalizeArabicComparisonText, isSameQuestion } from './lib/jokerEngine';
import { 
  QUESTION_TYPES, 
  detectQuestionType, 
  isCorrectChoice, 
  resolveCorrectIndex,
  resolveCorrectSet, 
  LEGACY_TYPE_MAP,
  extractPrimaryAnswerToken,
  isFalseAnswerString,
  REPLACE_BRACKET_STEM_REGEX
} from './appData';

const VALID_TYPES = new Set(QUESTION_TYPES.map(t => t.id));

export const resolveType = (rawType: any): string => {
  if (!rawType) return '';
  const s = String(rawType).toLowerCase().trim().replace(/[-_\s]/g, '');
  if (VALID_TYPES.has(rawType)) return rawType;
  if (LEGACY_TYPE_MAP[s]) return LEGACY_TYPE_MAP[s];
  for (const [k, v] of Object.entries(LEGACY_TYPE_MAP)) {
    if (k.replace(/[-_\s]/g, '') === s) return v;
  }
  const match = QUESTION_TYPES.find(t => t.id.replace(/[-_\s]/g, '') === s);
  return match ? match.id : '';
};

function shuffleArray<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Automatically shuffles the choices of multiple-choice questions while preserving the correct answer link.
 */
export function shuffleQuestionChoices(q: any): any {
  if (!q || !Array.isArray(q.choices) || q.choices.length < 2) return q;
  const typesSupportingShuffle = new Set(['mcq', 'replace_bracket', 'oddoneout']);
  if (!typesSupportingShuffle.has(q.type)) return q;

  const shuffledChoices = shuffleArray(q.choices);
  return {
    ...q,
    choices: shuffledChoices,
  };
}

const splitItems = (v: any) => {
  if (Array.isArray(v)) return v.map(x => String(x || '').trim()).filter(Boolean);
  if (typeof v !== 'string') return [];
  const trimmed = v.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const p = JSON.parse(trimmed);
      if (Array.isArray(p)) return p.map(x => String(x || '').trim()).filter(Boolean);
    } catch (_) {}
  }
  const parts = trimmed.includes('\n')
    ? trimmed.split('\n')
    : trimmed.includes('،')
      ? trimmed.split('،')
      : trimmed.includes(',')
        ? trimmed.split(',')
        : [trimmed];
  return parts.map(p => p.replace(/^\s*[-*•]?\s*\d+[).:-]?\s*/, '').trim()).filter(Boolean);
};

// Utility to purge any accidental references to attached files/pages while preserving scientific & code words (الصورة، الملف، الشكل، الرسم)
export function sanitizeStandaloneText(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text
    // Remove ONLY explicit meta-references to attached files/pages/images (must have qualifier like المرفقة/المرفق or explicit page number)
    .replace(/(?:في|من|حسب|طبقاً لـ|بالرجوع إلى|كما في|انظر إلى)\s+(?:الصورة|الصور|الشكل|الأشكال|الصفحة|الصفحات|الملف|الملفات|المذكرة|المرفقات|المستند)\s+(?:المرفقة|المرفق|المقابلة|أعلاه|أدناه|المجاورة)(?:\s*(?:رقم\s*\d+|\(\s*\d+\s*\)))?/gi, '')
    .replace(/(?:في|من|حسب|طبقاً لـ|بالرجوع إلى)\s+(?:صفحة|مذكرة)\s*(?:رقم)?\s*\d+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Strips leading exam/sheet question numbering (e.g., "1-", "(3)", "س5:", "أولاً:", "أ-", "علل: 2- ...")
 * while strictly preserving scientific values, decimals (2.5), fractions (3/4), and numbers inside the stem.
 */
export function stripLeadingQuestionNumber(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let out = text.trim();

  // Pass 1: Strip leading standalone question/section numbering prefixes (up to 3 nested layers, e.g. "السؤال الأول: (1) ...")
  for (let i = 0; i < 3; i++) {
    const prev = out;
    out = out
      // "السؤال الأول:" / "السؤال رقم 3:" / "س 5 :" / "سؤال (4):"
      .replace(
        /^\s*(?:السؤال\s*(?:الأول|الاول|الثاني|الثانى|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|رقم\s*[\d٠-٩]+|[\d٠-٩]+)|سؤال\s*(?:رقم\s*)?[\d٠-٩]+|س\s*[\d٠-٩]+)\s*[:：\-–—.)/،]*\s*/i,
        ''
      )
      // Ordinal section labels: "أولاً:" / "ثانياً -"
      .replace(
        /^\s*(?:أولاً|أولا|اولاً|اولا|ثانياً|ثانيا|ثالثاً|ثالثا|رابعاً|رابعا|خامساً|خامسا|سادساً|سادسا|سابعاً|سابعا|ثامناً|ثامنا|تاسعاً|تاسعا|عاشراً|عاشرا)\s*[:：\-–—.)/،]+\s*/i,
        ''
      )
      // Bracketed/parenthesized numbers at start: "(1)" / "[١٢]" / "( 3 ) -"
      .replace(/^\s*[\(\[]\s*[\d٠-٩]+\s*[\)\]]\s*[:：\-–—.)/،]*\s*/, '')
      // Plain leading numbers followed by delimiter (guard against decimals like "2.5" or fractions like "3/4")
      .replace(/^\s*[\d٠-٩]+\s*(?:[)\-–—:：،]+|[./](?![\d٠-٩]))\s*/, '')
      // Single Arabic sub-item letter with delimiter + space: "(أ) " / "ب- " / "ج. "
      .replace(/^\s*(?:\(\s*[أإابجدهوزحط]\s*\)|[أإابجدهوزحط]\s*[)\-–—.:：/]+)\s+/, '')
      .trim();
    if (out === prev) break;
  }

  // Pass 2: Strip sub-item numbering right after a prepended question header (e.g., "علل لما يأتي: 3- ..." -> "علل لما يأتي: ...")
  out = out.replace(
    /^([^:：]{3,50}[:：]\s*)(?:(?:\(\s*[\d٠-٩]+\s*\)|\[\s*[\d٠-٩]+\s*\]|[\d٠-٩]+\s*(?:[)\-–—:：،]+|[./](?![\d٠-٩]))|(?:\(\s*[أإابجدهوزحط]\s*\)|[أإابجدهوزحط]\s*[)\-–—.:：/]+))\s*)+/,
    '$1'
  );

  return out.replace(/\s{2,}/g, ' ').trim();
}

export function cleanQuestion(raw: any): any {
  if (!raw || typeof raw !== 'object') return null;
  let rawQuestion = String(raw.question || raw.prompt || raw.text || raw.title || '').trim();
  if (!rawQuestion) return null;

  // Clean away any leftover mentions of images/pages and leading question numbering
  const standalone = sanitizeStandaloneText(rawQuestion) || rawQuestion;
  const question = stripLeadingQuestionNumber(standalone) || standalone;

  const choices = splitItems(raw.choices || raw.options || raw.items).map(c => sanitizeStandaloneText(c) || c);
  const ordered = splitItems(raw.ordered || raw.order || raw.sequence).map(o => sanitizeStandaloneText(o) || o);
  const pairsRaw = Array.isArray(raw.pairs) ? raw.pairs : Array.isArray(raw.matching) ? raw.matching : [];
  const pairs = pairsRaw.map((p: any) => {
    if (!p || typeof p !== 'object') return null;
    const left = sanitizeStandaloneText(String(p.left || p.term || p.item || p.cause || p.key || '').trim());
    const right = sanitizeStandaloneText(String(p.right || p.definition || p.match || p.effect || p.category || p.value || '').trim());
    return (left && right) ? { left, right } : null;
  }).filter(Boolean);

  let rawAnswer = String(
    raw.answer !== undefined ? raw.answer :
    raw.correct !== undefined ? raw.correct :
    raw.correctAnswer !== undefined ? raw.correctAnswer :
    raw.solution !== undefined ? raw.solution : ''
  ).trim();
  const answer = sanitizeStandaloneText(rawAnswer) || rawAnswer;
  const answersRaw = splitItems(raw.answers || raw.correctAnswers || raw.multiAnswers).map(a => sanitizeStandaloneText(a) || a);

  // Resolve type with smart detection while respecting explicit valid types
  let type = resolveType(raw.type);
  if (REPLACE_BRACKET_STEM_REGEX.test(question)) {
    type = 'replace_bracket';
  } else if (!type || !VALID_TYPES.has(type) || type === 'open') {
    type = detectQuestionType({ ...raw, question, choices, answer, pairs, ordered });
  } else if (type === 'analysis' && choices.length < 2) {
    const detected = detectQuestionType({ ...raw, question, choices, answer, pairs, ordered });
    if (['truefalse', 'fillblank', 'reason', 'results', 'concept', 'define', 'calc'].includes(detected)) {
      type = detected;
    }
  }

  let explanation = String(raw.explanation || raw.desc || raw.reason || '').trim();

  const rawSourcePage = Number(raw.sourcePage ?? raw.page ?? raw.pageNumber ?? raw._sourcePage);
  const sourcePage = Number.isFinite(rawSourcePage) && rawSourcePage > 0 ? Math.floor(rawSourcePage) : undefined;

  const rawSourceIndex = Number(raw.sourceIndex);
  const sourceIndex = Number.isInteger(rawSourceIndex) && rawSourceIndex >= 0 ? rawSourceIndex : undefined;

  const q: any = {
    id: String(raw.id || Date.now() + Math.random().toString(36).slice(2, 7)),
    type: type || 'mcq',
    question,
    choices,
    ordered,
    pairs,
    answer,
    answers: answersRaw,
    explanation,
    timeLimit: Number(raw.timeLimit || raw.timer || 0) || undefined,
    marks: Number(raw.marks || raw.points || 1) || 1,
    imageUrl: typeof raw.imageUrl === 'string' && raw.imageUrl ? raw.imageUrl : null,
    topic: raw.topic ? String(raw.topic).trim().slice(0, 40) : '',
    isJoker: Boolean(raw.isJoker) || isJokerEligible(raw),
    ...(sourcePage ? { sourcePage } : {}),
    ...(sourceIndex !== undefined ? { sourceIndex } : {}),
  };

  if (type === 'mcq' || type === 'oddoneout') {
    if (q.choices.length < 2) return null;
    // Strip hybrid prefixes that belong to written types if present on an MCQ stem
    if (type === 'mcq') {
      q.question = q.question
        .replace(/^(?:علل لما يأتي|بم تفسر|اذكر السبب العلمي)\s*[:：-]\s*/i, '')
        .replace(/\s*(?:مع ذكر السبب|موضحاً خطوات الحل|مع كتابة القانون والتعويض)\s*[؟?]*$/i, '؟')
        .trim();
    }
    const primaryToken = extractPrimaryAnswerToken(answer);
    // If answer contains a secondary explanation or link (e.g. "| الرابط بين باقي الكلمات: ..." or "لأن ..."), preserve it in explanation
    if (answer.includes('|') || /(?:الرابط|لأن|حيث أن|التفسير)[:\s]/.test(answer)) {
      if (!q.explanation) {
        q.explanation = answer;
      }
    }
    const hitIdx = q.choices.findIndex((c: string, i: number) => isCorrectChoice(c, i, primaryToken) || isCorrectChoice(c, i, answer));
    if (hitIdx >= 0) {
      q.answer = q.choices[hitIdx];
    } else {
      const resolvedIdx = resolveCorrectIndex(q);
      if (resolvedIdx >= 0) {
        q.answer = q.choices[resolvedIdx];
      } else if (primaryToken) {
        const matchIdx = q.choices.findIndex((c: string) => c.includes(primaryToken) || primaryToken.includes(c));
        if (matchIdx >= 0) {
          q.answer = q.choices[matchIdx];
        } else {
          // Fallback: if AI wrote full calculation steps in answer and only final value in choices, match numeric value
          const nums = primaryToken.match(/\d+(?:\.\d+)?/g);
          const lastNum = nums && nums.length > 0 ? nums[nums.length - 1] : null;
          const numMatchIdx = lastNum
            ? q.choices.findIndex((c: string) => new RegExp(`(^|\\D)${lastNum}(\\D|$)`).test(c))
            : -1;
          if (numMatchIdx >= 0) {
            if (!q.explanation) q.explanation = answer;
            q.answer = q.choices[numMatchIdx];
          }
          // Otherwise preserve original answer instead of silently corrupting it to choices[0]
        }
      } else {
        return null;
      }
    }
    return shuffleQuestionChoices(q);
  }
  if (type === 'replace_bracket') {
    const isBogusTFChoices =
      q.choices.length === 2 &&
      q.choices.every((c: string) =>
        /^(صواب|صح|صحيحة|نعم|true|خطأ|خاطئة|غير\s*صحيحة|غلط|لا|false)$/i.test(String(c).trim())
      );
    if (isBogusTFChoices) {
      q.choices = [];
    }
    const cleanReplaceAns = q.answer
      .replace(/^\s*(?:العبارة\s*)?(?:خطأ|خاطئة|غلط|false)\s*[,،:؛\-–—|]*\s*(?:و?التصويب|و?الصواب|و?الصحيح|و?الإجابة(?:\s*الصحيحة)?)\s*[:：\-]?\s*/i, '')
      .replace(/^\s*(?:التصويب|الصواب|الكلمة الصحيحة|الإجابة الصحيحة)\s*[:：\-]?\s*/i, '')
      .trim();
    if (cleanReplaceAns && !/^(?:خطأ|خاطئة|غلط|false)$/i.test(cleanReplaceAns)) {
      q.answer = cleanReplaceAns;
    }

    if (q.choices.length >= 2) {
      const primaryToken = extractPrimaryAnswerToken(q.answer);
      const hitIdx = q.choices.findIndex((c: string, i: number) => isCorrectChoice(c, i, primaryToken) || isCorrectChoice(c, i, q.answer));
      if (hitIdx >= 0) {
        q.answer = q.choices[hitIdx];
      } else if (primaryToken) {
        const matchIdx = q.choices.findIndex((c: string) => c.includes(primaryToken) || primaryToken.includes(c));
        if (matchIdx >= 0) q.answer = q.choices[matchIdx];
      }
      return shuffleQuestionChoices(q);
    }
    // If written replace_bracket without choices, preserve as correction question
    q.choices = [];
    if (!q.answer) return null;
    return q;
  }
  if (type === 'reorder') {
    if (q.ordered.length >= 2) {
      q.choices = [];
      if (!q.answer) q.answer = q.ordered.join(' ← ');
      return q;
    }
    if (q.choices.length >= 2) {
      q.ordered = [...q.choices];
      q.choices = [];
      if (!q.answer) q.answer = q.ordered.join(' ← ');
      return q;
    }
    q.ordered = [];
    if (!q.answer) return null;
    return q;
  }
  if (type === 'multi') {
    if (q.choices.length >= 2) {
      const set = resolveCorrectSet({ choices: q.choices, answers: answersRaw, answer });
      if (set.length >= 1) {
        q.answers = set.map(i => q.choices[i]);
        if (!q.answer) q.answer = q.answers.join('، ');
        return shuffleQuestionChoices(q);
      }
    }
    q.choices = [];
    q.answers = [];
    if (!q.answer) return null;
    q.type = 'analysis';
    return q;
  }
  if (type === 'matching' || type === 'classify' || type === 'causeeffect') {
    if (q.pairs.length >= 2) return q;
    q.pairs = [];
    if (!q.answer) return null;
    q.type = 'analysis';
    return q;
  }
  if (type === 'truefalse') {
    q.choices = ['صواب', 'خطأ'];
    const isFalse = isFalseAnswerString(answer);
    const strippedCorrection = answer
      .replace(/^\s*(?:الإجابة\s*[:：-]?\s*)?(?:العبارة\s*)?(?:صواب|صح|صحيحة|خطأ|خاطئة|غلط|true|false)\s*([،,.\-|:/]|\s+مع\s+|\s+والتصويب|\s+لأن)?\s*/i, '')
      .trim();
    if (strippedCorrection && !q.explanation) {
      q.explanation = strippedCorrection;
    }
    q.answer = isFalse ? 'خطأ' : 'صواب';
    return q;
  }
  if (type === 'fillblank') {
    q.choices = [];
    if (!/(\.{3,}|_{3,}|…|\(\s*\.+\s*\))/.test(q.question)) {
      q.question = `${q.question.replace(/[؟?.!]+$/, '').trim()} ( ........ ).`;
    }
    if (!q.answer) return null;
    return q;
  }
  if (['reason', 'results', 'calc', 'concept', 'define', 'analysis', 'open'].includes(type)) {
    q.choices = [];
    q.answers = [];
    q.ordered = [];
    q.pairs = [];
    if (!q.answer) return null;
    return q;
  }
  return q;
}

export function deduplicateQuestions(questions: any[]): any[] {
  if (!Array.isArray(questions)) return [];
  const out: any[] = [];

  for (const q of questions) {
    if (!q || !q.question) continue;
    const isDuplicate = out.some(existing => isSameQuestion(existing, q));
    if (!isDuplicate) {
      out.push(q);
    }
  }
  return out;
}

/**
 * Exact-match deduplication for verbatim literal extraction.
 * Removes ONLY genuinely identical duplicate items without falsely deleting
 * distinct exam questions that share similar wording or structure.
 */
export function deduplicateLiteralQuestions(questions: any[]): any[] {
  if (!Array.isArray(questions)) return [];
  const seen = new Set<string>();
  const out: any[] = [];

  for (const q of questions) {
    if (!q || !String(q.question || '').trim()) continue;
    const normQ = normalizeArabicComparisonText(String(q.question || '')).replace(/\s+/g, ' ').trim();
    const normChoices = Array.isArray(q.choices)
      ? q.choices.map((c: any) => normalizeArabicComparisonText(String(c || ''))).sort().join('|')
      : '';
    const normPairs = Array.isArray(q.pairs)
      ? q.pairs.map((p: any) => `${normalizeArabicComparisonText(String(p?.left || ''))}=${normalizeArabicComparisonText(String(p?.right || ''))}`).sort().join('|')
      : '';
    const normOrdered = Array.isArray(q.ordered)
      ? q.ordered.map((o: any) => normalizeArabicComparisonText(String(o || ''))).join('>')
      : '';
    const normAns = normalizeArabicComparisonText(String(q.answer || '')).trim();
    const key = `${normQ}::${normChoices || normPairs || normOrdered || normAns}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(q);
  }
  return out;
}

export function coerceToType(q: any, targetType: string): any | null {
  if (!q || typeof q !== 'object') return null;
  if (q.type === targetType) return q;

  // Never strip valid 4-option MCQ choices into a mismatched written question or vice-versa
  if (targetType === 'mcq') {
    if (Array.isArray(q.choices) && q.choices.length >= 3 && q.answer && q.type !== 'truefalse') {
      return { ...q, type: 'mcq' };
    }
    return null;
  }

  if (targetType === 'truefalse') {
    if (q.type === 'truefalse' || /^(صواب|صح|صحيحة|خطأ|خاطئة)/i.test(String(q.answer || '').trim())) {
      const isFalse = isFalseAnswerString(String(q.answer || ''));
      return { ...q, type: 'truefalse', choices: ['صواب', 'خطأ'], answer: isFalse ? 'خطأ' : 'صواب' };
    }
    return null;
  }

  if (targetType === 'fillblank') {
    if (q.question && q.answer && /(\.{3,}|_{3,}|…|\(\s*\.+\s*\))/.test(String(q.question))) {
      return { ...q, type: 'fillblank', choices: [] };
    }
    return null;
  }

  if (['concept', 'reason', 'results', 'calc', 'analysis', 'define'].includes(targetType)) {
    // Only coerce between compatible written types without choices
    if (q.question && q.answer && (!Array.isArray(q.choices) || q.choices.length === 0)) {
      return { ...q, type: targetType, choices: [] };
    }
    return null;
  }

  if (targetType === 'oddoneout') {
    if (Array.isArray(q.choices) && q.choices.length === 4 && q.answer && q.type === 'oddoneout') {
      return { ...q, type: 'oddoneout' };
    }
    return null;
  }

  if (targetType === 'replace_bracket') {
    if (q.question && q.answer && /\([^)]+\)/.test(String(q.question))) {
      return { ...q, type: 'replace_bracket' };
    }
    return null;
  }

  return null;
}



export function normalize(arr: any, opts?: { literalMode?: boolean }): any[] {
  if (typeof arr === 'string') {
    try {
      const cleaned = arr.replace(/```(?:json)?\s*/gi, '').replace(/\s*```/g, '').trim();
      const parsed = JSON.parse(cleaned);
      return normalize(parsed, opts);
    } catch (_) {
      const match = arr.match(/(\[[\s\S]*\])/);
      if (match) {
        try {
          const parsed = JSON.parse(match[1]);
          return normalize(parsed, opts);
        } catch (__) {}
      }
      return [];
    }
  }
  if (arr && typeof arr === 'object' && !Array.isArray(arr)) {
    if (Array.isArray(arr.questions)) return normalize(arr.questions, opts);
    if (Array.isArray(arr.data)) return normalize(arr.data, opts);
    if (Array.isArray(arr.items)) return normalize(arr.items, opts);
  }
  if (!Array.isArray(arr)) return [];
  const out: any[] = [];
  for (const raw of arr) {
    const c = cleanQuestion(raw);
    if (c) out.push(c);
  }
  return opts?.literalMode ? deduplicateLiteralQuestions(out) : deduplicateQuestions(out);
}

export const EGYPTIAN_CORE_7_TYPES = [
  'mcq',
  'truefalse',
  'fillblank',
  'concept',
  'reason',
  'results',
  'calc',
];

export const diffTitle = (id: string) => ({
  easy: 'سهل (مفاهيم أساسية وتطبيق مباشر)',
  medium: 'تدرج ذكي شامل (تذكر · فهم · تحليل · مقارنة · مسائل)',
  hard: 'صعب (مستوى الطلاب المتفوقين والتمييز)',
  veryhard: 'صعب جداً (مستوى أوائل الطلبة والتحدي الأقصى)',
  hots: 'مهارات التفكير العليا (HOTS: تحليل، تركيب، استدلال، تقويم)',
}[id] || 'تدرج ذكي شامل (كتب الامتحان والأضواء)');

export function getDifficultyInstructions(difficulty: string = 'medium'): string {
  const patternCharter = `ضوابط الأنماط الـ 7 المطابقة لكتب الامتحان والأضواء والملخصات المصرية:
1. mcq (اختر الإجابة الصحيحة): 4 خيارات علمية متقاربة في الطول وعدد الكلمات في choices (يُمنع منعاً باتاً أن يكون الخيار الصحيح أطول أو أكثر تفصيلاً من المشتتات)، وanswer يطابق نص الخيار الصحيح حرفياً 100%، والخطوات في explanation باختصار.
2. truefalse (صواب أم خطأ مع التصويب): choices=["صواب","خطأ"]، وanswer كلمة واحدة ("صواب" أو "خطأ")، والتصويب في explanation.
3. fillblank (أكمل العبارات الآتية): فراغ ( ........ ) في السؤال، وchoices=[]، وanswer الكلمة أو القيمة الناقصة فقط.
4. concept (اكتب المصطلح العلمي): تعريف أو مفهوم علمي دقيق، وchoices=[]، وanswer اسم المصطلح العلمي فقط.
5. reason (علل لما يأتي / بم تفسر): يبدأ بـ "علل لما يأتي:" أو "بم تفسر:"، وchoices=[]، وanswer التعليل العلمي الدقيق والمختصر.
6. results (ماذا يحدث عند / ما النتائج / قارن بين): يقيس النتائج المترتبة أو المقارنة العلمية والتحليل، وchoices=[]، وanswer الإجابة النموذجية المنظمة.
7. calc (مسائل حسابية وقوانين وتطبيقات): مسألة رياضية/علمية أو تطبيق قانون أو حساب قيمة بوحدة القياس، وchoices=[]، وanswer خطوات القانون والتعويض والناتج النهائي.`;

  switch (difficulty) {
    case 'hard':
      return `المستوى: [صعب - للمتفوقين]: صياغة صريحة ومباشرة بلا غموض لفظي؛ تتطلب ربط خطوتين أو تحويل وحدات أو تمييز مفاهيم متقاربة ومشتتات ذكية.\n${patternCharter}`;
    case 'veryhard':
      return `المستوى: [صعب جداً - أوائل الطلبة]: سؤال قصير وحاسم بمعطيات دقيقة يقيس تغير متغيرين معاً أو حالات خاصة واستثناءات منهجية.\n${patternCharter}`;
    case 'hots':
      return `المستوى: [مهارات تفكير عليا HOTS]: تطبيق القوانين على مواقف جديدة واستنتاج العلاقات العلمية بدقة دون نقل حرفي.\n${patternCharter}`;
    case 'easy':
      return `المستوى: [سهل]: صياغة بسيطة ومباشرة تقيس المفاهيم الأساسية والتطبيق المباشر.\n${patternCharter}`;
    case 'medium':
    default:
      return `المستوى: [تدرج ذكي شامل مطابق لكتب الامتحان والأضواء والملخصات المصرية]:
وزّع الأسئلة بتدرج متوازن يقيس كافة المستويات المعرفية:
- 25% تذكر وحفظ (المصطلحات والمفاهيم والحقائق الأساسية).
- 35% فهم واستيعاب (التعليلات المباشرة، أكمل، صواب وخطأ مع التصويب).
- 40% تحليل ومقارنة وتطبيق ومسائل (مسائل حسابية وقوانين، ماذا يحدث عند، مقارنات، واختيار من متعدد بمشتتات ذكية).\n${patternCharter}`;
  }
}

export function getSingleTypeConfig(typeId: string): { name: string; rule: string; sample: string } {
  const map: Record<string, { name: string; rule: string; sample: string }> = {
    mcq: {
      name: 'اختيار من متعدد',
      rule: '• mcq: choices بها 4 خيارات علمية متجانسة ومتساوية/متقاربة في الطول وعدد الكلمات (ممنوع جعل الخيار الصحيح أطول أو أكثر تفصيلاً من المشتتات)، وanswer يطابق أحد الخيارات حرفياً.',
      sample: `  {"type":"mcq","question":"نص السؤال المستقل...","choices":["خيار 1","خيار 2","خيار 3","خيار 4"],"answer":"خيار 1","explanation":"","isJoker":false}`,
    },
    truefalse: {
      name: 'صواب أو خطأ',
      rule: '• truefalse: choices=["صواب","خطأ"]، وanswer كلمة واحدة "صواب" أو "خطأ" (والتصويب في explanation).',
      sample: `  {"type":"truefalse","question":"نص العبارة العلمية...","choices":["صواب","خطأ"],"answer":"خطأ","explanation":"التصويب: ...","isJoker":false}`,
    },
    fillblank: {
      name: 'أكمل العبارات الآتية',
      rule: '• fillblank: question بها فراغ ( ........ )، وchoices=[]، وanswer الكلمة الناقصة فقط.',
      sample: `  {"type":"fillblank","question":"تقاس القوة بوحدة ( ........ ).","choices":[],"answer":"النيوتن","explanation":"","isJoker":false}`,
    },
    concept: {
      name: 'اكتب المصطلح العلمي',
      rule: '• concept: question بها التعريف العلمي، وchoices=[]، وanswer اسم المصطلح العلمي فقط.',
      sample: `  {"type":"concept","question":"القدرة على بذل شغل أو إحداث تغيير.","choices":[],"answer":"الطاقة","explanation":"","isJoker":false}`,
    },
    define: {
      name: 'عرّف ما يأتي / ما المقصود بـ',
      rule: '• define: question تبدأ بـ "عرّف ما يأتي:"، وchoices=[]، وanswer التعريف العلمي الدقيق.',
      sample: `  {"type":"define","question":"عرّف ما يأتي: طاقة التنشيط.","choices":[],"answer":"الحد الأدنى من الطاقة اللازمة لبدء التفاعل الكيميائي.","explanation":"","isJoker":false}`,
    },
    reason: {
      name: 'علل لما يأتي / اذكر السبب العلمي',
      rule: '• reason: question تبدأ بـ "علل لما يأتي:"، وchoices=[]، وanswer التعليل العلمي المختصر.',
      sample: `  {"type":"reason","question":"علل لما يأتي: يعتبر الهواء الجوي خليطاً؟","choices":[],"answer":"لأنه يتكون من عدة غازات بنسب غير ثابتة.","explanation":"","isJoker":false}`,
    },
    results: {
      name: 'ماذا يحدث عند / ما النتائج / قارن',
      rule: '• results: question تبدأ بـ "ماذا يحدث عند:" أو "ما النتائج المترتبة على:" أو "قارن بين:"، وchoices=[]، وanswer النتيجة أو المقارنة العلمية.',
      sample: `  {"type":"results","question":"ماذا يحدث عند: زيادة سرعة الجسم للضعف بالنسبة لطاقة حركته؟","choices":[],"answer":"تزداد طاقة الحركة إلى أربعة أمثالها.","explanation":"","isJoker":false}`,
    },
    calc: {
      name: 'مسألة حسابية وقوانين',
      rule: '• calc: question تبدأ بـ "احسب" أو تطرح مسألة بقانون علمي/رياضي، وchoices=[]، وanswer القانون والتعويض والناتج بوحدة القياس.',
      sample: `  {"type":"calc","question":"احسب سرعة سيارة قطعت 180 كم في ساعتين بوحدة م/ث؟","choices":[],"answer":"ع = 180 ÷ 2 = 90 كم/س = 25 م/ث","explanation":"","isJoker":true}`,
    },
    oddoneout: {
      name: 'استخرج الكلمة غير المناسبة واذكر الرابط',
      rule: '• oddoneout: choices بها 4 كلمات، وanswer الكلمة الشاذة فقط، وexplanation الرابط العلمي.',
      sample: `  {"type":"oddoneout","question":"استخرج الكلمة غير المناسبة ثم اذكر الرابط:","choices":["الحديد","النحاس","الألومنيوم","الخشب"],"answer":"الخشب","explanation":"الرابط: مواد جيدة التوصيل للكهرباء","isJoker":false}`,
    },
    replace_bracket: {
      name: 'صوّب ما تحته خط / صوّب الخطأ',
      rule: '• replace_bracket: ممنوع تماماً تصنيفها truefalse أو وضع ["صواب","خطأ"]! ضع الكلمة الخطأ بين قوسين (الكلمة)، وضع في choices 4 بدائل علمية للتصويب، وanswer هو التصويب الصحيح المطابق.',
      sample: `  {"type":"replace_bracket","question":"صوّب ما تحته خط: يستخدم (الأميتر) لقياس فرق الجهد الكهربي.","choices":["الفولتميتر","الأوميتر","الباروميتر","الترمومتر"],"answer":"الفولتميتر","explanation":"","isJoker":false}`,
    },
    analysis: {
      name: 'مقارنة وتحليل علمي',
      rule: '• analysis: سؤال مقارنة أو تحليل علمي، وchoices=[]، وanswer الإجابة المنظمة.',
      sample: `  {"type":"analysis","question":"قارن بين الموجات الكهرومغناطيسية والميكانيكية من حيث الانتشار في الفراغ؟","choices":[],"answer":"الكهرومغناطيسية تنتشر في الفراغ بينما الميكانيكية تحتاج لوسط مادي.","explanation":"","isJoker":false}`,
    },
    multi: {
      name: 'اختيار متعدد الإجابات (أكثر من إجابة صحيحة)',
      rule: '• multi: choices بها 4 خيارات متقاربة في الطول، وanswers مصفوفة بالخيارات الصحيحة، وanswer نصها.',
      sample: `  {"type":"multi","question":"أي مما يلي كمية متجهة؟ (اختر إجابتين):","choices":["الإزاحة","المسافة","العجلة","الكتلة"],"answers":["الإزاحة","العجلة"],"answer":"الإزاحة، العجلة","explanation":"","isJoker":true}`,
    },
    reorder: {
      name: 'رتّب الخطوات أو الأحداث',
      rule: '• reorder: ordered بها العناصر مرتبة منطقياً (3-4 عناصر)، وchoices=[].',
      sample: `  {"type":"reorder","question":"رتب خطوات تعيين كثافة سائل:","ordered":["كتلة المخبار فارغاً","وضع السائل وقراءة الحجم","كتلة المخبار والسائل","حساب الكثافة"],"choices":[],"answer":"كتلة المخبار فارغاً ← وضع السائل وقراءة الحجم ← كتلة المخبار والسائل ← حساب الكثافة","explanation":"","isJoker":false}`,
    },
    matching: {
      name: 'توصيل ومطابقة',
      rule: '• matching: pairs بها 3-4 أزواج [{"left":"...","right":"..."}]، وchoices=[].',
      sample: `  {"type":"matching","question":"صل الكمية الفيزيائية بوحدتها:","pairs":[{"left":"شدة التيار","right":"الأمبير"},{"left":"فرق الجهد","right":"الفولت"},{"left":"المقاومة","right":"الأوم"}],"choices":[],"answer":"شدة التيار: الأمبير | فرق الجهد: الفولت | المقاومة: الأوم","explanation":"","isJoker":false}`,
    },
    classify: {
      name: 'صنّف في مجموعات',
      rule: '• classify: pairs بها 3-4 أزواج [{"left":"العنصر","right":"الفئة"}]، وchoices=[].',
      sample: `  {"type":"classify","question":"صنف المواد حسب التوصيل الحراري:","pairs":[{"left":"النحاس","right":"موصل جيد"},{"left":"الخشب","right":"رديء التوصيل"}],"choices":[],"answer":"النحاس: موصل جيد | الخشب: رديء التوصيل","explanation":"","isJoker":false}`,
    },
    causeeffect: {
      name: 'السبب والنتيجة',
      rule: '• causeeffect: pairs بها 3-4 أزواج [{"left":"السبب","right":"النتيجة"}]، وchoices=[].',
      sample: `  {"type":"causeeffect","question":"اربط المؤثر بالنتيجة:","pairs":[{"left":"زيادة طول السلك","right":"زيادة المقاومة"},{"left":"زيادة مساحة المقطع","right":"نقص المقاومة"}],"choices":[],"answer":"زيادة طول السلك: زيادة المقاومة | زيادة مساحة المقطع: نقص المقاومة","explanation":"","isJoker":false}`,
    },
  };

  const found = QUESTION_TYPES.find(t => t.id === typeId);
  const typeName = found ? found.name : typeId;

  return map[typeId] || {
    name: typeName,
    rule: `• ${typeId}: التزم بنمط "${typeName}".`,
    sample: `  {"type":"${typeId}","question":"نص السؤال المستقل...","choices":[],"answer":"الإجابة النموذجية","explanation":"","isJoker":false}`,
  };
}

function buildPrompt({ count, difficulty = 'medium', typeIds = [], contentText, hasFiles }: any) {
  const diffName = diffTitle(difficulty);
  const diffRules = getDifficultyInstructions(difficulty);
  const activeTypeIds: string[] = Array.isArray(typeIds) && typeIds.length > 0
    ? typeIds
    : EGYPTIAN_CORE_7_TYPES;
  const isSingleType = activeTypeIds.length === 1;
  const singleTypeId = isSingleType ? activeTypeIds[0] : null;
  const singleConf = singleTypeId ? getSingleTypeConfig(singleTypeId) : null;

  const activeTypeRules = activeTypeIds
    .map(tid => getSingleTypeConfig(tid).rule)
    .join('\n');
  const activeTypeCodes = activeTypeIds.map(tid => `"${tid}"`).join(' أو ');

  return `أنت كبير موجهي وزارة التربية والتعليم المصرية ومؤلف كتاب الامتحان والأضواء والملخصات المصرية.
المطلوب: توليد بالضبط (${count}) سؤالاً منهجياً رصيناً ومختلفاً تماماً بمستوى [${diffName}] بدون تشكيل.
${diffRules}
قواعد صارمة:
1. منع التكرار نهائياً: ممنوع منعاً باتاً تكرار أي سؤال أو تكرار نفس الفكرة العلمية أو نفس الإجابة بصياغة أخرى داخل المصفوفة؛ يجب أن يقيس كل سؤال معلومة علمية مستقلة ومختلفة تماماً عن باقي الأسئلة.
2. أسئلة مستقلة بذاتها (Standalone): ممنوع الإشارة لأي صورة أو شكل أو صفحة أو مرفق؛ اذكر كافة المعطيات داخل نص السؤال.
3. الأمانة العلمية والسرعة: التزم بموضوع المحتوى المرفق، واجعل حقل explanation مختصراً جداً (سطر واحد للسبب أو القانون، أو فارغاً "" للأسئلة المباشرة).
${isSingleType && singleConf
  ? `4. التزم حصراً بنمط واحد فقط بنسبة 100% لجميع الأسئلة هو "${singleTypeId}" (${singleConf.name}):\n${singleConf.rule}\nأخرج فقط JSON Array من (${count}) عنصر:\n[\n${singleConf.sample}\n]`
  : `4. وزع الأسئلة بتوازن في العدد وبترتيب عشوائي متناسق بين الأنماط المصرية الـ 7 (${activeTypeCodes}):\n${activeTypeRules}\n5. اجعل 3 أسئلة منها على الأقل (خاصة المسائل والتعليلات والنتائج) موسومة بـ "isJoker": true.\nأخرج فقط JSON Array من (${count}) عنصر.`}
${contentText ? '\nالمحتوى العلمي:\n' + contentText : ''}${hasFiles ? '\nاستوعب جميع الصور والملفات المرفقة وغطِّ أجزاءها بالتساوي بأسئلة مستقلة وغير مكررة تماماً.' : ''}`;
}

/**
 * Smart 2D Anti-Clustering Randomizer:
 * Shuffles and schedules questions so that NEITHER the same question type NOR the same source page
 * appears consecutively whenever mathematically possible, while preventing dominant types/pages
 * from clumping at the end.
 */
export function interleaveQuestionTypes(questions: any[], opts?: { literalMode?: boolean }): any[] {
  if (!Array.isArray(questions) || questions.length <= 1) return questions || [];

  const deduped = opts?.literalMode ? deduplicateLiteralQuestions(questions) : deduplicateQuestions(questions);
  if (deduped.length <= 1) return deduped;

  // Determine if real multi-page metadata exists; otherwise assign soft sequential block buckets
  // so adjacent items from the same paragraph/block of a single sheet also spread out cleanly.
  const distinctRealPages = new Set(
    deduped
      .map(q => (typeof q.sourcePage === 'number' && q.sourcePage > 0 ? q.sourcePage : null))
      .filter((p): p is number => p !== null)
  );
  const useRealPages = distinctRealPages.size > 1;
  const virtualBucketSize = Math.max(2, Math.ceil(deduped.length / Math.min(6, Math.max(2, Math.ceil(deduped.length / 3)))));

  type TaggedItem = { item: any; typeKey: string; pageKey: string };
  const pool: TaggedItem[] = shuffleArray(
    deduped.map((item, idx) => ({
      item,
      typeKey: String(item.type || 'mcq'),
      pageKey: useRealPages
        ? `p_${item.sourcePage || 0}`
        : `b_${Math.floor(idx / virtualBucketSize) + 1}`,
    }))
  );

  const distinctPageKeys = new Set(pool.map(x => x.pageKey));
  const enforcePageSpread = distinctPageKeys.size > 1;

  const typeCounts: Record<string, number> = {};
  const pageCounts: Record<string, number> = {};
  for (const entry of pool) {
    typeCounts[entry.typeKey] = (typeCounts[entry.typeKey] || 0) + 1;
    pageCounts[entry.pageKey] = (pageCounts[entry.pageKey] || 0) + 1;
  }

  const remaining = [...pool];
  const result: any[] = [];
  let lastType = '';
  let lastPage = '';
  let prev2Page = '';

  while (remaining.length > 0) {
    let candidates = remaining.filter(
      e => e.typeKey !== lastType && (!enforcePageSpread || e.pageKey !== lastPage)
    );

    if (candidates.length === 0) {
      // Fallback 1: change question type at minimum
      candidates = remaining.filter(e => e.typeKey !== lastType);
    }
    if (candidates.length === 0 && enforcePageSpread) {
      // Fallback 2: change page/section at minimum
      candidates = remaining.filter(e => e.pageKey !== lastPage);
    }
    if (candidates.length === 0) {
      candidates = remaining;
    }

    // Pick candidate prioritizing larger remaining type/page buckets (prevents tail clustering)
    // with randomized jitter so every run yields a fresh unpredictable order.
    let bestEntry = candidates[0];
    let bestScore = -Infinity;
    for (const c of candidates) {
      const tCount = typeCounts[c.typeKey] || 0;
      const pCount = pageCounts[c.pageKey] || 0;
      const pageVarietyBonus = enforcePageSpread && c.pageKey !== prev2Page ? 0.65 : 0;
      const score = tCount * 2.0 + (enforcePageSpread ? pCount * 1.4 : 0) + pageVarietyBonus + Math.random() * 0.9;
      if (score > bestScore) {
        bestScore = score;
        bestEntry = c;
      }
    }

    const removeIdx = remaining.indexOf(bestEntry);
    if (removeIdx >= 0) remaining.splice(removeIdx, 1);

    typeCounts[bestEntry.typeKey] = Math.max(0, (typeCounts[bestEntry.typeKey] || 1) - 1);
    pageCounts[bestEntry.pageKey] = Math.max(0, (pageCounts[bestEntry.pageKey] || 1) - 1);

    result.push(bestEntry.item);
    prev2Page = lastPage;
    lastPage = bestEntry.pageKey;
    lastType = bestEntry.typeKey;
  }

  return result;
}

/**
 * Stratified random subset selector for partial literal extraction (when targetCount < total).
 * Guarantees fair representation across ALL pages/sections and ALL question types instead of
 * slicing only the first page(s), then applies 2D anti-clustering interleaving.
 */
export function selectBalancedSubset(questions: any[], targetCount?: number, opts?: { literalMode?: boolean }): any[] {
  const deduped = opts?.literalMode
    ? deduplicateLiteralQuestions(Array.isArray(questions) ? questions : [])
    : deduplicateQuestions(Array.isArray(questions) ? questions : []);
  if (!targetCount || targetCount <= 0 || deduped.length <= targetCount) {
    return interleaveQuestionTypes(deduped, opts);
  }

  const distinctRealPages = new Set(
    deduped
      .map(q => (typeof q.sourcePage === 'number' && q.sourcePage > 0 ? q.sourcePage : null))
      .filter((p): p is number => p !== null)
  );
  const useRealPages = distinctRealPages.size > 1;
  const virtualBucketSize = Math.max(2, Math.ceil(deduped.length / Math.min(6, Math.max(2, Math.ceil(deduped.length / 3)))));

  // Group by page (or virtual section) and internally interleave each page by type
  const pageBuckets: Record<string, any[]> = {};
  deduped.forEach((q, idx) => {
    const key = useRealPages
      ? `p_${q.sourcePage || 0}`
      : `b_${Math.floor(idx / virtualBucketSize) + 1}`;
    if (!pageBuckets[key]) pageBuckets[key] = [];
    pageBuckets[key].push(q);
  });

  const bucketKeys = shuffleArray(Object.keys(pageBuckets));
  for (const key of bucketKeys) {
    pageBuckets[key] = interleaveQuestionTypes(pageBuckets[key], opts);
  }

  // Round-robin pick 1 question per page bucket so every page contributes equally
  const selected: any[] = [];
  let cursor = 0;
  while (selected.length < targetCount) {
    const activeKeys = bucketKeys.filter(k => pageBuckets[k].length > 0);
    if (activeKeys.length === 0) break;
    const chosenKey = activeKeys[cursor % activeKeys.length];
    const nextItem = pageBuckets[chosenKey].shift();
    if (nextItem) selected.push(nextItem);
    cursor++;
  }

  return interleaveQuestionTypes(selected, opts);
}

async function runJsonMeta(
  prompt: string,
  { pdfUrls = [], imageUrls = [], temperature, thinkingLevel = 'MINIMAL', schemaType = 'questions', literalMode = false, maxAttempts }: any = {}
): Promise<{ items: any[]; truncated: boolean }> {
  try {
    const res = await ai.run(prompt, {
      json: true,
      pdfs: pdfUrls,
      images: imageUrls,
      temperature,
      thinkingLevel,
      schemaType,
      maxAttempts,
    });
    const normalized = normalize(res.json || res.text, { literalMode });
    if (!normalized.length && res.text) {
      const fallbackExtracted = normalize(res.text, { literalMode });
      if (fallbackExtracted.length) {
        return { items: fallbackExtracted, truncated: Boolean(res.truncated) };
      }
    }
    return { items: normalized, truncated: Boolean(res.truncated) };
  } catch (e: any) {
    console.warn('AI query status notice:', e?.message || 'transient issue');
    throw e;
  }
}

async function runJson(
  prompt: string,
  opts: any = {}
) {
  const { items } = await runJsonMeta(prompt, opts);
  return items;
}

function acceptOrCoerceQuestion(q: any, typeIds: string[], isSingleType: boolean, singleTypeId: string | null): any | null {
  if (!q || !q.question) return null;
  if (isSingleType && singleTypeId) {
    if (q.type !== singleTypeId) {
      q = coerceToType(q, singleTypeId);
    }
    return q && q.type === singleTypeId ? q : null;
  }
  if (!Array.isArray(typeIds) || typeIds.length === 0) {
    return q;
  }
  if (typeIds.includes(q.type)) {
    return q;
  }
  if (
    typeIds.includes('analysis') &&
    ['reason', 'results', 'concept', 'define', 'calc', 'analysis'].includes(q.type)
  ) {
    return q;
  }
  for (const tid of typeIds) {
    const coerced = coerceToType(q, tid);
    if (coerced) return coerced;
  }
  return q;
}

export async function generateQuestions({
  count = 10,
  difficulty = 'medium',
  typeIds = [],
  contentText = '',
  pdfUrls = [],
  imageUrls = [],
}: any) {
  const targetCount = Math.max(1, Math.min(Number(count) || 10, 100));
  const isSingleType = Array.isArray(typeIds) && typeIds.length === 1;
  const singleTypeId = isSingleType ? typeIds[0] : null;
  const singleConf = singleTypeId ? getSingleTypeConfig(singleTypeId) : null;
  const types = QUESTION_TYPES.filter(t => (Array.isArray(typeIds) && typeIds.length ? typeIds.includes(t.id) : true)).map(t => t.name);
  const typesStr = types.length
    ? types.join('، ')
    : 'اختيار من متعدد، صح/خطأ، أكمل الفراغ، مصطلح علمي، علل، استخرج الكلمة غير المناسبة';
  const diffName = diffTitle(difficulty);
  const temp = difficulty === 'hots' ? 0.35 : difficulty === 'veryhard' ? 0.3 : difficulty === 'hard' ? 0.25 : 0.2;
  const thinkingLevel: 'MINIMAL' | 'LOW' = 'MINIMAL';

  let collectedQuestions: any[] = [];
  let lastGenerationError: any = null;

  // Split multi-page PDFs into smaller page chunks so we never send redundant full-PDF payloads in parallel workers
  let pdfWorkerChunks: string[] = pdfUrls;
  if (pdfUrls.length > 0 && imageUrls.length === 0) {
    try {
      const splitChunks = await splitPdfsOnServer(pdfUrls, 3);
      if (splitChunks.length > 1) {
        // Sample evenly up to 3 chunks so generation covers the whole PDF quickly without bursting 429/503
        const maxChunks = targetCount >= 25 ? 3 : 2;
        if (splitChunks.length <= maxChunks) {
          pdfWorkerChunks = splitChunks.map(c => c.url);
        } else {
          const picked: string[] = [];
          for (let i = 0; i < maxChunks; i++) {
            const idx = Math.floor((i * (splitChunks.length - 1)) / Math.max(1, maxChunks - 1));
            picked.push(splitChunks[idx].url);
          }
          pdfWorkerChunks = picked;
        }
      }
    } catch {
      pdfWorkerChunks = pdfUrls;
    }
  }

  // Prevent duplicate questions caused by blind parallel workers running on the exact same text:
  if (imageUrls.length > 1) {
    const numImgWorkers = Math.min(imageUrls.length, 4);
    const basePerWorker = Math.floor(targetCount / numImgWorkers);
    const rem = targetCount % numImgWorkers;

    const imgPromises = Array.from({ length: numImgWorkers }, async (_, wIdx) => {
      const workerImages = imageUrls.filter((_: string, i: number) => i % numImgWorkers === wIdx);
      const workerTarget = Math.max(2, basePerWorker + (wIdx < rem ? 1 : 0));
      const requestCount = Math.min(workerTarget + 2, 24);
      const prompt = buildPrompt({
        count: requestCount,
        difficulty,
        typeIds,
        typesStr,
        contentText: wIdx === 0 ? contentText : '',
        hasFiles: true,
      });
      try {
        return await runJson(prompt, {
          pdfUrls: wIdx === 0 ? pdfUrls : [],
          imageUrls: workerImages,
          temperature: temp,
          thinkingLevel,
        });
      } catch (err) {
        lastGenerationError = lastGenerationError || err;
        console.warn(`Error generating from image worker ${wIdx + 1}:`, err);
        return [];
      }
    });

    const imgResults = await Promise.all(imgPromises);
    for (const batchResult of imgResults) {
      if (Array.isArray(batchResult)) {
        for (const rawQ of batchResult) {
          const q = acceptOrCoerceQuestion(rawQ, typeIds, isSingleType, singleTypeId);
          if (q && !collectedQuestions.some(existing => isSameQuestion(existing, q))) {
            collectedQuestions.push(q);
          }
        }
      }
    }
  } else if (pdfWorkerChunks.length > 1 && targetCount >= 10) {
    const numPdfWorkers = pdfWorkerChunks.length;
    const basePerWorker = Math.floor(targetCount / numPdfWorkers);
    const rem = targetCount % numPdfWorkers;

    const pdfPromises = pdfWorkerChunks.map(async (chunkUrl, pIdx) => {
      const chunkTarget = basePerWorker + (pIdx < rem ? 1 : 0);
      const requestChunkCount = Math.min(chunkTarget + 2, 25);
      const prompt = buildPrompt({
        count: requestChunkCount,
        difficulty,
        typeIds,
        typesStr,
        contentText: pIdx === 0 ? contentText : '',
        hasFiles: true,
      });
      try {
        return await runJson(prompt, {
          pdfUrls: [chunkUrl],
          imageUrls: pIdx === 0 ? imageUrls : [],
          temperature: temp + pIdx * 0.02,
          thinkingLevel,
        });
      } catch (err) {
        lastGenerationError = lastGenerationError || err;
        console.warn(`Error generating from PDF chunk ${pIdx + 1}:`, err);
        return [];
      }
    });

    const pdfResults = await Promise.all(pdfPromises);
    for (const batchResult of pdfResults) {
      if (Array.isArray(batchResult)) {
        for (const rawQ of batchResult) {
          const q = acceptOrCoerceQuestion(rawQ, typeIds, isSingleType, singleTypeId);
          if (q && !collectedQuestions.some(existing => isSameQuestion(existing, q))) {
            collectedQuestions.push(q);
          }
        }
      }
    }
  } else if (targetCount < 20 || (targetCount <= 35 && pdfUrls.length === 0 && (contentText || '').trim().length < 1500)) {
    const requestCount = Math.min(targetCount + 2, 36);
    const prompt = buildPrompt({
      count: requestCount,
      difficulty,
      typeIds,
      typesStr,
      contentText,
      hasFiles: !!(pdfUrls.length || imageUrls.length),
    });
    try {
      const batchResult = await runJson(prompt, {
        pdfUrls: pdfWorkerChunks.slice(0, 1),
        imageUrls,
        temperature: temp,
        thinkingLevel,
      });
      if (Array.isArray(batchResult)) {
        for (const rawQ of batchResult) {
          const q = acceptOrCoerceQuestion(rawQ, typeIds, isSingleType, singleTypeId);
          if (q && !collectedQuestions.some(existing => isSameQuestion(existing, q))) {
            collectedQuestions.push(q);
          }
        }
      }
    } catch (err) {
      lastGenerationError = err;
      console.warn('Error in unified question generation:', err);
    }
  } else {
    // targetCount >= 20 with rich text or > 35: partition into 2-3 parallel workers with disjoint focus & slices
    const numChunks = targetCount <= 35 ? 2 : Math.min(Math.ceil(targetCount / 28), 3);
    const basePerChunk = Math.floor(targetCount / numChunks);
    const remainder = targetCount % numChunks;
    const cleanText = (contentText || '').trim();
    const segmentLen = cleanText.length > 600 ? Math.ceil(cleanText.length / numChunks) : 0;

    const focusAngles = [
      'ركز حصرياً على المفاهيم الأساسية والتعريفات والمصطلحات في هذا الجزء دون تكرار',
      'ركز حصرياً على القوانين والعلاقات الرياضية والتعليلات والنتائج في هذا الجزء دون تكرار',
      'ركز حصرياً على المقارنات والحالات الخاصة والتمييز بين المفاهيم في هذا الجزء دون تكرار',
      'ركز حصرياً على التجارب العملية ووحدات القياس والاستنتاجات في هذا الجزء دون تكرار',
    ];

    const chunkPromises = Array.from({ length: numChunks }, async (_, cIdx) => {
      const chunkTarget = basePerChunk + (cIdx < remainder ? 1 : 0);
      const requestChunkCount = Math.min(chunkTarget + 2, 30);
      const textSlice =
        segmentLen > 0
          ? cleanText.slice(cIdx * segmentLen, (cIdx + 1) * segmentLen)
          : cleanText;
      const chunkHint = `\n[القسم ${cIdx + 1} من ${numChunks}: ${focusAngles[cIdx % focusAngles.length]}]`;
      const prompt = buildPrompt({
        count: requestChunkCount,
        difficulty,
        typeIds,
        typesStr,
        contentText: textSlice + chunkHint,
        hasFiles: !!(pdfUrls.length || imageUrls.length),
      });
      try {
        return await runJson(prompt, {
          pdfUrls: cIdx === 0 ? pdfWorkerChunks.slice(0, 1) : [],
          imageUrls: cIdx === 0 ? imageUrls : [],
          temperature: temp + cIdx * 0.03,
          thinkingLevel,
        });
      } catch (err) {
        lastGenerationError = lastGenerationError || err;
        console.warn(`Error generating question chunk ${cIdx + 1}:`, err);
        return [];
      }
    });

    const chunkResults = await Promise.all(chunkPromises);
    for (const batchResult of chunkResults) {
      if (Array.isArray(batchResult)) {
        for (const rawQ of batchResult) {
          const q = acceptOrCoerceQuestion(rawQ, typeIds, isSingleType, singleTypeId);
          if (q && !collectedQuestions.some(existing => isSameQuestion(existing, q))) {
            collectedQuestions.push(q);
          }
        }
      }
    }
  }

  collectedQuestions = deduplicateQuestions(collectedQuestions);

  // If the entire generation failed with zero questions, propagate the real error immediately instead of firing a duplicate doomed request
  if (collectedQuestions.length === 0 && lastGenerationError) {
    throw lastGenerationError;
  }

  // Replenishment pass: ONLY when main generation succeeded partially and needs a few more questions
  if (collectedQuestions.length > 0 && collectedQuestions.length < targetCount) {
    const needed = targetCount - collectedQuestions.length;
    const askCount = Math.min(needed + 2, 20);

    const alreadySummary = collectedQuestions
      .map((q, i) => `${i + 1}. ${q.question} [الإجابة: ${q.answer || ''}]`)
      .join('\n');

    const replenishPrompt = isSingleType && singleConf
      ? `صغ بالضبط (${askCount}) أسئلة جديدة تماماً بمستوى [${diffName}] وبنمط واحد حصراً هو "${singleTypeId}" (${singleConf.name}).\n${singleConf.rule}\nممنوع منعاً باتاً تكرار أي سؤال أو فكرة أو إجابة مما يلي:\n${alreadySummary}\n${contentText ? `المحتوى:\n${contentText.slice(0, 6000)}\n` : ''}أخرج فقط JSON Array.`
      : `صغ بالضبط (${askCount}) أسئلة جديدة تماماً بمستوى [${diffName}] بالأنماط (${typesStr}).\nممنوع منعاً باتاً تكرار أي سؤال أو فكرة أو إجابة مما يلي:\n${alreadySummary}\n${contentText ? `المحتوى:\n${contentText.slice(0, 6000)}\n` : ''}أخرج فقط JSON Array.`;

    try {
      const extraBatch = await runJson(replenishPrompt, {
        pdfUrls: pdfWorkerChunks.slice(0, 1),
        imageUrls,
        temperature: temp + 0.05,
        thinkingLevel: 'MINIMAL',
      });
      if (Array.isArray(extraBatch) && extraBatch.length > 0) {
        for (const rawQ of extraBatch) {
          const q = acceptOrCoerceQuestion(rawQ, typeIds, isSingleType, singleTypeId);
          if (!q) continue;
          if (!collectedQuestions.some(existing => isSameQuestion(existing, q))) {
            collectedQuestions.push(q);
          }
        }
      }
    } catch (repErr) {
      console.warn('Replenishment notice:', repErr);
    }
  }

  collectedQuestions = deduplicateQuestions(collectedQuestions);
  let finalQuestions = collectedQuestions.slice(0, targetCount);
  if (isSingleType && singleTypeId) {
    finalQuestions = finalQuestions.map(q => ({
      ...q,
      type: singleTypeId,
    }));
  }
  return interleaveQuestionTypes(finalQuestions);
}

export async function generateMonthlyExam({
  contentText = '',
  pdfUrls = [],
  imageUrls = [],
  rawPastedQuestions = '',
}: {
  name?: string;
  contentText?: string;
  pdfUrls?: string[];
  imageUrls?: string[];
  rawPastedQuestions?: string;
}) {
  // If multiple images are provided, process all images in parallel (1 distinct image per worker)
  if (imageUrls.length > 1) {
    const numImages = imageUrls.length;
    const basePerImage = Math.floor(16 / numImages);
    const extra = 16 % numImages;
    const candidateTypes = ['mcq', 'fillblank', 'truefalse', 'concept', 'oddoneout'];

    const perImagePromises = imageUrls.map(async (imgUrl: string, idx: number) => {
      const targetCount = Math.max(2, idx < extra ? basePerImage + 1 : basePerImage);
      const prompt = `أنت موجه أول بوزارة التربية والتعليم المصرية. صغ بالضبط (${targetCount}) أسئلة امتحانية مستقلة ورصينة وغير مكررة من هذه الصورة المرفقة، موزعة بين الأنماط: (${candidateTypes.join('، ')}).
- ممنوع الإشارة للصورة أو الشكل في نص السؤال (Standalone).
- أخرج فقط JSON Array: [{"type":"mcq|fillblank|truefalse|concept|oddoneout","question":"...","choices":["..."],"answer":"..."}]`;

      try {
        return await runJson(prompt, { imageUrls: [imgUrl], thinkingLevel: 'MINIMAL' });
      } catch (err) {
        console.warn(`Failed extracting from image ${idx + 1}:`, err);
        return [];
      }
    });

    try {
      const allBatches = await Promise.all(perImagePromises);
      const combined = deduplicateQuestions(allBatches.flat());
      if (combined.length >= 12) {
        return interleaveQuestionTypes(combined.slice(0, 16));
      }
    } catch (multiErr) {
      console.warn('Multi-image parallel monthly generation fell back to unified prompt:', multiErr);
    }
  }

  const prompt = `أنت كبير موجهي وزارة التربية والتعليم المصرية. صغ ورقة اختبار شهري من (18) سؤالاً منهجياً مستقلاً (Standalone) بدون تشكيل وبلا أي تكرار في الأفكار أو الأسئلة:
(4 اختيار من متعدد mcq، 4 أكمل fillblank، 4 صح وخطأ truefalse، 3 مصطلح علمي concept، 3 استخرج الكلمة غير المناسبة oddoneout).
- ممنوع منعاً باتاً تكرار أي سؤال أو فكرة علمية أو إجابة داخل الاختبار.
- ممنوع الإشارة لأي صور أو مرفقات.
- أخرج فقط JSON Array: [{"type":"mcq|fillblank|truefalse|concept|oddoneout","question":"...","choices":[],"answer":"...","explanation":""}]
${rawPastedQuestions ? '\nالنص:\n' + rawPastedQuestions : ''}
${contentText ? '\nالمحتوى:\n' + contentText : ''}`;

  const questions = await runJson(prompt, { pdfUrls, imageUrls, thinkingLevel: 'MINIMAL' });
  const deduped = deduplicateQuestions(questions);
  return interleaveQuestionTypes(deduped.slice(0, 16));
}


function splitTextForLiteralExtraction(rawText: string, maxChunkChars = 2200): string[] {
  const text = (rawText || '').trim();
  if (!text) return [];
  if (text.length <= maxChunkChars) return [text];

  const blocks = text.split(/\n{2,}|\r\n\r\n/);
  const units: string[] = [];
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    if (trimmed.length <= maxChunkChars) {
      units.push(trimmed);
    } else {
      // Split large single-newline blocks cleanly by lines so nothing is ever skipped or oversized
      const lines = trimmed.split(/\r?\n/);
      let buf = '';
      for (const line of lines) {
        if ((buf.length + line.length + 1) > maxChunkChars && buf.trim()) {
          units.push(buf.trim());
          buf = line;
        } else {
          buf = buf ? `${buf}\n${line}` : line;
        }
      }
      if (buf.trim()) units.push(buf.trim());
    }
  }

  const chunks: string[] = [];
  let current = '';
  for (const unit of units) {
    if (current && (current.length + unit.length + 2) > maxChunkChars) {
      chunks.push(current.trim());
      current = unit;
    } else {
      current = current ? `${current}\n\n${unit}` : unit;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

async function splitPdfsOnServer(
  pdfUrls: string[],
  pagesPerChunk = 2
): Promise<Array<{ url: string; startPage: number; endPage: number; totalPages: number; pdfIndex: number }>> {
  if (!Array.isArray(pdfUrls) || pdfUrls.length === 0) return [];
  try {
    const res = await fetch('/api/pdf/split', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ pdfs: pdfUrls, pagesPerChunk }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.chunks) && data.chunks.length > 0) {
        return data.chunks;
      }
    }
  } catch (err) {
    console.warn('PDF split notice, proceeding with original PDFs:', err);
  }
  return pdfUrls.map((url, idx) => ({
    url,
    startPage: 1,
    endPage: 1,
    totalPages: 1,
    pdfIndex: idx,
  }));
}

/**
 * Faithfully extracts ALL questions from text, PDFs, or images WITHOUT any maximum question cap
 * and WITHOUT generating or inventing new questions.
 * Preserves the exact questions, choices, answers, and structures present in the source verbatim (طبق الأصل حرفياً).
 */
export async function extractFaithfulQuestions({
  contentText = '',
  pdfUrls = [],
  imageUrls = [],
  targetCount,
  extractAll = true,
  onProgress,
}: {
  contentText?: string;
  pdfUrls?: string[];
  imageUrls?: string[];
  targetCount?: number;
  extractAll?: boolean;
  onProgress?: (info: { done: number; total: number; extractedCount: number }) => void;
}): Promise<any[]> {
  const text = (contentText || '').trim();

  // 1. Instant local path: check if contentText is already valid JSON and no files are attached
  if (
    text &&
    imageUrls.length === 0 &&
    pdfUrls.length === 0 &&
    (text.startsWith('[') || text.startsWith('{') || text.includes('```json') || text.includes('```'))
  ) {
    try {
      let cleaned = text;
      if (cleaned.startsWith('```')) {
        cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      }
      const firstB = cleaned.search(/[{\[]/);
      const lastB = Math.max(cleaned.lastIndexOf(']'), cleaned.lastIndexOf('}'));
      if (firstB >= 0 && lastB > firstB) {
        cleaned = cleaned.slice(firstB, lastB + 1);
      }
      const sanitized = cleaned.replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/gs, match => match.replace(/\r?\n/g, ' '));
      const parsed = JSON.parse(sanitized);
      const normalized = normalize(parsed, { literalMode: true });
      if (normalized.length > 0) {
        return !extractAll && targetCount && targetCount > 0
          ? selectBalancedSubset(normalized, targetCount, { literalMode: true })
          : interleaveQuestionTypes(normalized, { literalMode: true });
      }
    } catch (_) {
      // Not JSON or parse failed, proceed to AI extraction
    }
  }

  const buildLiteralPrompt = (
    pageHint = '',
    customText = '',
    fixedPageNum?: number,
    continuationAlreadyExtracted?: string[]
  ) => `أنت محرك استخراج ضوئي ونصي فائق السرعة والدقة (Verbatim Educational OCR).
مهمتك: استخراج **كافة** الأسئلة الموجودة في المرفق أو النص حرفياً طبق الأصل 100% **دون أي حد أقصى للعدد** ودون تأليف أو اختصار أو حذف أي سؤال أو فرع، مع حل الأسئلة غير المجابة بدقة علمية.${pageHint}
قواعد صارمة للاستخراج الحرفي الشامل:
1. منع التأليف نهائياً: استخرج الأسئلة المكتوبة صراحةً في المرفق فقط. إذا كانت الصفحة أو الجزء يحتوي على شرح أو ملخص أو عناوين أو فهرس فقط بدون أسئلة مكتوبة، أخرج مصفوفة فارغة [] فوراً ولا تؤلف أسئلة من الشرح!
2. الاستخراج الكامل بلا حد أقصى: استخرج كل سؤال وكل نقطة فرعية (أ، ب، ج، 1، 2، 3...) كعنصر مستقل في المصفوفة حتى آخر سطر في الصفحة/الجزء.
3. الأمانة الحرفية الكاملة: انقل النص العلمي لكل سؤال وقيمه وأرقامه العلمية واختياراته حرفياً دون تغيير. استبعد فقط الأسئلة التي تعتمد كلياً على رؤية صورة أو رسم توضيحي يتعذر صياغته كنص مستقل دون الصورة، وتجاوزها واستمر في استخراج باقي الأسئلة بلا توقف.
4. ممنوع ذكر رقم السؤال: لا تكتب ترقيم السؤال من الورقة في حقل question (لا تكتب 1- أو (2) أو س3: أو أولاً: أو أ- في بداية السؤال؛ مع الحفاظ الكامل على الأرقام العلمية داخل المسألة).
5. دمج رأس السؤال في بداية كل فرع حرفياً: إذا اندرجت عدة فروع تحت رأس سؤال عام (مثل: "علل لما يأتي:"، "اكتب المصطلح العلمي:"، "ماذا يحدث عند:"، "أكمل:"، "صوب ما تحته خط:"، "اختر:"، "ضع علامة صح أو خطأ:")، اكتب رأس السؤال حرفياً في بداية كل فرع متبوعاً بنقطتين ثم نص الفرع (مثال: "علل لما يأتي: يطفو الثلج فوق سطح الماء؟").
6. وسم الصفحة: ضع في sourcePage رقم الصفحة (${fixedPageNum || 1}) كبيان داخلي فقط ولا تذكره في نص السؤال.
7. صنف كل سؤال بدقة:
   - "mcq": انقل الاختيارات الموجودة في المصدر حرفياً في choices، وanswer يطابق الخيار الصحيح حرفياً.
   - "truefalse": choices=["صواب","خطأ"] وanswer كلمة واحدة ("صواب" أو "خطأ") والتصويب المختصر في explanation.
   - "fillblank": فراغ ( ........ ) وanswer الكلمة الناقصة.
   - "replace_bracket": لأسئلة التصويب — ضع الكلمة الخطأ بين قوسين (الكلمة) واجعل answer هو التصويب الصحيح فقط، وإذا وُجدت بدائل في المصدر انقلها في choices وإلا اترك choices فارغة.
   - "concept" | "define" | "reason" | "results" | "calc" | "oddoneout" | "matching" | "reorder" | "multi".
8. للسرعة القصوى: اجعل explanation فارغاً "" (إلا عند التصويب أو رابط الشاذة)، ولا تكرر حقولاً غير مستخدمة.
${
  continuationAlreadyExtracted && continuationAlreadyExtracted.length > 0
    ? `\nاستكمال الاستخراج: تم استخراج الأسئلة التالية بالفعل، تجاوزها تماماً واستخرج فقط بقية الأسئلة المتبقية حتى آخر سؤال (أو أخرج [] إذا انتهت):\n${continuationAlreadyExtracted
        .slice(-25)
        .map((qText, i) => `- (${i + 1}) ${qText.slice(0, 120)}`)
        .join('\n')}\n`
    : ''
}أخرج فقط JSON Array: [{"type":"mcq","question":"...","choices":["..."],"answer":"...","sourcePage":${fixedPageNum || 1}}]
${customText ? `\nالنص المراد استخراج كافة أسئلته حرفياً:\n${customText}` : ''}`;

  type ExtractionTask = {
    hint: string;
    customText: string;
    pageNum: number;
    pdfUrls: string[];
    imageUrls: string[];
  };

  const tasks: ExtractionTask[] = [];

  // A. Split ALL attached PDFs into 2-page chunks (NO page or question cap!)
  if (pdfUrls.length > 0) {
    const pdfChunks = await splitPdfsOnServer(pdfUrls, 2);
    for (const chunk of pdfChunks) {
      const pageLabel =
        chunk.startPage === chunk.endPage
          ? `صفحة ${chunk.startPage} من ${chunk.totalPages}`
          : `صفحات ${chunk.startPage}-${chunk.endPage} من ${chunk.totalPages}`;
      tasks.push({
        hint: ` [ملف PDF · ${pageLabel}]`,
        customText: '',
        pageNum: chunk.startPage,
        pdfUrls: [chunk.url],
        imageUrls: [],
      });
    }
  }

  // B. Queue EVERY uploaded image individually with its deterministic page number
  if (imageUrls.length > 0) {
    const basePageOffset = tasks.length;
    imageUrls.forEach((imgUrl, idx) => {
      const pageNum = basePageOffset + idx + 1;
      tasks.push({
        hint: ` [صورة رقم ${idx + 1} من ${imageUrls.length}]`,
        customText: '',
        pageNum,
        pdfUrls: [],
        imageUrls: [imgUrl],
      });
    });
  }

  // C. Split ANY attached/pasted text into optimal chunks (3200 chars cuts sequential waves ~35% while staying well below token caps)
  if (text) {
    const textChunks = splitTextForLiteralExtraction(text, 3200);
    const baseSectionOffset = tasks.length;
    textChunks.forEach((chunkText, idx) => {
      const sectionNum = baseSectionOffset + idx + 1;
      tasks.push({
        hint: textChunks.length > 1 ? ` [الجزء النصي ${idx + 1} من ${textChunks.length}]` : '',
        customText: chunkText,
        pageNum: sectionNum,
        pdfUrls: [],
        imageUrls: [],
      });
    });
  }

  if (tasks.length === 0) return [];

  const buildCompositeLiteralKey = (item: any) => {
    const normQ = normalizeArabicComparisonText(String(item.question || '')).replace(/\s+/g, ' ').trim();
    const normChoices = Array.isArray(item.choices)
      ? item.choices.map((c: any) => normalizeArabicComparisonText(String(c || ''))).sort().join('|')
      : '';
    const normPairs = Array.isArray(item.pairs)
      ? item.pairs.map((p: any) => `${normalizeArabicComparisonText(String(p?.left || ''))}=${normalizeArabicComparisonText(String(p?.right || ''))}`).sort().join('|')
      : '';
    const normOrdered = Array.isArray(item.ordered)
      ? item.ordered.map((o: any) => normalizeArabicComparisonText(String(o || ''))).join('>')
      : '';
    const normAns = normalizeArabicComparisonText(String(item.answer || '')).trim();
    return `${normQ}::${normChoices || normPairs || normOrdered || normAns}`;
  };

  const runTaskWithContinuation = async (task: ExtractionTask): Promise<any[]> => {
    const collected: any[] = [];
    const seenLocal = new Set<string>();

    const appendUnique = (items: any[]): number => {
      let added = 0;
      for (const item of items) {
        if (!item || !String(item.question || '').trim()) continue;
        const tagged = { ...item, sourcePage: item.sourcePage || task.pageNum };
        const key = buildCompositeLiteralKey(tagged);
        if (seenLocal.has(key)) continue;
        seenLocal.add(key);
        collected.push(tagged);
        added++;
      }
      return added;
    };

    const callOnce = async (continuationList?: string[]) => {
      const prompt = buildLiteralPrompt(task.hint, task.customText, task.pageNum, continuationList);
      return runJsonMeta(prompt, {
        pdfUrls: task.pdfUrls,
        imageUrls: task.imageUrls,
        temperature: 0.1,
        thinkingLevel: 'MINIMAL',
        schemaType: 'literal_questions',
        literalMode: true,
      });
    };

    // Server already handles smart retries and failover; avoid duplicating full waits on fatal errors
    const firstRes: { items: any[]; truncated: boolean } = await callOnce();

    appendUnique(firstRes.items);

    // If output hit MAX_TOKENS on a very dense page/chunk, automatically continue extracting remaining questions
    let truncated = firstRes.truncated;
    for (let pass = 0; pass < 3 && truncated && collected.length > 0; pass++) {
      try {
        const contRes = await callOnce(collected.map(q => String(q.question || '')));
        const added = appendUnique(contRes.items);
        if (added === 0) break;
        truncated = contRes.truncated;
      } catch {
        break;
      }
    }

    return collected;
  };

  // Process ALL tasks in controlled concurrent waves of 3 (fast, reliable, avoids 429/503 burst drops)
  const allExtracted: any[] = [];
  const totalTasks = tasks.length;
  let completedTasks = 0;
  let firstFatalError: any = null;
  onProgress?.({ done: 0, total: totalTasks, extractedCount: 0 });

  const CONCURRENCY = 3;
  for (let i = 0; i < tasks.length; i += CONCURRENCY) {
    const wave = tasks.slice(i, i + CONCURRENCY);
    let waveFatalError: any = null;

    const waveResults = await Promise.all(
      wave.map(async task => {
        try {
          return await runTaskWithContinuation(task);
        } catch (err: any) {
          if (!firstFatalError) firstFatalError = err;
          if (
            err?.isFatalSystemic ||
            /صفحة ويب|مفتاح خدمة الذكاء|غير صالحة من خادم الذكاء/i.test(String(err?.message || ''))
          ) {
            waveFatalError = waveFatalError || err;
          }
          return [];
        }
      })
    );

    for (const chunkQs of waveResults) {
      allExtracted.push(...chunkQs);
      completedTasks++;
    }
    onProgress?.({
      done: completedTasks,
      total: totalTasks,
      extractedCount: deduplicateLiteralQuestions(allExtracted).length,
    });

    if (waveFatalError) {
      firstFatalError = waveFatalError;
      break;
    }
  }

  const deduped = deduplicateLiteralQuestions(allExtracted);
  if (deduped.length === 0 && firstFatalError) {
    throw firstFatalError;
  }

  return !extractAll && targetCount && targetCount > 0
    ? selectBalancedSubset(deduped, targetCount, { literalMode: true })
    : interleaveQuestionTypes(deduped, { literalMode: true });
}

export async function generateQuestionImage(q: any) {
  try {
    const prompt = `Educational simple black line scientific diagram or sketch explaining: ${q.question || ''}. Clean white background, no text, accurate science.`;
    const res = await ai.run(prompt, { image: true });
    return res.images?.[0] || null;
  } catch (_) {
    return null;
  }
}



/**
 * التدقيق والتحسين الأكاديمي للسؤال بالذكاء الاصطناعي
 */
export async function auditAndEnhanceQuestionWithAI(q: any): Promise<any> {
  if (!q || !q.question) return q;
  const prompt = `أنت كبير موجهي وزارة التربية والتعليم المصرية. دقق وحسن هذا السؤال علمياً ولغوياً مع الحفاظ على فكرته ونمطه (${q.type})، وأضف تفسيراً موجزاً في explanation:
${JSON.stringify({
  type: q.type,
  question: q.question,
  choices: q.choices || [],
  ordered: q.ordered || [],
  pairs: q.pairs || [],
  answer: q.answer || '',
  explanation: q.explanation || '',
  isJoker: Boolean(q.isJoker),
})}
أخرج فقط JSON Array بعنصر واحد.`;

  const list = await runJson(prompt, { temperature: 0.2, thinkingLevel: 'MINIMAL', schemaType: 'questions' });
  if (Array.isArray(list) && list.length > 0) {
    const enhanced = list[0];
    return {
      ...q,
      question: enhanced.question || q.question,
      choices: Array.isArray(enhanced.choices) && enhanced.choices.length > 0 ? enhanced.choices : q.choices,
      answer: enhanced.answer || q.answer,
      explanation: enhanced.explanation || q.explanation,
    };
  }
  return q;
}

export async function saveQuiz({ name, questions, meta = {}, category = 'generated', source = null }: any) {
  let cleanSource = null;
  if (source) {
    cleanSource = {
      contentText: typeof source.contentText === 'string' ? source.contentText.slice(0, 500) : undefined,
      hasPdf: Boolean(source.pdfUrls?.length),
      imageCount: Array.isArray(source.imageUrls) ? source.imageUrls.length : 0,
    };
  }

  const isLiteralQuiz = category === 'imported' || meta?.processMode === 'literal';
  const uniqueQuestions = isLiteralQuiz
    ? deduplicateLiteralQuestions(Array.isArray(questions) ? questions : [])
    : deduplicateQuestions(Array.isArray(questions) ? questions : []);
  const row: any = { name: name || 'اختبار', questions: uniqueQuestions, meta, category, createdAt: new Date().toISOString() };
  if (cleanSource) row.source = cleanSource;
  return db.insert('quizzes', row);
}
export async function updateQuiz(id: string, patch: any) { return db.update('quizzes', id, patch); }
export async function deleteQuiz(id: string) { return db.delete('quizzes', id); }
export async function deleteQuizzesBatch(ids: string[]) {
  if (typeof (db as any).deleteMany === 'function') {
    return (db as any).deleteMany('quizzes', ids);
  }
  return Promise.all(ids.map(id => db.delete('quizzes', id)));
}

export async function saveSession({ quizName, mode, players = [] }: any) {
  const clean = players
    .filter((p: any) => p && p.name)
    .map((p: any) => ({ name: String(p.name), score: Number(p.score) || 0, color: p.color || null }))
    .sort((a: any, b: any) => b.score - a.score);
  if (!clean.length) return null;
  return db.insert('sessions', {
    quizName: quizName || 'اختبار',
    mode: mode || 'game',
    players: clean,
    top: clean[0]?.name || '',
    createdAt: new Date().toISOString(),
  });
}

/**
 * Checks whether a question is strictly one of the 4 self-gradable interactive types
 * for split-screen independent play in Champions Arena (الكونتيسا تسنيم):
 * 1) truefalse (صواب وخطأ)
 * 2) mcq / oddoneout / replace_bracket with valid choices & resolvable correct index (اختر الإجابة الصحيحة)
 * 3) multi (اختر أكثر من إجابة صحيحة)
 * 4) matching (وصّل)
 */
export function isArenaSelfGradable(q: any): boolean {
  if (!q || !String(q.question || '').trim()) return false;
  const t = String(q.type || detectQuestionType(q) || '').toLowerCase();

  if (t === 'matching' || t === 'classify' || t === 'causeeffect') {
    return Array.isArray(q.pairs) && q.pairs.filter((p: any) => p && p.left && p.right).length >= 2;
  }

  if (t === 'multi') {
    return Array.isArray(q.choices) && q.choices.length >= 2 && resolveCorrectSet(q).length >= 1;
  }

  if (t === 'truefalse') {
    const hasChoices = Array.isArray(q.choices) && q.choices.length === 2;
    const hasAnswer = String(q.answer || '').trim().length > 0;
    return hasChoices || hasAnswer;
  }

  if (t === 'mcq' || t === 'oddoneout' || t === 'replace_bracket') {
    return Array.isArray(q.choices) && q.choices.length >= 2 && resolveCorrectIndex(q) >= 0;
  }

  return false;
}

function countArenaWords(s: string): number {
  return String(s || '').trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Detects MCQ-like questions where the correct option is noticeably longer or more detailed
 * than all distractors (the classic "longest option is always right" giveaway).
 */
export function hasChoiceLengthBias(q: any): boolean {
  if (!q || !Array.isArray(q.choices) || q.choices.length < 3) return false;
  const t = String(q.type || detectQuestionType(q) || '').toLowerCase();
  if (t !== 'mcq' && t !== 'replace_bracket' && t !== 'oddoneout') return false;

  const correctIdx = resolveCorrectIndex(q);
  if (correctIdx < 0) return false;

  const correctText = String(q.choices[correctIdx] || '').trim();
  const distractors = q.choices
    .filter((_: any, idx: number) => idx !== correctIdx)
    .map((c: any) => String(c || '').trim())
    .filter(Boolean);
  if (!correctText || distractors.length === 0) return false;

  const cWords = countArenaWords(correctText);
  const cChars = correctText.length;
  const dWords = distractors.map(countArenaWords);
  const dChars = distractors.map((d: string) => d.length);

  const maxDWords = Math.max(...dWords);
  const avgDWords = dWords.reduce((a: number, b: number) => a + b, 0) / dWords.length;
  const maxDChars = Math.max(...dChars);
  const avgDChars = dChars.reduce((a: number, b: number) => a + b, 0) / dChars.length;

  const wordBiased = cWords >= 4 && cWords >= maxDWords + 2 && cWords >= avgDWords * 1.45;
  const charBiased = cChars >= 24 && cChars >= maxDChars * 1.35 && cChars >= avgDChars * 1.5;
  return wordBiased || charBiased;
}

/**
 * Normalizes a self-gradable question so truefalse always carries ['صواب', 'خطأ'],
 * pairs-based questions (matching/classify/causeeffect) normalize to 'matching',
 * and choices are shuffled safely without altering the question text.
 */
export function prepareArenaQuestion(q: any): any {
  const t = String(q?.type || detectQuestionType(q) || '').toLowerCase();
  if (t === 'truefalse') {
    const ans = isFalseAnswerString(q.answer) ? 'خطأ' : 'صواب';
    return {
      ...q,
      type: 'truefalse',
      choices: ['صواب', 'خطأ'],
      answer: ans,
    };
  }
  if ((t === 'matching' || t === 'classify' || t === 'causeeffect') && Array.isArray(q.pairs)) {
    const cleanPairs = q.pairs
      .filter((p: any) => p && String(p.left || '').trim() && String(p.right || '').trim())
      .slice(0, 4)
      .map((p: any) => ({ left: String(p.left).trim(), right: String(p.right).trim() }));
    if (cleanPairs.length >= 2) {
      return { ...q, type: 'matching', pairs: cleanPairs };
    }
  }
  return shuffleQuestionChoices(q);
}

function finalizeWrappedArenaQuestion(orig: any, converted: any): any | null {
  if (!orig || !converted) return null;
  const targetType = String(converted.type || '').toLowerCase();

  // Preserve original question text, id, imageUrl, and explanation VERBATIM!
  const base: any = {
    ...orig,
    id: orig.id || converted.id || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    question: String(orig.question || '').trim(),
    imageUrl: orig.imageUrl || converted.imageUrl || null,
    explanation: orig.explanation || converted.explanation || '',
    topic: orig.topic || converted.topic || '',
  };

  if (targetType === 'matching' && Array.isArray(converted.pairs)) {
    const cleanPairs = converted.pairs
      .filter((p: any) => p && String(p.left || '').trim() && String(p.right || '').trim())
      .slice(0, 4)
      .map((p: any) => ({ left: String(p.left).trim(), right: String(p.right).trim() }));
    if (cleanPairs.length >= 2) {
      return prepareArenaQuestion({
        ...base,
        type: 'matching',
        pairs: cleanPairs,
        choices: [],
        answer: converted.answer || orig.answer || cleanPairs.map((p: any) => `${p.right}: ${p.left}`).join(' · '),
      });
    }
  }

  if (targetType === 'truefalse') {
    const ans = isFalseAnswerString(converted.answer || orig.answer) ? 'خطأ' : 'صواب';
    return prepareArenaQuestion({
      ...base,
      type: 'truefalse',
      choices: ['صواب', 'خطأ'],
      answer: ans,
    });
  }

  if (targetType === 'multi' && Array.isArray(converted.choices) && converted.choices.length >= 2) {
    const uniqueChoices = Array.from(
      new Set(converted.choices.map((c: any) => String(c || '').trim()).filter(Boolean))
    ).slice(0, 5);
    const ansArr = Array.isArray(converted.answers)
      ? converted.answers.map((a: any) => String(a || '').trim()).filter(Boolean)
      : [];
    const candidate = {
      ...base,
      type: 'multi',
      choices: uniqueChoices,
      answers: ansArr,
      answer: converted.answer || ansArr.join('، ') || orig.answer || '',
    };
    if (isArenaSelfGradable(candidate)) {
      return prepareArenaQuestion(candidate);
    }
  }

  // Default: mcq / oddoneout / replace_bracket with exact original question + 4 options
  const rawChoices = Array.isArray(converted.choices)
    ? converted.choices.map((c: any) => String(c || '').trim()).filter(Boolean)
    : [];
  const uniqueChoices: string[] = [];
  for (const c of rawChoices) {
    if (!uniqueChoices.some(u => u.toLowerCase() === c.toLowerCase())) {
      uniqueChoices.push(c);
    }
  }

  if (uniqueChoices.length >= 2) {
    const modelAns = String(converted.answer || orig.answer || '').trim();
    const keepType =
      orig.type === 'replace_bracket' || orig.type === 'oddoneout' ? orig.type : 'mcq';
    let candidate: any = {
      ...base,
      type: keepType,
      choices: uniqueChoices.slice(0, 4),
      answer: modelAns || uniqueChoices[0],
    };

    if (resolveCorrectIndex(candidate) < 0 && modelAns) {
      // Ensure the correct answer appears literally in choices so self-grading never fails
      const patched = [modelAns, ...uniqueChoices.filter(c => c.toLowerCase() !== modelAns.toLowerCase())].slice(0, 4);
      candidate = { ...candidate, choices: patched, answer: modelAns };
    }

    if (isArenaSelfGradable(candidate)) {
      return prepareArenaQuestion(candidate);
    }
  }

  return null;
}

const normArenaCompare = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\w\u0621-\u064A\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * 0ms instant local pre-converter for questions that ALREADY contain all genuine data
 * needed for Arena self-grading (no AI call, no invented distractors).
 */
function tryLocalArenaPreConvert(q: any): any | null {
  if (!q || !String(q.question || '').trim()) return null;
  const stem = String(q.question || '').trim();
  const ansRaw = String(q.answer || '').trim();
  const ansNorm = normArenaCompare(ansRaw);

  // 1) Already has valid pairs -> instant matching
  if (Array.isArray(q.pairs)) {
    const cleanPairs = q.pairs
      .filter((p: any) => p && String(p.left || '').trim() && String(p.right || '').trim())
      .slice(0, 4)
      .map((p: any) => ({ left: String(p.left).trim(), right: String(p.right).trim() }));
    if (cleanPairs.length >= 2) {
      return prepareArenaQuestion({ ...q, type: 'matching', pairs: cleanPairs });
    }
  }

  // 2) Already has 2+ genuine choices where answer matches one of them
  if (Array.isArray(q.choices) && q.choices.length >= 2) {
    const cleanChoices = Array.from(
      new Set(q.choices.map((c: any) => String(c || '').trim()).filter(Boolean))
    );
    if (cleanChoices.length >= 2) {
      const candidate = { ...q, type: q.type === 'multi' ? 'multi' : 'mcq', choices: cleanChoices };
      if (isArenaSelfGradable(candidate)) {
        return prepareArenaQuestion(candidate);
      }
    }
  }

  // 3) Answer is unambiguously True/False -> instant truefalse
  const isClearTrue = /^(صواب|صح|صحيحة|عبارة صحيحة|نعم صواب|true|✓|✔)$/.test(ansNorm);
  const isClearFalse = /^(خطا|خطأ|خاطئة|عبارة خاطئة|غير صحيحة|false|✗|✘|×)$/.test(ansNorm);
  if (isClearTrue || isClearFalse) {
    return prepareArenaQuestion({
      ...q,
      type: 'truefalse',
      choices: ['صواب', 'خطأ'],
      answer: isClearFalse ? 'خطأ' : 'صواب',
    });
  }

  // 4) Odd-one-out questions whose stem already lists 3-5 separated options containing the answer
  const t = String(q.type || detectQuestionType(q) || '').toLowerCase();
  const looksOddOneOut =
    t === 'oddoneout' || /الكلمة\s*(الشاذة|غير\s*المناسبة|المختلفة)|المختلف\s*فيما\s*يلي/i.test(stem);
  if (looksOddOneOut && ansNorm) {
    const parenMatches = Array.from(stem.matchAll(/[(（\[]([^()\[\]（）]{4,180})[)）\]]/g)).map(m => m[1]);
    const colonPart = stem.includes(':') ? stem.split(':').slice(1).join(':').trim() : '';
    const candidatesRaw = [...parenMatches, ...(colonPart ? [colonPart] : [])];

    for (const seg of candidatesRaw) {
      const items = seg
        .split(/[،,\-–—/|]+/)
        .map(x => x.replace(/^[•·\s]+|[؟?!.؛\s]+$/g, '').trim())
        .filter(x => x.length >= 1 && x.length <= 45);
      const uniqueItems = Array.from(new Set(items));
      if (uniqueItems.length >= 3 && uniqueItems.length <= 5) {
        const matched = uniqueItems.find(
          it => normArenaCompare(it) === ansNorm || ansNorm.includes(normArenaCompare(it))
        );
        if (matched) {
          return prepareArenaQuestion({
            ...q,
            type: 'oddoneout',
            choices: uniqueItems,
            answer: matched,
          });
        }
      }
    }
  }

  return null;
}

function parseCompactJsonArray(res: any): any[] {
  const rawJson = res?.json;
  if (Array.isArray(rawJson)) return rawJson;
  if (rawJson && typeof rawJson === 'object') {
    const nested = rawJson.items || rawJson.questions || rawJson.data || rawJson.results;
    if (Array.isArray(nested)) return nested;
  }

  const text = String(res?.text || '').trim();
  if (!text) return [];
  const cleaned = text.replace(/```(?:json)?\s*/gi, '').replace(/\s*```/g, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      const nested = parsed.items || parsed.questions || parsed.data;
      if (Array.isArray(nested)) return nested;
    }
  } catch {
    // Salvage complete objects if output was truncated near the end
    const firstSquare = cleaned.indexOf('[');
    if (firstSquare !== -1) {
      let searchFrom = cleaned.length;
      for (let step = 0; step < 20; step++) {
        const bracePos = cleaned.lastIndexOf('}', searchFrom - 1);
        if (bracePos <= firstSquare) break;
        try {
          const parsed = JSON.parse(cleaned.slice(firstSquare, bracePos + 1) + ']');
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch {
          // continue walking back
        }
        searchFrom = bracePos;
      }
    }
  }
  return [];
}

async function convertBatchVerbatimForArena(
  batch: Array<{ slotIndex: number; orig: any }>
): Promise<Map<number, any>> {
  const resultMap = new Map<number, any>();
  if (batch.length === 0) return resultMap;

  // Compact input payload: omit bloated explanations unless answer is empty
  const payload = batch.map((entry, idx) => {
    const a = String(entry.orig.answer || '').trim();
    const item: any = {
      i: idx,
      t: entry.orig.type || detectQuestionType(entry.orig) || 'open',
      q: String(entry.orig.question || '').trim(),
      a,
    };
    if (!a && entry.orig.explanation) {
      item.e = String(entry.orig.explanation).trim().slice(0, 140);
    }
    return item;
  });

  // Ultra-compact prompt: model does NOT echo question text, cutting output tokens & latency by ~70%
  const prompt = `حوّل طريقة إجابة الـ ${payload.length} سؤالاً التالية إلى أنماط تفاعلية للساحة (mcq أو multi أو matching أو truefalse).
لا تُعِد كتابة نص السؤال نهائياً! أخرج JSON Array من ${payload.length} عنصراً فقط، كل عنصر يحمل "sourceIndex" المطابق لرقم "i":
- الافتراضي "mcq": ضع 4 خيارات متوازنة وغير متكررة في "choices" وضع الإجابة الصحيحة في "answer" مطابقة لأحد الخيارات حرفياً.
- قاعدة حاسمة لمنع كشف الإجابة بالطول (إلزامية 100%): يُمنع منعاً باتاً أن يكون الخيار الصحيح أطول أو أكثر تفصيلاً من المشتتات الثلاثة!
  • يجب أن تتقارب الخيارات الأربعة في عدد الكلمات والطول والبنية النحوية ومستوى التفصيل (بفارق لا يتجاوز كلمة أو كلمتين).
  • إذا كانت الإجابة الأصلية "a" طويلة أو جملة شرح (مثل علل/فسر/عرف/ماذا يحدث): إما أن تصيغ الخيار الصحيح والمشتتات الثلاثة جميعاً في عبارات علمية مركزة ومتقاربة الطول (4-7 كلمات لكل خيار) وتضع الصحيح في "answer"، أو تكتب المشتتات الثلاثة كجمل علمية كاملة بنفس الطول والتفصيل تماماً بحيث يستحيل تمييز الصحيح بطول العبارة.
- "multi" (فقط إذا تطلبت الإجابة اختيار عنصرين أو أكثر): 4-5 خيارات متقاربة في الطول في "choices" ومصفوفة الإجابات الصحيحة في "answers" و"answer".
- "matching" (فقط لأسئلة التوصيل/المقارنة): 3-4 أزواج قصيرة في "pairs": [{"left","right"}].
- "truefalse" (فقط لأسئلة صح/خطأ): choices: ["صواب","خطأ"] و answer: "صواب" أو "خطأ".

الأسئلة:
${JSON.stringify(payload)}`;

  const res = await ai.run(prompt, {
    json: true,
    temperature: 0.25,
    thinkingLevel: 'MINIMAL',
    schemaType: 'arena_convert',
    maxAttempts: 2,
  });

  const returnedList = parseCompactJsonArray(res);

  // Pass 1: exact match by sourceIndex
  const usedReturnedIndices = new Set<number>();
  returnedList.forEach((item, rIdx) => {
    const rawIdx = item?.sourceIndex ?? item?.i;
    const sIdx = rawIdx !== undefined && rawIdx !== null && rawIdx !== '' ? Number(rawIdx) : -1;
    if (Number.isInteger(sIdx) && sIdx >= 0 && sIdx < batch.length && !resultMap.has(batch[sIdx].slotIndex)) {
      const finalized = finalizeWrappedArenaQuestion(batch[sIdx].orig, item);
      if (finalized) {
        resultMap.set(batch[sIdx].slotIndex, finalized);
        usedReturnedIndices.add(rIdx);
      }
    }
  });

  // Pass 2: positional fallback for any unmatched slot when returned array aligns
  batch.forEach((entry, bIdx) => {
    if (resultMap.has(entry.slotIndex)) return;
    if (bIdx < returnedList.length && !usedReturnedIndices.has(bIdx)) {
      const finalized = finalizeWrappedArenaQuestion(entry.orig, returnedList[bIdx]);
      if (finalized) {
        resultMap.set(entry.slotIndex, finalized);
        usedReturnedIndices.add(bIdx);
      }
    }
  });

  return resultMap;
}

/**
 * Fast targeted rebalance pass for any MCQ whose correct choice ended up noticeably longer than distractors.
 */
async function rebalanceBiasedArenaMcqs(
  entries: Array<{ slotIndex: number; orig: any }>
): Promise<Map<number, any>> {
  const resultMap = new Map<number, any>();
  if (entries.length === 0) return resultMap;

  const CHUNK_SIZE = 15;
  for (let start = 0; start < entries.length; start += CHUNK_SIZE) {
    const slice = entries.slice(start, start + CHUNK_SIZE);
    const payload = slice.map((entry, idx) => ({
      i: idx,
      q: String(entry.orig.question || '').trim(),
      choices: Array.isArray(entry.orig.choices) ? entry.orig.choices : [],
      a: String(entry.orig.answer || '').trim(),
    }));

    const prompt = `في الأسئلة الاختيارية التالية، الخيار الصحيح أطول من المشتتات مما يكشف الإجابة للطالب!
أعد صياغة خيارات كل سؤال ("choices" و"answer") فقط دون تغيير نص السؤال أو المعنى العلمي، بحيث تتساوى الخيارات الأربعة تقريباً في الطول وعدد الكلمات والأسلوب النحوي تماماً (إما جعل المشتتات الثلاثة بنفس طول وتفصيل الإجابة الصحيحة، أو تلخيص الأربعة معاً لعبارات علمية متساوية الطول).
أخرج JSON Array من ${payload.length} عنصر يحمل كل منها: sourceIndex (المطابق لـ i)، type ("mcq")، choices (4 خيارات متقاربة الطول)، answer (يطابق الخيار الصحيح في choices حرفياً).

الأسئلة:
${JSON.stringify(payload)}`;

    try {
      const res = await ai.run(prompt, {
        json: true,
        temperature: 0.25,
        thinkingLevel: 'MINIMAL',
        schemaType: 'arena_convert',
        maxAttempts: 1,
      });
      const list = parseCompactJsonArray(res);
      list.forEach((item, rIdx) => {
        const rawIdx = item?.sourceIndex ?? item?.i;
        const sIdx = rawIdx !== undefined && rawIdx !== null && rawIdx !== '' ? Number(rawIdx) : rIdx;
        if (Number.isInteger(sIdx) && sIdx >= 0 && sIdx < slice.length && !resultMap.has(slice[sIdx].slotIndex)) {
          const finalized = finalizeWrappedArenaQuestion(slice[sIdx].orig, { ...item, type: 'mcq' });
          if (finalized && !hasChoiceLengthBias(finalized)) {
            resultMap.set(slice[sIdx].slotIndex, finalized);
          }
        }
      });
    } catch {
      // Keep original converted questions if rebalance pass encounters transient failure
    }
  }

  return resultMap;
}

/**
 * Converts ALL questions of an existing quiz (1-to-1 WITHOUT altering any question text)
 * OR raw pasted text strictly into ONLY the 4 self-gradable interactive Arena types:
 * - truefalse (صواب وخطأ)
 * - mcq (اختر الإجابة الصحيحة)
 * - multi (اختر أكثر من إجابة صحيحة)
 * - matching (وصّل)
 */
export async function convertToArenaInteractiveQuestions({
  rawText = '',
  sourceQuestions = [],
  onProgress,
  signal,
}: {
  rawText?: string;
  sourceQuestions?: any[];
  onProgress?: (done: number, total: number, partialList?: any[]) => void;
  signal?: AbortSignal;
}): Promise<any[]> {
  const trimmedRaw = String(rawText || '').trim();

  // Mode A: Converting an existing quiz 1-to-1 while preserving EVERY question verbatim
  if (!trimmedRaw && Array.isArray(sourceQuestions) && sourceQuestions.length > 0) {
    const uniqueSource = deduplicateQuestions(
      sourceQuestions.filter(q => q && String(q.question || '').trim())
    );
    const totalCount = uniqueSource.length;
    const slots: Array<any | null> = new Array(totalCount).fill(null);
    const needsConversion: Array<{ slotIndex: number; orig: any }> = [];

    for (let i = 0; i < totalCount; i++) {
      const q = uniqueSource[i];
      if (isArenaSelfGradable(q)) {
        const prepared = prepareArenaQuestion(q);
        if (hasChoiceLengthBias(prepared)) {
          slots[i] = prepared;
          needsConversion.push({ slotIndex: i, orig: prepared });
        } else {
          slots[i] = prepared;
        }
      } else {
        const instantLocal = tryLocalArenaPreConvert(q);
        if (instantLocal && !hasChoiceLengthBias(instantLocal)) {
          slots[i] = instantLocal;
        } else {
          if (instantLocal) slots[i] = instantLocal;
          needsConversion.push({ slotIndex: i, orig: instantLocal || q });
        }
      }
    }

    // Instantly emit initial ready slots if any pre-converted locally
    const initialPartial = slots.filter(Boolean);
    onProgress?.(0, needsConversion.length, initialPartial);

    if (needsConversion.length === 0 || signal?.aborted) {
      onProgress?.(totalCount, totalCount, initialPartial);
      return initialPartial;
    }

    const totalToConvert = needsConversion.length;
    let doneCount = 0;
    let lastChunkError: any = null;
    onProgress?.(0, totalToConvert, initialPartial);

    // Compact output schema (~35-45 tokens/question) lets 15 questions finish quickly for progressive partial start
    const CHUNK_SIZE = 15;
    const chunks: Array<Array<{ slotIndex: number; orig: any }>> = [];
    for (let i = 0; i < needsConversion.length; i += CHUNK_SIZE) {
      chunks.push(needsConversion.slice(i, i + CHUNK_SIZE));
    }

    const applyBatchMap = (resMap: Map<number, any>, chunkLen: number) => {
      for (const [slotIdx, wrappedQ] of resMap.entries()) {
        slots[slotIdx] = wrappedQ;
      }
      doneCount = Math.min(totalToConvert, doneCount + chunkLen);
      const partialList = slots.filter(Boolean);
      onProgress?.(doneCount, totalToConvert, partialList);
    };

    // Process chunks sequentially (1 in-flight request at a time) to eliminate concurrent burst 429/503 overload
    for (let c = 0; c < chunks.length; c++) {
      if (signal?.aborted) break;
      const chunk = chunks[c];
      try {
        const resMap = await convertBatchVerbatimForArena(chunk);
        if (signal?.aborted) {
          for (const [slotIdx, wrappedQ] of resMap.entries()) slots[slotIdx] = wrappedQ;
          break;
        }
        applyBatchMap(resMap, chunk.length);
      } catch (err: any) {
        if (signal?.aborted) break;
        lastChunkError = err;
        // If a larger chunk failed due to temporary pressure or timeout, split in half once and retry cleanly
        if (chunk.length > 6) {
          await new Promise(r => setTimeout(r, 700));
          const mid = Math.ceil(chunk.length / 2);
          const halves = [chunk.slice(0, mid), chunk.slice(mid)];
          for (const half of halves) {
            if (signal?.aborted) break;
            try {
              const subMap = await convertBatchVerbatimForArena(half);
              applyBatchMap(subMap, half.length);
            } catch (subErr: any) {
              lastChunkError = subErr;
              doneCount = Math.min(totalToConvert, doneCount + half.length);
              onProgress?.(doneCount, totalToConvert, slots.filter(Boolean));
            }
          }
        } else {
          doneCount = Math.min(totalToConvert, doneCount + chunk.length);
          onProgress?.(doneCount, totalToConvert, slots.filter(Boolean));
        }
      }
    }

    // One lightweight recovery pass for any individual questions skipped inside otherwise-successful chunks
    if (!signal?.aborted) {
      const missedEntries = needsConversion.filter(e => !slots[e.slotIndex]);
      if (missedEntries.length > 0 && missedEntries.length <= CHUNK_SIZE && !lastChunkError) {
        try {
          const retryMap = await convertBatchVerbatimForArena(missedEntries);
          for (const [slotIdx, wrappedQ] of retryMap.entries()) {
            slots[slotIdx] = wrappedQ;
          }
        } catch {
          // Keep all already-converted questions instead of aborting
        }
      }
    }

    // Post-conversion anti-length-bias polish for any MCQ whose correct choice is still noticeably longer than distractors
    if (!signal?.aborted) {
      const stillBiased: Array<{ slotIndex: number; orig: any }> = [];
      for (let i = 0; i < slots.length; i++) {
        if (slots[i] && hasChoiceLengthBias(slots[i])) {
          stillBiased.push({ slotIndex: i, orig: slots[i] });
        }
      }
      if (stillBiased.length > 0) {
        const rebalancedMap = await rebalanceBiasedArenaMcqs(stillBiased);
        for (const [slotIdx, fixedQ] of rebalancedMap.entries()) {
          slots[slotIdx] = fixedQ;
        }
      }
    }

    const finalList = slots.filter(Boolean);
    onProgress?.(totalToConvert, totalToConvert, finalList);
    if (finalList.length === 0 && lastChunkError && !signal?.aborted) {
      throw lastChunkError;
    }
    return finalList;
  }

  // Mode B: Converting pasted raw text (compact schema + smaller chunks for speed, full coverage, and live partial play)
  if (!trimmedRaw) return [];

  const MAX_CHUNK_CHARS = 3500;
  const textChunks: string[] = [];
  if (trimmedRaw.length <= MAX_CHUNK_CHARS) {
    textChunks.push(trimmedRaw);
  } else {
    const lines = trimmedRaw.split('\n');
    let buf = '';
    for (const line of lines) {
      if (buf.length + line.length + 1 > MAX_CHUNK_CHARS && buf.trim()) {
        textChunks.push(buf.trim());
        buf = line;
      } else {
        buf = buf ? `${buf}\n${line}` : line;
      }
    }
    if (buf.trim()) textChunks.push(buf.trim());
  }

  const convertTextSlice = async (sliceText: string) => {
    const prompt = `حوّل كل الأسئلة والأفكار في النص التالي إلى أسئلة تفاعلية سريعة باللمس من 4 أنماط فقط (truefalse, mcq, multi, matching):
- truefalse: choices: ["صواب","خطأ"] و answer: "صواب" أو "خطأ".
- mcq: 4 خيارات غير متكررة في choices و answer يطابق الخيار الصحيح حرفياً. قاعدة إلزامية: يجب أن تتساوى أو تتقارب الخيارات الأربعة في الطول وعدد الكلمات والصياغة النحوية؛ يُمنع منعاً باتاً جعل الإجابة الصحيحة أطول أو أكثر تفصيلاً من المشتتات الثلاثة!
- multi: 4-5 خيارات متقاربة الطول في choices ومصفوفة answers فيها الإجابات الصحيحة و answer.
- matching: 3-4 أزواج قصيرة في pairs: [{"left","right"}].
قواعد: حافظ على نص الأسئلة الموجودة كما هو دون تكرار، ولا تُخرج أي سؤال بدون خيارات أو أزواج. أخرج JSON Array فقط.

النص:
${sliceText}`;

    const convertedRaw = await runJson(prompt, {
      temperature: 0.25,
      thinkingLevel: 'MINIMAL',
      schemaType: 'arena_text',
      maxAttempts: 2,
    });

    return (Array.isArray(convertedRaw) ? convertedRaw : [])
      .filter(isArenaSelfGradable)
      .map(prepareArenaQuestion);
  };

  const allConverted: any[] = [];
  let lastTextErr: any = null;
  onProgress?.(0, textChunks.length, []);

  for (let i = 0; i < textChunks.length; i++) {
    if (signal?.aborted) break;
    const chunkText = textChunks[i];
    try {
      const convertedClean = await convertTextSlice(chunkText);
      allConverted.push(...convertedClean);
    } catch (err: any) {
      if (signal?.aborted) break;
      lastTextErr = err;
      if (chunkText.length > 1800) {
        // Split oversized chunk in half once so temporary pressure doesn't fail the whole import
        await new Promise(r => setTimeout(r, 700));
        const mid = Math.floor(chunkText.length / 2);
        const splitIdx = chunkText.indexOf('\n', mid);
        const cut = splitIdx > 0 && splitIdx < chunkText.length - 100 ? splitIdx : mid;
        const halves = [chunkText.slice(0, cut).trim(), chunkText.slice(cut).trim()].filter(Boolean);
        for (const half of halves) {
          if (signal?.aborted) break;
          try {
            const subClean = await convertTextSlice(half);
            allConverted.push(...subClean);
          } catch (subErr: any) {
            lastTextErr = subErr;
          }
        }
      }
    }
    onProgress?.(i + 1, textChunks.length, deduplicateQuestions(allConverted));
  }

  let deduped = deduplicateQuestions(allConverted);
  if (deduped.length === 0 && lastTextErr && !signal?.aborted) {
    throw lastTextErr;
  }

  // Rebalance any converted MCQ whose correct choice ended up longer than distractors
  if (!signal?.aborted) {
    const biasedTextEntries: Array<{ slotIndex: number; orig: any }> = [];
    deduped.forEach((q, idx) => {
      if (hasChoiceLengthBias(q)) biasedTextEntries.push({ slotIndex: idx, orig: q });
    });
    if (biasedTextEntries.length > 0) {
      const rebalanced = await rebalanceBiasedArenaMcqs(biasedTextEntries);
      deduped = deduped.map((q, idx) => rebalanced.get(idx) || q);
    }
  }

  onProgress?.(textChunks.length, textChunks.length, deduped);
  return deduped;
}
