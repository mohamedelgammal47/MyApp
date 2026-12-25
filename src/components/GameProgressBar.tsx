import { Icon } from './ui';

interface GameProgressBarProps {
  /** Number of answered/completed items or 1-based current step when isOneBased=true */
  answered: number;
  total: number;
  round?: number;
  totalRounds?: number;
  /** Optional custom label instead of "السؤال" (e.g. "الخزينة" or "الدائرة") */
  unitLabel?: string;
  /** Use luminous colors when rendered inside a dark HUD panel */
  dark?: boolean;
  /** Inline compact chip for the merged gameplay Header */
  compact?: boolean;
  className?: string;
}

export default function GameProgressBar({
  answered,
  total,
  round,
  totalRounds,
  unitLabel = 'السؤال',
  dark = false,
  compact = false,
  className = '',
}: GameProgressBarProps) {
  const safeTotal = Math.max(1, total);
  const currentStep = Math.min(safeTotal, Math.max(1, answered + 1));
  const pct = Math.min(100, Math.round((Math.min(answered, safeTotal) / safeTotal) * 100));

  const isFinalRound = Boolean(totalRounds && totalRounds > 1 && round && round >= totalRounds);
  const isFinalQuestion = safeTotal > 1 && answered >= safeTotal - 1;
  const showFinalAlert = isFinalRound || isFinalQuestion;

  if (compact) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border shrink-0 text-[10px] sm:text-[11px] font-display font-bold tabular-nums ${
          dark
            ? 'on-dark bg-slate-900/90 border-slate-700 text-slate-200'
            : 'surface2 border-[rgb(var(--c-border))]/80 text-[rgb(var(--c-text))]'
        } ${className}`}
        aria-label="تقدم الجولة"
      >
        <span className="font-black whitespace-nowrap">
          {unitLabel} {currentStep}/{safeTotal}
        </span>
        {round && totalRounds && totalRounds > 1 && (
          <span className="opacity-75 whitespace-nowrap hidden md:inline">
            ج{Math.min(round, totalRounds)}/{totalRounds}
          </span>
        )}
        <div
          className={`w-10 h-1 rounded-full overflow-hidden hidden sm:block ${
            dark ? 'bg-slate-800' : 'bg-black/20'
          }`}
        >
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${Math.max(6, pct)}%`,
              background: showFinalAlert
                ? 'linear-gradient(90deg, #F59E0B, #EF4444)'
                : 'rgb(var(--color-primary))',
            }}
          />
        </div>
        {showFinalAlert && (
          <Icon
            name="Flame"
            size={12}
            className={`shrink-0 ${dark ? 'text-amber-300' : 'text-amber-500'}`}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`w-full flex flex-col gap-1 ${dark ? 'on-dark' : ''} ${className}`}
      aria-label="تقدم الجولة"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap text-xs font-display font-bold">
        <div
          className={`flex items-center gap-2 tabular-nums ${
            dark ? 'text-slate-200' : 'text-[rgb(var(--c-muted))]'
          }`}
        >
          <span className={dark ? 'text-white font-black' : 'text-[rgb(var(--c-text))] font-black'}>
            {unitLabel} {currentStep} / {safeTotal}
          </span>
          {round && totalRounds && totalRounds > 1 && (
            <>
              <span aria-hidden="true" className="opacity-50">·</span>
              <span>
                الجولة {Math.min(round, totalRounds)} / {totalRounds}
              </span>
            </>
          )}
          <span aria-hidden="true" className="opacity-50 hidden sm:inline">·</span>
          <span className="hidden sm:inline opacity-80">{pct}%</span>
        </div>

        {showFinalAlert && (
          <div
            className={`inline-flex items-center gap-1 font-display font-black text-xs whitespace-nowrap ${
              dark ? 'text-amber-300' : 'text-amber-600'
            }`}
          >
            <Icon name="Flame" size={14} className="shrink-0" />
            <span>{isFinalQuestion ? 'السؤال الأخير الحاسم!' : 'الجولة الحاسمة الأخيرة!'}</span>
          </div>
        )}
      </div>

      <div
        className={`w-full h-1.5 rounded-full overflow-hidden ${
          dark ? 'bg-slate-800' : 'bg-[rgb(var(--c-surface2))]'
        }`}
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${Math.max(4, pct)}%`,
            background: showFinalAlert
              ? 'linear-gradient(90deg, #F59E0B, #EF4444)'
              : 'rgb(var(--color-primary))',
          }}
        />
      </div>
    </div>
  );
}
