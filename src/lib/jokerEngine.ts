/**
 * محرك سؤال الجوكر الاستراتيجي (Joker Question Engine) + مانع تكرار الأسئلة الصارم
 * - يمنع تكرار أي سؤال نهائياً سواء داخل الاختبار أو بين الأسئلة العادية وأسئلة الجوكر أو عند الاستبدال.
 * - يختار أسئلة الجوكر من نهاية بنك الأسئلة غير المستهلكة بترتيب عكسي (من آخر المصفوفة نحو الداخل)
 *   بينما تتقدم الأسئلة العادية من أول المصفوفة، فلا يتقاطع المساران أبداً.
 * - يوفر دالة استبدال/تخطي وحذف السؤال في مكانه (In-Place Swap & Delete) دون إرجاع المؤشر للأسئلة المجابة سابقاً.
 */
import { recordDeferredNotice } from './deferredNotices';

const QUESTION_PREFIX_REGEX =
  /^(?:اختر الاجابه الصحيحه مما بين القوسين|اختر الاجابه الصحيحه|اختر الصواب|ضع علامه صح او خطا امام العبارات الاتيه|ضع علامه صح او خطا|ضع علامه صواب او خطا|صواب ام خطا|صح ام خطا|اكمل العبارات الاتيه بما يناسبها|اكمل العبارات الاتيه|اكمل ما ياتي|اكتب المصطلح العلمي الدال علي كل عباره|اكتب المصطلح العلمي الدال علي|اكتب المصطلح العلمي|ما المقصود بكل من|ما المقصود ب|عرف ما ياتي|عرف كل مما ياتي|عرف|علل لما ياتي|علل لما يلي|علل|بم تفسر|اذكر السبب العلمي|فسر علميا|ماذا يحدث عند|ماذا يحدث في الحالات الاتيه|ماذا يحدث لو|ما النتائج المترتبه علي|استخرج الكلمه غير المناسبه ثم اذكر الرابط|استخرج الكلمه غير المناسبه|صوب ما تحته خط|صوب ما بين القوسين|احسب|قارن بين|س\s*\d+|سؤال\s*\d+)[:\s\-–—،.]*/i;

const ARABIC_STOP_WORDS = new Set([
  'في', 'من', 'علي', 'على', 'الي', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك',
  'التي', 'الذي', 'الذين', 'اللذان', 'اللتان', 'ان', 'أن', 'إن', 'ما', 'هو', 'هي',
  'هم', 'هن', 'كل', 'اي', 'أي', 'مما', 'ياتي', 'يأتي', 'يلي', 'الاتيه', 'الآتية',
  'تكون', 'يكون', 'عند', 'عندما', 'بين', 'او', 'أو', 'ثم', 'لا', 'لم', 'لن', 'قد',
  'تم', 'كان', 'كانت', 'حسب', 'خلال', 'حيث', 'بها', 'به', 'له', 'لها', 'منها', 'منه',
  'عباره', 'عبارة', 'جمله', 'جملة', 'سؤال', 'اجابه', 'إجابة', 'صحيحه', 'صحيحة',
]);

export function normalizeArabicText(raw: string): string {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\(\s*\.+\s*\)|\.{2,}|_{2,}|…/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCoreStem(rawQuestion: string): string {
  let norm = normalizeArabicText(rawQuestion);
  for (let i = 0; i < 3; i++) {
    const next = norm
      .replace(/^\d+[\s\-–—.):]+/, '')
      .replace(QUESTION_PREFIX_REGEX, '')
      .trim();
    if (next === norm) break;
    norm = next;
  }
  return norm.replace(/[^\w\u0621-\u064A\s]/gi, ' ').replace(/\s+/g, ' ').trim();
}

function getStemTokens(rawQuestion: string): string[] {
  const stem = extractCoreStem(rawQuestion);
  if (!stem) return [];
  return stem
    .split(/\s+/)
    .map(w => w.replace(/^ال/, ''))
    .filter(w => w.length >= 2 && !ARABIC_STOP_WORDS.has(w));
}

