import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio, useSettings } from '../store';
import { Icon } from '../components/ui';
import { isCorrectChoice, resolveCorrectIndex, resolveCorrectSet, MEDIA } from '../appData';
import { shuffleQuestionChoices } from '../quizApi';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';
import { ImageLightbox } from '../components/ImageLightbox';

const CertificateModal = lazy(() =>
  import('../components/ClassroomRewardTools').then(m => ({ default: m.CertificateModal }))
);
import { saveActiveSession } from '../lib/sessionRecovery';
import { recordDeferredNotice } from '../lib/deferredNotices';

function safeLSGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLSSet(key: string, val: string): void {
  try {
    localStorage.setItem(key, val);
  } catch {}
}

function MonthlyTimerControls({
  onTimeExpired,
  onDropCurtain,
}: {
  onTimeExpired: () => void;
  onDropCurtain: () => void;
}) {
  const [mins, setMins] = useState<number>(() => {
    const saved = Number(safeLSGet('monthly_exam_mins'));
    return saved > 0 ? saved : 45;
  });
  const [left, setLeft] = useState<number>(() => {
    const saved = Number(safeLSGet('monthly_exam_mins'));
    return (saved > 0 ? saved : 45) * 60;
  });
  const [running, setRunning] = useState(false);
  const [timerMenuOpen, setTimerMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const timerMenuRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuPopupRef = useRef<HTMLDivElement | null>(null);
  const expiredFiredRef = useRef(false);

  useEffect(() => {
    if (!timerMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        timerMenuRef.current &&
        !timerMenuRef.current.contains(target) &&
        (!menuPopupRef.current || !menuPopupRef.current.contains(target))
      ) {
        setTimerMenuOpen(false);
      }
    };
    const onResize = () => setTimerMenuOpen(false);
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('resize', onResize);
    };
  }, [timerMenuOpen]);

  useEffect(() => {
    safeLSSet('monthly_exam_mins', String(mins));
  }, [mins]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setLeft(l => (l <= 1 ? 0 : l - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (left === 0 && running && !expiredFiredRef.current) {
      expiredFiredRef.current = true;
      setRunning(false);
      setTimerMenuOpen(false);
      onTimeExpired();
    }
  }, [left, running, onTimeExpired]);

  const resetTimer = (newMins: number) => {
    const valid = Math.max(1, Math.min(180, newMins));
    expiredFiredRef.current = false;
    setMins(valid);
    setLeft(valid * 60);
    setRunning(false);
  };

  const toggleMenu = () => {
    if (!timerMenuOpen && menuBtnRef.current) {
      const r = menuBtnRef.current.getBoundingClientRect();
      setMenuPos({
        top: r.bottom + 6,
        left: Math.max(8, Math.min(window.innerWidth - 220, r.left)),
      });
    }
    setTimerMenuOpen(o => !o);
  };

  const m = Math.floor(left / 60);
  const s = left % 60;

  return (
    <div ref={timerMenuRef} className="flex items-center gap-1 shrink-0">
      <div
        className={`px-2 py-0.5 h-8 rounded-lg font-mono text-xs sm:text-sm font-black border flex items-center gap-1 tabular-nums whitespace-nowrap ${
          left <= 60
            ? 'bg-red-600 text-white border-red-400 animate-pulse'
            : running
            ? 'bg-emerald-600/20 text-emerald-600 dark:text-emerald-300 border-emerald-500/40'
            : 'surface2 text-[rgb(var(--c-text))] border-[rgb(var(--c-border))]'
        }`}
        title="مؤقت الاختبار"
      >
        <Icon name="Timer" size={14} className="text-amber-500 shrink-0" />
        <span>{String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}</span>
      </div>

      <button
        type="button"
        onClick={() => {
          if (left === 0) {
            expiredFiredRef.current = false;
            setLeft(mins * 60);
          }
          setRunning(r => !r);
        }}
        className={`h-8 px-2 rounded-lg font-display text-[11px] sm:text-xs font-black text-white cursor-pointer transition-all flex items-center gap-1 shrink-0 whitespace-nowrap ${
          running ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'
        }`}
        title={running ? 'إيقاف المؤقت مؤقتًا' : 'بدء الوقت'}
        aria-label={running ? 'إيقاف مؤقت' : 'بدء الوقت'}
      >
        <Icon name={running ? 'Pause' : 'Play'} size={13} />
        <span className="hidden lg:inline">{running ? 'إيقاف' : 'بدء'}</span>
      </button>

      <button
        ref={menuBtnRef}
        type="button"
        onClick={toggleMenu}
        className="h-8 px-2 rounded-lg surface2 border border-[rgb(var(--c-border))] text-[11px] font-display font-bold cursor-pointer hover:border-amber-400 shrink-0 whitespace-nowrap"
        title="ضبط دقائق المؤقت"
      >
        {mins} د ▾
      </button>

      {timerMenuOpen && menuPos && createPortal(
        <div
          ref={menuPopupRef}
          dir="rtl"
          style={{ top: menuPos.top, left: menuPos.left }}
          className="fixed z-[70] surface rounded-2xl border border-[rgb(var(--c-border))] shadow-2xl p-2.5 flex items-center gap-1.5 flex-wrap w-52 print:hidden"
        >
          {[10, 15, 20, 30, 45, 60].map(v => (
            <button
              key={v}
              type="button"
              onClick={() => { resetTimer(v); setTimerMenuOpen(false); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-display font-black cursor-pointer ${
                mins === v ? 'bg-amber-500 text-slate-950' : 'surface2 text-[rgb(var(--c-text))]'
              }`}
            >
              {v} د
            </button>
          ))}
        </div>,
        document.body
      )}

      <button
        type="button"
        onClick={() => {
          setRunning(false);
          onDropCurtain();
        }}
        className="on-dark h-8 px-2 rounded-lg text-[11px] font-display font-bold flex items-center gap-1 cursor-pointer border bg-slate-900 hover:bg-slate-800 !text-amber-300 border-amber-500/60 shrink-0 whitespace-nowrap"
        title="إسدال الستارة السوداء لإخفاء الأسئلة"
        aria-label="إسدال الستارة"
        data-testid="monthly-curtain-btn"
      >
        <Icon name="EyeOff" size={14} className="!text-[#FCD34D]" />
        <span className="hidden xl:inline !text-[#FDE68A]">الستارة</span>
      </button>
    </div>
  );
}

export default function MonthlyView() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx } = useAudio();
  const { settings } = useSettings();

  // Theme & Layout State
  const [paperTheme, setPaperTheme] = useState<'white' | 'dark'>(() => {
    return (safeLSGet('monthly_exam_papertheme') as 'white' | 'dark') || 'white';
  });
  const [dualSheet, setDualSheet] = useState<boolean>(() => {
    const saved = safeLSGet('monthly_exam_dual_sheet');
    return saved === null ? true : saved === 'true';
  });
  const [sheetFontPx, setSheetFontPx] = useState<number>(() => {
    const savedPx = Number(safeLSGet('monthly_exam_sheet_px'));
    if (Number.isFinite(savedPx) && savedPx >= 10 && savedPx <= 28) return savedPx;
    const legacy = safeLSGet('monthly_exam_sheetsize');
    if (legacy === 'normal') return 15;
    if (legacy === 'large') return 18;
    if (legacy === 'huge') return 21;
    return 13;
  });
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [paperMenuPos, setPaperMenuPos] = useState<{ top: number; left: number } | null>(null);
  const paperMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const paperMenuPopupRef = useRef<HTMLDivElement | null>(null);

  // Spotlight & Modals
  const [spotlightIdx, setSpotlightIdx] = useState<number | null>(null);
  const [spotlightSheet, setSpotlightSheet] = useState<'right' | 'left' | 'single'>('right');
  const [spotlightShowAnswer, setSpotlightShowAnswer] = useState<boolean | null>(null);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [showCert, setShowCert] = useState(false);
  const [showRightAnswers, setShowRightAnswers] = useState(false);
  const [showLeftAnswers, setShowLeftAnswers] = useState(false);
  const [answerKeyModalOpen, setAnswerKeyModalOpen] = useState(false);
  const [shuffledNotice, setShuffledNotice] = useState(false);
  const [paperMenuOpen, setPaperMenuOpen] = useState(false);
  const paperMenuRef = useRef<HTMLDivElement | null>(null);

  // Curtain
  const [curtainDown, setCurtainDown] = useState(false);
  const [curtainLifting, setCurtainLifting] = useState(false);

  // Scroll restoration refs for exact reload/resume recovery
  const rightScrollRef = useRef<HTMLDivElement | null>(null);
  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const singleScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoredForQuizRef = useRef<string>('');
  const pendingScrollRef = useRef<{ right: number; left: number; single: number } | null>(null);

  useEffect(() => {
    const syncSlot = () => {
      const el = document.getElementById('monthly-header-slot');
      if (el) setHeaderSlot(el);
    };
    syncSlot();
    window.addEventListener('qm:monthly-slot-ready', syncSlot);
    return () => window.removeEventListener('qm:monthly-slot-ready', syncSlot);
  }, []);

  useEffect(() => {
    setSpotlightShowAnswer(null);
  }, [spotlightIdx]);

  useEffect(() => {
    if (!paperMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        paperMenuRef.current &&
        !paperMenuRef.current.contains(target) &&
        (!paperMenuPopupRef.current || !paperMenuPopupRef.current.contains(target))
      ) {
        setPaperMenuOpen(false);
      }
    };
    const onResize = () => setPaperMenuOpen(false);
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('resize', onResize);
    };
  }, [paperMenuOpen]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (zoomImageUrl) {
        e.preventDefault();
        setZoomImageUrl(null);
      } else if (showCert) {
        e.preventDefault();
        setShowCert(false);
      } else if (spotlightIdx !== null) {
        e.preventDefault();
        setSpotlightIdx(null);
      } else if (answerKeyModalOpen) {
        e.preventDefault();
        setAnswerKeyModalOpen(false);
      } else if (curtainDown) {
        e.preventDefault();
        setCurtainDown(false);
        setCurtainLifting(false);
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [zoomImageUrl, showCert, spotlightIdx, answerKeyModalOpen, curtainDown]);

  useEffect(() => {
    if (!activeQuiz) nav('/monthly', { replace: true });
  }, [activeQuiz, nav]);

  // Restore exact MonthlyView state from resumedSession OR direct reload snapshot
  const hasFinishedRestoreRef = useRef(false);
  useEffect(() => {
    if (!activeQuiz) return;
    const quizKey = String(activeQuiz.id || activeQuiz.name || 'default');
    if (restoredForQuizRef.current === quizKey) return;
    restoredForQuizRef.current = quizKey;
    hasFinishedRestoreRef.current = false;

    const resumed = (loc.state as any)?.resumedSession;
    let snap: any = null;
    if (resumed && resumed.gameType === 'monthly' && resumed.customData) {
      snap = resumed.customData;
    } else {
      try {
        const raw = safeLSGet(`monthly_pos_${quizKey}`);
        if (raw) snap = JSON.parse(raw);
      } catch {}
    }

    if (snap && typeof snap === 'object') {
      if (snap.paperTheme === 'white' || snap.paperTheme === 'dark') setPaperTheme(snap.paperTheme);
      if (typeof snap.dualSheet === 'boolean') setDualSheet(snap.dualSheet);
      if (typeof snap.sheetFontPx === 'number' && snap.sheetFontPx >= 10 && snap.sheetFontPx <= 28) {
        setSheetFontPx(snap.sheetFontPx);
      } else if (snap.sheetFontSize === 'normal') {
        setSheetFontPx(15);
      } else if (snap.sheetFontSize === 'large') {
        setSheetFontPx(18);
      } else if (snap.sheetFontSize === 'huge') {
        setSheetFontPx(21);
      } else if (snap.sheetFontSize === 'micro') {
        setSheetFontPx(13);
      }
      if (typeof snap.showRightAnswers === 'boolean') setShowRightAnswers(snap.showRightAnswers);
      if (typeof snap.showLeftAnswers === 'boolean') setShowLeftAnswers(snap.showLeftAnswers);
      if (typeof snap.spotlightIdx === 'number' && snap.spotlightIdx >= 0) {
        const qsLen = Array.isArray(activeQuiz.questions) ? activeQuiz.questions.length : 0;
        if (snap.spotlightIdx < qsLen) setSpotlightIdx(snap.spotlightIdx);
      }
      if (typeof snap.curtainDown === 'boolean') setCurtainDown(snap.curtainDown);
      pendingScrollRef.current = {
        right: Number(snap.rightScrollTop) || 0,
        left: Number(snap.leftScrollTop) || 0,
        single: Number(snap.singleScrollTop) || 0,
      };
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (pendingScrollRef.current) {
            if (rightScrollRef.current) rightScrollRef.current.scrollTop = pendingScrollRef.current.right;
            if (leftScrollRef.current) leftScrollRef.current.scrollTop = pendingScrollRef.current.left;
            if (singleScrollRef.current) singleScrollRef.current.scrollTop = pendingScrollRef.current.single;
            pendingScrollRef.current = null;
          }
          hasFinishedRestoreRef.current = true;
        }, 80);
      });
    } else {
      hasFinishedRestoreRef.current = true;
    }
  }, [activeQuiz, loc.state]);

  const persistMonthlySnapshot = useCallback(() => {
    if (!activeQuiz || !hasFinishedRestoreRef.current) return;
    const quizKey = String(activeQuiz.id || activeQuiz.name || 'default');
    const qs = Array.isArray(activeQuiz.questions) ? activeQuiz.questions : [];
    const snap = {
      paperTheme,
      dualSheet,
      sheetFontPx,
      showRightAnswers,
      showLeftAnswers,
      spotlightIdx,
      curtainDown,
      rightScrollTop: rightScrollRef.current?.scrollTop || 0,
      leftScrollTop: leftScrollRef.current?.scrollTop || 0,
      singleScrollTop: singleScrollRef.current?.scrollTop || 0,
    };
    try {
      safeLSSet(`monthly_pos_${quizKey}`, JSON.stringify(snap));
    } catch {}
    saveActiveSession({
      gameType: 'monthly',
      gameTitle: 'الاختبار الشهري',
      route: '/monthly-view',
      quiz: activeQuiz,
      currentQuestionIndex: typeof spotlightIdx === 'number' ? spotlightIdx : 0,
      totalQuestions: qs.length || 1,
      scoresSummary:
        typeof spotlightIdx === 'number'
          ? `سؤال ${spotlightIdx + 1} من ${qs.length}`
          : showRightAnswers && showLeftAnswers
          ? 'تم كشف إجابات الورقتين'
          : showRightAnswers || showLeftAnswers
          ? 'كشف إجابات ورقة واحدة'
          : 'موضع القراءة محفوظ',
      customData: snap,
    });
  }, [activeQuiz, paperTheme, dualSheet, sheetFontPx, showRightAnswers, showLeftAnswers, spotlightIdx, curtainDown]);

  const scheduleScrollSave = useCallback(() => {
    if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = setTimeout(() => {
      persistMonthlySnapshot();
    }, 220);
  }, [persistMonthlySnapshot]);

  useEffect(() => {
    persistMonthlySnapshot();
  }, [persistMonthlySnapshot]);

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    };
  }, []);

  useEffect(() => { safeLSSet('monthly_exam_papertheme', paperTheme); }, [paperTheme]);
  useEffect(() => { safeLSSet('monthly_exam_dual_sheet', String(dualSheet)); }, [dualSheet]);
  useEffect(() => { safeLSSet('monthly_exam_sheet_px', String(sheetFontPx)); }, [sheetFontPx]);

  const handleTimeExpired = useCallback(() => {
    setSpotlightIdx(null);
    setCurtainLifting(false);
    setCurtainDown(true);
    try { playSfx(MEDIA.timeup); } catch {}
  }, [playSfx]);

  const handleDropCurtain = useCallback(() => {
    setCurtainLifting(false);
    setCurtainDown(true);
  }, []);

  const liftCurtain = (onComplete?: () => void) => {
    setCurtainLifting(true);
    setTimeout(() => {
      setCurtainDown(false);
      setCurtainLifting(false);
      if (onComplete) onComplete();
    }, 240);
  };

  if (!activeQuiz) return null;
  const questions: any[] = Array.isArray(activeQuiz.questions) ? activeQuiz.questions : [];
  const showAnswers = dualSheet ? showRightAnswers && showLeftAnswers : showRightAnswers;
  const toggleAllAnswers = () => {
    const next = !showAnswers;
    setShowRightAnswers(next);
    setShowLeftAnswers(next);
  };

  const handleShuffleChoices = () => {
    if (!questions.length) return;
    const randomized = questions.map(q => shuffleQuestionChoices(q));
    setActiveQuiz({ ...activeQuiz, questions: randomized });
    setShuffledNotice(true);
    setTimeout(() => setShuffledNotice(false), 2500);
  };

  const toArabicDigits = (num: number) => {
    const arabicNums = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    return String(num).replace(/[0-9]/g, w => arabicNums[+w]);
  };

  const adjustFont = (delta: number) => {
    setSheetFontPx(prev => Math.max(10, Math.min(28, prev + delta)));
  };
  const choiceFontPx = Math.max(9.5, Math.round((sheetFontPx - 1) * 10) / 10);
  const numFontPx = sheetFontPx;

  const getPatternTypeLabel = (type: string) => {
    switch (type) {
      case 'mcq': return 'اختيار من متعدد';
      case 'fillblank': return 'أكمل الفراغ';
      case 'truefalse': return 'صواب أو خطأ';
      case 'concept': return 'المصطلح العلمي';
      case 'define': return 'عرّف ما يأتي';
      case 'oddoneout': return 'استخرج الكلمة غير المناسبة';
      case 'reason': return 'علل واذكر السبب';
      case 'results': return 'ماذا يحدث عند';
      case 'calc': return 'مسألة';
      case 'replace_bracket': return 'صوّب ما تحته خط';
      default: return 'سؤال';
    }
  };

  const getCorrectDisplayAnswer = (q: any): string => {
    if (!q) return '';
    if (Array.isArray(q.choices) && q.choices.length > 0) {
      if (q.type === 'multi') {
        const set = resolveCorrectSet(q);
        if (set.length > 0) return set.map((idx: number) => q.choices[idx]).join(' ، ');
      } else {
        const idx = resolveCorrectIndex(q);
        if (idx >= 0 && q.choices[idx]) return q.choices[idx];
      }
    }
    return String(q.answer || '');
  };

  const renderQuestionCard = (
    q: any,
    idx: number,
    isRevealed: boolean,
    sheetSide: 'right' | 'left' | 'single'
  ) => {
    if (!q) return null;
    const qNum = toArabicDigits(idx + 1);
    const isWhite = paperTheme === 'white';
    const hasChoices = Array.isArray(q.choices) && q.choices.length > 0 && q.type !== 'truefalse';
    const ansText = getCorrectDisplayAnswer(q);

    const maxChoiceLen = hasChoices
      ? Math.max(...q.choices.map((c: string) => String(c || '').length))
      : 0;
    const choicesLayoutClass = !hasChoices
      ? ''
      : dualSheet
      ? maxChoiceLen <= 14
        ? 'grid grid-cols-2 gap-x-3 gap-y-0.5'
        : maxChoiceLen <= 32
        ? 'flex flex-wrap gap-x-3 gap-y-0.5'
        : 'grid grid-cols-1 gap-y-0.5'
      : maxChoiceLen <= 18
      ? 'grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-0.5'
      : maxChoiceLen <= 85
      ? 'grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-0.5'
      : 'grid grid-cols-1 gap-y-0.5';

    return (
      <div
        key={q.id || idx}
        onClick={
          isRevealed
            ? () => {
                setSpotlightSheet(sheetSide);
                setSpotlightIdx(idx);
              }
            : undefined
        }
        className={`py-1 px-0.5 border-b transition-colors select-none print:border-black print:bg-white print:text-black ${
          isRevealed ? 'cursor-pointer' : 'cursor-default'
        } ${
          isWhite
            ? 'border-slate-200/90 hover:bg-slate-50 text-[#041547]'
            : 'border-[rgb(var(--c-border))]/40 hover:bg-white/5 text-[rgb(var(--c-text))]'
        }`}
        dir="rtl"
        title={isRevealed ? 'اضغط لتكبير السؤال للشرح' : undefined}
      >
        <div className="flex items-start gap-1">
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setSpotlightSheet(sheetSide);
              setSpotlightIdx(idx);
            }}
            style={{ fontSize: `${numFontPx}px`, lineHeight: 1.28 }}
            className={`font-display font-black shrink-0 rounded px-0.5 cursor-pointer hover:bg-amber-500/20 transition-colors print:text-black ${
              isWhite || (settings?.theme !== 'nova' && settings?.theme !== 'charcoal-blue')
                ? 'text-rose-700'
                : 'text-amber-400'
            }`}
            title="اضغط على الرقم لتكبير السؤال للشرح"
            aria-label={`تكبير السؤال ${qNum} للشرح`}
          >
            {qNum})
          </button>
          <div className="flex-1 min-w-0">
            <p
              style={{ fontSize: `${sheetFontPx}px`, lineHeight: 1.3 }}
              className="font-display font-bold break-words"
            >
              {q.question}
            </p>

            {q.imageUrl && (
              <div className="mt-1 flex justify-center">
                <img
                  src={q.imageUrl}
                  alt="شكل توضيحي للسؤال"
                  loading="lazy"
                  decoding="async"
                  onError={() => recordDeferredNotice('image_fail', 1)}
                  onClick={e => {
                    e.stopPropagation();
                    setZoomImageUrl(q.imageUrl);
                  }}
                  title="اضغط لتكبير الصورة"
                  className="max-h-32 w-auto max-w-full rounded bg-white p-0.5 border border-slate-300 object-contain shadow-xs cursor-zoom-in"
                />
              </div>
            )}

            {hasChoices && (() => {
              const letters = ['أ', 'ب', 'ج', 'د'];
              return (
                <div className={`${choicesLayoutClass} mt-0.5`}>
                  {q.choices.map((c: string, cIdx: number) => {
                    const correct =
                      isRevealed &&
                      (resolveCorrectIndex(q) === cIdx || isCorrectChoice(c, cIdx, String(q.answer || '')));
                    return (
                      <span
                        key={cIdx}
                        style={{ fontSize: `${choiceFontPx}px`, lineHeight: 1.26 }}
                        className={`inline-flex items-baseline gap-1 min-w-0 ${
                          correct
                            ? `font-bold ${isWhite || (settings?.theme !== 'nova' && settings?.theme !== 'charcoal-blue') ? 'text-emerald-800' : 'text-emerald-300'}`
                            : isWhite
                            ? 'font-medium text-[#041547]'
                            : 'font-medium text-[rgb(var(--c-text))]'
                        }`}
                      >
                        <span className={`shrink-0 ${isWhite || (settings?.theme !== 'nova' && settings?.theme !== 'charcoal-blue') ? 'text-rose-700' : 'text-amber-400'} print:text-black font-black`}>
                          {letters[cIdx] || cIdx + 1})
                        </span>
                        <span className="break-words">{c}</span>
                      </span>
                    );
                  })}
                </div>
              );
            })()}

            {Array.isArray(q.pairs) && q.pairs.length > 0 && (
              <div className="mt-0.5 grid grid-cols-2 gap-2" style={{ fontSize: `${choiceFontPx}px`, lineHeight: 1.25 }}>
                <div className="space-y-0.5">
                  <div className="text-[10px] font-display font-black opacity-75">العمود (أ)</div>
                  {q.pairs.map((p: any, pIdx: number) => (
                    <div key={pIdx}>
                      {toArabicDigits(pIdx + 1)}) {p.left}
                    </div>
                  ))}
                </div>
                <div className="space-y-0.5">
                  <div className="text-[10px] font-display font-black opacity-75">العمود (ب)</div>
                  {q.pairs.map((p: any, pIdx: number) => (
                    <div key={pIdx}>
                      {['أ', 'ب', 'ج', 'د', 'هـ', 'و'][pIdx] || pIdx + 1}) {p.right}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {Array.isArray(q.ordered) && q.ordered.length > 0 && (
              <div className="mt-0.5 flex flex-wrap gap-2" style={{ fontSize: `${choiceFontPx}px`, lineHeight: 1.25 }}>
                {q.ordered.map((step: string, sIdx: number) => (
                  <span key={sIdx}>
                    {isRevealed ? `${toArabicDigits(sIdx + 1)}. ` : '• '}
                    {step}
                  </span>
                ))}
              </div>
            )}

            {isRevealed && ansText && (
              <div
                style={{ fontSize: `${Math.max(10, choiceFontPx)}px` }}
                className={`mt-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 font-display font-black inline-flex items-center gap-1 ${isWhite || (settings?.theme !== 'nova' && settings?.theme !== 'charcoal-blue') ? 'text-emerald-800' : 'text-emerald-300'}`}
              >
                <Icon name="CheckCircle2" size={12} className="shrink-0" />
                <span>الإجابة: {ansText}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const spotlightQ = spotlightIdx !== null ? questions[spotlightIdx] : null;
  const spotlightBatchRevealed =
    spotlightIdx !== null && (spotlightSheet === 'left' ? showLeftAnswers : showRightAnswers);
  const spotlightEffectiveShowAnswer = spotlightShowAnswer ?? spotlightBatchRevealed;
  const isWhitePaper = paperTheme === 'white';

  const togglePaperMenu = () => {
    if (!paperMenuOpen && paperMenuBtnRef.current) {
      const r = paperMenuBtnRef.current.getBoundingClientRect();
      setPaperMenuPos({
        top: r.bottom + 6,
        left: Math.max(8, Math.min(window.innerWidth - 264, r.left)),
      });
    }
    setPaperMenuOpen(o => !o);
  };

  const unifiedHeaderToolbar = (
    <div
      className="flex items-center justify-center gap-1 sm:gap-1.5 print:hidden shrink-0"
      data-testid="monthly-unified-toolbar"
    >
      {/* Persistent Timer + Play/Pause + Duration + Curtain */}
      <MonthlyTimerControls
        onTimeExpired={handleTimeExpired}
        onDropCurtain={handleDropCurtain}
      />

      <span className="w-px h-5 bg-[rgb(var(--c-border))]/60 shrink-0" aria-hidden="true" />

      {/* Direct Sheet Font Controls (A- / A+) */}
      <div className="flex items-center rounded-lg surface2 border border-[rgb(var(--c-border))] overflow-hidden shrink-0 h-8">
        <button
          type="button"
          onClick={() => adjustFont(-1)}
          disabled={sheetFontPx <= 10}
          className="h-full px-2 font-display font-black text-xs hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
          title="تصغير خط الورقة"
          aria-label="تصغير خط الورقة"
          data-testid="sheet-font-minus"
        >
          A-
        </button>
        <span
          className="px-1.5 text-[11px] font-mono font-black text-[rgb(var(--c-muted))] tabular-nums border-x border-[rgb(var(--c-border))]/50"
          data-testid="sheet-font-value"
        >
          {sheetFontPx}
        </span>
        <button
          type="button"
          onClick={() => adjustFont(1)}
          disabled={sheetFontPx >= 28}
          className="h-full px-2 font-display font-black text-xs hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
          title="تكبير خط الورقة"
          aria-label="تكبير خط الورقة"
          data-testid="sheet-font-plus"
        >
          A+
        </button>
      </div>

      {/* Direct Single / Dual Sheet Toggle */}
      <button
        type="button"
        onClick={() => setDualSheet(d => !d)}
        className={`h-8 px-2 rounded-lg text-[11px] sm:text-xs font-display font-bold flex items-center gap-1 cursor-pointer border whitespace-nowrap shrink-0 transition-all ${
          dualSheet
            ? 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))] shadow-xs'
            : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-[rgb(var(--color-primary))]'
        }`}
        title="التبديل بين ورقة واحدة وورقتين متجاورتين"
        data-testid="sheet-mode-toggle"
      >
        <Icon name="BookOpen" size={14} />
        <span className="hidden md:inline">{dualSheet ? 'ورقتان' : 'ورقة'}</span>
      </button>

      {/* Answers Toggle (independent full sheets in dual mode) */}
      {dualSheet && questions.length > 0 ? (
        <div className="flex items-center rounded-lg surface2 border border-[rgb(var(--c-border))] overflow-hidden shrink-0 h-8">
          <button
            type="button"
            onClick={() => setShowRightAnswers(v => !v)}
            className={`h-full px-2 text-[11px] font-display font-black cursor-pointer flex items-center gap-0.5 transition-colors ${
              showRightAnswers
                ? 'bg-emerald-600 text-white'
                : 'text-[rgb(var(--c-text))] hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title={`كشف/إخفاء إجابات الورقة ١ (١–${toArabicDigits(questions.length)})`}
          >
            <span>١</span>
          </button>
          <span className="w-px h-4 bg-[rgb(var(--c-border))]/60" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setShowLeftAnswers(v => !v)}
            className={`h-full px-2 text-[11px] font-display font-black cursor-pointer flex items-center gap-0.5 transition-colors ${
              showLeftAnswers
                ? 'bg-emerald-600 text-white'
                : 'text-[rgb(var(--c-text))] hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            title={`كشف/إخفاء إجابات الورقة ٢ (١–${toArabicDigits(questions.length)})`}
          >
            <span>٢</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={toggleAllAnswers}
          className={`h-8 px-2 rounded-lg text-[11px] sm:text-xs font-display font-bold flex items-center gap-1 cursor-pointer border whitespace-nowrap shrink-0 ${
            showAnswers
              ? 'bg-emerald-600 text-white border-emerald-400'
              : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
          }`}
          title={showAnswers ? 'إخفاء الإجابات' : 'إظهار الإجابات'}
        >
          <Icon name="CheckCircle2" size={14} />
          <span className="hidden lg:inline">{showAnswers ? 'إخفاء' : 'الإجابات'}</span>
        </button>
      )}

      {/* Consolidated Tools Menu */}
      <div ref={paperMenuRef} className="shrink-0">
        <button
          ref={paperMenuBtnRef}
          type="button"
          onClick={togglePaperMenu}
          className={`h-8 px-2 rounded-lg text-[11px] sm:text-xs font-display font-bold flex items-center gap-1 cursor-pointer border whitespace-nowrap shrink-0 ${
            paperMenuOpen
              ? 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))]'
              : 'surface2 border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))]'
          }`}
          title="أدوات الورقة والطباعة"
          data-testid="sheet-tools-btn"
        >
          <Icon name="SlidersHorizontal" size={14} />
          <span className="hidden md:inline">أدوات</span>
          <Icon name="ChevronDown" size={12} />
        </button>

        {paperMenuOpen && paperMenuPos && createPortal(
          <div
            ref={paperMenuPopupRef}
            dir="rtl"
            style={{ top: paperMenuPos.top, left: paperMenuPos.left }}
            className="fixed z-[70] w-64 surface rounded-2xl border-2 border-[rgb(var(--c-border))] shadow-2xl p-2.5 space-y-1.5 animate-fade print:hidden"
          >
            <div className="px-2 pb-1.5 border-b border-[rgb(var(--c-border))]/60">
              <div className="font-display font-black text-xs text-[rgb(var(--c-text))] truncate">
                {activeQuiz.name || 'اختبار شهري'}
              </div>
              <div className="font-display text-[11px] text-[rgb(var(--c-muted))]">
                {activeQuiz.meta?.grade ? `${activeQuiz.meta.grade} · ` : ''}{toArabicDigits(questions.length)} سؤالًا
              </div>
            </div>

            <button
              type="button"
              onClick={() => { toggleAllAnswers(); setPaperMenuOpen(false); }}
              className={`w-full px-3 py-2 rounded-xl border text-xs font-display font-bold flex items-center justify-between cursor-pointer ${
                showAnswers
                  ? 'bg-emerald-600/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'surface2 border-[rgb(var(--c-border))] hover:border-emerald-400'
              }`}
            >
              <span className="flex items-center gap-2"><Icon name="CheckCircle2" size={14} /> كل الإجابات</span>
              <span>{showAnswers ? 'إخفاء' : 'إظهار'}</span>
            </button>

            <button
              type="button"
              onClick={() => { setAnswerKeyModalOpen(true); setPaperMenuOpen(false); }}
              className="w-full px-3 py-2 rounded-xl surface2 hover:border-amber-400 border border-[rgb(var(--c-border))] text-xs font-display font-bold flex items-center gap-2 cursor-pointer"
            >
              <Icon name="Key" size={14} className="text-amber-500" />
              <span>نموذج الإجابة الرسمي</span>
            </button>

            <button
              type="button"
              onClick={() => { setShowCert(true); setPaperMenuOpen(false); }}
              className="w-full px-3 py-2 rounded-xl surface2 hover:border-amber-400 border border-[rgb(var(--c-border))] text-xs font-display font-bold flex items-center gap-2 cursor-pointer"
            >
              <Icon name="Award" size={14} className="text-amber-500" />
              <span>شهادة تقدير للأوائل</span>
            </button>

            <div className="flex justify-stretch [&>button]:w-full [&>button]:justify-center">
              <WhatsAppShareButton
                quizTitle={activeQuiz.name || 'اختبار شهري'}
                questions={questions}
                label="مشاركة عبر واتساب"
              />
            </div>

            <button
              type="button"
              onClick={() => setPaperTheme(t => (t === 'white' ? 'dark' : 'white'))}
              className="w-full px-3 py-2 rounded-xl surface2 hover:border-[rgb(var(--color-primary))] border border-[rgb(var(--c-border))] text-xs font-display font-bold flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2"><Icon name={paperTheme === 'white' ? 'Sun' : 'Moon'} size={14} /> خلفية الورقة</span>
              <span className="text-[rgb(var(--color-primary))]">{paperTheme === 'white' ? 'ورقة بيضاء' : 'سبورة داكنة'}</span>
            </button>

            <button
              type="button"
              onClick={() => { handleShuffleChoices(); setPaperMenuOpen(false); }}
              className="w-full px-3 py-2 rounded-xl surface2 hover:border-sky-400 border border-[rgb(var(--c-border))] text-xs font-display font-bold flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2"><Icon name="Shuffle" size={14} className="text-sky-400" /> خلط الخيارات</span>
              <span className="text-emerald-500">{shuffledNotice ? '✓ خُلطت' : ''}</span>
            </button>

            <button
              type="button"
              onClick={() => { setPaperMenuOpen(false); window.print(); }}
              className="w-full px-3 py-2 rounded-xl bg-[rgb(var(--color-primary))] text-white text-xs font-display font-black flex items-center justify-center gap-2 cursor-pointer"
            >
              <Icon name="Printer" size={14} />
              <span>طباعة أو حفظ PDF</span>
            </button>
          </div>,
          document.body
        )}
      </div>
    </div>
  );

  return (
    <div className="h-full flex flex-col overflow-hidden text-[rgb(var(--c-text))] bg-[rgb(var(--c-bg))] relative">
      {/* Mount unified toolbar inside the single top Header bar */}
      {headerSlot && createPortal(unifiedHeaderToolbar, headerSlot)}

      {/* Print-only Compact Exam Header (zero pixels on screen) */}
      <div className="hidden print:block px-2 pb-1.5 mb-1.5 border-b-2 border-black text-black" dir="rtl">
        <div className="flex items-center justify-between text-sm font-display font-black">
          <span>{activeQuiz.name || 'اختبار شهري'}</span>
          <span>
            {activeQuiz.meta?.grade ? `${activeQuiz.meta.grade} · ` : ''}{toArabicDigits(questions.length)} سؤالًا
          </span>
        </div>
      </div>

      {/* Main Edge-to-Edge Exam Stage (Zero Intro Rows, Zero Floating Pills) */}
      <div
        className={`flex-1 min-h-0 overflow-hidden p-0 sm:p-1 print:p-0 print:bg-white print:text-black flex flex-col ${
          isWhitePaper ? 'bg-slate-200 text-[#041547]' : 'bg-slate-950 text-white'
        }`}
      >
        {dualSheet ? (
          <div className="w-full grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-1 sm:gap-1.5 h-full min-h-0">
            {/* Sheet 1 (Right - Full Exam, Independent Scroll) */}
            <section
              data-testid="monthly-sheet-right"
              className={`rounded-none sm:rounded-lg border-b sm:border px-2 sm:px-2.5 py-0.5 flex flex-col h-full min-h-0 print:shadow-none print:border-black print:bg-white print:text-black ${
                isWhitePaper
                  ? 'bg-white border-slate-300 text-[#041547]'
                  : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
              }`}
            >
              <div
                ref={rightScrollRef}
                onScroll={scheduleScrollSave}
                className="flex-1 min-h-0 overflow-y-auto pr-0.5"
              >
                {questions.map((q, i) => renderQuestionCard(q, i, showRightAnswers, 'right'))}
              </div>
            </section>

            {/* Sheet 2 (Left - Full Exam, Independent Scroll Side-by-Side) */}
            <section
              data-testid="monthly-sheet-left"
              className={`rounded-none sm:rounded-lg border-t sm:border px-2 sm:px-2.5 py-0.5 flex flex-col h-full min-h-0 print:shadow-none print:border-black print:bg-white print:text-black ${
                isWhitePaper
                  ? 'bg-white border-slate-300 text-[#041547]'
                  : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
              }`}
            >
              <div
                ref={leftScrollRef}
                onScroll={scheduleScrollSave}
                className="flex-1 min-h-0 overflow-y-auto pr-0.5"
              >
                {questions.map((q, i) => renderQuestionCard(q, i, showLeftAnswers, 'left'))}
              </div>
            </section>
          </div>
        ) : (
          <section
            data-testid="monthly-sheet-single"
            className={`w-full rounded-none sm:rounded-lg border-0 sm:border px-2.5 sm:px-4 py-0.5 flex flex-col h-full min-h-0 print:shadow-none print:border-black print:bg-white print:text-black ${
              isWhitePaper
                ? 'bg-white border-slate-300 text-[#041547]'
                : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
            }`}
          >
            <div
              ref={singleScrollRef}
              onScroll={scheduleScrollSave}
              className="flex-1 min-h-0 overflow-y-auto pr-0.5"
            >
              {questions.map((q, idx) => renderQuestionCard(q, idx, showRightAnswers, 'single'))}
            </div>
          </section>
        )}
      </div>

      {/* Spotlight Single Question Zoom Modal */}
      {spotlightQ && spotlightIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/88 flex items-center justify-center p-4 animate-fade print:hidden"
          onClick={() => setSpotlightIdx(null)}
        >
          <div
            className="surface rounded-3xl border-2 border-[rgb(var(--color-primary))] max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-8 shadow-2xl space-y-5 animate-rise"
            onClick={e => e.stopPropagation()}
            dir="rtl"
          >
            <div className="flex items-center justify-between border-b border-[rgb(var(--c-border))] pb-3 gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-10 h-10 rounded-full bg-[rgb(var(--color-primary))] text-white font-display font-black text-lg flex items-center justify-center">
                  {toArabicDigits(spotlightIdx + 1)}
                </span>
                <span className="px-3 py-1 rounded-full surface2 text-sm font-display font-bold text-[rgb(var(--color-primary))]">
                  {getPatternTypeLabel(spotlightQ.type)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSpotlightShowAnswer(!spotlightEffectiveShowAnswer)}
                  className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-display font-black flex items-center gap-1.5 cursor-pointer border transition-all ${
                    spotlightEffectiveShowAnswer
                      ? 'bg-emerald-600 text-white border-emerald-400'
                      : 'surface2 border-[rgb(var(--c-border))] hover:border-emerald-400 text-[rgb(var(--c-text))]'
                  }`}
                >
                  <Icon name={spotlightEffectiveShowAnswer ? 'EyeOff' : 'Eye'} size={15} />
                  <span>{spotlightEffectiveShowAnswer ? 'إخفاء الإجابة' : 'إظهار الإجابة'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSpotlightIdx(null)}
                  className="w-9 h-9 rounded-full surface2 flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-red-400 cursor-pointer"
                >
                  <Icon name="X" size={18} />
                </button>
              </div>
            </div>

            {spotlightQ.imageUrl && (
              <div className="flex justify-center">
                <img
                  src={spotlightQ.imageUrl}
                  alt="صورة السؤال"
                  onError={() => recordDeferredNotice('image_fail', 1)}
                  onClick={e => {
                    e.stopPropagation();
                    setZoomImageUrl(spotlightQ.imageUrl);
                  }}
                  title="اضغط لتكبير الصورة"
                  className="max-h-64 w-auto max-w-full rounded-2xl bg-white p-2 border border-[rgb(var(--c-border))] object-contain shadow-md cursor-zoom-in"
                />
              </div>
            )}

            <p className="font-display text-2xl sm:text-3xl md:text-4xl font-black leading-relaxed text-[rgb(var(--c-text))]">
              {spotlightQ.question}
            </p>

            {Array.isArray(spotlightQ.choices) && spotlightQ.choices.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {spotlightQ.choices.map((c: string, cIdx: number) => {
                  const isRight =
                    spotlightEffectiveShowAnswer &&
                    (resolveCorrectIndex(spotlightQ) === cIdx ||
                      isCorrectChoice(c, cIdx, String(spotlightQ.answer || '')));
                  return (
                    <div
                      key={cIdx}
                      className={`p-4 rounded-2xl border font-display text-xl sm:text-2xl font-black flex items-center gap-3 ${
                        isRight
                          ? 'bg-emerald-500/20 border-emerald-500 ring-2 ring-emerald-500/40 text-emerald-300'
                          : 'surface2 border-[rgb(var(--c-border))]'
                      }`}
                    >
                      <span className="w-9 h-9 rounded-full bg-[rgb(var(--color-primary))]/20 text-[rgb(var(--color-primary))] flex items-center justify-center text-base shrink-0">
                        {['أ', 'ب', 'ج', 'د'][cIdx] || cIdx + 1}
                      </span>
                      <span>{c}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {Array.isArray(spotlightQ.pairs) && spotlightQ.pairs.length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <div className="text-sm font-display font-black text-amber-400">العمود (أ)</div>
                  {spotlightQ.pairs.map((p: any, pIdx: number) => (
                    <div key={pIdx} className="p-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] font-display text-lg font-bold">
                      {toArabicDigits(pIdx + 1)}) {p.left}
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  <div className="text-sm font-display font-black text-sky-400">العمود (ب)</div>
                  {spotlightQ.pairs.map((p: any, pIdx: number) => (
                    <div key={pIdx} className="p-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] font-display text-lg font-bold">
                      {['أ', 'ب', 'ج', 'د', 'هـ', 'و'][pIdx] || pIdx + 1}) {p.right}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {Array.isArray(spotlightQ.ordered) && spotlightQ.ordered.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {spotlightQ.ordered.map((step: string, sIdx: number) => (
                  <span key={sIdx} className="px-4 py-2 rounded-2xl surface2 border border-[rgb(var(--c-border))] font-display text-lg font-bold">
                    {spotlightEffectiveShowAnswer ? `${toArabicDigits(sIdx + 1)}. ` : '• '}
                    {step}
                  </span>
                ))}
              </div>
            )}

            {spotlightEffectiveShowAnswer && (
              <div className="p-4 rounded-2xl bg-emerald-500/15 border-2 border-emerald-500/40 space-y-1.5">
                <div className="font-display font-black text-lg sm:text-xl text-emerald-400 flex items-center gap-2">
                  <Icon name="CheckCircle2" size={20} />
                  <span>الإجابة النموذجية: {getCorrectDisplayAnswer(spotlightQ) || '—'}</span>
                </div>
                {spotlightQ.explanation && (
                  <p className="text-sm sm:text-base font-display text-[rgb(var(--c-text))]/90 leading-relaxed">
                    💡 {spotlightQ.explanation}
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-[rgb(var(--c-border))]">
              <button
                type="button"
                disabled={spotlightIdx <= 0}
                onClick={() => setSpotlightIdx(i => (i !== null && i > 0 ? i - 1 : i))}
                className="px-5 py-2.5 rounded-full surface2 font-display font-bold text-sm disabled:opacity-40 cursor-pointer"
              >
                السؤال السابق
              </button>
              <button
                type="button"
                disabled={spotlightIdx >= questions.length - 1}
                onClick={() => setSpotlightIdx(i => (i !== null && i < questions.length - 1 ? i + 1 : i))}
                className="px-5 py-2.5 rounded-full bg-[rgb(var(--color-primary))] text-white font-display font-bold text-sm disabled:opacity-40 cursor-pointer"
              >
                السؤال التالي
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Answer Key Modal */}
      {answerKeyModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 animate-fade print:hidden"
          onClick={() => setAnswerKeyModalOpen(false)}
        >
          <div
            className="surface rounded-3xl border-2 border-emerald-500/50 max-w-3xl w-full max-h-[85vh] flex flex-col p-6 shadow-2xl animate-rise"
            onClick={e => e.stopPropagation()}
            dir="rtl"
          >
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-[rgb(var(--c-border))]">
              <h3 className="font-display text-xl font-black text-emerald-400 flex items-center gap-2">
                <Icon name="Key" size={22} />
                <span>نموذج الإجابة الرسمي — {activeQuiz.name}</span>
              </h3>
              <button
                type="button"
                onClick={() => setAnswerKeyModalOpen(false)}
                className="w-8 h-8 rounded-full surface2 flex items-center justify-center cursor-pointer"
              >
                <Icon name="X" size={18} />
              </button>
            </div>

            <div className="overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5 pr-1">
              {questions.map((q, idx) => (
                <div key={q.id || idx} className="p-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] flex items-start gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-emerald-500/20 text-emerald-300 font-display font-black text-xs flex items-center justify-center shrink-0">
                    {toArabicDigits(idx + 1)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[rgb(var(--c-muted))] truncate">{q.question}</p>
                    <p className="font-display font-black text-sm text-emerald-400 mt-0.5">
                      {getCorrectDisplayAnswer(q)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Black Curtain Overlay when Exam Time Expires */}
      {curtainDown && (
        <div
          className={`on-dark fixed inset-0 z-50 bg-slate-950 flex flex-col items-center justify-center p-6 text-center transition-[transform,opacity] duration-200 print:hidden ${
            curtainLifting ? 'opacity-0 -translate-y-full' : 'opacity-100 translate-y-0'
          }`}
        >
          <div className="w-24 h-24 rounded-full bg-amber-500/20 border-2 border-amber-400 flex items-center justify-center mb-6 shadow-2xl">
            <Icon name="BellRing" size={48} className="text-amber-400" />
          </div>
          <h2 className="font-display text-3xl sm:text-5xl font-black text-white mb-3">
            انتهى وقت الاختبار
          </h2>
          <p className="font-display text-lg text-slate-300 mb-8 max-w-xl">
            ضع القلم الآن وانتظر تعليمات المعلم
          </p>

          <div className="fixed bottom-4 left-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                liftCurtain(() => {
                  setShowRightAnswers(true);
                  setShowLeftAnswers(true);
                })
              }
              aria-label="وضع أ"
              data-testid="curtain-mode-a"
              className="min-h-[44px] px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-slate-500 hover:text-slate-300 font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
            >
              <span>وضع أ</span>
            </button>

            <button
              type="button"
              onClick={() => liftCurtain()}
              aria-label="وضع ب"
              data-testid="curtain-mode-b"
              className="min-h-[44px] px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-slate-500 hover:text-slate-300 font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
            >
              <span>وضع ب</span>
            </button>
          </div>
        </div>
      )}

      {/* Honor Certificate Modal (Mounted lazily on demand) */}
      {showCert && (
        <Suspense fallback={null}>
          <CertificateModal
            isOpen={true}
            onClose={() => setShowCert(false)}
            winnerName="بطل الاختبار الشهري"
            quizTitle={activeQuiz.name || 'الاختبار الشهري'}
            score={questions.length * 10}
          />
        </Suspense>
      )}

      <ImageLightbox
        src={zoomImageUrl}
        alt="صورة السؤال"
        onClose={() => setZoomImageUrl(null)}
      />
    </div>
  );
}
