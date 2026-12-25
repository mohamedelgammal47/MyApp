import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { useSettings, useQuizSession, useAudio } from '../store';
import { MEDIA, interactionMode, parseComparisonTable, QUESTION_TYPES, LEGACY_TYPE_MAP, detectQuestionType, isFalseAnswerString, REPLACE_BRACKET_STEM_REGEX, extractWrongBracketTerm } from '../appData';
import { Btn, Icon } from './ui';
import Confetti from './Confetti';
import { ChoiceGrid, MultiChoiceGrid, MatchBoard } from './interactions';
import { FormattedText, getAdaptiveFontSize } from '../lib/formatScientific';
import { ProgressiveQuestionText } from './ProgressiveQuestionText';
import { TeamPenaltyPopover, TeamPenalty } from './TeamPenaltyPopover';
import { useScrollDrag } from '../lib/useScrollDrag';
import { getQuestionKey, isSameQuestion, markQuestionDeleted } from '../lib/jokerEngine';
import { updateQuiz } from '../quizApi';
import { QuestionTimerDisplay, QuestionTimerHandle } from './QuestionTimerDisplay';
import { findSimilarQuestionInBankOrLibrary } from '../lib/questionBank';
import { ImageLightbox } from './ImageLightbox';
import { recordDeferredNotice } from '../lib/deferredNotices';
import { GameplayHeaderPortal } from './GameplayHeaderPortal';

export interface QuestionStageTeam {
  id?: string;
  name: string;
  score?: number;
  color?: string;
  penalty?: TeamPenalty;
  usedJoker?: boolean;
  streak?: number;
  eliminated?: boolean;
}

