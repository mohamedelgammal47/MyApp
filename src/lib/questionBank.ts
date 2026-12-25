import { collection, getDocs } from 'firebase/firestore';
import { firestore } from './firebase';
import { db, getLocalTableData, getDeletedIds, ensureTableHydratedFromIdb } from './db';
import { readKvFromIdb, writeKvToIdb } from './localTableIdb';
import { cleanQuestion, resolveType } from '../quizApi';
import { isSameQuestion, normalizeArabicText } from './jokerEngine';
import { QUESTION_TYPES, GRADES_LIST, TERMS_LIST } from '../appData';

export const BANK_TABLE = 'question_bank';
const SAMPLE_PURGE_FLAG = 'qm_bank_sample_purged_v1';
const TEST_SAMPLE_IDS = ['qb_test_sample_1', 'qb_test_sample_2', 'qb_test_sample_3'];
const TEST_SAMPLE_ID_SET = new Set(TEST_SAMPLE_IDS);
export const IMPORT_CHECKPOINT_KEY = 'qm_bank_import_checkpoint_v1';
export const EXPECTED_LESSONS_STORAGE_KEY = 'qm_bank_expected_lessons_v1';
export const LAST_IMPORT_REPORT_KEY = 'qm_bank_last_import_report_v1';

export const BANK_SOURCES = ['كتاب', 'تقييمات', 'نماذج استرشادية'] as const;
export type BankSource = (typeof BANK_SOURCES)[number] | string;

export const MONTHS_LIST = [
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
];

export interface BankQuestion {
  id: string;
  grade: string;
  term: string;
  month: string;
  unit: string;
  lesson: string;
  type: string;
  question: string;
  choices?: string[];
  pairs?: { left: string; right: string }[];
  ordered?: string[];
  answer?: string;
  answers?: string[];
  explanation?: string;
  imageUrl?: string | null;
  source: BankSource;
  page?: number;
  marks?: number;
  isJoker?: boolean;
  allowSimilar?: boolean;
  createdAt?: string;
  updatedAt?: string;
  cloudSyncedAt?: string;
}

export interface BankImportDefaults {
  grade?: string;
  term?: string;
  month?: string;
  unit?: string;
  lesson?: string;
  source?: string;
  page?: string | number;
}

export interface ImportSummary {
  accepted: number;
  removed: number;
  duplicate: number;
  incomplete: number;
  unsupportedType: number;
  fileName?: string;
}

export interface DuplicateDetail {
  fileName: string;
  indexInFile: number;
  question: string;
  type: string;
  answer?: string;
  reason: 'exact' | 'similar' | 'oddoneout';
  reasonLabel: string;
  matchedQuestion: string;
  matchedLesson?: string;
  matchedSource?: string;
  candidateItem: BankQuestion;
}

export interface RejectedItemDetail {
  fileName: string;
  indexInFile: number;
  question: string;
  type?: string;
  reason: 'incomplete' | 'unsupportedType';
  reasonLabel: string;
}

export interface ImportFileReport {
  fileName: string;
  status: 'accepted' | 'partial' | 'empty' | 'error' | 'paused' | 'skipped_resumed';
  totalInFile: number;
  accepted: number;
  removed: number;
  duplicate: number;
  incomplete: number;
  unsupportedType: number;
  errorMessage?: string;
}

export interface ImportSessionReport {
  status: 'completed' | 'paused' | 'stopped_error';
  totalFiles: number;
  processedFiles: number;
  accepted: number;
  removed: number;
  duplicate: number;
  incomplete: number;
  unsupportedType: number;
  errorFiles: number;
  stoppedAt?: {
    fileIndex: number;
    fileName: string;
    questionOffset: number;
    reason: string;
  };
  fileReports: ImportFileReport[];
  duplicateDetails: DuplicateDetail[];
  rejectedDetails: RejectedItemDetail[];
  restoredKeys?: string[];
  updatedAt?: string;
}

export interface ImportCheckpoint {
  startedAt: string;
  updatedAt: string;
  completedFiles: Record<string, ImportFileReport>;
  lastPausedFile?: string;
  lastPausedIndex?: number;
  lastQuestionOffset?: number;
  lastReason?: string;
}

export interface BackupResult {
  fileName: string;
  quizCount: number;
  quizQuestionCount: number;
  bankQuestionCount: number;
  totalQuestionCount: number;
}

const VALID_TYPE_IDS = new Set(QUESTION_TYPES.map(t => t.id));
const EASTERN_TO_WESTERN_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function parsePositivePage(value: any): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const western = String(value).replace(/[٠-٩]/g, d => String(EASTERN_TO_WESTERN_DIGITS.indexOf(d)));
  const num = Number(western.trim());
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.floor(num);
}

export function normalizeBankSource(rawSource: any, fallback: string = 'كتاب'): string {
  const s = String(rawSource ?? '').trim();
  if (!s) return fallback;
  const norm = normalizeArabicText(s);
  if (norm === 'كتاب' || norm === 'الكتاب' || norm === 'الكتاب المدرسي' || norm === 'كتاب مدرسي' || norm === 'book' || norm === 'textbook') {
    return 'كتاب';
  }
  if (norm === 'تقييمات' || norm === 'التقييمات' || norm === 'تقييمات الوزاره' || norm === 'التقييم الاسبوعي' || norm === 'تقييم اسبوعي' || norm === 'assessments') {
    return 'تقييمات';
  }
  if (norm.includes('استرشادي') || norm === 'النماذج' || norm === 'نماذج' || norm === 'نماذج الوزاره') {
    return 'نماذج استرشادية';
  }
  return s;
}

