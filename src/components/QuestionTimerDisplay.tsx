import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Icon } from './ui';

export interface QuestionTimerHandle {
  addSeconds: (seconds: number) => void;
  stop: () => void;
}

interface QuestionTimerDisplayProps {
  questionKey: string;
  initialSeconds: number;
  disableTimer?: boolean;
  paused: boolean;
  stopped: boolean;
  compact?: boolean;
  playSfx: (url: string) => void;
  onTimeout: () => void;
}

export const QuestionTimerDisplay = forwardRef<QuestionTimerHandle, QuestionTimerDisplayProps>(
  function QuestionTimerDisplay(
    {
      questionKey,
      initialSeconds,
      disableTimer = false,
      paused,
      stopped,
      compact = false,
      playSfx,
      onTimeout,
    },
    ref
  ) {
    const resetSig = `${questionKey}|${initialSeconds}`;
    const [lastResetSig, setLastResetSig] = useState(resetSig);
    const [left, setLeft] = useState(initialSeconds);
    const intervalRef = useRef<any>(null);
    const timedOutRef = useRef(false);
    const onTimeoutRef = useRef(onTimeout);
    const playSfxRef = useRef(playSfx);

    if (lastResetSig !== resetSig) {
      setLastResetSig(resetSig);
      setLeft(initialSeconds);
      timedOutRef.current = false;
    }

    useEffect(() => {
      onTimeoutRef.current = onTimeout;
    }, [onTimeout]);

    useEffect(() => {
      playSfxRef.current = playSfx;
    }, [playSfx]);

    useImperativeHandle(
      ref,
      () => ({
        addSeconds: (seconds: number) => {
          setLeft(l => Math.max(0, l + seconds));
        },
        stop: () => {
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
          }
        },
      }),
      []
    );

    const hasRemaining = left > 0;

    // Manage interval lifecycle isolated to this component so 1s ticks never re-render QuestionStage
    useEffect(() => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }

      if (disableTimer || initialSeconds <= 0 || paused || stopped || timedOutRef.current || !hasRemaining) {
        return;
      }

      intervalRef.current = setInterval(() => {
        setLeft(l => {
          if (l <= 1) {
            if (intervalRef.current) {
              clearInterval(intervalRef.current);
              intervalRef.current = null;
            }
            return 0;
          }
          return l - 1;
        });
      }, 1000);

      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      };
    }, [disableTimer, initialSeconds, paused, stopped, resetSig, hasRemaining]);

    // Pure side effect for countdown tick SFX during last 10 seconds
    useEffect(() => {
      if (disableTimer || initialSeconds <= 0 || paused || stopped) return;
      if (left > 0 && left <= 10 && left < initialSeconds) {
        playSfxRef.current(left <= 5 ? 'urgent-tick' : 'tick');
      }
    }, [left, disableTimer, initialSeconds, paused, stopped]);

    useEffect(() => {
      if (!disableTimer && initialSeconds > 0 && left === 0 && !stopped && !timedOutRef.current) {
        timedOutRef.current = true;
        onTimeoutRef.current();
      }
    }, [left, disableTimer, initialSeconds, stopped]);

    if (disableTimer) return null;

    if (initialSeconds <= 0) {
      return (
        <div className={`${compact ? 'shrink-0' : 'mt-2 sm:mt-2.5 mx-auto'} flex items-center justify-center gap-1.5 select-none`}>
          <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl surface2 border border-[rgb(var(--c-border))]/60 text-[11px] text-[rgb(var(--c-muted))] font-display">
            <Icon name="Clock" size={12} className="text-amber-400" />
            <span>وقت مفتوح</span>
          </div>
        </div>
      );
    }

    const isUrgent = left <= 5;
    const isWarning = left <= 15 && left > 5;
    const progressPercent = initialSeconds > 0 ? Math.max(0, Math.min(100, (left / initialSeconds) * 100)) : 0;

    return (
      <div className={`${compact ? 'shrink-0' : 'mt-2 sm:mt-3 mx-auto'} flex items-center justify-center gap-1.5 select-none`}>
        <div
          className={`font-display rounded-xl tabular-nums border flex items-center shadow-xs transition-colors select-none ${
            compact
              ? 'gap-1 px-2 py-0.5 text-[11px]'
              : 'rounded-2xl border-2 gap-2.5 sm:gap-3 px-3.5 sm:px-5 py-1 sm:py-1.5 text-sm sm:text-base'
          } ${
            isUrgent
              ? 'text-red-400 border-red-500 bg-red-500/15 animate-pop font-black ring-2 ring-red-500/40'
              : isWarning
              ? 'text-amber-300 border-amber-500 bg-amber-500/15 font-black'
              : 'text-[rgb(var(--c-text))] border-[rgb(var(--c-border))] surface font-black'
          }`}
        >
          <Icon
            name="Timer"
            size={compact ? 12 : isUrgent ? 19 : 17}
            strokeWidth={2.4}
            duotone
            className={isUrgent ? 'animate-spin text-red-400' : isWarning ? 'text-amber-400' : 'text-[rgb(var(--color-primary))]'}
          />
          <span className="flex items-baseline gap-0.5">
            <span className={`font-black tabular-nums leading-none ${compact ? 'text-xs sm:text-sm' : 'text-xl sm:text-2xl'}`}>
              {left}
            </span>
            <span className={`${compact ? 'text-[9px]' : 'text-xs sm:text-sm'} font-bold opacity-90`}>ث</span>
          </span>

          <div className={`${compact ? 'w-8 sm:w-12 h-1 hidden md:block' : 'w-14 sm:w-22 md:w-28 h-2.5 ml-1 hidden xs:block'} bg-black/25 rounded-full overflow-hidden`}>
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isUrgent ? 'bg-red-500' : isWarning ? 'bg-amber-400' : 'bg-[rgb(var(--color-primary))]'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {paused && (
            <span className="text-[10px] font-bold text-amber-300 px-1 py-0.5 rounded bg-amber-500/20 border border-amber-500/30">
              متوقف
            </span>
          )}
        </div>
      </div>
    );
  }
);
