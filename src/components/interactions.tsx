import { useState, useMemo, useRef, useEffect } from 'react';
import { Icon } from './ui';
import { resolveCorrectIndex, resolveCorrectSet, normalizeAr } from '../appData';
import { FormattedText, getAdaptiveFontSize } from '../lib/formatScientific';
import { useSettings, useAudio } from '../store';

const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];
const LINK_COLORS = ['#1589FF', '#FF5E6D', '#2EC484', '#A86CFF', '#FFA84C', '#63B3FF'];

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

/* ============ CHOICE (اختيار / صح-خطأ / اكتشف الدخيل / أكمل الفراغ) ============ */
export function ChoiceGrid({
  question: q,
  onResolve,
  reveal = 0,
  staggerDelay = 0.08,
  startDelay = 0,
  externalPick = null,
  hideCorrectOnWrong = false,
  eliminatedIndices,
}: {
  question: any;
  onResolve?: (ok: boolean) => void;
  reveal?: number;
  staggerDelay?: number;
  startDelay?: number;
  externalPick?: number | null;
  hideCorrectOnWrong?: boolean;
  eliminatedIndices?: number[];
}) {
  const { settings } = useSettings();
  const { playSfx } = useAudio();
  const [picked, setPicked] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const done = useRef(false);
  const correctIdx = useMemo(() => resolveCorrectIndex(q), [q]);
  const eliminatedSet = useMemo(() => new Set(eliminatedIndices || []), [eliminatedIndices]);
  const show = picked !== null || revealed;
  const revealCorrect = show && (!hideCorrectOnWrong || revealed || picked === correctIdx);

  const isTrueFalse = q.type === 'truefalse' || (Array.isArray(q.choices) && q.choices.length === 2 && q.choices.every((c: string) => /^(صواب|صح|صحيحة|نعم|true|خطأ|خاطئة|غير\s*صحيحة|غلط|لا|false)$/i.test(String(c).trim())));
  const isRevealSfx = (settings?.revealSfx ?? false) && !settings?.reduceMotion && (settings?.questionRevealEffect ?? false);

  const pick = (i: number) => {
    if (show || done.current || eliminatedSet.has(i)) return;
    done.current = true;
    setPicked(i);
    onResolve && onResolve(i === correctIdx);
  };

  useEffect(() => {
    if (externalPick !== null && externalPick >= 0 && !done.current) {
      pick(externalPick);
    }
  }, [externalPick]);

  useEffect(() => {
    if (reveal) {
      setRevealed(true);
      if (!done.current) {
        done.current = true;
        onResolve && onResolve(false);
      }
    }
  }, [reveal, onResolve]);

  // Synchronized delicate chime with each choice's arrival
  useEffect(() => {
    if (!isRevealSfx || done.current || show) return;
    const choiceCount = isTrueFalse ? 2 : (q.choices || []).length;
    const timers: any[] = [];

    for (let i = 0; i < choiceCount; i++) {
      const t = setTimeout(() => {
        if (!done.current) {
          playSfx(`reveal-choice:${i}`);
        }
      }, Math.round((startDelay + i * staggerDelay) * 1000));
      timers.push(t);
    }

    if (choiceCount > 0) {
      const finishTimer = setTimeout(() => {
        if (!done.current) {
          playSfx('reveal-complete');
        }
      }, Math.round((startDelay + choiceCount * staggerDelay + 0.25) * 1000));
      timers.push(finishTimer);
    }

    return () => {
      timers.forEach(clearTimeout);
    };
  }, [q, isRevealSfx, isTrueFalse, startDelay, staggerDelay, playSfx]);

  const isKidTheme = settings?.theme === 'crimson-clover';
  const playfulBorders = ['#EF233C', '#16A34A', '#1D4ED8', '#D97706'];

  const style = (i: number) => {
    if (!show) {
      if (isKidTheme) {
        return {
          border: `3px solid ${playfulBorders[i % playfulBorders.length]}`,
          background: '#FFFFFF',
          color: '#041547',
        };
      }
      return { border: '2px solid rgb(var(--c-border))', background: 'rgb(var(--c-surface))', color: 'rgb(var(--c-text))' };
    }
    if (revealCorrect && i === correctIdx) {
      return {
        border: '3px solid rgb(var(--color-secondary, 46 196 132))',
        background: 'rgba(34, 197, 94, .18)',
        color: 'rgb(var(--c-text))',
      };
    }
    if (i === picked) {
      if (isKidTheme) {
        return {
          border: '3px solid #041547',
          background: 'rgba(4, 21, 71, .10)',
          color: '#041547',
        };
      }
      return { border: '2px solid rgba(239,68,68,.9)', background: 'rgba(239,68,68,.16)', color: 'rgb(var(--c-text))' };
    }
    return { border: '2px solid rgb(var(--c-border))', background: 'rgb(var(--c-surface))', opacity: 0.9, color: 'rgb(var(--c-text))' };
  };

  if (isTrueFalse) {
    const animateEntrance = startDelay > 0 || staggerDelay > 0;
    return (
      <div className="grid grid-cols-2 gap-3 sm:gap-5 w-full max-w-5xl mx-auto my-auto py-1">
        {(q.choices || ['صواب', 'خطأ']).slice(0, 2).map((c: string, i: number) => {
          const isCorrect = i === correctIdx;
          const isSelected = picked === i;
          const isTrue = /صواب|صح|نعم|true/i.test(c);
          
          return (
            <button
              key={i}
              type="button"
              onClick={() => pick(i)}
              disabled={show}
              style={
                animateEntrance
                  ? { animationDelay: `${(startDelay + i * staggerDelay).toFixed(3)}s` }
                  : undefined
              }
              className={`choice-btn ${animateEntrance ? 'qm-tf-in ' : ''}rounded-3xl p-4 sm:p-6 md:p-8 min-h-[8.5rem] sm:min-h-[10.5rem] md:min-h-[12.5rem] flex flex-col items-center justify-center gap-3 md:gap-4 transition-transform duration-100 disabled:cursor-default cursor-pointer shadow-lg border-2 border-b-[5px] touch-manipulation ${
                !show ? 'hover:scale-[1.015] active:scale-[0.97]' : ''
              } ${
                !show
                  ? isTrue
                    ? 'border-emerald-500/60 border-b-emerald-700 bg-emerald-500/12 hover:bg-emerald-500/20 tf-true-label'
                    : 'border-rose-500/60 border-b-rose-700 bg-rose-500/12 hover:bg-rose-500/20 tf-false-label'
                  : revealCorrect && isCorrect
                  ? 'border-emerald-500 border-b-emerald-700 bg-emerald-500/25 tf-true-label ring-4 ring-emerald-500/30'
                  : isSelected
                  ? 'border-rose-500 border-b-rose-700 bg-rose-500/25 tf-false-label ring-4 ring-rose-500/30'
                  : 'border-[rgb(var(--c-border))] bg-[rgb(var(--c-surface))] text-[rgb(var(--c-text))]/75'
              }`}
            >
              <div
                className={`w-16 h-16 md:w-20 md:h-20 rounded-2xl flex items-center justify-center border-b-4 text-white ${
                  isTrue ? 'bg-emerald-600 border-emerald-800' : 'bg-rose-600 border-rose-800'
                }`}
              >
                <Icon name={isTrue ? 'Check' : 'X'} size={40} strokeWidth={2.75} />
              </div>
              <span
                className="font-display font-black"
                style={{ fontSize: 'calc(clamp(1.6rem, 3.2vw, 2.75rem) * var(--question-font-scale, 1))' }}
              >
                {c}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  const reduceMotion = Boolean(settings?.reduceMotion);
  const isReplaceBracket = q?.type === 'replace_bracket';
  const animateEntrance = !reduceMotion && (startDelay > 0 || staggerDelay > 0);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5 md:gap-4 text-right w-full max-w-7xl mx-auto py-1">
      {(q.choices || []).map((c: string, i: number) => {
        const isEliminated = !show && eliminatedSet.has(i);
        const isRisingCorrect = revealCorrect && i === correctIdx;
        const isSettledOther = show && !isRisingCorrect && i !== picked;
        return (
        <button
          key={i}
          type="button"
          onClick={() => pick(i)}
          disabled={show || isEliminated}
          className={`choice-btn relative rounded-2xl sm:rounded-3xl p-3 sm:p-4 md:p-5 flex items-center gap-3 sm:gap-4 disabled:cursor-default text-right cursor-pointer border-2 border-b-[4px] min-h-[4.25rem] sm:min-h-[5rem] md:min-h-[5.75rem] touch-manipulation ${
            !show && animateEntrance ? 'qm-choice-in' : ''
          } ${
            !show && !isEliminated ? 'hover:scale-[1.01] active:scale-[0.98]' : ''
          } ${
            isRisingCorrect ? 'z-10' : 'z-0 shadow-sm'
          } ${isEliminated ? 'line-through grayscale pointer-events-none' : ''}`}
          style={{
            ...style(i),
            fontSize: `calc(${getAdaptiveFontSize(c, 'choice')} * var(--question-font-scale, 1))`,
            animationDelay: !show && animateEntrance ? `${(startDelay + i * staggerDelay).toFixed(3)}s` : undefined,
            transition: show
              ? isRisingCorrect
                ? `transform ${reduceMotion ? '120ms' : '260ms'} cubic-bezier(0.16, 1, 0.3, 1), opacity 180ms ease`
                : `transform ${reduceMotion ? '120ms' : '200ms'} ease-out, opacity 180ms ease`
              : 'transform 80ms ease, background-color 80ms ease, border-color 80ms ease',
            transform: isRisingCorrect
              ? reduceMotion
                ? undefined
                : 'translate3d(0, -2px, 0) scale(1.015)'
              : isSettledOther
              ? reduceMotion
                ? undefined
                : 'scale(0.99)'
              : isEliminated
              ? 'scale(0.97)'
              : undefined,
            opacity: isSettledOther ? 0.6 : isEliminated ? 0.3 : undefined,
            ...(isRisingCorrect
              ? {
                  boxShadow:
                    '0 12px 24px -8px rgba(16, 185, 129, 0.4), 0 0 12px rgba(52, 211, 153, 0.25)',
                }
              : undefined),
          }}
        >
          <span
            className="w-11 h-11 sm:w-12 sm:h-12 md:w-14 md:h-14 shrink-0 rounded-2xl flex items-center justify-center font-display text-lg sm:text-xl md:text-2xl font-black text-white border-b-4 border-black/25"
            style={{
              background:
                revealCorrect && i === correctIdx
                  ? 'rgb(var(--color-secondary, 46 196 132))'
                  : picked === i
                  ? isKidTheme
                    ? '#1E3A8A'
                    : 'rgb(239,68,68)'
                  : isKidTheme
                  ? playfulBorders[i % playfulBorders.length] || 'rgb(var(--color-primary))'
                  : 'rgb(var(--color-primary))',
            }}
          >
            {revealCorrect && i === correctIdx ? (
              <Icon name="Check" size={26} strokeWidth={2.75} />
            ) : picked === i ? (
              <Icon name="X" size={26} strokeWidth={2.75} />
            ) : (
              LETTERS[i] || `${i + 1}`
            )}
          </span>
          <span dir="auto" className="flex-1 font-bold leading-snug">
            <FormattedText text={c} />
          </span>
          {isRisingCorrect && (
            <span
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-600 text-white font-display font-black text-[11px] shadow-xs"
            >
              <Icon name="Check" size={12} strokeWidth={2.75} />
              <span className="hidden sm:inline">{isReplaceBracket ? 'التصويب' : 'الصحيحة'}</span>
            </span>
          )}
        </button>
        );
      })}
    </div>
  );
}

/* ============ MULTI (اختر كل ما ينطبق) ============ */
export function MultiChoiceGrid({
  question: q,
  onResolve,
  reveal = 0,
  staggerDelay = 0.08,
  startDelay = 0,
}: {
  question: any;
  onResolve?: (ok: boolean) => void;
  reveal?: number;
  staggerDelay?: number;
  startDelay?: number;
}) {
  const { settings } = useSettings();
  const { playSfx } = useAudio();
  const correct = useMemo(() => new Set(resolveCorrectSet(q)), [q]);
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const [checked, setChecked] = useState(false);
  const done = useRef(false);
  const isRevealSfx = (settings?.revealSfx ?? false) && !settings?.reduceMotion && (settings?.questionRevealEffect ?? false);

  useEffect(() => {
    if (reveal && !done.current) {
      done.current = true;
      setChecked(true);
      onResolve && onResolve(false);
    }
  }, [reveal, onResolve]);

  // Synchronized delicate chime with each choice's arrival
  useEffect(() => {
    if (!isRevealSfx || done.current || checked) return;
    const choiceCount = (q.choices || []).length;
    const timers: any[] = [];

    for (let i = 0; i < choiceCount; i++) {
      const t = setTimeout(() => {
        if (!done.current) {
          playSfx(`reveal-choice:${i}`);
        }
      }, Math.round((startDelay + i * staggerDelay) * 1000));
      timers.push(t);
    }

    if (choiceCount > 0) {
      const finishTimer = setTimeout(() => {
        if (!done.current) {
          playSfx('reveal-complete');
        }
      }, Math.round((startDelay + choiceCount * staggerDelay + 0.25) * 1000));
      timers.push(finishTimer);
    }

    return () => {
      timers.forEach(clearTimeout);
    };
  }, [q, isRevealSfx, startDelay, staggerDelay, playSfx]);

  const toggle = (i: number) => {
    if (checked) return;
    setPicked(prev => {
      const next = new Set(prev);
      next.has(i) ? next.delete(i) : next.add(i);
      return next;
    });
  };

  const confirm = () => {
    if (checked || done.current || picked.size === 0) return;
    done.current = true;
    const ok = picked.size === correct.size && [...picked].every(i => correct.has(i));
    setChecked(true);
    setTimeout(() => onResolve && onResolve(ok), 120);
  };

  const isKidTheme = settings?.theme === 'crimson-clover';
  const playfulBorders = ['#EF233C', '#16A34A', '#1D4ED8', '#D97706'];

  const style = (i: number) => {
    if (!checked) {
      if (isKidTheme) {
        return picked.has(i)
          ? { border: '3px solid #041547', background: 'rgba(4,21,71,.10)', color: '#041547' }
          : { border: `3px solid ${playfulBorders[i % playfulBorders.length]}`, background: '#FFFFFF', color: '#041547' };
      }
      return picked.has(i)
        ? { border: '2px solid rgb(var(--color-primary))', background: 'rgba(21,137,255,.14)' }
        : { border: '2px solid rgb(var(--c-border))', background: 'rgb(var(--c-surface))' };
    }
    if (correct.has(i)) {
      return { border: '3px solid rgb(var(--color-secondary, 46 196 132))', background: 'rgba(46,196,132,.18)', color: 'rgb(var(--c-text))' };
    }
    if (picked.has(i)) {
      if (isKidTheme) {
        return { border: '3px solid #041547', background: 'rgba(4,21,71,.12)', color: '#041547' };
      }
      return { border: '2px solid rgba(239,68,68,.9)', background: 'rgba(239,68,68,.16)', color: 'rgb(var(--c-text))' };
    }
    return { border: '2px solid rgb(var(--c-border))', background: 'rgb(var(--c-surface))', opacity: 0.9, color: 'rgb(var(--c-text))' };
  };

  return (
    <div className="w-full max-w-7xl mx-auto">
      <p className="text-[rgb(var(--c-muted))] font-display mb-2 flex items-center justify-center gap-2 text-sm md:text-base font-bold">
        <Icon name="CopyCheck" size={18} /> اختر كل الإجابات الصحيحة ثم اضغط تأكيد
      </p>
      <div className="grid sm:grid-cols-2 gap-3.5 md:gap-5 text-right py-1">
        {(q.choices || []).map((c: string, i: number) => {
          const on = picked.has(i);
          return (
            <button
              key={i}
              type="button"
              onClick={() => toggle(i)}
              disabled={checked}
              className={`${startDelay > 0 || staggerDelay > 0 ? 'qm-choice-in ' : ''}rounded-3xl p-4 md:p-6 flex items-center gap-4 transition-[transform,colors] duration-100 disabled:cursor-default text-right cursor-pointer shadow-sm border-2 min-h-[5rem] md:min-h-[6.5rem] touch-manipulation ${
                !checked ? 'hover:scale-[1.015] active:scale-[0.97]' : ''
              }`}
              style={{
                ...style(i),
                fontSize: `calc(${getAdaptiveFontSize(c, 'choice')} * var(--question-font-scale, 1))`,
                animationDelay: startDelay > 0 || staggerDelay > 0 ? `${(startDelay + i * staggerDelay).toFixed(3)}s` : undefined,
              }}
            >
              <span
                className="w-12 h-12 md:w-15 md:h-15 shrink-0 rounded-2xl flex items-center justify-center text-white font-display text-xl md:text-2xl font-black shadow-sm"
                style={{
                  background: checked
                    ? (correct.has(i) ? 'rgb(var(--color-secondary, 46 196 132))' : on ? (isKidTheme ? '#1E3A8A' : 'rgb(239,68,68)') : 'rgb(var(--c-surface2))')
                    : on ? (isKidTheme ? '#1E3A8A' : 'rgb(var(--color-primary))') : (isKidTheme ? playfulBorders[i % playfulBorders.length] : 'rgb(var(--c-surface2))'),
                  color: !checked && !on && !isKidTheme ? 'rgb(var(--c-muted))' : '#fff',
                }}
              >
                {checked ? (
                  correct.has(i) ? <Icon name="Check" size={26} /> : on ? <Icon name="X" size={26} /> : LETTERS[i] || `${i + 1}`
                ) : on ? (
                  <Icon name="Check" size={26} />
                ) : (
                  LETTERS[i] || `${i + 1}`
                )}
              </span>
              <span dir="auto" className="flex-1 font-bold leading-snug">{c}</span>
            </button>
          );
        })}
      </div>
      {!checked && (
        <button
          type="button"
          onClick={confirm}
          disabled={picked.size === 0}
          className="qm-pop-in mx-auto mt-3 flex items-center gap-2 rounded-2xl px-8 py-3 font-display text-white text-lg md:text-xl font-bold disabled:opacity-40 cursor-pointer shadow-lg hover:scale-[1.03] active:scale-95 transition-transform duration-150"
          style={{ background: isKidTheme ? '#16A34A' : 'rgb(var(--color-primary))' }}
        >
          <Icon name="CircleCheck" size={22} /> تأكيد الإجابة ({picked.size})
        </button>
      )}
    </div>
  );
}

/* ============ MATCH (توصيل: تصنيف / سبب ونتيجة) ============ */
export function MatchBoard({ question: q, onResolve, reveal = 0 }: { question: any; onResolve?: (ok: boolean) => void; reveal?: number }) {
  const lefts = useMemo(() => (q.pairs || []).map((p: any) => p.left), [q]);
  const rights = useMemo(() => shuffle((q.pairs || []).map((p: any) => p.right)), [q]);
  const [sel, setSel] = useState<number | null>(null);
  const [links, setLinks] = useState<Record<number, number>>({});
  const [checked, setChecked] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    if (reveal && !done.current) {
      done.current = true;
      setChecked(true);
      onResolve && onResolve(false);
    }
  }, [reveal, onResolve]);

  const rightToLeft = (rj: number) => {
    for (const li of Object.keys(links)) {
      if (links[Number(li)] === rj) return Number(li);
    }
    return -1;
  };

  const finishIfComplete = (nextLinks: Record<number, number>) => {
    if (Object.keys(nextLinks).length === lefts.length && !done.current) {
      done.current = true;
      const isCorrect = lefts.every((_: any, li: number) => {
        const rj = nextLinks[li];
        return rj != null && normalizeAr(rights[rj]) === normalizeAr(q.pairs[li].right);
      });
      setChecked(true);
      setTimeout(() => onResolve && onResolve(isCorrect), 120);
    }
  };

  const tapLeft = (li: number) => {
    if (checked) return;
    setSel(li);
  };

  const tapRight = (rj: number) => {
    if (checked || sel === null) return;
    const next = { ...links };
    for (const k of Object.keys(next)) {
      if (next[Number(k)] === rj) delete next[Number(k)];
    }
    next[sel] = rj;
    setLinks(next);
    setSel(null);
    finishIfComplete(next);
  };

  const leftStyle = (li: number) => {
    const linked = links[li] != null;
    const color = LINK_COLORS[li % LINK_COLORS.length];
    if (checked) {
      const good = links[li] != null && normalizeAr(rights[links[li]]) === normalizeAr(q.pairs[li].right);
      return {
        border: `2px solid ${good ? 'rgba(46,196,132,.9)' : 'rgba(239,68,68,.9)'}`,
        background: good ? 'rgba(46,196,132,.14)' : 'rgba(239,68,68,.12)',
      };
    }
    if (sel === li) return { border: `3px solid ${color}`, background: 'rgb(var(--c-surface))' };
    if (linked) return { border: `2px solid ${color}`, background: 'rgb(var(--c-surface))' };
    return { border: '2px solid rgb(var(--c-border))', background: 'rgb(var(--c-surface))' };
  };

  const rightStyle = (rj: number) => {
    const li = rightToLeft(rj);
    if (checked) {
      if (li < 0) return { border: '2px solid rgb(var(--c-border))', background: 'rgb(var(--c-surface))', opacity: 0.6 };
      const good = normalizeAr(rights[rj]) === normalizeAr(q.pairs[li].right);
      return {
        border: `2px solid ${good ? 'rgba(46,196,132,.9)' : 'rgba(239,68,68,.9)'}`,
        background: good ? 'rgba(46,196,132,.14)' : 'rgba(239,68,68,.12)',
      };
    }
    if (li >= 0) {
      const color = LINK_COLORS[li % LINK_COLORS.length];
      return { border: `2px solid ${color}`, background: 'rgb(var(--c-surface))' };
    }
    return { border: '2px solid rgb(var(--c-border))', background: 'rgb(var(--c-surface))' };
  };

  const badge = (li: number) => (
    <span
      className="w-9 h-9 md:w-10 md:h-10 shrink-0 rounded-xl flex items-center justify-center text-white font-display text-base font-bold shadow-xs"
      style={{ background: LINK_COLORS[li % LINK_COLORS.length] }}
    >
      {li + 1}
    </span>
  );

  return (
    <div className="w-full max-w-6xl mx-auto">
      <p className="text-[rgb(var(--c-muted))] font-display mb-1.5 flex items-center justify-center gap-2 text-xs sm:text-sm md:text-base font-bold">
        <Icon name="Link2" size={16} /> اضغط عنصراً من اليمين ثم ما يناسبه من اليسار
      </p>
      <div className={`grid grid-cols-2 ${checked ? 'gap-2 md:gap-3' : 'gap-3 md:gap-5'} w-full text-right`}>
        <div className={`flex flex-col ${checked ? 'gap-1' : 'gap-2.5'}`}>
          {lefts.map((t: string, li: number) => (
            <button
              key={li}
              type="button"
              onClick={() => tapLeft(li)}
              disabled={checked}
              className={`qm-slide-r rounded-2xl ${
                checked ? 'py-1.5 px-3 min-h-[2.35rem] md:min-h-[2.6rem]' : 'p-3 md:p-4 min-h-[3.5rem] md:min-h-[4.25rem]'
              } flex items-center gap-2.5 transition-[transform,colors] duration-150 text-right cursor-pointer shadow-xs border-2 ${
                !checked ? 'hover:scale-[1.015] active:scale-[0.98]' : ''
              }`}
              style={{
                ...leftStyle(li),
                fontSize: checked
                  ? 'calc(clamp(0.92rem, 1.5vw, 1.25rem) * var(--question-font-scale, 1))'
                  : 'calc(clamp(1.05rem, 1.9vw, 1.6rem) * var(--question-font-scale, 1))',
                animationDelay: `${(li * 0.05).toFixed(2)}s`,
              }}
            >
              {(links[li] != null || checked) && badge(li)}
              <span dir="auto" className="flex-1 font-bold leading-snug">{t}</span>
            </button>
          ))}
        </div>
        <div className={`flex flex-col ${checked ? 'gap-1' : 'gap-2.5'}`}>
          {rights.map((t: string, rj: number) => {
            const li = rightToLeft(rj);
            return (
              <button
                key={rj}
                type="button"
                onClick={() => tapRight(rj)}
                disabled={checked || sel === null}
                className={`qm-slide-l rounded-2xl ${
                  checked ? 'py-1.5 px-3 min-h-[2.35rem] md:min-h-[2.6rem]' : 'p-3 md:p-4 min-h-[3.5rem] md:min-h-[4.25rem]'
                } flex items-center gap-2.5 transition-[transform,colors] duration-150 text-right disabled:cursor-default cursor-pointer shadow-xs border-2 ${
                  !checked && sel !== null ? 'hover:scale-[1.015] active:scale-[0.98]' : ''
                }`}
                style={{
                  ...rightStyle(rj),
                  fontSize: checked
                    ? 'calc(clamp(0.92rem, 1.5vw, 1.25rem) * var(--question-font-scale, 1))'
                    : 'calc(clamp(1.05rem, 1.9vw, 1.6rem) * var(--question-font-scale, 1))',
                  animationDelay: `${(rj * 0.05).toFixed(2)}s`,
                }}
              >
                {li >= 0 && badge(li)}
                <span dir="auto" className="flex-1 font-bold leading-snug">{t}</span>
              </button>
            );
          })}
        </div>
      </div>
      {checked && (
        <div
          dir="auto"
          className="qm-pop-in mt-1.5 w-full rounded-2xl p-2 sm:p-2.5 text-right shadow-md"
          style={{ background: 'rgba(46,196,132,.12)', border: '2px solid rgba(46,196,132,.35)' }}
        >
          <div className="font-display text-[rgb(var(--c-muted))] mb-0.5 flex items-center gap-1.5 justify-end text-xs font-bold">
            <Icon name="CircleCheck" size={14} /> التوصيل الصحيح
          </div>
          <ul
            className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 font-bold"
            style={{ fontSize: 'calc(clamp(0.88rem, 1.35vw, 1.15rem) * var(--question-font-scale, 1))' }}
          >
            {(q.pairs || []).map((p: any, k: number) => (
              <li key={k} dir="auto" className="truncate">{p.left} ← {p.right}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}