function normalizeTextForIndex(raw: any): string {
  return normalizeArabicText(String(raw || ''))
    .replace(/[٠-٩]/g, d => String(EASTERN_TO_WESTERN_DIGITS.indexOf(d)))
    .replace(/[^\w\u0621-\u064A0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNumericSignature(text: any): string {
  const s = String(text || '').replace(/[٠-٩]/g, d => String(EASTERN_TO_WESTERN_DIGITS.indexOf(d)));
  const nums = s.match(/\d+(?:[.,/]\d+)?/g);
  return nums ? nums.join('|') : '';
}

function extractIndexTokens(text: string): string[] {
  const norm = normalizeTextForIndex(text);
  if (!norm) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const w of norm.split(' ')) {
    const clean = w.startsWith('ال') && w.length >= 5 ? w.slice(2) : w;
    if (clean.length < 3 || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function isSubstantiveDifferentAnswer(a: any, b: any): boolean {
  const ansA = normalizeTextForIndex(a?.answer || '');
  const ansB = normalizeTextForIndex(b?.answer || '');
  if (!ansA || !ansB) return false;
  const isBoolA = /^(صواب|صح|صحيحه|نعم|true|خطا|خاطيه|غلط|لا|false)$/.test(ansA);
  const isBoolB = /^(صواب|صح|صحيحه|نعم|true|خطا|خاطيه|غلط|لا|false)$/.test(ansB);
  if (isBoolA || isBoolB) return ansA !== ansB;
  if (ansA.length >= 3 && ansB.length >= 3 && ansA !== ansB) {
    if (!ansA.includes(ansB) && !ansB.includes(ansA)) {
      return true;
    }
  }
  return false;
}

export interface BankDedupeIndex {
  pool: BankQuestion[];
  exactKeys: Map<string, BankQuestion>;
  oddOneKeys: Map<string, BankQuestion>;
  tokenIndex: Map<string, number[]>;
}

function makeExactKey(type: string, question: string): string {
  return `${type}::${normalizeTextForIndex(question)}`;
}

function makeOddOneKey(choices: any[]): string {
  return choices
    .map(c => normalizeTextForIndex(c).replace(/\s+/g, ''))
    .filter(Boolean)
    .sort()
    .join('|');
}

export function createBankDedupeIndex(existingItems: BankQuestion[]): BankDedupeIndex {
  const index: BankDedupeIndex = {
    pool: [],
    exactKeys: new Map(),
    oddOneKeys: new Map(),
    tokenIndex: new Map(),
  };
  for (const item of existingItems) {
    if (item && item.question) {
      addToBankDedupeIndex(index, item);
    }
  }
  return index;
}

export function addToBankDedupeIndex(index: BankDedupeIndex, item: BankQuestion): void {
  const pos = index.pool.length;
  index.pool.push(item);
  const type = resolveType(item.type || '') || String(item.type || '').toLowerCase();
  const exactKey = makeExactKey(type, item.question);
  if (!index.exactKeys.has(exactKey)) {
    index.exactKeys.set(exactKey, item);
  }
  if (type === 'oddoneout' && Array.isArray(item.choices) && item.choices.length >= 3) {
    const ok = makeOddOneKey(item.choices);
    if (ok && !index.oddOneKeys.has(ok)) {
      index.oddOneKeys.set(ok, item);
    }
  }
  const tokens = extractIndexTokens(item.question);
  for (let i = 0; i < Math.min(tokens.length, 10); i++) {
    const tok = tokens[i];
    const bucket = index.tokenIndex.get(tok);
    if (bucket) {
      bucket.push(pos);
    } else {
      index.tokenIndex.set(tok, [pos]);
    }
  }
}

export function findBankDuplicate(
  index: BankDedupeIndex,
  cleaned: any
): { matched: BankQuestion; reason: 'exact' | 'similar' | 'oddoneout'; reasonLabel: string } | null {
  const candType = resolveType(cleaned.type || '') || String(cleaned.type || '').toLowerCase();
  const exactKey = makeExactKey(candType, cleaned.question);
  const exactMatch = index.exactKeys.get(exactKey);
  if (exactMatch && !isSubstantiveDifferentAnswer(exactMatch, cleaned)) {
    return { matched: exactMatch, reason: 'exact', reasonLabel: 'تكرار مطابق حرفياً' };
  }

  if (candType === 'oddoneout' && Array.isArray(cleaned.choices) && cleaned.choices.length >= 3) {
    const ok = makeOddOneKey(cleaned.choices);
    const oddMatch = index.oddOneKeys.get(ok);
    if (oddMatch) {
      return { matched: oddMatch, reason: 'oddoneout', reasonLabel: 'تكرار استخراج كلمة بنفس الخيارات' };
    }
  }

  const tokens = extractIndexTokens(cleaned.question);
  if (tokens.length === 0) return null;

  const hitCounts = new Map<number, number>();
  for (const tok of tokens) {
    const bucket = index.tokenIndex.get(tok);
    if (!bucket) continue;
    // Skip ultra-common buckets only if massive, else scan bounded candidates
    const step = bucket.length > 350 ? Math.ceil(bucket.length / 350) : 1;
    for (let i = 0; i < bucket.length; i += step) {
      const idx = bucket[i];
      hitCounts.set(idx, (hitCounts.get(idx) || 0) + 1);
    }
  }

  if (hitCounts.size === 0) return null;

  const sortedCandidates = Array.from(hitCounts.entries())
    .filter(([, cnt]) => cnt >= (tokens.length >= 3 ? 2 : 1))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25);

  const candNums = extractNumericSignature(cleaned.question);

  for (const [poolIdx] of sortedCandidates) {
    const existing = index.pool[poolIdx];
    if (!existing) continue;
    const existType = resolveType(existing.type || '') || String(existing.type || '').toLowerCase();
    // Smart curriculum protection: different question types or different numeric quantities are NOT duplicates
    if (existType !== candType) continue;
    const existNums = extractNumericSignature(existing.question);
    if ((candNums || existNums) && candNums !== existNums) continue;
    if (isSubstantiveDifferentAnswer(existing, cleaned)) continue;

    if (isSameQuestion(existing, cleaned)) {
      return { matched: existing, reason: 'similar', reasonLabel: 'تشابه كبير في الصياغة والإجابة' };
    }
  }

  return null;
}

function buildCompactBankItem(
  raw: any,
  cleaned: any,
  defaults: BankImportDefaults,
  seqIndex: number
): BankQuestion {
  const nowIso = new Date().toISOString();
  const page = parsePositivePage(
    raw.page ?? raw.sourcePage ?? raw.pageNumber ?? raw['صفحة'] ?? defaults.page
  );
  const rawSource = raw.source ?? raw['المصدر'] ?? defaults.source;
  const source = normalizeBankSource(rawSource, normalizeBankSource(defaults.source, 'كتاب'));
  const grade = String(raw.grade ?? raw['الصف'] ?? defaults.grade ?? '').trim();
  const term = String(raw.term ?? raw['الترم'] ?? raw['الفصل الدراسي'] ?? defaults.term ?? '').trim();
  const month = String(raw.month ?? raw['الشهر'] ?? defaults.month ?? '').trim();
  const unit = String(raw.unit ?? raw['الوحدة'] ?? defaults.unit ?? '').trim();
  const lesson = String(raw.lesson ?? raw['الدرس'] ?? raw.topic ?? defaults.lesson ?? '').trim();
  const img = typeof raw.imageUrl === 'string' && raw.imageUrl ? raw.imageUrl : cleaned.imageUrl || null;

  const item: BankQuestion = {
    id: `qb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${seqIndex}`,
    grade,
    term,
    month,
    unit,
    lesson,
    type: cleaned.type,
    question: cleaned.question,
    source,
    ...(Array.isArray(cleaned.choices) && cleaned.choices.length > 0 ? { choices: cleaned.choices } : {}),
    ...(Array.isArray(cleaned.pairs) && cleaned.pairs.length > 0 ? { pairs: cleaned.pairs } : {}),
    ...(Array.isArray(cleaned.ordered) && cleaned.ordered.length > 0 ? { ordered: cleaned.ordered } : {}),
    ...(cleaned.answer ? { answer: cleaned.answer } : {}),
    ...(Array.isArray(cleaned.answers) && cleaned.answers.length > 0 ? { answers: cleaned.answers } : {}),
    ...(cleaned.explanation ? { explanation: cleaned.explanation } : {}),
    ...(img ? { imageUrl: img } : {}),
    ...(page ? { page } : {}),
    ...(cleaned.marks && cleaned.marks !== 1 ? { marks: cleaned.marks } : {}),
    ...(cleaned.isJoker ? { isJoker: true } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return item;
}

/**
 * Validates and cleans a list of raw JSON questions against existing bank items
 * using smart indexed deduplication without dropping intentional literal curriculum variations.
 */
export function validateAndDedupeBankQuestions(
  rawList: any[],
  existingItems: BankQuestion[],
  defaults: BankImportDefaults = {},
  fileName?: string,
  sharedIndex?: BankDedupeIndex
): {
  acceptedItems: BankQuestion[];
  summary: ImportSummary;
  duplicateDetails: DuplicateDetail[];
  rejectedDetails: RejectedItemDetail[];
} {
  const acceptedItems: BankQuestion[] = [];
  const duplicateDetails: DuplicateDetail[] = [];
  const rejectedDetails: RejectedItemDetail[] = [];
  let duplicate = 0;
  let incomplete = 0;
  let unsupportedType = 0;

  const index = sharedIndex || createBankDedupeIndex(existingItems);
  const existingIdSet = new Set(existingItems.map(i => String(i.id || '')));
  const fName = fileName || 'ملف JSON';

  for (let idx = 0; idx < rawList.length; idx++) {
    const raw = rawList[idx];
    if (!raw || typeof raw !== 'object') {
      incomplete++;
      rejectedDetails.push({
        fileName: fName,
        indexInFile: idx + 1,
        question: 'عنصر فارغ أو غير صالح',
        reason: 'incomplete',
        reasonLabel: 'عنصر JSON غير صالح',
      });
      continue;
    }

    const rawStem = String(raw.question || raw.prompt || raw.text || raw.title || raw['السؤال'] || '').trim();
    if (!rawStem) {
      incomplete++;
      rejectedDetails.push({
        fileName: fName,
        indexInFile: idx + 1,
        question: '(بدون نص سؤال)',
        reason: 'incomplete',
        reasonLabel: 'نص السؤال فارغ',
      });
      continue;
    }

    const rawTypeVal = raw.type ?? raw['النمط'];
    if (rawTypeVal !== undefined && rawTypeVal !== null && String(rawTypeVal).trim() !== '') {
      const resolved = resolveType(rawTypeVal);
      if (!resolved || !VALID_TYPE_IDS.has(resolved)) {
        unsupportedType++;
        rejectedDetails.push({
          fileName: fName,
          indexInFile: idx + 1,
          question: rawStem,
          type: String(rawTypeVal),
          reason: 'unsupportedType',
          reasonLabel: `نمط غير مدعوم (${String(rawTypeVal)})`,
        });
        continue;
      }
    }

    const normalizedRaw = raw['السؤال'] && !raw.question ? { ...raw, question: raw['السؤال'], type: rawTypeVal ?? raw.type } : raw;
    const cleaned = cleanQuestion(normalizedRaw);
    if (!cleaned || !VALID_TYPE_IDS.has(cleaned.type)) {
      if (cleaned && !VALID_TYPE_IDS.has(cleaned.type)) {
        unsupportedType++;
        rejectedDetails.push({
          fileName: fName,
          indexInFile: idx + 1,
          question: rawStem,
          type: cleaned.type,
          reason: 'unsupportedType',
          reasonLabel: `نمط غير مدعوم (${cleaned.type})`,
        });
      } else {
        incomplete++;
        rejectedDetails.push({
          fileName: fName,
          indexInFile: idx + 1,
          question: rawStem,
          type: rawTypeVal ? String(rawTypeVal) : undefined,
          reason: 'incomplete',
          reasonLabel: 'بيانات السؤال أو الإجابة ناقصة',
        });
      }
      continue;
    }

    if (
      (cleaned.type === 'compare' || cleaned.type === 'table') &&
      !String(cleaned.answer || '').trim()
    ) {
      incomplete++;
      rejectedDetails.push({
        fileName: fName,
        indexInFile: idx + 1,
        question: cleaned.question,
        type: cleaned.type,
        reason: 'incomplete',
        reasonLabel: 'جدول المقارنة/البيانات بلا محتوى',
      });
      continue;
    }

    const candidateItem = buildCompactBankItem(normalizedRaw, cleaned, defaults, acceptedItems.length);
    const candId = String(raw.id || candidateItem.id || '');

    // If backup / export JSON already contains an explicit bank ID that exists in the bank, skip as already present
    if (candId && existingIdSet.has(candId)) {
      continue;
    }

    // If backup JSON item has a bank ID format (e.g. qb_...) but wasn't in existingIdSet, treat as valid bank item without strict similarity rejection
    const isBankExportItem = candId.startsWith('qb_');
    const dupHit = isBankExportItem ? null : findBankDuplicate(index, cleaned);

    if (dupHit) {
      duplicate++;
      duplicateDetails.push({
        fileName: fName,
        indexInFile: idx + 1,
        question: candidateItem.question,
        type: candidateItem.type,
        answer: candidateItem.answer,
        reason: dupHit.reason,
        reasonLabel: dupHit.reasonLabel,
        matchedQuestion: dupHit.matched.question,
        matchedLesson: dupHit.matched.lesson || undefined,
        matchedSource: dupHit.matched.source || undefined,
        candidateItem,
      });
      continue;
    }

    if (candId && !candidateItem.id.startsWith(candId)) {
      candidateItem.id = candId;
    }

    acceptedItems.push(candidateItem);
    addToBankDedupeIndex(index, candidateItem);
    existingIdSet.add(String(candidateItem.id));
  }

  const removed = duplicate + incomplete + unsupportedType;
  return {
    acceptedItems,
    summary: {
      accepted: acceptedItems.length,
      removed,
      duplicate,
      incomplete,
      unsupportedType,
      fileName,
    },
    duplicateDetails,
    rejectedDetails,
  };
}

/**
 * Validates and deduplicates questions when importing quizzes into the Library,
 * keeping existing `isSameQuestion` and `cleanQuestion` logic untouched.
 */
export function validateAndDedupeQuizQuestions(rawList: any[]): {
  acceptedItems: any[];
  duplicate: number;
  incomplete: number;
  unsupportedType: number;
} {
  const acceptedItems: any[] = [];
  let duplicate = 0;
  let incomplete = 0;
  let unsupportedType = 0;

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') {
      incomplete++;
      continue;
    }

    const rawStem = String(raw.question || raw.prompt || raw.text || raw.title || '').trim();
    if (!rawStem) {
      incomplete++;
      continue;
    }

    if (raw.type !== undefined && raw.type !== null && String(raw.type).trim() !== '') {
      const resolved = resolveType(raw.type);
      if (!resolved || !VALID_TYPE_IDS.has(resolved)) {
        unsupportedType++;
        continue;
      }
    }

    const cleaned = cleanQuestion(raw);
    if (!cleaned) {
      incomplete++;
      continue;
    }
    if (!VALID_TYPE_IDS.has(cleaned.type)) {
      unsupportedType++;
      continue;
    }

    if (acceptedItems.some(existing => isSameQuestion(existing, cleaned))) {
      duplicate++;
      continue;
    }

    acceptedItems.push(cleaned);
  }

  return { acceptedItems, duplicate, incomplete, unsupportedType };
}

/**
 * Extracts raw question array and file-level metadata defaults from either
 * a plain array `[...]` or `{ questions: [...], grade?, term?, ... }` or `{ questionBank: [...] }`.
 */
export function parseBankJsonPayload(parsed: any): {
  rawQuestions: any[];
  fileDefaults: BankImportDefaults;
} {
  if (Array.isArray(parsed)) {
    return { rawQuestions: parsed, fileDefaults: {} };
  }
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.questionBank)) {
      return { rawQuestions: parsed.questionBank, fileDefaults: {} };
    }
    const rawQuestions = Array.isArray(parsed.questions)
      ? parsed.questions
      : Array.isArray(parsed.data)
      ? parsed.data
      : Array.isArray(parsed.items)
      ? parsed.items
      : [];
    const meta = parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {};
    return {
      rawQuestions,
      fileDefaults: {
        grade: parsed.grade || meta.grade || parsed['الصف'] || '',
        term: parsed.term || meta.term || parsed['الترم'] || '',
        month: parsed.month || meta.month || parsed['الشهر'] || '',
        unit: parsed.unit || meta.unit || parsed['الوحدة'] || '',
        lesson: parsed.lesson || meta.lesson || parsed['الدرس'] || '',
        source: parsed.source || meta.source || parsed['المصدر'] || '',
        page: parsed.page ?? parsed.sourcePage ?? meta.page ?? parsed['صفحة'],
      },
    };
  }
  return { rawQuestions: [], fileDefaults: {} };
}

/**
 * Parses pasted JSON text cleanly: supports markdown code fences, a single JSON value,
 * or multiple concatenated JSON arrays/objects pasted back-to-back.
 */
export function parseFlexibleJsonBlocks(rawText: string): {
  blocks: { label: string; parsed: any }[];
  errors: { label: string; message: string }[];
} {
  const cleaned = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  if (!cleaned) return { blocks: [], errors: [] };

  try {
    const single = JSON.parse(cleaned);
    return { blocks: [{ label: 'نص ملصوق', parsed: single }], errors: [] };
  } catch {
    // Fall through to multi-block scanner
  }

  const blocks: { label: string; parsed: any }[] = [];
  const errors: { label: string; message: string }[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < cleaned.length) {
    while (i < cleaned.length && /[\s,;]+/.test(cleaned[i])) i++;
    if (i >= cleaned.length) break;

    const ch = cleaned[i];
    if (ch !== '[' && ch !== '{') {
      const nextStart = cleaned.slice(i).search(/[\[{]/);
      if (nextStart === -1) {
        errors.push({ label: `كتلة ملصوقة #${blockIdx + 1}`, message: 'نص غير بصيغة JSON صالحة' });
        break;
      }
      i += nextStart;
    }

    const start = i;
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (; i < cleaned.length; i++) {
      const c = cleaned[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '"') {
          inString = false;
        }
        continue;
      }
      if (c === '"') {
        inString = true;
      } else if (c === '{' || c === '[') {
        depth++;
      } else if (c === '}' || c === ']') {
        depth--;
        if (depth === 0) {
          i++;
          break;
        }
      }
    }

    blockIdx++;
    const slice = cleaned.slice(start, i);
    const label = `دفعة ملصوقة #${blockIdx}`;
    try {
      const parsed = JSON.parse(slice);
      blocks.push({ label, parsed });
    } catch (e: any) {
      errors.push({ label, message: e?.message ? `خطأ JSON: ${e.message}` : 'تنسيق JSON غير مكتمل' });
    }
  }

  return { blocks, errors };
}

/**
 * Creates detached copies of bank questions so playing/saving never mutates the bank.
 */
export function toPlayableQuestions(items: BankQuestion[]): any[] {
  return items.map((item, idx) => ({
    id: `${item.id}_draw_${Date.now()}_${idx}`,
    type: item.type,
    question: item.question,
    choices: Array.isArray(item.choices) ? [...item.choices] : [],
    pairs: Array.isArray(item.pairs) ? item.pairs.map(p => ({ ...p })) : [],
    ordered: Array.isArray(item.ordered) ? [...item.ordered] : [],
    answer: item.answer || '',
    answers: Array.isArray(item.answers) ? [...item.answers] : [],
    explanation: item.explanation || '',
    imageUrl: item.imageUrl || null,
    marks: item.marks || 1,
    isJoker: Boolean(item.isJoker),
    ...(item.page ? { sourcePage: item.page } : {}),
  }));
}

/**
 * Non-destructive read of a table merging local cache with Firestore cloud when online.
 * Never mutates localStorage or deletes any record.
 */
async function readTableForBackup(table: string): Promise<any[]> {
  await ensureTableHydratedFromIdb(table);
  const deleted = getDeletedIds(table);
  const localItems = getLocalTableData(table).filter(i => i && i.id && !deleted.has(String(i.id)));
  const map = new Map<string, any>();
  localItems.forEach(item => map.set(String(item.id), item));

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const snap = await getDocs(collection(firestore, table));
      snap.forEach(d => {
        const docId = String(d.id);
        if (!deleted.has(docId) && !map.has(docId)) {
          map.set(docId, { id: d.id, ...d.data() });
        }
      });
    } catch {
      // Offline or restricted — keep local cache safely
    }
  }

  return Array.from(map.values());
}