export default function QuestionStage({
  question,
  onFinish,
  finishLabel = 'السؤال التالي',
  timer = 60,
  badge,
  progress = null,
  onSwapQuestion,
  onPrevQuestion,
  onDeleteQuestion,
  teams,
  onSetPenalty,
  onAdjustScore,
  onAdjustStreak,
  onReviveTeam,
  onExpelTeam,
  activeTeamIndex,
  isJoker = false,
  disableTimer = false,
  autoAdvance,
  autoAdvanceDelay,
  onEndQuiz,
  skipSessionTracking = false,
  deferCorrectReveal = false,
  onTransferQuestion,
  eliminatedChoiceIndices,
  timerBoost,
  isSimilarModal = false,
  headerExtra,
}: {
  question: any;
  onFinish?: (res: 'correct' | 'wrong' | 'skip', isJoker?: boolean) => void;
  finishLabel?: string;
  timer?: number;
  badge?: string;
  progress?: number | null;
  onSwapQuestion?: () => void;
  onPrevQuestion?: () => void;
  onDeleteQuestion?: () => void;
  teams?: QuestionStageTeam[];
  onSetPenalty?: (teamIdOrIndex: string | number, penalty: TeamPenalty) => void;
  onAdjustScore?: (teamIdOrIndex: string | number, delta: number) => void;
  onAdjustStreak?: (teamIdOrIndex: string | number, delta: number) => void;
  onReviveTeam?: (teamIdOrIndex: string | number) => void;
  onExpelTeam?: (teamIdOrIndex: string | number) => void;
  activeTeamIndex?: number;
  isJoker?: boolean;
  disableTimer?: boolean;
  autoAdvance?: boolean;
  autoAdvanceDelay?: number;
  onEndQuiz?: () => void;
  skipSessionTracking?: boolean;
  deferCorrectReveal?: boolean;
  onTransferQuestion?: (currentQ: any) => void;
  eliminatedChoiceIndices?: number[];
  timerBoost?: { nonce: number; seconds: number } | null;
  isSimilarModal?: boolean;
  headerExtra?: React.ReactNode;
}) {
  const { settings, update, touchLocked, setTouchLocked } = useSettings();
  const { activeQuiz, setActiveQuiz, recordQuestionResult } = useQuizSession();
  const { playSfx, playPraise, stopPraise, setMusicDucked } = useAudio();
  const activeTimer = disableTimer
    ? 0
    : (typeof settings?.quizTimer === 'number' && (settings.quizTimer > 0 || settings.explicitZeroTimer)
        ? settings.quizTimer
        : (typeof timer === 'number' && timer > 0 ? timer : 45));

  // Normalize and auto-heal question while strictly preserving valid explicit question types
  const q = useMemo(() => {
    if (!question) return question;
    const detectedType = detectQuestionType(question);
    const ans = String(question.answer || '').trim();
    const isReplaceStem =
      question.type === 'replace_bracket' ||
      detectedType === 'replace_bracket' ||
      REPLACE_BRACKET_STEM_REGEX.test(String(question.question || '').trim());

    if (isReplaceStem) {
      const rawChoices = Array.isArray(question.choices) ? question.choices : [];
      const isBogusTFChoices =
        rawChoices.length === 2 &&
        rawChoices.every((c: string) =>
          /^(صواب|صح|صحيحة|نعم|true|خطأ|خاطئة|غير\s*صحيحة|غلط|لا|false)$/i.test(String(c).trim())
        );
      const cleanReplaceAns = ans
        .replace(/^\s*(?:العبارة\s*)?(?:خطأ|خاطئة|غلط|false)\s*[,،:؛\-–—|]*\s*(?:و?التصويب|و?الصواب|و?الصحيح|و?الإجابة(?:\s*الصحيحة)?)\s*[:：\-]?\s*/i, '')
        .replace(/^\s*(?:التصويب|الصواب|الكلمة الصحيحة|الإجابة الصحيحة)\s*[:：\-]?\s*/i, '')
        .trim();
      const fixedAnswer =
        cleanReplaceAns && !/^(?:خطأ|خاطئة|غلط|false)$/i.test(cleanReplaceAns)
          ? cleanReplaceAns
          : String(question.explanation || '').replace(/^\s*(?:التصويب|الصواب)\s*[:：\-]?\s*/i, '').trim() || ans;
      return {
        ...question,
        type: 'replace_bracket',
        choices: isBogusTFChoices ? [] : rawChoices,
        answer: fixedAnswer,
      };
    }

    const isAnsTF = /^(صواب|صح|صحيحة|نعم|true|خطأ|خاطئة|غير\s*صحيحة|غلط|لا|false)(\s*[,،:؛\-|].*)?$/i.test(ans);
    const hasTFChoices = Array.isArray(question.choices) && question.choices.length === 2 && question.choices.every((c: string) => /^(صواب|صح|صحيحة|نعم|true|خطأ|خاطئة|غير\s*صحيحة|غلط|لا|false)$/i.test(String(c).trim()));
    
    if (question.type === 'truefalse' || hasTFChoices || (detectedType === 'truefalse' && (!Array.isArray(question.choices) || question.choices.length <= 2) && isAnsTF)) {
      const choices = Array.isArray(question.choices) && question.choices.length === 2 ? question.choices : ['صواب', 'خطأ'];
      const fixedAns = isFalseAnswerString(ans) ? 'خطأ' : 'صواب';
      const extraCorrection = ans.replace(/^(صواب|صح|صحيحة|نعم|true|خطأ|خاطئة|غير\s*صحيحة|غلط|لا|false)\s*[,،:؛\-|]*\s*/i, '').trim();
      return {
        ...question,
        type: 'truefalse',
        choices,
        answer: question.answer ? fixedAns : 'صواب',
        explanation: question.explanation || extraCorrection || '',
      };
    }

    // For oddoneout, if answer includes the scientific link ("الرابط بين باقي الكلمات"), ensure it's shown in explanation after answering
    if (question.type === 'oddoneout' || detectedType === 'oddoneout') {
      return {
        ...question,
        type: 'oddoneout',
        explanation: question.explanation || (ans.includes('|') || ans.includes('الرابط') ? ans : ''),
      };
    }

    // Preserve explicit valid types (especially mcq, multi, replace_bracket, reorder, matching, classify, causeeffect)
    let currentType = question.type;
    if (!currentType || currentType === 'open' || !QUESTION_TYPES.some(t => t.id === currentType)) {
      currentType = detectedType;
    } else if (currentType === 'analysis' && (!Array.isArray(question.choices) || question.choices.length < 2)) {
      currentType = detectedType;
    }

    return {
      ...question,
      type: currentType,
    };
  }, [question]);

  const [revealed, setRevealed] = useState(false);
  const [status, setStatus] = useState<'correct' | 'wrong' | null>(null);
  const [burst, setBurst] = useState(0);
  const [paused, setPaused] = useState(false);
  const [forceReveal, setForceReveal] = useState(0);
  const [attemptNonce, setAttemptNonce] = useState(0);
  const localJoker = isJoker;
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [revealSkipped, setRevealSkipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [activeSimilarQ, setActiveSimilarQ] = useState<any | null>(null);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [headerSlotEl, setHeaderSlotEl] = useState<HTMLElement | null>(() =>
    !isSimilarModal && typeof document !== 'undefined'
      ? document.getElementById('gameplay-question-slot')
      : null
  );
  const [overflowPromotedToHeader, setOverflowPromotedToHeader] = useState(false);

  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<QuestionTimerHandle | null>(null);
  const advanceRef = useRef<any>(null);
  const clapRef = useRef<any>(null);
  const feedbackTimeoutsRef = useRef<any[]>([]);
  const resolved = useRef(false);
  const timedOut = useRef(false);

  const clearFeedbackTimeouts = () => {
    feedbackTimeoutsRef.current.forEach(t => clearTimeout(t));
    feedbackTimeoutsRef.current = [];
  };

  const mode = q ? interactionMode(q) : 'written';
  const isRevealEffectActive = Boolean(settings.questionRevealEffect && !settings.reduceMotion);
  const effectiveRevealActive = isRevealEffectActive && !revealSkipped;
  const currentSpeed = (settings.revealSpeed || 'medium') as 'serene' | 'calm' | 'medium';
  const hasImageStem = Boolean(q?.imageUrl) && !isSimilarModal;

  useLayoutEffect(() => {
    if (isSimilarModal) {
      setHeaderSlotEl(null);
      return;
    }
    const syncSlot = () => {
      setHeaderSlotEl(document.getElementById('gameplay-question-slot'));
    };
    syncSlot();
    window.addEventListener('qm:gameplay-slot-ready', syncSlot);
    return () => window.removeEventListener('qm:gameplay-slot-ready', syncSlot);
  }, [isSimilarModal]);

  const isStageAnswered = status !== null || (mode === 'written' && revealed);
  const movedStemToHeader = Boolean(headerSlotEl && (hasImageStem || overflowPromotedToHeader));
  const useHeaderPortal = Boolean(!isSimilarModal && headerSlotEl);

  // Reset stage overflow promotion when question resets or changes
  useEffect(() => {
    setOverflowPromotedToHeader(false);
  }, [q, attemptNonce]);

  // Detect vertical overflow for non-image questions (especially after answering when explanation / model answer / match summary / similar button appear)
  // and promote the stem cleanly into the Header slot to reclaim vertical space for lower controls.
  useLayoutEffect(() => {
    if (isSimilarModal || hasImageStem || !headerSlotEl) return;
    const el = stageScrollRef.current;
    if (!el) return;

    const checkOverflow = () => {
      if (!el) return;
      if (el.scrollHeight > el.clientHeight + 3) {
        setOverflowPromotedToHeader(true);
      }
    };

    checkOverflow();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => checkOverflow());
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    isSimilarModal,
    hasImageStem,
    headerSlotEl,
    isStageAnswered,
    revealed,
    status,
    mode,
    q,
    settings?.questionZoom,
    settings?.fontScale,
    showHint,
  ]);
  
  // Calculate question reading duration so choices smoothly follow after words appear
  const questionWordCount = useMemo(() => {
    if (!q || !q.question) return 0;
    return String(q.question).trim().split(/\s+/).length;
  }, [q]);

  const { choicesStartDelay, choicesStagger } = useMemo(() => {
    if (!isRevealEffectActive) return { choicesStartDelay: 0, choicesStagger: 0.05 };
    
    // Stagger & delay according to configured speed
    if (currentSpeed === 'serene') {
      const start = Math.min(2.5, Math.max(0.6, questionWordCount * 0.16));
      return { choicesStartDelay: start, choicesStagger: 0.42 };
    } else if (currentSpeed === 'calm') {
      const start = Math.min(1.6, Math.max(0.4, questionWordCount * 0.11));
      return { choicesStartDelay: start, choicesStagger: 0.28 };
    } else {
      const start = Math.min(1.0, Math.max(0.25, questionWordCount * 0.07));
      return { choicesStartDelay: start, choicesStagger: 0.16 };
    }
  }, [isRevealEffectActive, currentSpeed, questionWordCount]);

  const prevQuestionPropRef = useRef(question);
  const questionNonceRef = useRef(0);
  if (prevQuestionPropRef.current !== question) {
    prevQuestionPropRef.current = question;
    questionNonceRef.current += 1;
  }

  useEffect(() => {
    setRevealed(false);
    setRevealSkipped(false);
    setStatus(null);
    setPaused(false);
    setForceReveal(0);
    setAttemptNonce(0);
    setShowHint(false);
    setActiveSimilarQ(null);
    setZoomImageUrl(null);
    resolved.current = false;
    timedOut.current = false;
    clearTimeout(advanceRef.current);
    clearTimeout(clapRef.current);
    clearFeedbackTimeouts();
    stopPraise();

    return () => {
      clearTimeout(advanceRef.current);
      clearTimeout(clapRef.current);
      clearFeedbackTimeouts();
    };
  }, [q, activeTimer, stopPraise]);

  const similarQ = useMemo(() => {
    if (isSimilarModal || status !== 'wrong' || !q) return null;
    const quizMeta = {
      id: activeQuiz?.id,
      grade: activeQuiz?.grade || activeQuiz?.meta?.grade,
      term: activeQuiz?.term || activeQuiz?.meta?.term,
      month: activeQuiz?.month || activeQuiz?.meta?.month,
      unit: activeQuiz?.unit || activeQuiz?.meta?.unit,
      lesson: activeQuiz?.lesson || activeQuiz?.meta?.lesson || activeQuiz?.name,
      name: activeQuiz?.name,
    };
    return findSimilarQuestionInBankOrLibrary(q, quizMeta, activeQuiz?.questions || []);
  }, [isSimilarModal, status, q, activeQuiz]);

  const renderSimilarQuestionButton = () => {
    if (isSimilarModal || status !== 'wrong' || !similarQ) return null;
    const compactAfter = Boolean(q?.imageUrl || overflowPromotedToHeader);
    return (
      <div className={`${compactAfter ? 'mt-1.5' : 'mt-3'} flex justify-center`}>
        <button
          type="button"
          onClick={() => {
            clearTimeout(advanceRef.current);
            timerRef.current?.stop();
            setActiveSimilarQ(similarQ);
          }}
          className="px-4 py-2 rounded-2xl surface2 border border-amber-500/60 hover:bg-amber-500 hover:text-slate-950 text-amber-400 font-display text-xs sm:text-sm font-black flex items-center gap-2 shadow-sm cursor-pointer active:scale-95 transition-colors duration-100"
          title="عرض سؤال شبيه من نفس الموضوع والنوع للتثبيت"
        >
          <Icon name="Sparkles" size={16} />
          <span>سؤال شبيه</span>
        </button>
      </div>
    );
  };

  // Duck background music softly while the question is being read, then restore automatically
  useEffect(() => {
    if (!q || status !== null) {
      setMusicDucked(false);
      return;
    }
    setMusicDucked(true);
    const readingMs = effectiveRevealActive
      ? Math.max(2000, Math.round((choicesStartDelay + 1.2) * 1000))
      : Math.min(5000, Math.max(2200, questionWordCount * 220));
    const t = setTimeout(() => {
      setMusicDucked(false);
    }, readingMs);
    return () => {
      clearTimeout(t);
      setMusicDucked(false);
    };
  }, [q, status, effectiveRevealActive, choicesStartDelay, questionWordCount, setMusicDucked]);

  useEffect(() => {
    if (timerBoost && timerBoost.nonce > 0 && timerBoost.seconds > 0) {
      timerRef.current?.addSeconds(timerBoost.seconds);
    }
  }, [timerBoost?.nonce]);

  const resolve = (correct: boolean) => {
    if (resolved.current) return;
    resolved.current = true;
    timerRef.current?.stop();
    setStatus(correct ? 'correct' : 'wrong');
    if (!skipSessionTracking && q) {
      recordQuestionResult(q, correct);
    }
    if (correct) {
      const wantPraise = Boolean(settings.voiceEnabled && (settings.praiseVoiceClips ?? false));
      const wantApplause = Boolean(settings.applauseEnabled ?? false);
      // Single audio signature per moment — never stack chime + applause + spoken praise
      if (wantPraise) {
        playPraise();
      } else if (wantApplause) {
        playSfx(MEDIA.applause);
      } else {
        playSfx(MEDIA.correct);
      }
      setBurst(b => b + 1);
    } else {
      playSfx(MEDIA.wrong);
    }
    const shouldAutoAdvance = autoAdvance !== undefined ? autoAdvance : (settings?.autoAdvance ?? false);
    if (shouldAutoAdvance) {
      const delay = autoAdvanceDelay ?? (correct ? 1050 : 1250);
      advanceRef.current = setTimeout(() => onFinish && onFinish(correct ? 'correct' : 'wrong', localJoker), delay);
    }
  };

  const handleTimerTimeout = useCallback(() => {
    if (timedOut.current || resolved.current) return;
    timedOut.current = true;
    if (!skipSessionTracking && q) {
      recordQuestionResult(q, false);
    }
    playSfx(MEDIA.timeup);
    setStatus('wrong');
    if (!deferCorrectReveal) {
      if (mode === 'written') {
        setRevealed(true);
      } else {
        setForceReveal(v => v + 1);
      }
    }
    const shouldAutoAdvance = autoAdvance !== undefined ? autoAdvance : (settings?.autoAdvance ?? false);
    if (shouldAutoAdvance) {
      advanceRef.current = setTimeout(() => onFinish && onFinish('wrong', localJoker), autoAdvanceDelay ?? 1250);
    }
  }, [q, mode, playSfx, onFinish, autoAdvance, autoAdvanceDelay, settings?.autoAdvance, localJoker, recordQuestionResult, skipSessionTracking, deferCorrectReveal]);

  if (!q) return null;

  const handleUndoEvaluation = () => {
    clearTimeout(advanceRef.current);
    clearTimeout(clapRef.current);
    clearFeedbackTimeouts();
    stopPraise();
    resolved.current = false;
    timedOut.current = false;
    setStatus(null);
    setRevealed(false);
    setForceReveal(0);
    setOverflowPromotedToHeader(false);
    setAttemptNonce(n => n + 1);
    playSfx('click');
  };

  const adjustQuestionZoom = (delta: number) => {
    const cur = typeof settings?.questionZoom === 'number' ? settings.questionZoom : 1;
    const next = Number(Math.min(1.45, Math.max(0.75, cur + delta)).toFixed(2));
    update({ questionZoom: next });
  };

  const handleNext = () => {
    clearTimeout(advanceRef.current);
    clearTimeout(clapRef.current);
    timerRef.current?.stop();
    if (status === null && !revealed) {
      onFinish && onFinish('skip', localJoker);
      return;
    }
    onFinish && onFinish(status || 'wrong', localJoker);
  };

  const handlePrev = () => {
    if (!onPrevQuestion) return;
    clearTimeout(advanceRef.current);
    clearTimeout(clapRef.current);
    clearFeedbackTimeouts();
    stopPraise();
    timerRef.current?.stop();
    playSfx('click');
    onPrevQuestion();
  };

  const skip = () => {
    clearTimeout(advanceRef.current);
    clearTimeout(clapRef.current);
    timerRef.current?.stop();
    onFinish && onFinish('skip', localJoker);
  };

  const handleSwap = () => {
    if (onSwapQuestion) {
      clearTimeout(advanceRef.current);
      clearTimeout(clapRef.current);
      timerRef.current?.stop();
      playSfx('swap');
      onSwapQuestion();
    }
  };

  const handleTransfer = () => {
    if (onTransferQuestion) {
      clearTimeout(advanceRef.current);
      clearTimeout(clapRef.current);
      timerRef.current?.stop();
      playSfx('swap');
      onTransferQuestion(question || q);
    }
  };

  const handleRevealDeferred = () => {
    setRevealed(true);
    setForceReveal(v => v + 1);
  };

  const commandRailRef = useScrollDrag<HTMLDivElement>();

  const qUniqueKey = getQuestionKey(q) || q.id || q.question;

  const renderStatusTimer = () => (
    <QuestionTimerDisplay
      ref={timerRef}
      questionKey={`${String(qUniqueKey || '')}#${questionNonceRef.current}`}
      initialSeconds={activeTimer}
      disableTimer={disableTimer}
      paused={paused}
      stopped={status !== null || revealed}
      compact={true}
      playSfx={playSfx}
      onTimeout={handleTimerTimeout}
    />
  );

  const canRevealAnswer =
    (mode === 'written' && !revealed && status === null) ||
    (mode !== 'written' && (status === null || (deferCorrectReveal && status === 'wrong' && !revealed && forceReveal === 0)));

  const handleToolbarReveal = () => {
    if (mode === 'written') {
      setRevealed(true);
      timerRef.current?.stop();
      return;
    }
    handleRevealDeferred();
  };

  const isAnsweredOrRevealed = status !== null || (mode === 'written' && revealed);

  const handleQuestionSurfaceTap = () => {
    if (effectiveRevealActive) {
      setRevealSkipped(true);
      return;
    }
    if (isAnsweredOrRevealed) {
      handleNext();
    }
  };

  const isReplaceBracket = q.type === 'replace_bracket';
  const wrongTerm = isReplaceBracket ? extractWrongBracketTerm(q.question || '') : '';
  const correctReplacement = isReplaceBracket ? String(q.answer || '').trim() : '';
  const showCorrectionResult =
    isReplaceBracket &&
    (revealed || status === 'correct' || (status === 'wrong' && (!deferCorrectReveal || forceReveal > 0)));
  const reduceMotion = Boolean(settings?.reduceMotion);

  const renderCorrectionCompareCard = (maxWidthClass = 'max-w-4xl mx-auto') => {
    if (!isReplaceBracket) return null;
    return (
      <div className={`w-full ${maxWidthClass} mb-2 sm:mb-3`}>
        <div className="flex items-stretch gap-2.5 sm:gap-4 w-full">
          {/* الجانب الأيمن: الخطأ */}
          <div className="flex-1 rounded-2xl px-4 py-2.5 bg-rose-500/12 border-2 border-rose-500/45 flex flex-col items-center justify-center text-center shadow-xs">
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-display font-black tf-false-label mb-0.5">
              <Icon name="XCircle" size={14} strokeWidth={2.6} />
              <span>الكلمة الخطأ</span>
            </span>
            <span
              dir="auto"
              className={`font-display font-black text-base sm:text-xl tf-false-label transition-all duration-500 ${
                showCorrectionResult ? 'line-through opacity-70' : ''
              }`}
            >
              <FormattedText text={wrongTerm || 'العبارة الواردة'} />
            </span>
          </div>

          {/* السهم الوسطي */}
          <div className="self-center w-9 h-9 sm:w-10 sm:h-10 rounded-full surface2 border-2 border-[rgb(var(--c-border))] flex items-center justify-center shrink-0 shadow-xs">
            <Icon
              name="ArrowLeft"
              size={18}
              strokeWidth={2.75}
              className={showCorrectionResult ? 'tf-true-label' : 'text-[rgb(var(--c-muted))]'}
            />
          </div>

          {/* الجانب الأيسر: الصواب */}
          <div
            className={`flex-1 rounded-2xl px-4 py-2.5 flex flex-col items-center justify-center text-center overflow-hidden transition-colors duration-500 ${
              showCorrectionResult
                ? 'bg-emerald-500/15 border-2 border-emerald-500 shadow-md'
                : 'surface2 border-2 border-dashed border-emerald-500/45'
            }`}
          >
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-display font-black tf-true-label mb-0.5">
              <Icon name="CircleCheck" size={14} strokeWidth={2.6} />
              <span>التصويب الصحيح</span>
            </span>
            {showCorrectionResult ? (
              <div
                key={`corr-${qUniqueKey}-${correctReplacement}`}
                style={{ animationDuration: reduceMotion ? '0.15s' : '1.15s' }}
                className="qm-corr-rise font-display font-black text-base sm:text-xl tf-true-label"
                dir="auto"
              >
                <FormattedText text={correctReplacement || '—'} />
              </div>
            ) : (
              <span className="font-display font-black text-lg sm:text-xl text-amber-500 animate-pulse">
                ؟
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderWrittenOralPrompt = () => {
    if (mode !== 'written' || revealed || status !== null) return null;
    const compactImg = Boolean(q?.imageUrl);
    return (
      <div
        className={`qm-fade-up w-full max-w-xl mx-auto flex flex-col items-center rounded-2xl surface2/80 border border-[rgb(var(--c-border))]/80 shadow-sm text-center ${
          compactImg ? 'my-0.5 gap-2 py-2.5 px-4 sm:py-3 sm:px-5' : 'my-2 gap-3.5 py-5 px-6'
        }`}
      >
        <div className="flex items-center justify-center gap-2 text-xs sm:text-sm font-display font-bold text-[rgb(var(--c-muted))]">
          <Icon name="MessageSquare" size={17} className="text-amber-400 shrink-0" />
          <span>
            {isReplaceBracket
              ? 'استمع لتصويب الطالب شفهياً، ثم اعرض التصويب الصحيح للتقييم'
              : 'استمع لإجابة الطالب شفهياً، ثم اعرض الإجابة الصحيحة للتقييم'}
          </span>
        </div>
        <Btn
          variant="accent"
          size="md"
          onClick={() => {
            setRevealed(true);
            timerRef.current?.stop();
          }}
          className="px-7 py-2.5 text-sm sm:text-base shadow-md min-h-[48px]"
        >
          <Icon name="Eye" size={18} strokeWidth={2.5} />
          <span>{isReplaceBracket ? 'عرض التصويب الصحيح' : 'عرض الإجابة الصحيحة'}</span>
        </Btn>
      </div>
    );
  };

  const renderWrittenModelAnswer = (maxWidthClass = 'max-w-3xl mx-auto') => {
    if (mode !== 'written' || !revealed) return null;
    const compactAfter = Boolean(q?.imageUrl || overflowPromotedToHeader);
    if (isReplaceBracket) {
      if (status !== null) return null;
      return (
        <div className={`${compactAfter ? 'mt-1.5' : 'mt-3'} w-full ${maxWidthClass} flex items-center justify-center gap-3 flex-wrap`}>
          <button
            type="button"
            onClick={() => resolve(true)}
            className="px-6 py-2.5 min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 border-b-3 border-emerald-800 text-white font-display font-black text-sm sm:text-base flex items-center gap-2 cursor-pointer shadow-md active:scale-95 transition-all"
          >
            <Icon name="ThumbsUp" size={18} strokeWidth={2.5} />
            <span>إجابة صحيحة</span>
          </button>
          <button
            type="button"
            onClick={() => resolve(false)}
            className="px-6 py-2.5 min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-500 border-b-3 border-rose-800 text-white font-display font-black text-sm sm:text-base flex items-center gap-2 cursor-pointer shadow-md active:scale-95 transition-all"
          >
            <Icon name="ThumbsDown" size={18} strokeWidth={2.5} />
            <span>إجابة خاطئة</span>
          </button>
        </div>
      );
    }
    const table = parseComparisonTable(q.answer);
    return (
      <div
        className={`qm-pop-in ${compactAfter ? 'mt-1 p-2.5 sm:p-3.5' : 'mt-3 p-5'} w-full ${maxWidthClass} rounded-2xl text-right shadow-lg`}
        style={{ background: 'rgba(46,196,132,.14)', border: '2px solid rgba(46,196,132,.4)' }}
      >
        <div className={`font-display text-sm font-bold text-emerald-400 ${compactAfter ? 'mb-1' : 'mb-2'} flex items-center gap-2 justify-end`}>
          <Icon name="CircleCheck" size={18} />
          <span>الإجابة النموذجية</span>
        </div>
        {table ? (
          <div className="overflow-x-auto">
            <table dir="rtl" className="w-full border-collapse text-right" style={{ fontSize: 'calc(clamp(1rem, 1.9vw, 1.6rem) * var(--question-font-scale, 1))' }}>
              <thead>
                <tr>
                  {table.header.map((h: string, i: number) => (
                    <th
                      key={i}
                      className="border border-[rgba(46,196,132,.4)] px-3 py-1.5 font-display"
                      style={{ background: 'rgba(46,196,132,.22)' }}
                    >
                      <FormattedText text={h} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r: string[], ri: number) => (
                  <tr key={ri} style={{ background: ri % 2 ? 'rgba(255,255,255,.04)' : 'transparent' }}>
                    {r.map((c: string, ci: number) => (
                      <td
                        key={ci}
                        dir="auto"
                        className={`border border-[rgba(46,196,132,.3)] px-3 py-1.5 ${ci === 0 ? 'font-display' : ''}`}
                      >
                        <FormattedText text={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p dir="auto" className="font-bold text-[rgb(var(--c-text))] leading-relaxed" style={{ fontSize: 'calc(clamp(1.05rem, 2vw, 1.65rem) * var(--question-font-scale, 1))', whiteSpace: 'pre-wrap' }}>
            <FormattedText text={q.answer || '—'} />
          </p>
        )}

        {status === null && (
          <div className={`${compactAfter ? 'mt-2 pt-2' : 'mt-4 pt-3.5'} border-t border-emerald-500/25 flex items-center justify-center gap-3 flex-wrap`}>
            <button
              type="button"
              onClick={() => resolve(true)}
              className="px-6 py-2.5 min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 border-b-3 border-emerald-800 text-white font-display font-black text-sm sm:text-base flex items-center gap-2 cursor-pointer shadow-md active:scale-95 transition-all"
            >
              <Icon name="ThumbsUp" size={18} strokeWidth={2.5} />
              <span>إجابة صحيحة</span>
            </button>
            <button
              type="button"
              onClick={() => resolve(false)}
              className="px-6 py-2.5 min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-500 border-b-3 border-rose-800 text-white font-display font-black text-sm sm:text-base flex items-center gap-2 cursor-pointer shadow-md active:scale-95 transition-all"
            >
              <Icon name="ThumbsDown" size={18} strokeWidth={2.5} />
              <span>إجابة خاطئة</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderCommandRail = (inHeader: boolean) => (
    <div
      ref={commandRailRef}
      data-testid={inHeader ? 'gameplay-header-command-rail' : 'gameplay-inline-command-rail'}
      className={
        inHeader
          ? 'w-full flex items-center justify-center flex-wrap gap-x-1 gap-y-0.5 px-0.5 py-0 min-h-[28px] select-none'
          : 'header-scroll shrink-0 w-full px-2.5 sm:px-4 py-1 border-b border-[rgb(var(--c-border))]/60 surface2/90 flex items-center justify-between gap-2 z-10 shadow-xs min-h-[2.5rem] select-none overflow-x-auto'
      }
    >
      <div className={`flex items-center gap-1 ${inHeader ? 'flex-wrap justify-center max-w-full' : 'gap-1.5 shrink-0'}`}>
        {badge && (() => {
          const activeTeamObj =
            typeof activeTeamIndex === 'number' && teams && teams[activeTeamIndex]
              ? teams[activeTeamIndex]
              : null;
          const turnColor = activeTeamObj?.color || '#F59E0B';
          return (
            <span
              className={`font-display ${inHeader ? 'text-[11px] px-2 py-0.5 rounded-lg gap-1' : 'text-xs sm:text-sm rounded-xl px-2.5 py-0.5 gap-1.5'} font-black shrink-0 flex items-center ${
                activeTeamObj
                  ? 'active-turn-team'
                  : 'surface border border-amber-500/60 bg-amber-500/15 text-amber-300'
              }`}
              style={activeTeamObj ? { ['--turn-color' as any]: turnColor } : undefined}
            >
              <Icon name="Target" size={inHeader ? 11 : 13} strokeWidth={2.6} duotone className="shrink-0" style={activeTeamObj ? { color: turnColor } : undefined} />
              <span className={`truncate ${inHeader ? 'max-w-[115px] md:max-w-[165px]' : 'max-w-[140px] md:max-w-[220px]'} ${activeTeamObj ? 'active-turn-name' : ''}`}>
                {badge.replace(/(?:مجموعة|فريق)\s+(?=[^\d])/gi, '')}
              </span>
            </span>
          );
        })()}

        {(() => {
          const typeKey = QUESTION_TYPES.some(t => t.id === q.type) ? q.type : (LEGACY_TYPE_MAP[q.type] || q.type);
          const qTypeInfo = QUESTION_TYPES.find(t => t.id === typeKey) || {
            id: q.type || 'question',
            name: 'سؤال تفاعلي',
            icon: 'HelpCircle',
          };
          return (
            <div className={`${inHeader ? (teams && teams.length >= 3 ? 'hidden 2xl:inline-flex text-[10px] px-1.5 py-0.5' : 'hidden xl:inline-flex text-[10px] px-1.5 py-0.5') : 'hidden sm:inline-flex text-[11px] px-2 py-0.5'} items-center gap-1 rounded-lg bg-[rgb(var(--color-primary))]/15 border border-[rgb(var(--color-primary))]/40 text-[rgb(var(--color-primary))] font-display font-bold shrink-0`}>
              <Icon name={qTypeInfo.icon || 'HelpCircle'} size={inHeader ? 11 : 12} strokeWidth={2.4} duotone />
              <span className="whitespace-nowrap">{qTypeInfo.name}</span>
            </div>
          );
        })()}

        {q.isAttentionCheck && (
          <div className={`inline-flex items-center gap-1 ${inHeader ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'} rounded-lg bg-rose-500/20 border border-rose-500/60 text-rose-300 font-display font-black shrink-0`}>
            <Icon name="Zap" size={11} strokeWidth={2.5} className="text-amber-400 fill-amber-400" />
            <span className="whitespace-nowrap">تركيز</span>
          </div>
        )}

        {teams && teams.length > 0 && (
          <div className={`flex items-center gap-1 shrink-0 border-r border-[rgb(var(--c-border))]/60 ${inHeader ? 'pr-1.5' : 'pr-2'}`}>
            {teams.map((t, idx) => {
              const isTurn = activeTeamIndex === idx || (badge && (badge.includes(t.name) || badge.includes(`قلعة: ${t.name}`) || badge.includes(`سؤال: ${t.name}`)));
              const color = t.color || '#1589FF';
              const shortTeamName = (t.name || '').replace(/^(?:مجموعة|فريق)\s+(?=[^\d])/i, '');
              return (
                <div key={t.id || t.name || idx} className="flex items-center gap-0.5 shrink-0">
                  <TeamPenaltyPopover
                    teamName={shortTeamName}
                    penalty={t.penalty}
                    currentScore={t.score}
                    currentStreak={t.streak}
                    isEliminated={t.eliminated}
                    hideTriggerBadges={true}
                    isJoker={localJoker}
                    onSetPenalty={(pen) => {
                      if (onSetPenalty) {
                        onSetPenalty(t.id ?? idx, pen);
                      }
                    }}
                    onAdjustScore={onAdjustScore ? (delta) => onAdjustScore(t.id ?? idx, delta) : undefined}
                    onAdjustStreak={onAdjustStreak ? (delta) => onAdjustStreak(t.id ?? idx, delta) : undefined}
                    onRevive={onReviveTeam ? () => onReviveTeam(t.id ?? idx) : undefined}
                    onExpel={onExpelTeam ? () => onExpelTeam(t.id ?? idx) : undefined}
                  >
                    <div
                      className={`shrink-0 flex items-center ${inHeader ? 'gap-1 px-1.5 py-0.5 rounded-lg text-[11px]' : 'gap-1.5 px-2 py-0.5 rounded-xl text-xs'} font-display transition-transform duration-100 cursor-pointer select-none ${
                        isTurn
                          ? inHeader
                            ? 'active-turn-team font-black'
                            : 'active-turn-team font-black scale-[1.03]'
                          : 'surface border border-[rgb(var(--c-border))] hover:border-amber-400/60 text-[rgb(var(--c-text))] font-bold'
                      }`}
                      style={
                        isTurn
                          ? { ['--turn-color' as any]: color }
                          : {
                              borderRightColor: color,
                              borderRightWidth: '3px',
                            }
                      }
                    >
                      {isTurn && <Icon name="Target" size={10} strokeWidth={2.5} className="shrink-0" style={{ color }} />}
                      <span
                        dir="auto"
                        className={`truncate ${inHeader ? 'max-w-[60px] md:max-w-[90px]' : 'max-w-[75px] md:max-w-[110px]'} ${isTurn ? 'active-turn-name' : ''}`}
                      >
                        {shortTeamName}
                      </span>
                      {typeof t.score === 'number' && (
                        <span className="tabular-nums font-black text-[10px]" style={{ color: isTurn ? color : undefined }}>
                          {t.score}
                        </span>
                      )}
                      {(t.streak || 0) >= 1 && (
                        <span
                          className={`px-1 rounded-full text-[9px] font-black flex items-center gap-0.5 ${
                            isTurn
                              ? 'bg-amber-400 text-slate-950 shadow-sm'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                          }`}
                        >
                          🔥×{Math.min(4, t.streak || 0)}
                        </span>
                      )}
                    </div>
                  </TeamPenaltyPopover>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Center/Left Controls: Live Compact Timer, A-/A+, optional headerExtra, End Quiz */}
      <div className={`flex items-center gap-1 ${inHeader ? 'flex-wrap justify-center max-w-full' : 'shrink-0'}`}>
        {renderStatusTimer()}

        <div className="inline-flex items-center rounded-lg surface border border-[rgb(var(--c-border))] overflow-hidden shrink-0">
          <button
            type="button"
            onClick={() => adjustQuestionZoom(-0.1)}
            className={`${inHeader ? 'px-1.5 py-0.5 text-[10px] min-h-[26px]' : 'px-2 py-0.5 text-[11px]'} font-display font-black text-[rgb(var(--c-text))] hover:bg-[rgb(var(--c-surface2))] cursor-pointer`}
            title="تصغير خط السؤال"
          >
            A-
          </button>
          <button
            type="button"
            onClick={() => update({ questionZoom: 1 })}
            className={`${inHeader ? 'px-1 py-0.5 text-[9px] min-h-[26px]' : 'px-1.5 py-0.5 text-[10px]'} font-display font-bold text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] border-x border-[rgb(var(--c-border))]/70 cursor-pointer tabular-nums`}
            title="إعادة حجم خط السؤال للوضع القياسي"
          >
            {Math.round((typeof settings?.questionZoom === 'number' ? settings.questionZoom : 1) * 100)}%
          </button>
          <button
            type="button"
            onClick={() => adjustQuestionZoom(0.1)}
            className={`${inHeader ? 'px-1.5 py-0.5 text-[10px] min-h-[26px]' : 'px-2 py-0.5 text-[11px]'} font-display font-black text-[rgb(var(--c-text))] hover:bg-[rgb(var(--c-surface2))] cursor-pointer`}
            title="تكبير خط السؤال"
          >
            A+
          </button>
        </div>

        {headerExtra && <div className="flex items-center gap-1 shrink-0">{headerExtra}</div>}

        {onEndQuiz && (
          <button
            type="button"
            onClick={() => {
              clearTimeout(advanceRef.current);
              clearTimeout(clapRef.current);
              timerRef.current?.stop();
              onEndQuiz();
            }}
            className={`inline-flex items-center gap-1 ${inHeader ? 'px-2 py-0.5 min-h-[26px] text-[10px]' : 'px-2.5 py-1 text-[11px] sm:text-xs'} rounded-lg surface border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 font-display font-black cursor-pointer active:scale-95 transition-transform duration-100 shrink-0 shadow-xs whitespace-nowrap`}
          >
            <Icon name="Flag" size={11} />
            <span>إنهاء</span>
          </button>
        )}
      </div>
    </div>
  );

  const renderHeaderStem = () => {
    const qLen = String(q.question || '').trim().length;
    const headerBaseFontSize =
      qLen > 140
        ? 'clamp(0.88rem, 1.3vw, 1.18rem)'
        : qLen > 85
        ? 'clamp(0.95rem, 1.45vw, 1.32rem)'
        : 'clamp(1.05rem, 1.65vw, 1.45rem)';
    return (
      <div
        data-testid="question-stem-surface"
        data-header-question="true"
        dir="auto"
        onClick={handleQuestionSurfaceTap}
        className={`w-full text-center font-display font-black leading-snug text-[rgb(var(--c-text))] whitespace-normal break-words rounded-lg px-1.5 py-0.5 border-t border-[rgb(var(--c-border))]/40 transition-colors ${
          effectiveRevealActive || isAnsweredOrRevealed
            ? 'cursor-pointer hover:bg-[rgb(var(--c-surface2))]/45'
            : ''
        }`}
        style={{
          fontSize: `min(calc(${headerBaseFontSize} * var(--question-font-scale, 1)), 1.5rem)`,
        }}
      >
        <ProgressiveQuestionText
          key={`img-hdr-${q.id || q.question}`}
          text={q.question || ''}
          enabled={effectiveRevealActive}
          speed={currentSpeed}
          readingHighlight={Boolean(settings.readingHighlight ?? true)}
          onComplete={() => setMusicDucked(false)}
        />
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col relative overflow-hidden select-none">
      <Confetti trigger={burst} />

      {/* Merge progress hairline, command rail, optional headerExtra, and promoted stem directly into the top Header */}
      {useHeaderPortal ? (
        <GameplayHeaderPortal>
          <div className="w-full min-w-0 flex flex-col items-center gap-0.5">
            {renderCommandRail(true)}
            {progress != null && (
              <div className="w-full h-0.5 rounded-full overflow-hidden surface2">
                <div
                  className="h-full transition-all duration-500"
                  style={{ width: `${Math.round(progress * 100)}%`, background: 'rgb(var(--color-primary))' }}
                />
              </div>
            )}
            {movedStemToHeader && renderHeaderStem()}
          </div>
        </GameplayHeaderPortal>
      ) : (
        <>
          {progress != null && (
            <div className="shrink-0 h-1 surface2">
              <div
                className="h-full transition-all duration-500"
                style={{ width: `${Math.round(progress * 100)}%`, background: 'rgb(var(--color-primary))' }}
              />
            </div>
          )}
          {renderCommandRail(false)}
        </>
      )}

      {/* Reserved Flexbox Split: One Side Toolbar Column + Unobstructed Main Stage */}
      <div className="flex-1 min-h-0 flex items-stretch overflow-hidden">
        {/* Single Reserved Smartboard Side Toolbar (Never floating, never overlaps content) */}
        <aside
          aria-label="شريط أدوات السؤال"
          data-testid="gameplay-side-toolbar"
          className="w-14 sm:w-16 shrink-0 border-l border-[rgb(var(--c-border))]/70 surface2/80 flex flex-col items-center py-2 px-1 gap-1.5 overflow-y-auto"
        >
          {/* Hint Toggle */}
          <button
            type="button"
            onClick={() => q.hint && setShowHint(v => !v)}
            disabled={!q.hint}
            data-testid="toolbar-hint-btn"
            className={`w-12 min-h-[44px] py-1 rounded-xl border font-display font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0 touch-manipulation ${
              !q.hint
                ? 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] opacity-35 cursor-default pointer-events-none'
                : showHint
                ? 'bg-amber-500 border-amber-400 text-slate-950 shadow-xs'
                : 'surface border-amber-500/50 text-amber-400 hover:bg-amber-500/15'
            }`}
          >
            <Icon name="Lightbulb" size={14} strokeWidth={2.4} />
            <span className="text-[9px] leading-none">تلميح</span>
          </button>

          {/* Reveal Answer */}
          <button
            type="button"
            onClick={handleToolbarReveal}
            disabled={!canRevealAnswer}
            data-testid="toolbar-reveal-btn"
            className={`w-12 min-h-[44px] py-1 rounded-xl border font-display font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0 touch-manipulation ${
              canRevealAnswer
                ? 'bg-amber-400 hover:bg-amber-300 border-amber-500 text-slate-950 shadow-xs'
                : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] opacity-40 cursor-default pointer-events-none'
            }`}
          >
            <Icon name="Eye" size={14} strokeWidth={2.4} />
            <span className="text-[9px] leading-none">الحل</span>
          </button>

          {/* Swap / Replace Question */}
          {onSwapQuestion && (
            <button
              type="button"
              onClick={handleSwap}
              data-testid="toolbar-swap-btn"
              className="w-12 min-h-[44px] py-1 rounded-xl surface border border-[rgb(var(--c-border))] hover:border-amber-400 text-amber-400 font-display font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0 touch-manipulation"
            >
              <Icon name="RefreshCw" size={13} strokeWidth={2.4} />
              <span className="text-[9px] leading-none">استبدال</span>
            </button>
          )}

          {/* Previous Question */}
          {onPrevQuestion && (
            <button
              type="button"
              onClick={handlePrev}
              data-testid="toolbar-prev-btn"
              className="w-12 min-h-[44px] py-1 rounded-xl surface border border-[rgb(var(--c-border))] hover:border-sky-400 text-sky-400 font-display font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0 touch-manipulation"
            >
              <Icon name="ArrowRight" size={14} strokeWidth={2.4} />
              <span className="text-[9px] leading-none">السابق</span>
            </button>
          )}

          {/* Next Question */}
          <button
            type="button"
            onClick={handleNext}
            data-testid="toolbar-next-btn"
            className={`w-12 min-h-[48px] py-1.5 rounded-xl border-b-2 font-display font-black flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0 shadow-sm touch-manipulation ${
              isAnsweredOrRevealed
                ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-800 text-white'
                : 'btn-primary-themed border-black/25 text-white'
            }`}
          >
            <Icon name="ArrowLeft" size={15} strokeWidth={2.6} />
            <span className="text-[10px] leading-none">التالي</span>
          </button>

          {/* Touch Lock (Always Lock icon, Red only when locked; stays clickable above TouchLock overlay) */}
          <button
            type="button"
            onClick={() => setTouchLocked(v => !v)}
            data-testid="toolbar-lock-btn"
            aria-pressed={touchLocked}
            className={`w-12 min-h-[44px] py-1 rounded-xl border font-display font-bold flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0 touch-manipulation ${
              touchLocked
                ? 'on-dark relative z-[50] bg-red-600 border-red-400 text-white ring-2 ring-red-400/60 shadow-lg'
                : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
            }`}
          >
            <Icon name="Lock" size={13} strokeWidth={2.4} />
            <span className="text-[9px] leading-none">{touchLocked ? 'مقفل' : 'قفل'}</span>
          </button>

          {/* Timer Pause / +15s when active & unanswered */}
          {!disableTimer && activeTimer > 0 && status === null && (
            <div className="flex flex-col gap-1 w-12 shrink-0 pt-1 border-t border-[rgb(var(--c-border))]/50">
              <button
                type="button"
                onClick={() => setPaused(p => !p)}
                className={`w-12 min-h-[38px] rounded-xl border flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all ${
                  paused
                    ? 'bg-emerald-600 border-emerald-700 text-white'
                    : 'surface border-[rgb(var(--c-border))] text-amber-400'
                }`}
              >
                <Icon name={paused ? 'Play' : 'Pause'} size={12} strokeWidth={2.4} />
                <span className="text-[8px] font-display font-black leading-none">{paused ? 'تشغيل' : 'إيقاف'}</span>
              </button>
              <button
                type="button"
                onClick={() => timerRef.current?.addSeconds(15)}
                className="w-12 h-8 rounded-xl surface border border-emerald-500/50 hover:bg-emerald-600 hover:text-white text-emerald-400 flex items-center justify-center text-[10px] font-display font-black cursor-pointer active:scale-95 transition-all tabular-nums"
              >
                +15ث
              </button>
            </div>
          )}

          {/* Undo Evaluation when answered */}
          {status !== null && (
            <button
              type="button"
              onClick={handleUndoEvaluation}
              className="w-12 min-h-[42px] py-1 rounded-xl surface border border-amber-500/50 hover:bg-amber-500 hover:text-slate-950 text-amber-400 font-display font-black flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0"
            >
              <Icon name="RotateCcw" size={13} strokeWidth={2.4} />
              <span className="text-[8px] leading-none">تراجع</span>
            </button>
          )}

          {/* Transfer Question when supported */}
          {onTransferQuestion && status !== 'correct' && (
            <button
              type="button"
              onClick={handleTransfer}
              className="w-12 min-h-[42px] py-1 rounded-xl bg-sky-600 hover:bg-sky-500 border border-sky-700 text-white flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0"
            >
              <Icon name="Forward" size={13} strokeWidth={2.4} />
              <span className="text-[8px] font-display font-black leading-none">نقل</span>
            </button>
          )}

          {/* Delete Question — Isolated at VERY BOTTOM far away from Next */}
          <div className="mt-auto pt-2 border-t border-[rgb(var(--c-border))]/60 w-full flex justify-center shrink-0">
            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              data-testid="toolbar-delete-btn"
              className="w-12 min-h-[42px] py-1 rounded-xl surface border border-rose-500/40 hover:bg-rose-600 hover:text-white text-rose-400 flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-all shrink-0 touch-manipulation"
            >
              <Icon name="Trash2" size={13} strokeWidth={2.4} />
              <span className="text-[8px] font-display font-bold leading-none">حذف</span>
            </button>
          </div>
        </aside>

        {/* Main Adaptive Stage Area */}
        <div
          ref={stageScrollRef}
          data-testid="question-stage-scroll"
          className={`flex-1 min-h-0 flex flex-col justify-start overflow-y-auto ${
            q.imageUrl || overflowPromotedToHeader ? 'p-1.5 sm:p-2 md:p-2.5' : 'p-2 sm:p-3 md:p-4'
          }`}
        >
          <div
            key={q.id || q.question}
            className={`qm-stage-enter w-full max-w-[min(96vw,1760px)] mx-auto flex-1 flex flex-col justify-between ${
              q.imageUrl ? 'min-h-0' : ''
            } ${
              q.imageUrl || overflowPromotedToHeader ? 'gap-1.5 sm:gap-2' : 'gap-2 sm:gap-3'
            }`}
          >
            {q.imageUrl ? (
              <div className="flex flex-col gap-1.5 sm:gap-2 flex-1 min-h-0 justify-between">
                {/* Fallback stem in stage ONLY when header portal is unavailable (e.g. similar-question modal) */}
                {!movedStemToHeader && (
                  <div
                    data-testid="question-stem-surface"
                    onClick={handleQuestionSurfaceTap}
                    className={`shrink-0 rounded-2xl p-2 sm:p-3 text-center md:text-right transition-colors ${
                      effectiveRevealActive || isAnsweredOrRevealed
                        ? 'cursor-pointer hover:bg-[rgb(var(--c-surface2))]/45'
                        : ''
                    }`}
                  >
                    <h2
                      dir="auto"
                      className="font-display font-black leading-tight text-[rgb(var(--c-text))]"
                      style={{ fontSize: `calc(${getAdaptiveFontSize(q.question || '', 'title')} * var(--question-font-scale, 1))` }}
                    >
                      <ProgressiveQuestionText
                        key={`img-${q.id || q.question}`}
                        text={q.question || ''}
                        enabled={effectiveRevealActive}
                        speed={currentSpeed}
                        readingHighlight={Boolean(settings.readingHighlight ?? true)}
                        onComplete={() => setMusicDucked(false)}
                      />
                    </h2>
                  </div>
                )}

                {/* Flexible Unclipped Image Area (min-h-0 + object-contain adapts smoothly to lower controls) */}
                <div
                  data-testid="question-image-stage"
                  onClick={handleQuestionSurfaceTap}
                  className={`relative flex-1 min-h-[120px] w-full overflow-hidden rounded-2xl ${
                    effectiveRevealActive || isAnsweredOrRevealed ? 'cursor-pointer' : ''
                  }`}
                >
                  <div className="absolute inset-0 flex items-center justify-center p-0.5">
                    <img
                      src={q.imageUrl}
                      alt="محتوى السؤال"
                      decoding="async"
                      onError={() => recordDeferredNotice('image_fail', 1)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setZoomImageUrl(q.imageUrl);
                      }}
                      className="max-h-full max-w-full w-auto h-auto rounded-2xl bg-white p-1.5 object-contain shadow-md border border-[rgb(var(--c-border))] cursor-zoom-in"
                    />
                  </div>
                </div>

                {/* Lower Controls, Hint, Answers & Explanation (Stay fully visible below image) */}
                <div data-testid="image-question-lower-controls" className="shrink-0 flex flex-col gap-1.5 sm:gap-2">
                  {((q.hint && showHint) || (isAnsweredOrRevealed && !effectiveRevealActive)) && (
                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      {q.hint && showHint && (
                        <div
                          onClick={e => e.stopPropagation()}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-500/12 border border-amber-500/40 text-amber-300 font-medium"
                          style={{ fontSize: 'calc(clamp(0.85rem, 1.25vw, 1.05rem) * var(--question-font-scale, 1))' }}
                        >
                          <Icon name="Lightbulb" size={14} />
                          <span>تلميح: <FormattedText text={q.hint} /></span>
                        </div>
                      )}

                      {isAnsweredOrRevealed && !effectiveRevealActive && (
                        <button
                          type="button"
                          onClick={handleNext}
                          className="text-[11px] font-display font-bold text-emerald-400 hover:underline cursor-pointer"
                        >
                          اضغط على منطقة السؤال للانتقال للسؤال التالي ←
                        </button>
                      )}
                    </div>
                  )}

                  {renderCorrectionCompareCard('')}
                  {mode === 'choice' && (
                    <ChoiceGrid
                      key={`${qUniqueKey}-${attemptNonce}`}
                      question={q}
                      onResolve={resolve}
                      reveal={forceReveal}
                      startDelay={revealSkipped ? 0 : choicesStartDelay}
                      staggerDelay={revealSkipped ? 0 : choicesStagger}
                      hideCorrectOnWrong={deferCorrectReveal}
                      eliminatedIndices={eliminatedChoiceIndices}
                    />
                  )}
                  {mode === 'match' && <MatchBoard key={`${qUniqueKey}-${attemptNonce}`} question={q} onResolve={resolve} reveal={forceReveal} />}
                  {mode === 'multi' && (
                    <MultiChoiceGrid
                      key={`${qUniqueKey}-${attemptNonce}`}
                      question={q}
                      onResolve={resolve}
                      reveal={forceReveal}
                      startDelay={revealSkipped ? 0 : choicesStartDelay}
                      staggerDelay={revealSkipped ? 0 : choicesStagger}
                    />
                  )}
                  {renderWrittenOralPrompt()}

                  {q.explanation && (revealed || status !== null) && (
                    <div className="qm-fade-up rounded-2xl p-2.5 sm:p-3 text-right surface2 border border-sky-500/30">
                      <div className="font-display text-xs text-sky-400 mb-1 flex items-center gap-1.5 justify-end font-bold">
                        <Icon name="BookOpen" size={14} /> التفسير العلمي
                      </div>
                      <p
                        dir="auto"
                        className="text-[rgb(var(--c-text))] leading-relaxed whitespace-pre-line"
                        style={{ fontSize: 'calc(clamp(0.85rem, 1.3vw, 1.08rem) * var(--question-font-scale, 1))' }}
                      >
                        <FormattedText text={q.explanation} />
                      </p>
                    </div>
                  )}

                  {renderWrittenModelAnswer('')}
                  {renderSimilarQuestionButton()}
                </div>
              </div>
            ) : (
              <div className="w-full flex-1 flex flex-col justify-between items-center text-center gap-1.5 sm:gap-2">
                {/* Wide Click-to-Advance Top Question Surface — promoted to Header cleanly whenever stage overflows */}
                {!movedStemToHeader ? (
                  <div
                    data-testid="question-stem-surface"
                    onClick={handleQuestionSurfaceTap}
                    className={`w-full max-w-[min(92vw,1480px)] mx-auto shrink-0 rounded-2xl px-2 sm:px-4 py-1.5 sm:py-2 transition-colors ${
                      effectiveRevealActive || isAnsweredOrRevealed
                        ? 'cursor-pointer hover:bg-[rgb(var(--c-surface2))]/45'
                        : ''
                    }`}
                  >
                    <h2
                      dir="auto"
                      className="font-display font-black leading-tight text-[rgb(var(--c-text))] tracking-wide"
                      style={{ fontSize: `calc(${getAdaptiveFontSize(q.question || '', 'title')} * var(--question-font-scale, 1))` }}
                    >
                      <ProgressiveQuestionText
                        key={`std-${q.id || q.question}`}
                        text={q.question || ''}
                        enabled={effectiveRevealActive}
                        speed={currentSpeed}
                        readingHighlight={Boolean(settings.readingHighlight ?? true)}
                        onComplete={() => setMusicDucked(false)}
                      />
                    </h2>

                    {q.hint && showHint && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-0.5 rounded-xl bg-amber-500/12 border border-amber-500/40 text-amber-300 font-medium"
                        style={{ fontSize: 'calc(clamp(0.85rem, 1.25vw, 1.05rem) * var(--question-font-scale, 1))' }}
                      >
                        <Icon name="Lightbulb" size={14} />
                        <span>تلميح: <FormattedText text={q.hint} /></span>
                      </div>
                    )}

                    {isAnsweredOrRevealed && !effectiveRevealActive && (
                      <div className="mt-1 text-[11px] font-display font-bold text-emerald-400">
                        اضغط على منطقة السؤال للانتقال للسؤال التالي ←
                      </div>
                    )}
                  </div>
                ) : ((q.hint && showHint) || (isAnsweredOrRevealed && !effectiveRevealActive)) ? (
                  <div className="w-full shrink-0 flex items-center justify-center gap-2 flex-wrap">
                    {q.hint && showHint && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-xl bg-amber-500/12 border border-amber-500/40 text-amber-300 font-medium"
                        style={{ fontSize: 'calc(clamp(0.85rem, 1.25vw, 1.05rem) * var(--question-font-scale, 1))' }}
                      >
                        <Icon name="Lightbulb" size={14} />
                        <span>تلميح: <FormattedText text={q.hint} /></span>
                      </div>
                    )}
                    {isAnsweredOrRevealed && !effectiveRevealActive && (
                      <button
                        type="button"
                        onClick={handleNext}
                        className="text-[11px] font-display font-bold text-emerald-400 hover:underline cursor-pointer"
                      >
                        اضغط على منطقة السؤال للانتقال للسؤال التالي ←
                      </button>
                    )}
                  </div>
                ) : null}

                {/* Main Choices Area */}
                <div className="w-full flex-1 flex flex-col justify-center shrink-0">
                  {renderCorrectionCompareCard('max-w-4xl mx-auto')}
                  {mode === 'choice' && (
                    <ChoiceGrid
                      key={`${qUniqueKey}-${attemptNonce}`}
                      question={q}
                      onResolve={resolve}
                      reveal={forceReveal}
                      startDelay={revealSkipped ? 0 : choicesStartDelay}
                      staggerDelay={revealSkipped ? 0 : choicesStagger}
                      hideCorrectOnWrong={deferCorrectReveal}
                      eliminatedIndices={eliminatedChoiceIndices}
                    />
                  )}
                  {mode === 'match' && <MatchBoard key={`${qUniqueKey}-${attemptNonce}`} question={q} onResolve={resolve} reveal={forceReveal} />}
                  {mode === 'multi' && (
                    <MultiChoiceGrid
                      key={`${qUniqueKey}-${attemptNonce}`}
                      question={q}
                      onResolve={resolve}
                      reveal={forceReveal}
                      startDelay={revealSkipped ? 0 : choicesStartDelay}
                      staggerDelay={revealSkipped ? 0 : choicesStagger}
                    />
                  )}
                  {renderWrittenOralPrompt()}
                </div>

                {/* Reserved Explanation / Model Answer Slot */}
                <div className={`w-full max-w-5xl mx-auto shrink-0 ${movedStemToHeader ? 'space-y-1.5' : 'space-y-2'}`}>
                  {(revealed || status !== null) && q.explanation && (
                    <div className={`qm-fade-up w-full rounded-2xl ${movedStemToHeader ? 'p-2 sm:p-2.5' : 'p-2.5 sm:p-3.5'} text-right surface2 border border-sky-500/30 shadow-sm`}>
                      <div className="font-display text-xs md:text-sm font-bold text-sky-400 mb-0.5 flex items-center gap-1.5 justify-end">
                        <Icon name="BookOpen" size={14} />
                        <span>التفسير العلمي</span>
                      </div>
                      <p
                        dir="auto"
                        className="text-[rgb(var(--c-text))] leading-relaxed whitespace-pre-line"
                        style={{ fontSize: 'calc(clamp(0.85rem, 1.3vw, 1.08rem) * var(--question-font-scale, 1))' }}
                      >
                        <FormattedText text={q.explanation} />
                      </p>
                    </div>
                  )}

                  {renderWrittenModelAnswer('max-w-3xl mx-auto')}
                  {renderSimilarQuestionButton()}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal for out-of-curriculum question */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 animate-fade-in">
          <div className="surface border border-rose-500/40 rounded-3xl p-6 max-w-sm w-full text-center shadow-2xl space-y-4 animate-pop">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center justify-center mx-auto text-2xl">
              <Icon name="Trash2" size={28} className="text-rose-400" />
            </div>
            <div>
              <h3 className="font-display font-black text-lg text-[rgb(var(--c-text))]">
                حذف السؤال نهائياً من الاختبار
              </h3>
              <p className="text-xs text-[rgb(var(--c-muted))] mt-2 leading-relaxed">
                هل هذا السؤال خارج المنهج؟ سيتم حذفه نهائياً من هذا الاختبار وحفظ التعديل فوراً ولن يظهر مجدداً.
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  clearTimeout(advanceRef.current);
                  clearTimeout(clapRef.current);
                  timerRef.current?.stop();
                  markQuestionDeleted(question || q);
                  if (onDeleteQuestion) {
                    onDeleteQuestion();
                  } else if (activeQuiz && activeQuiz.questions && q) {
                    const updatedMaster = activeQuiz.questions.filter(
                      (item: any) => !isSameQuestion(item, question || q)
                    );
                    const updatedQuiz = { ...activeQuiz, questions: updatedMaster };
                    setActiveQuiz(updatedQuiz);
                    if (activeQuiz.id) {
                      updateQuiz(activeQuiz.id, { questions: updatedMaster }).catch(err => console.warn(err));
                    }
                    playSfx('wrong');
                    if (onSwapQuestion) {
                      onSwapQuestion();
                    } else if (onFinish) {
                      onFinish('skip', localJoker);
                    }
                  }
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display font-black text-xs shadow-lg active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Icon name="Trash2" size={14} />
                <span>نعم، احذف نهائياً</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 py-2.5 px-3 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-[rgb(var(--c-text))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] font-display font-bold text-xs transition-all cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {activeSimilarQ && (
        <div className="fixed inset-0 z-50 bg-[rgb(var(--c-bg))] flex flex-col overflow-hidden">
          <QuestionStage
            isSimilarModal
            question={activeSimilarQ}
            badge="سؤال شبيه للتثبيت"
            disableTimer
            autoAdvance={false}
            skipSessionTracking
            finishLabel="عودة للسؤال"
            onFinish={() => setActiveSimilarQ(null)}
            onEndQuiz={() => setActiveSimilarQ(null)}
          />
        </div>
      )}

      <ImageLightbox
        src={zoomImageUrl}
        alt="صورة السؤال"
        onClose={() => setZoomImageUrl(null)}
      />
    </div>
  );
}