function computeJaccard(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function isJokerEligible(q: any): boolean {
  if (!q) return false;
  const type = String(q.type || '').toLowerCase();
  const text = String(q.question || '').trim();

  if (
    type === 'reason' ||
    type === 'results' ||
    type === 'Essay' ||
    type === 'essay' ||
    type === 'compare' ||
    type === 'prove' ||
    type === 'what_happens' ||
    type === 'define' ||
    type === 'extract_odd' ||
    type === 'classify' ||
    type === 'order' ||
    type === 'match'
  ) {
    return true;
  }

  if (
    /^(علل|بم تفسر|اذكر السبب|فسر|ما النتائج|ماذا يحدث|قارن|برهن|دلل|استخرج الكلمة|صنف|ما المقصود|عرف)/.test(
      text
    )
  ) {
    return true;
  }

  if (text.length >= 65) {
    return true;
  }

  return false;
}

// Track questions that were explicitly swapped out or drawn as Joker during the current session
const swappedOutQuestionKeys = new Set<string>();
const consumedSessionQuestions: any[] = [];
// Track questions permanently deleted during the active quiz session
const deletedQuestionKeys = new Set<string>();
const deletedQuestionObjects: any[] = [];
let trackedQuizId: string | null = null;
// Read-only reference to active regular questions array (never mutated in place)
let activeRegularListRef: readonly any[] | null = null;

export function resetDeletedQuestionsTracker(quizId?: string | null) {
  const nextId = quizId ? String(quizId) : null;
  if (nextId !== trackedQuizId) {
    deletedQuestionKeys.clear();
    deletedQuestionObjects.length = 0;
    trackedQuizId = nextId;
  }
}

export function registerActiveRegularList(list: any[]) {
  activeRegularListRef = list;
}

export function getQuestionKey(q: any): string {
  if (!q) return '';
  if (typeof q === 'string') {
    return extractCoreStem(q).replace(/\s+/g, '') || normalizeArabicText(q);
  }
  const type = String(q.type || '').toLowerCase();
  if (type === 'oddoneout' && Array.isArray(q.choices) && q.choices.length > 0) {
    const chKey = q.choices.map((c: any) => normalizeArabicText(String(c)).replace(/\s+/g, '')).sort().join('|');
    return `oddoneout:${chKey}`;
  }
  const stem = extractCoreStem(String(q.question || '')).replace(/\s+/g, '');
  if (stem.length >= 8) return stem;
  return normalizeArabicText(String(q.question || q.id || JSON.stringify(q))).replace(/\s+/g, '');
}

export function isSameQuestion(a: any, b: any): boolean {
  if (!a || !b) return false;
  if (a === b) return true;

  const isObjA = typeof a === 'object';
  const isObjB = typeof b === 'object';

  if (isObjA && isObjB && a.id && b.id && String(a.id) === String(b.id)) {
    return true;
  }

  const textA = isObjA ? String(a.question || '') : String(a);
  const textB = isObjB ? String(b.question || '') : String(b);
  if (!textA || !textB) return false;

  const typeA = isObjA ? String(a.type || '').toLowerCase() : '';
  const typeB = isObjB ? String(b.type || '').toLowerCase() : '';

  if (typeA === 'oddoneout' && typeB === 'oddoneout' && isObjA && isObjB) {
    const chA = (Array.isArray(a.choices) ? a.choices : []).map((c: any) => normalizeArabicText(String(c)).replace(/\s+/g, ''));
    const chB = (Array.isArray(b.choices) ? b.choices : []).map((c: any) => normalizeArabicText(String(c)).replace(/\s+/g, ''));
    if (chA.length >= 3 && chB.length >= 3) {
      const overlap = chA.filter((c: string) => chB.includes(c)).length;
      return overlap >= 3;
    }
  }

  const cleanA = normalizeArabicText(textA).replace(/[^\w\u0621-\u064A]/gi, '');
  const cleanB = normalizeArabicText(textB).replace(/[^\w\u0621-\u064A]/gi, '');
  if (!cleanA || !cleanB) return false;
  if (cleanA === cleanB) return true;

  const stemA = extractCoreStem(textA).replace(/\s+/g, '');
  const stemB = extractCoreStem(textB).replace(/\s+/g, '');
  if (stemA.length >= 10 && stemA === stemB) {
    return true;
  }

  if (
    stemA.length >= 22 &&
    stemB.length >= 22 &&
    (stemA.includes(stemB) || stemB.includes(stemA))
  ) {
    return true;
  }

  const tokensA = getStemTokens(textA);
  const tokensB = getStemTokens(textB);
  if (tokensA.length >= 3 && tokensB.length >= 3) {
    const jaccard = computeJaccard(tokensA, tokensB);
    if (jaccard >= 0.65) return true;

    if (isObjA && isObjB && a.answer && b.answer) {
      const ansA = normalizeArabicText(String(a.answer)).replace(/[^\w\u0621-\u064A]/gi, '');
      const ansB = normalizeArabicText(String(b.answer)).replace(/[^\w\u0621-\u064A]/gi, '');
      const isBool = /^(صواب|صح|صحيحه|خطا|خاطيه)$/.test(ansA);
      if (!isBool && ansA.length >= 3 && ansA === ansB) {
        if (typeA === 'concept' && typeB === 'concept') return true;
        if (jaccard >= 0.45) return true;
      }
    }
  }

  return false;
}

export function deduplicateQuestionList<T = any>(questions: T[]): T[] {
  if (!Array.isArray(questions)) return [];
  const out: T[] = [];
  let dupes = 0;
  for (const q of questions) {
    if (!q || typeof q !== 'object' || !(q as any).question) continue;
    if (isQuestionDeleted(q)) continue;
    if (!out.some(existing => isSameQuestion(existing, q))) {
      out.push(q);
    } else {
      dupes++;
    }
  }
  if (dupes > 0) {
    recordDeferredNotice('dedupe_removed', dupes);
  }
  return out;
}

export function markQuestionDeleted(q: any) {
  if (!q) return;
  const k = getQuestionKey(q);
  if (k) {
    deletedQuestionKeys.add(k);
    swappedOutQuestionKeys.add(k);
  }
  if (q.id) {
    deletedQuestionKeys.add(String(q.id).trim());
    swappedOutQuestionKeys.add(String(q.id).trim());
  }
  if (q.question) {
    deletedQuestionKeys.add(String(q.question).trim());
    swappedOutQuestionKeys.add(String(q.question).trim());
  }
  if (!deletedQuestionObjects.some(d => isSameQuestion(d, q))) {
    deletedQuestionObjects.push(q);
  }
}

export function isQuestionDeleted(q: any): boolean {
  if (!q) return false;
  const k = getQuestionKey(q);
  const idKey = q.id ? String(q.id).trim() : '';
  const textKey = String(q.question || '').trim();
  if (
    (Boolean(k) && deletedQuestionKeys.has(k)) ||
    (Boolean(idKey) && deletedQuestionKeys.has(idKey)) ||
    (Boolean(textKey) && deletedQuestionKeys.has(textKey))
  ) {
    return true;
  }
  return deletedQuestionObjects.some(d => isSameQuestion(d, q));
}

function isQuestionSwappedOrConsumed(q: any): boolean {
  if (!q) return false;
  const k = getQuestionKey(q);
  if (k && swappedOutQuestionKeys.has(k)) return true;
  if (q.id && swappedOutQuestionKeys.has(String(q.id).trim())) return true;
  return consumedSessionQuestions.some(c => isSameQuestion(c, q));
}

function markQuestionSwappedOrConsumed(q: any) {
  if (!q) return;
  const k = getQuestionKey(q);
  if (k) swappedOutQuestionKeys.add(k);
  if (q.id) swappedOutQuestionKeys.add(String(q.id).trim());
  if (!consumedSessionQuestions.some(c => isSameQuestion(c, q))) {
    consumedSessionQuestions.push(q);
  }
}

export function resetSwappedQuestionsTracker() {
  swappedOutQuestionKeys.clear();
  consumedSessionQuestions.length = 0;
}

/**
 * تقسيم أسئلة الاختبار عند بدء اللعبة:
 * - يزيل أي أسئلة مكررة أو متشابهة تماماً قبل بدء اللعبة.
 * - يضع أسئلة الجوكر في آخر regularQuestions، بينما يرتب jokerVault بترتيب عكسي من آخر عنصر في regularQuestions نحو الداخل
 *   بحيث يسحب الجوكر دائماً من أقصى نهاية المصفوفة بينما تتقدم الأسئلة العادية من أول المصفوفة (0, 1, 2...) فلا يتقاطعان أبداً.
 */
export function partitionQuestionsForGame(
  allQuestions: any[],
  teamCount: number = 4
): {
  regularQuestions: any[];
  jokerVault: any[];
} {
  resetSwappedQuestionsTracker();
  if (!Array.isArray(allQuestions) || allQuestions.length === 0) {
    return { regularQuestions: [], jokerVault: [] };
  }

  const questions = deduplicateQuestionList(allQuestions);
  if (questions.length === 0) {
    return { regularQuestions: [], jokerVault: [] };
  }

  const eligibleIndices: number[] = [];
  const otherIndices: number[] = [];

  questions.forEach((q, idx) => {
    if (q.isJoker || isJokerEligible(q)) {
      eligibleIndices.push(idx);
    } else {
      otherIndices.push(idx);
    }
  });

  const targetJokerCount = Math.min(
    Math.max(teamCount, 4),
    questions.length
  );

  const chosenJokerIndices: number[] = [];
  const eligibleCopy = [...eligibleIndices];

  while (chosenJokerIndices.length < targetJokerCount && eligibleCopy.length > 0) {
    const pick = Math.floor(Math.random() * eligibleCopy.length);
    chosenJokerIndices.push(eligibleCopy.splice(pick, 1)[0]);
  }

  const otherCopy = [...otherIndices];
  while (chosenJokerIndices.length < targetJokerCount && otherCopy.length > 0) {
    chosenJokerIndices.push(otherCopy.pop()!);
  }

  const jokerSet = new Set(chosenJokerIndices);
  const nonJokerQuestions: any[] = [];
  const jokerEligibleRegular: any[] = [];

  questions.forEach((q, idx) => {
    if (jokerSet.has(idx)) {
      jokerEligibleRegular.push(q);
    } else {
      nonJokerQuestions.push(q);
    }
  });

  // Put non-joker questions first, followed by joker-eligible questions at the very end
  const regularQuestions = [...nonJokerQuestions, ...jokerEligibleRegular];
  // Reverse jokerVault so drawJokerForTeam pulls from regularQuestions[N-1], regularQuestions[N-2], ...
  const jokerVault = [...jokerEligibleRegular]
    .reverse()
    .map(q => ({ ...q, isJoker: true }));

  activeRegularListRef = regularQuestions;

  return {
    regularQuestions: regularQuestions.length > 0 ? regularQuestions : questions,
    jokerVault: jokerVault.length > 0 ? jokerVault : [...questions].reverse().slice(0, Math.min(4, questions.length)).map(q => ({ ...q, isJoker: true })),
  };
}

/**
 * استبدال أو حذف السؤال الحالي في مكانه (In-Place Question Swap / Delete) بدون تكرار الأسئلة المجابة سابقاً:
 * - الأسئلة في المواقع (0 .. currentIndex - 1) تمت الإجابة عليها بالفعل ولن نرجع إليها أبداً.
 */
export function swapQuestionInList(
  currentList: any[],
  currentIndex: number,
  allMasterQuestions?: any[]
): {
  updatedList: any[];
  nextQuestion: any;
  newIndex: number;
} {
  if (!Array.isArray(currentList) || currentList.length === 0) {
    return { updatedList: [], nextQuestion: null, newIndex: 0 };
  }

  const safeIdx = Math.max(0, Math.min(currentIndex, currentList.length - 1));
  const currentQ = currentList[safeIdx];
  const currentIsDeleted = isQuestionDeleted(currentQ);

  markQuestionSwappedOrConsumed(currentQ);

  // 1. Check if allMasterQuestions has a reserve question not in currentList, not swapped/consumed, and not deleted
  if (Array.isArray(allMasterQuestions) && allMasterQuestions.length > 0) {
    const reserve = deduplicateQuestionList(allMasterQuestions).find(q => {
      const inCurrentList = currentList.some(item => isSameQuestion(item, q));
      return !inCurrentList && !isQuestionSwappedOrConsumed(q) && !isQuestionDeleted(q);
    });
    if (reserve) {
      const updated = currentList.filter((item, idx) => idx === safeIdx || !isQuestionDeleted(item));
      const targetIdx = Math.min(safeIdx, Math.max(0, updated.length - 1));
      updated[targetIdx] = reserve;
      activeRegularListRef = updated;
      return {
        updatedList: updated,
        nextQuestion: reserve,
        newIndex: targetIdx,
      };
    }
  }

  // 2. Look in the unplayed tail of currentList (safeIdx + 1 .. end) for a question not yet swapped/consumed and not deleted
  for (let i = safeIdx + 1; i < currentList.length; i++) {
    const candidate = currentList[i];
    if (!isQuestionSwappedOrConsumed(candidate) && !isQuestionDeleted(candidate)) {
      const updated = [...currentList];
      const [removed] = updated.splice(safeIdx, 1);
      if (!currentIsDeleted && !isQuestionDeleted(removed)) {
        updated.push(removed);
      }
      const cleanUpdated = updated.filter(item => !isQuestionDeleted(item));
      const nextIdx = Math.min(safeIdx, Math.max(0, cleanUpdated.length - 1));
      activeRegularListRef = cleanUpdated;
      return {
        updatedList: cleanUpdated,
        nextQuestion: cleanUpdated[nextIdx] || null,
        newIndex: nextIdx,
      };
    }
  }

  // 3. Rotate ONLY the unplayed tail (never touching 0 .. safeIdx - 1!)
  if (safeIdx + 1 < currentList.length) {
    const updated = [...currentList];
    const [removed] = updated.splice(safeIdx, 1);
    if (!currentIsDeleted && !isQuestionDeleted(removed)) {
      updated.push(removed);
    }
    const cleanUpdated = updated.filter(item => !isQuestionDeleted(item));
    const nextIdx = Math.min(safeIdx, Math.max(0, cleanUpdated.length - 1));
    activeRegularListRef = cleanUpdated;
    return {
      updatedList: cleanUpdated,
      nextQuestion: cleanUpdated[nextIdx] || null,
      newIndex: nextIdx,
    };
  }

  // 4. Fallback if safeIdx is the very last item in the array:
  if (currentIsDeleted) {
    const cleanUpdated = currentList.filter((item, idx) => idx !== safeIdx && !isQuestionDeleted(item));
    const nextIdx = Math.max(0, cleanUpdated.length - 1);
    activeRegularListRef = cleanUpdated;
    return {
      updatedList: cleanUpdated,
      nextQuestion: cleanUpdated[nextIdx] || null,
      newIndex: nextIdx,
    };
  }

  return {
    updatedList: currentList,
    nextQuestion: currentQ,
    newIndex: safeIdx,
  };
}

/**
 * سحب سؤال جوكر فريد ومخصص لفريق من صندوق الجوكر المحجوز
 * مع تجنب أي سؤال ظهر بالفعل في المسار العادي أو كجوكر سابق أو تم حذفه،
 * وحذفه تلقائياً من ذيل قائمة الأسئلة العادية حتى لا يظهر لاحقاً كسؤال عادي.
 */
export function drawJokerForTeam(
  jokerVault: any[],
  usedVaultIndices: Set<number> | number[] = new Set(),
  alreadyPlayedQuestions: any[] = []
): { question: any; vaultIndex: number } | null {
  if (!Array.isArray(jokerVault) || jokerVault.length === 0) return null;
  const usedSet = usedVaultIndices instanceof Set ? usedVaultIndices : new Set(usedVaultIndices);
  const playedList = Array.isArray(alreadyPlayedQuestions) ? alreadyPlayedQuestions : [];

  const wasAlreadyPlayed = (candidate: any) =>
    playedList.some(p => isSameQuestion(p, candidate)) ||
    isQuestionSwappedOrConsumed(candidate) ||
    isQuestionDeleted(candidate);

  const finalizeSelection = (chosenQ: any, vaultIndex: number) => {
    markQuestionSwappedOrConsumed(chosenQ);
    // Keep activeRegularListRef immutable (never splice React state arrays in place);
    // markQuestionSwappedOrConsumed guarantees swap/draw helpers skip this question.
    return { question: { ...chosenQ, isJoker: true }, vaultIndex };
  };

  // First pass: unused in vault AND not played in regular questions AND not swapped/consumed AND not deleted
  for (let i = 0; i < jokerVault.length; i++) {
    const q = jokerVault[i];
    if (!usedSet.has(i) && !wasAlreadyPlayed(q)) {
      return finalizeSelection(q, i);
    }
  }

  // Second pass: check activeRegularListRef from the very end backwards for any unplayed question
  if (Array.isArray(activeRegularListRef) && activeRegularListRef.length > 0) {
    for (let i = activeRegularListRef.length - 1; i >= 0; i--) {
      const candidate = activeRegularListRef[i];
      if (!wasAlreadyPlayed(candidate)) {
        return finalizeSelection(candidate, jokerVault.length + i);
      }
    }
  }

  // Third pass: unused in vault and not in playedList and not deleted
  for (let i = 0; i < jokerVault.length; i++) {
    const q = jokerVault[i];
    if (!usedSet.has(i) && !playedList.some(p => isSameQuestion(p, q)) && !isQuestionDeleted(q)) {
      return finalizeSelection(q, i);
    }
  }

  return null;
}