/**
 * Exports a single comprehensive JSON backup containing ALL library quizzes + the local question bank.
 * Filename and file contents share identical date, quiz count, and question counts.
 */
export async function exportFullBackupJson(): Promise<BackupResult> {
  const [quizzes, questionBank] = await Promise.all([
    readTableForBackup('quizzes'),
    readTableForBackup(BANK_TABLE),
  ]);

  const quizCount = quizzes.length;
  const quizQuestionCount = quizzes.reduce(
    (sum: number, q: any) => sum + (Array.isArray(q?.questions) ? q.questions.length : 0),
    0
  );
  const bankQuestionCount = questionBank.length;
  const totalQuestionCount = quizQuestionCount + bankQuestionCount;

  const now = new Date();
  const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const fileName = `quizmaster-backup_${datePart}_${quizCount}quizzes_${totalQuestionCount}questions.json`;

  const payload = {
    app: 'QuizMaster',
    backupVersion: 1,
    exportedAt: now.toISOString(),
    date: datePart,
    counts: {
      quizzes: quizCount,
      quizQuestions: quizQuestionCount,
      bankQuestions: bankQuestionCount,
      totalQuestions: totalQuestionCount,
    },
    quizzes,
    questionBank,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  return {
    fileName,
    quizCount,
    quizQuestionCount,
    bankQuestionCount,
    totalQuestionCount,
  };
}

/**
 * Identifies ONLY the marked test sample bank questions (IDs qb_test_sample_1..3
 * or items where both source and lesson explicitly contain "عينة اختبار").
 * Never matches real bank items or quiz library records.
 */
export function isBankTestSample(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  if (TEST_SAMPLE_ID_SET.has(String(item.id || ''))) return true;
  const source = String(item.source || '');
  const lesson = String(item.lesson || '');
  return source.includes('عينة اختبار') && lesson.includes('عينة اختبار');
}

/**
 * Permanently removes ONLY the marked test sample questions from the local & synced
 * question_bank table (with tombstones so they never return on reload).
 * Does NOT touch the quizzes library.
 */
export async function purgeBankTestSamplesOnce(): Promise<number> {
  if (typeof window === 'undefined') return 0;
  try {
    localStorage.removeItem('qm_bank_sample_seeded_v1');
  } catch {}

  const localItems = getLocalTableData(BANK_TABLE);
  const matchingIds = localItems
    .filter(item => isBankTestSample(item))
    .map(item => String(item.id));

  let alreadyPurged = false;
  try {
    alreadyPurged = localStorage.getItem(SAMPLE_PURGE_FLAG) === '1';
  } catch {}

  const idsToPurge = alreadyPurged
    ? Array.from(new Set(matchingIds))
    : Array.from(new Set([...TEST_SAMPLE_IDS, ...matchingIds]));

  if (idsToPurge.length > 0) {
    await db.deleteMany(BANK_TABLE, idsToPurge);
  }

  try {
    localStorage.setItem(SAMPLE_PURGE_FLAG, '1');
  } catch {}

  return matchingIds.length;
}

if (typeof window !== 'undefined') {
  const runIdlePurge = () => {
    purgeBankTestSamplesOnce().catch(() => {});
  };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof ric === 'function') {
    ric(runIdlePurge, { timeout: 2500 });
  } else {
    window.setTimeout(runIdlePurge, 1200);
  }
}

const SIMILAR_STOP_WORDS = new Set([
  'ما', 'من', 'في', 'على', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك',
  'التي', 'الذي', 'الذين', 'التالي', 'التالية', 'مما', 'يأتي', 'يلي', 'كل',
  'غير', 'بين', 'عند', 'أو', 'ثم', 'أن', 'إن', 'كان', 'كانت', 'يكون', 'تكون',
  'هي', 'هو', 'هم', 'كم', 'كيف', 'لماذا', 'متى', 'أين', 'أي', 'ماذا', 'علل',
  'فسر', 'اذكر', 'اكتب', 'اختر', 'أكمل', 'صوب', 'صحح', 'العبارة', 'الجملة',
  'الإجابة', 'الصحيحة', 'الخاطئة', 'السؤال', 'الشكل', 'المقابل', 'القوسين',
  'تحت', 'خط', 'كلمة', 'عبارة', 'ناتج', 'قيمة', 'وحدة', 'قياس', 'تسمى', 'يسمى',
  'يعرف', 'تعرف', 'تستخدم', 'يستخدم', 'سبب', 'عللة', 'وجود', 'جميع', 'سبق',
  'بسبب', 'بما', 'فيما', 'الآتي', 'الآتية', 'صواب', 'خطأ', 'فإن', 'إذا', 'عندما',
  'لأن', 'لكن', 'أكثر', 'أقل', 'أكبر', 'أصغر', 'واحد', 'واحدة', 'ثلاثة', 'أربعة',
  'مقابل', 'مقارنة', 'جدول', 'المصطلح', 'العلمي', 'الدال', 'المقصود', 'التعريف',
]);

function normalizeTopicLabel(value: any): string {
  return String(value || '')
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function extractTopicKeywords(text: any): Set<string> {
  const normalized = normalizeTopicLabel(text).replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ');
  const tokens = normalized.split(/\s+/);
  const out = new Set<string>();
  for (const tok of tokens) {
    if (tok.length < 4) continue;
    const stripped = tok.startsWith('ال') && tok.length >= 6 ? tok.slice(2) : tok;
    if (SIMILAR_STOP_WORDS.has(tok) || SIMILAR_STOP_WORDS.has(stripped)) continue;
    if (stripped.length >= 4) out.add(stripped);
  }
  return out;
}

export interface SimilarQuestionMeta {
  id?: string;
  grade?: string;
  term?: string;
  month?: string;
  unit?: string;
  lesson?: string;
  name?: string;
}

/**
 * Read-only local search for ONE similar question from the question bank or saved quiz library.
 * Strictly requires matching question type AND matching topic (lesson / unit / month / strong scientific terms).
 * Returns a detached playable copy, or null if no genuine match exists.
 */
export function findSimilarQuestionInBankOrLibrary(
  sourceQuestion: any,
  currentQuizMeta?: SimilarQuestionMeta,
  excludeQuestions: any[] = []
): any | null {
  if (!sourceQuestion || typeof sourceQuestion !== 'object') return null;
  const targetType = resolveType(sourceQuestion.type || '');
  if (!targetType) return null;

  const srcLesson = normalizeTopicLabel(sourceQuestion.lesson || currentQuizMeta?.lesson);
  const srcUnit = normalizeTopicLabel(sourceQuestion.unit || currentQuizMeta?.unit);
  const srcMonth = normalizeTopicLabel(sourceQuestion.month || currentQuizMeta?.month);
  const srcGrade = normalizeTopicLabel(sourceQuestion.grade || currentQuizMeta?.grade);
  const srcKeywords = extractTopicKeywords(sourceQuestion.question);
  const currentQuizId = currentQuizMeta?.id ? String(currentQuizMeta.id) : '';

  const exclusions = [sourceQuestion, ...excludeQuestions].filter(Boolean);
  const excludedFastStems = new Set<string>();
  for (const ex of exclusions) {
    const stem = normalizeTopicLabel(ex?.question || ex?.prompt || ex?.text);
    if (stem) excludedFastStems.add(stem);
  }

  let bestCandidate: any | null = null;
  let bestScore = 0;

  const evaluateCandidate = (cand: any, meta: SimilarQuestionMeta = {}): boolean => {
    if (!cand || typeof cand !== 'object' || cand.isDeleted) return false;

    const candType = resolveType(cand.type || '');
    if (!candType || candType !== targetType) return false;

    const candGrade = normalizeTopicLabel(cand.grade || meta.grade);
    if (srcGrade && candGrade && srcGrade !== candGrade) return false;

    const candLesson = normalizeTopicLabel(cand.lesson || meta.lesson);
    const candUnit = normalizeTopicLabel(cand.unit || meta.unit);
    const candMonth = normalizeTopicLabel(cand.month || meta.month);

    let score = 0;
    if (srcLesson && candLesson && srcLesson === candLesson) {
      score = 100;
    } else if (srcUnit && candUnit && srcUnit === candUnit) {
      score = 70;
    } else if (srcMonth && candMonth && srcMonth === candMonth) {
      score = srcGrade && candGrade && srcGrade === candGrade ? 55 : 45;
    } else if (srcKeywords.size > 0) {
      const rawQText = cand.question || cand.prompt || cand.text || '';
      if (!rawQText) return false;
      const candKeywords = extractTopicKeywords(rawQText);
      let shared = 0;
      let hasStrongLongTerm = false;
      for (const kw of srcKeywords) {
        if (candKeywords.has(kw)) {
          shared++;
          if (kw.length >= 6) hasStrongLongTerm = true;
        }
      }
      if (shared >= 2 || (shared >= 1 && hasStrongLongTerm && srcKeywords.size <= 3)) {
        score = 20 + shared * 5 + (srcGrade && candGrade && srcGrade === candGrade ? 5 : 0);
      }
    }

    // Skip expensive cleaning/dedup if this candidate cannot beat our current best match
    if (score <= bestScore) return false;

    const fastStem = normalizeTopicLabel(cand.question || cand.prompt || cand.text);
    if (!fastStem || excludedFastStems.has(fastStem)) return false;

    const cleaned = cleanQuestion(cand);
    if (!cleaned || resolveType(cleaned.type) !== targetType) return false;
    if (exclusions.some(ex => isSameQuestion(ex, cleaned))) return false;

    bestScore = score;
    bestCandidate = {
      id: `${cleaned.id || cand.id || 'sim'}_sim_${Date.now()}`,
      type: cleaned.type,
      question: cleaned.question,
      choices: Array.isArray(cleaned.choices) ? [...cleaned.choices] : [],
      pairs: Array.isArray(cleaned.pairs) ? cleaned.pairs.map((p: any) => ({ ...p })) : [],
      ordered: Array.isArray(cleaned.ordered) ? [...cleaned.ordered] : [],
      answer: cleaned.answer || '',
      answers: Array.isArray(cleaned.answers) ? [...cleaned.answers] : [],
      explanation: cleaned.explanation || '',
      hint: cleaned.hint || '',
      imageUrl: (typeof cand.imageUrl === 'string' && cand.imageUrl) || cleaned.imageUrl || null,
      marks: cleaned.marks || 1,
      isJoker: false,
    };

    // Stop early once we find a verified exact-lesson match
    return bestScore >= 100;
  };

  // 1) Search local Question Bank
  try {
    const deletedBank = getDeletedIds(BANK_TABLE);
    const bankItems = getLocalTableData(BANK_TABLE);
    for (const item of bankItems) {
      if (!item || !item.id || deletedBank.has(String(item.id))) continue;
      if (
        evaluateCandidate(item, {
          grade: item.grade,
          term: item.term,
          month: item.month,
          unit: item.unit,
          lesson: item.lesson,
        })
      ) {
        return bestCandidate;
      }
    }
  } catch {}

  // 2) Search local Quizzes Library
  try {
    const deletedQuizzes = getDeletedIds('quizzes');
    const quizzes = getLocalTableData('quizzes');
    for (const quiz of quizzes) {
      if (!quiz || !quiz.id || deletedQuizzes.has(String(quiz.id))) continue;
      if (currentQuizId && String(quiz.id) === currentQuizId) continue;
      const qs = Array.isArray(quiz.questions) ? quiz.questions : [];
      const meta: SimilarQuestionMeta = {
        id: quiz.id,
        grade: quiz.grade || quiz.meta?.grade,
        term: quiz.term || quiz.meta?.term,
        month: quiz.month || quiz.meta?.month,
        unit: quiz.unit || quiz.meta?.unit,
        lesson: quiz.lesson || quiz.meta?.lesson || quiz.name,
        name: quiz.name,
      };
      for (const q of qs) {
        if (evaluateCandidate(q, meta)) {
          return bestCandidate;
        }
      }
    }
  } catch {}

  return bestCandidate;
}

// =====================================================================
// Bulk Import Checkpoint, Sequential Runner, Reports, Coverage & Export
// =====================================================================

export interface BulkImportInputSource {
  name: string;
  loadPayload: () => Promise<any>;
}

export interface BulkImportProgress {
  totalFiles: number;
  currentFileIndex: number;
  currentFileName: string;
  chunkDoneInFile: number;
  chunkTotalInFile: number;
  acceptedSoFar: number;
  removedSoFar: number;
}

export function loadImportCheckpoint(): ImportCheckpoint | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(IMPORT_CHECKPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.completedFiles) {
      return parsed as ImportCheckpoint;
    }
  } catch {}
  return null;
}

export function saveImportCheckpoint(cp: ImportCheckpoint | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!cp) {
      localStorage.removeItem(IMPORT_CHECKPOINT_KEY);
    } else {
      localStorage.setItem(IMPORT_CHECKPOINT_KEY, JSON.stringify(cp));
    }
  } catch {}
}

export function loadExpectedLessonsText(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(EXPECTED_LESSONS_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveExpectedLessonsText(text: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(EXPECTED_LESSONS_STORAGE_KEY, text);
  } catch {}
}

function yieldToUi(): Promise<void> {
  return new Promise(resolve => window.setTimeout(resolve, 0));
}

export async function saveLastImportReport(report: ImportSessionReport | null): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!report) {
    await writeKvToIdb(LAST_IMPORT_REPORT_KEY, null);
    return;
  }
  await writeKvToIdb(LAST_IMPORT_REPORT_KEY, {
    ...report,
    updatedAt: new Date().toISOString(),
  });
}

export async function loadLastImportReport(): Promise<ImportSessionReport | null> {
  if (typeof window === 'undefined') return null;
  const saved = await readKvFromIdb<ImportSessionReport>(LAST_IMPORT_REPORT_KEY);
  if (saved && typeof saved === 'object' && Array.isArray(saved.fileReports)) {
    return saved;
  }
  return null;
}

export async function markDuplicateRestoredInReport(dupKey: string): Promise<ImportSessionReport | null> {
  const saved = await loadLastImportReport();
  if (!saved) return null;
  const existingKeys = new Set(Array.isArray(saved.restoredKeys) ? saved.restoredKeys : []);
  if (!existingKeys.has(dupKey)) {
    existingKeys.add(dupKey);
    const next: ImportSessionReport = {
      ...saved,
      restoredKeys: Array.from(existingKeys),
      updatedAt: new Date().toISOString(),
    };
    await saveLastImportReport(next);
    return next;
  }
  return saved;
}

export async function runSequentialBankImport(params: {
  inputs: BulkImportInputSource[];
  existingItems: BankQuestion[];
  defaults: BankImportDefaults;
  skipCompletedFromCheckpoint?: ImportCheckpoint | null;
  shouldPause?: () => boolean;
  onProgress?: (progress: BulkImportProgress) => void;
}): Promise<ImportSessionReport> {
  const { inputs, existingItems, defaults, skipCompletedFromCheckpoint, shouldPause, onProgress } = params;

  await ensureTableHydratedFromIdb(BANK_TABLE);
  const currentLocal = getLocalTableData(BANK_TABLE) as BankQuestion[];
  const combinedExistingMap = new Map<string, BankQuestion>();
  for (const item of existingItems) {
    if (item?.id) combinedExistingMap.set(String(item.id), item);
  }
  for (const item of currentLocal) {
    if (item?.id && !combinedExistingMap.has(String(item.id))) {
      combinedExistingMap.set(String(item.id), item);
    }
  }
  const combinedExisting = Array.from(combinedExistingMap.values());

  const dedupeIndex = createBankDedupeIndex(combinedExisting);
  const completedMap: Record<string, ImportFileReport> = skipCompletedFromCheckpoint?.completedFiles
    ? { ...skipCompletedFromCheckpoint.completedFiles }
    : {};
  const startedAt = skipCompletedFromCheckpoint?.startedAt || new Date().toISOString();

  const fileReports: ImportFileReport[] = [];
  const duplicateDetails: DuplicateDetail[] = [];
  const rejectedDetails: RejectedItemDetail[] = [];

  let accepted = 0;
  let removed = 0;
  let duplicate = 0;
  let incomplete = 0;
  let unsupportedType = 0;
  let errorFiles = 0;
  let stoppedAt: ImportSessionReport['stoppedAt'];
  let finalStatus: ImportSessionReport['status'] = 'completed';

  const CHUNK_SIZE = 120;

  for (let fileIdx = 0; fileIdx < inputs.length; fileIdx++) {
    const input = inputs[fileIdx];

    if (shouldPause?.()) {
      finalStatus = 'paused';
      stoppedAt = {
        fileIndex: fileIdx + 1,
        fileName: input.name,
        questionOffset: 0,
        reason: 'إيقاف مؤقت بواسطة المستخدم قبل بدء هذا الملف',
      };
      break;
    }

    if (skipCompletedFromCheckpoint && completedMap[input.name]) {
      const prev = completedMap[input.name];
      fileReports.push({ ...prev, status: 'skipped_resumed' });
      onProgress?.({
        totalFiles: inputs.length,
        currentFileIndex: fileIdx + 1,
        currentFileName: input.name,
        chunkDoneInFile: prev.totalInFile || 1,
        chunkTotalInFile: prev.totalInFile || 1,
        acceptedSoFar: accepted,
        removedSoFar: removed,
      });
      continue;
    }

    let parsedPayload: any;
    try {
      parsedPayload = await input.loadPayload();
    } catch (err: any) {
      errorFiles++;
      const errText = err?.message ? `خطأ قراءة JSON: ${err.message}` : 'تعذّر قراءة ملف JSON';
      const errReport: ImportFileReport = {
        fileName: input.name,
        status: 'error',
        totalInFile: 0,
        accepted: 0,
        removed: 0,
        duplicate: 0,
        incomplete: 0,
        unsupportedType: 0,
        errorMessage: errText,
      };
      fileReports.push(errReport);
      finalStatus = 'stopped_error';
      stoppedAt = {
        fileIndex: fileIdx + 1,
        fileName: input.name,
        questionOffset: 0,
        reason: errText,
      };
      saveImportCheckpoint({
        startedAt,
        updatedAt: new Date().toISOString(),
        completedFiles: completedMap,
        lastPausedFile: input.name,
        lastPausedIndex: fileIdx + 1,
        lastQuestionOffset: 0,
        lastReason: errText,
      });
      // Continue safely or allow resume — keep previously saved files intact!
      continue;
    }

    const { rawQuestions, fileDefaults } = parseBankJsonPayload(parsedPayload);
    const mergedDefaults: BankImportDefaults = {
      grade: fileDefaults.grade || defaults.grade || '',
      term: fileDefaults.term || defaults.term || '',
      month: fileDefaults.month || defaults.month || '',
      unit: fileDefaults.unit || defaults.unit || '',
      lesson: fileDefaults.lesson || defaults.lesson || '',
      source: fileDefaults.source || defaults.source || 'كتاب',
      page: fileDefaults.page ?? defaults.page,
    };

    if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
      const emptyReport: ImportFileReport = {
        fileName: input.name,
        status: 'empty',
        totalInFile: 0,
        accepted: 0,
        removed: 0,
        duplicate: 0,
        incomplete: 0,
        unsupportedType: 0,
        errorMessage: 'الملف لا يحتوي على مصفوفة أسئلة صالحة',
      };
      fileReports.push(emptyReport);
      completedMap[input.name] = emptyReport;
      saveImportCheckpoint({
        startedAt,
        updatedAt: new Date().toISOString(),
        completedFiles: completedMap,
      });
      continue;
    }

    let fileAccepted = 0;
    let fileDuplicate = 0;
    let fileIncomplete = 0;
    let fileUnsupported = 0;
    let pausedMidFile = false;

    for (let offset = 0; offset < rawQuestions.length; offset += CHUNK_SIZE) {
      if (shouldPause?.()) {
        pausedMidFile = true;
        finalStatus = 'paused';
        stoppedAt = {
          fileIndex: fileIdx + 1,
          fileName: input.name,
          questionOffset: offset,
          reason: `توقف عند السؤال ${offset + 1} من ${rawQuestions.length}`,
        };
        saveImportCheckpoint({
          startedAt,
          updatedAt: new Date().toISOString(),
          completedFiles: completedMap,
          lastPausedFile: input.name,
          lastPausedIndex: fileIdx + 1,
          lastQuestionOffset: offset,
          lastReason: stoppedAt.reason,
        });
        break;
      }

      const slice = rawQuestions.slice(offset, offset + CHUNK_SIZE);
      const chunkRes = validateAndDedupeBankQuestions(
        slice,
        combinedExisting,
        mergedDefaults,
        input.name,
        dedupeIndex
      );

      if (chunkRes.acceptedItems.length > 0) {
        await db.insertManyConfirmed(BANK_TABLE, chunkRes.acceptedItems, { awaitCloud: true });
      }

      // Shift rejection indices to reflect real position in file
      for (const d of chunkRes.duplicateDetails) {
        d.indexInFile += offset;
        if (duplicateDetails.length < 1500) duplicateDetails.push(d);
      }
      for (const r of chunkRes.rejectedDetails) {
        r.indexInFile += offset;
        if (rejectedDetails.length < 1500) rejectedDetails.push(r);
      }

      fileAccepted += chunkRes.summary.accepted;
      fileDuplicate += chunkRes.summary.duplicate;
      fileIncomplete += chunkRes.summary.incomplete;
      fileUnsupported += chunkRes.summary.unsupportedType;

      accepted += chunkRes.summary.accepted;
      removed += chunkRes.summary.removed;
      duplicate += chunkRes.summary.duplicate;
      incomplete += chunkRes.summary.incomplete;
      unsupportedType += chunkRes.summary.unsupportedType;

      onProgress?.({
        totalFiles: inputs.length,
        currentFileIndex: fileIdx + 1,
        currentFileName: input.name,
        chunkDoneInFile: Math.min(offset + CHUNK_SIZE, rawQuestions.length),
        chunkTotalInFile: rawQuestions.length,
        acceptedSoFar: accepted,
        removedSoFar: removed,
      });

      await yieldToUi();
    }

    const fileRemoved = fileDuplicate + fileIncomplete + fileUnsupported;
    const fileReport: ImportFileReport = {
      fileName: input.name,
      status: pausedMidFile ? 'paused' : fileRemoved > 0 && fileAccepted > 0 ? 'partial' : fileAccepted > 0 ? 'accepted' : 'empty',
      totalInFile: rawQuestions.length,
      accepted: fileAccepted,
      removed: fileRemoved,
      duplicate: fileDuplicate,
      incomplete: fileIncomplete,
      unsupportedType: fileUnsupported,
    };
    fileReports.push(fileReport);

    if (pausedMidFile) {
      break;
    }

    completedMap[input.name] = fileReport;
    saveImportCheckpoint({
      startedAt,
      updatedAt: new Date().toISOString(),
      completedFiles: completedMap,
    });
  }

  // If completed cleanly with zero errors and no pause, clear stale checkpoint
  if (finalStatus === 'completed' && errorFiles === 0) {
    saveImportCheckpoint(null);
  }

  const finalReport: ImportSessionReport = {
    status: finalStatus,
    totalFiles: inputs.length,
    processedFiles: fileReports.length,
    accepted,
    removed,
    duplicate,
    incomplete,
    unsupportedType,
    errorFiles,
    stoppedAt,
    fileReports,
    duplicateDetails,
    rejectedDetails,
    restoredKeys: [],
    updatedAt: new Date().toISOString(),
  };

  await saveLastImportReport(finalReport);
  return finalReport;
}

export function formatImportReportText(report: ImportSessionReport): string {
  const lines: string[] = [];
  lines.push('=== تقرير الاستيراد الجماعي لبنك الأسئلة ===');
  lines.push(`التاريخ: ${new Date().toLocaleString('ar-EG')}`);
  lines.push(
    `الحالة: ${
      report.status === 'completed'
        ? 'اكتمل بالكامل'
        : report.status === 'paused'
        ? 'توقف مؤقتاً (البيانات المستوردة محفوظة)'
        : 'اكتمل مع ملاحظات / أخطاء في بعض الملفات'
    }`
  );
  if (report.stoppedAt) {
    lines.push(
      `نقطة التوقف: ملف ${report.stoppedAt.fileIndex} (${report.stoppedAt.fileName}) — سؤال ${
        report.stoppedAt.questionOffset + 1
      } — السبب: ${report.stoppedAt.reason}`
    );
  }
  lines.push(
    `الإجمالي: قُبل ${report.accepted} | حُذف ${report.removed} (تكرار: ${report.duplicate}، ناقص: ${report.incomplete}، نمط غير مدعوم: ${report.unsupportedType})`
  );
  lines.push('');
  lines.push('--- تفاصيل كل ملف ---');
  for (const f of report.fileReports) {
    const statusLabel =
      f.status === 'skipped_resumed'
        ? 'تم تخطيه (مستورد سابقاً)'
        : f.status === 'error'
        ? `خطأ: ${f.errorMessage || 'تعذّر القراءة'}`
        : f.status === 'paused'
        ? 'توقف في المنتصف'
        : `قُبل ${f.accepted} / حُذف ${f.removed} (تكرار ${f.duplicate}، ناقص ${f.incomplete}، غير مدعوم ${f.unsupportedType})`;
    lines.push(`• ${f.fileName} (${f.totalInFile} سؤال): ${statusLabel}`);
  }

  if (report.duplicateDetails.length > 0) {
    lines.push('');
    lines.push(`--- الأسئلة المكررة المحذوفة ونصوصها (${report.duplicateDetails.length}) ---`);
    for (const d of report.duplicateDetails) {
      lines.push(
        `• [${d.fileName} #${d.indexInFile}] (${d.reasonLabel}) السؤال: "${d.question}" ← طابق: "${d.matchedQuestion}"${
          d.matchedLesson ? ` [${d.matchedLesson}]` : ''
        }`
      );
    }
  }

  if (report.rejectedDetails.length > 0) {
    lines.push('');
    lines.push(`--- الأسئلة المحذوفة لنقص البيانات أو النمط (${report.rejectedDetails.length}) ---`);
    for (const r of report.rejectedDetails) {
      lines.push(`• [${r.fileName} #${r.indexInFile}] (${r.reasonLabel}): "${r.question}"`);
    }
  }

  return lines.join('\n');
}

export function downloadTextFile(fileName: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function exportBankQuestionsJson(
  items: BankQuestion[],
  options: { filtered?: boolean; filterLabel?: string } = {}
): { fileName: string; count: number } {
  const now = new Date();
  const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const prefix = options.filtered ? 'quizmaster-bank-filtered' : 'quizmaster-bank';
  const fileName = `${prefix}_${datePart}_${items.length}questions.json`;

  const payload = {
    app: 'QuizMaster',
    exportType: options.filtered ? 'filtered_bank' : 'full_bank',
    exportedAt: now.toISOString(),
    date: datePart,
    ...(options.filterLabel ? { filterLabel: options.filterLabel } : {}),
    count: items.length,
    questionBank: items,
  };

  downloadTextFile(fileName, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  return { fileName, count: items.length };
}

export function normalizeBankSearchText(raw: any): string {
  return normalizeArabicText(String(raw || ''))
    .replace(/[٠-٩]/g, d => String(EASTERN_TO_WESTERN_DIGITS.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildBankSearchHaystack(item: BankQuestion): string {
  return normalizeBankSearchText(
    `${item.question} ${item.lesson} ${item.unit} ${item.grade} ${item.term} ${item.month} ${item.answer || ''} ${item.source || ''} ${
      item.page ? `ص ${item.page}` : ''
    } ${item.explanation || ''}`
  );
}

export interface CoverageLessonRow {
  key: string;
  grade: string;
  term: string;
  unit: string;
  lesson: string;
  count: number;
  sources: string[];
  sourceOrigin: 'bank' | 'library' | 'expected';
}

export interface BankCoverageReport {
  totalQuestions: number;
  byGrade: [string, number][];
  byTerm: [string, number][];
  byMonth: [string, number][];
  byUnit: [string, number][];
  byLesson: CoverageLessonRow[];
  bySource: [string, number][];
  byType: [string, number][];
  emptyLessons: CoverageLessonRow[];
  lowLessons: CoverageLessonRow[];
  missingMetadata: {
    noGrade: number;
    noTerm: number;
    noMonth: number;
    noUnit: number;
    noLesson: number;
    noSource: number;
    noPage: number;
  };
}

function parseExpectedLessonLine(line: string): { grade: string; term: string; unit: string; lesson: string } | null {
  const clean = line.trim();
  if (!clean) return null;
  const parts = clean.split(/\s*[|،/]\s*/).map(p => p.trim()).filter(Boolean);
  if (parts.length >= 4) {
    return { grade: parts[0], term: parts[1], unit: parts[2], lesson: parts.slice(3).join(' · ') };
  }
  if (parts.length === 3) {
    return { grade: parts[0], term: '', unit: parts[1], lesson: parts[2] };
  }
  if (parts.length === 2) {
    return { grade: '', term: '', unit: parts[0], lesson: parts[1] };
  }
  return { grade: '', term: '', unit: '', lesson: parts[0] };
}

export function computeBankCoverageReport(
  items: BankQuestion[],
  libraryQuizzes: any[] = [],
  expectedLessonsRaw: string = '',
  lowThreshold: number = 5,
  filterGrade: string = '',
  filterTerm: string = ''
): BankCoverageReport {
  const byGrade = new Map<string, number>();
  const byTerm = new Map<string, number>();
  const byMonth = new Map<string, number>();
  const byUnit = new Map<string, number>();
  const bySource = new Map<string, number>();
  const byType = new Map<string, number>();
  const lessonMap = new Map<string, CoverageLessonRow & { sourceSet: Set<string> }>();
  const normLessonNamesInBank = new Set<string>();

  const missingMetadata = {
    noGrade: 0,
    noTerm: 0,
    noMonth: 0,
    noUnit: 0,
    noLesson: 0,
    noSource: 0,
    noPage: 0,
  };

  let scopedTotal = 0;

  for (const i of items) {
    if (filterGrade && i.grade !== filterGrade) continue;
    if (filterTerm && i.term !== filterTerm) continue;
    scopedTotal++;

    const g = i.grade || 'بدون صف';
    const t = i.term || 'بدون ترم';
    const m = i.month || 'بدون شهر';
    const u = i.unit || 'بدون وحدة';
    const l = i.lesson || 'بدون درس';
    const src = i.source || 'غير محدد';

    if (!i.grade) missingMetadata.noGrade++;
    if (!i.term) missingMetadata.noTerm++;
    if (!i.month) missingMetadata.noMonth++;
    if (!i.unit) missingMetadata.noUnit++;
    if (!i.lesson) missingMetadata.noLesson++;
    if (!i.source) missingMetadata.noSource++;
    if (!i.page) missingMetadata.noPage++;

    byGrade.set(g, (byGrade.get(g) || 0) + 1);
    byTerm.set(t, (byTerm.get(t) || 0) + 1);
    byMonth.set(m, (byMonth.get(m) || 0) + 1);
    byUnit.set(`${g} · ${u}`, (byUnit.get(`${g} · ${u}`) || 0) + 1);
    bySource.set(src, (bySource.get(src) || 0) + 1);
    byType.set(i.type || 'غير محدد', (byType.get(i.type || 'غير محدد') || 0) + 1);

    const lessonKey = `${normalizeTextForIndex(g)}|${normalizeTextForIndex(t)}|${normalizeTextForIndex(u)}|${normalizeTextForIndex(l)}`;
    if (i.lesson) {
      normLessonNamesInBank.add(normalizeTextForIndex(i.lesson));
    }

    const existing = lessonMap.get(lessonKey);
    if (existing) {
      existing.count++;
      existing.sourceSet.add(src);
    } else {
      lessonMap.set(lessonKey, {
        key: lessonKey,
        grade: g,
        term: t,
        unit: u,
        lesson: l,
        count: 1,
        sources: [src],
        sourceSet: new Set([src]),
        sourceOrigin: 'bank',
      });
    }
  }

  const byLesson: CoverageLessonRow[] = Array.from(lessonMap.values())
    .map(({ sourceSet, ...rest }) => ({
      ...rest,
      sources: Array.from(sourceSet),
    }))
    .sort((a, b) => `${a.grade} ${a.unit} ${a.lesson}`.localeCompare(`${b.grade} ${b.unit} ${b.lesson}`, 'ar'));

  const lowLessons = byLesson.filter(
    row => row.lesson !== 'بدون درس' && row.count > 0 && row.count < lowThreshold
  );

  // Detect 0-question (empty) lessons from expected curriculum lines + saved Library quizzes
  const emptyLessons: CoverageLessonRow[] = [];
  const seenEmptyKey = new Set<string>();

  const tryRegisterExpected = (
    grade: string,
    term: string,
    unit: string,
    lesson: string,
    origin: 'library' | 'expected'
  ) => {
    const cleanLesson = lesson.trim();
    if (!cleanLesson) return;
    if (filterGrade && grade && grade !== filterGrade) return;
    if (filterTerm && term && term !== filterTerm) return;

    const normL = normalizeTextForIndex(cleanLesson);
    if (!normL) return;

    // Check exact hierarchy match first, or matching lesson name if grade/unit omitted
    const exactMatch = byLesson.some(
      row =>
        normalizeTextForIndex(row.lesson) === normL &&
        (!grade || row.grade === 'بدون صف' || normalizeTextForIndex(row.grade) === normalizeTextForIndex(grade)) &&
        (!term || row.term === 'بدون ترم' || normalizeTextForIndex(row.term) === normalizeTextForIndex(term))
    );
    if (exactMatch || (!grade && !unit && normLessonNamesInBank.has(normL))) return;

    const key = `${normalizeTextForIndex(grade)}|${normalizeTextForIndex(term)}|${normalizeTextForIndex(unit)}|${normL}`;
    if (seenEmptyKey.has(key)) return;
    seenEmptyKey.add(key);

    emptyLessons.push({
      key,
      grade: grade || 'عام',
      term: term || '—',
      unit: unit || '—',
      lesson: cleanLesson,
      count: 0,
      sources: [],
      sourceOrigin: origin,
    });
  };

  for (const line of String(expectedLessonsRaw || '').split(/\r?\n/)) {
    const parsed = parseExpectedLessonLine(line);
    if (parsed) {
      tryRegisterExpected(parsed.grade, parsed.term, parsed.unit, parsed.lesson, 'expected');
    }
  }

  for (const quiz of libraryQuizzes) {
    if (!quiz || typeof quiz !== 'object') continue;
    const meta = quiz.meta && typeof quiz.meta === 'object' ? quiz.meta : {};
    const qGrade = String(quiz.grade || meta.grade || '').trim();
    const qTerm = String(quiz.term || meta.term || '').trim();
    const qUnit = String(quiz.unit || meta.unit || '').trim();
    const qLesson = String(quiz.lesson || meta.lesson || '').trim();
    if (qLesson) {
      tryRegisterExpected(qGrade, qTerm, qUnit, qLesson, 'library');
    }
  }

  return {
    totalQuestions: scopedTotal,
    byGrade: Array.from(byGrade.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar')),
    byTerm: Array.from(byTerm.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar')),
    byMonth: Array.from(byMonth.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar')),
    byUnit: Array.from(byUnit.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar')),
    byLesson,
    bySource: Array.from(bySource.entries()).sort((a, b) => b[1] - a[1]),
    byType: Array.from(byType.entries()).sort((a, b) => b[1] - a[1]),
    emptyLessons,
    lowLessons,
    missingMetadata,
  };
}

export function formatCoverageReportText(
  report: BankCoverageReport,
  lowThreshold: number,
  typeLabelMap: Record<string, string> = {}
): string {
  const lines: string[] = [];
  lines.push('=== تقرير التغطية والنقص — بنك الأسئلة ===');
  lines.push(`التاريخ: ${new Date().toLocaleString('ar-EG')}`);
  lines.push(`إجمالي الأسئلة في النطاق: ${report.totalQuestions}`);
  lines.push('');

  const addSection = (title: string, pairs: [string, number][], mapKey?: (k: string) => string) => {
    lines.push(`--- ${title} ---`);
    if (pairs.length === 0) {
      lines.push('لا توجد بيانات');
    } else {
      for (const [k, v] of pairs) {
        lines.push(`• ${mapKey ? mapKey(k) : k}: ${v}`);
      }
    }
    lines.push('');
  };

  addSection('حسب الصف', report.byGrade);
  addSection('حسب الترم', report.byTerm);
  addSection('حسب الشهر', report.byMonth);
  addSection('حسب الوحدة', report.byUnit);
  addSection('حسب المصدر', report.bySource);
  addSection('حسب النمط', report.byType, k => typeLabelMap[k] || k);

  lines.push(`--- حسب الدرس (${report.byLesson.length}) ---`);
  for (const row of report.byLesson) {
    lines.push(`• ${row.grade} | ${row.term} | ${row.unit} | ${row.lesson}: ${row.count} (${row.sources.join('، ')})`);
  }
  lines.push('');

  lines.push(`--- دروس فارغة (0 سؤال): ${report.emptyLessons.length} ---`);
  if (report.emptyLessons.length === 0) {
    lines.push('لا توجد دروس فارغة مسجلة');
  } else {
    for (const row of report.emptyLessons) {
      lines.push(`• [فارغ 0] ${row.grade} | ${row.term} | ${row.unit} | ${row.lesson}`);
    }
  }
  lines.push('');

  lines.push(`--- دروس قليلة الأسئلة (أقل من ${lowThreshold}): ${report.lowLessons.length} ---`);
  if (report.lowLessons.length === 0) {
    lines.push('لا توجد دروس أقل من الحد المحدد');
  } else {
    for (const row of report.lowLessons) {
      lines.push(`• [${row.count} سؤال] ${row.grade} | ${row.term} | ${row.unit} | ${row.lesson}`);
    }
  }
  lines.push('');

  lines.push('--- نواقص حقول التصنيف والمصدر ---');
  lines.push(
    `بدون صف: ${report.missingMetadata.noGrade} | بدون ترم: ${report.missingMetadata.noTerm} | بدون شهر: ${report.missingMetadata.noMonth} | بدون وحدة: ${report.missingMetadata.noUnit} | بدون درس: ${report.missingMetadata.noLesson} | بدون مصدر: ${report.missingMetadata.noSource} | بدون رقم صفحة: ${report.missingMetadata.noPage}`
  );

  return lines.join('\n');
}

export function getSampleBankJsonTemplate(): string {
  return JSON.stringify(
    {
      grade: 'الرابع الابتدائي',
      term: 'الترم الأول',
      month: 'أكتوبر',
      unit: 'الوحدة الأولى: الأنظمة الحية',
      lesson: 'التكيف والبقاء',
      source: 'كتاب',
      page: 12,
      questions: [
        {
          type: 'mcq',
          question: 'يمتلك البطريق طبقات كثيفة من الدهون وفراء دافئ للتكيف في البيئة:',
          choices: ['الصحراوية الحارة', 'القطبية الباردة', 'الغابات المطيرة', 'المياه المالحة'],
          answer: 'القطبية الباردة',
          source: 'كتاب',
          page: 12,
          explanation: 'تساعد طبقة الدهون على عزل جسم البطريق وحفظ حرارته.',
        },
        {
          type: 'truefalse',
          question: 'تتحول أقدام حرباء النمر إلى شكل حرف V لتساعدها على الالتصاق بفروع الأشجار.',
          answer: 'صواب',
          source: 'تقييمات',
          page: 4,
        },
      ],
    },
    null,
    2
  );
}


