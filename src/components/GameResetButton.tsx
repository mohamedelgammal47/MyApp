import { useState, useEffect } from 'react';
import { Icon } from './ui';

interface GameResetButtonProps {
  onReset: () => void;
  label?: string;
  compact?: boolean;
}

/**
 * Isolated Game Reset Button:
 * Equipped with a 2-step safety confirmation so it can never be pressed by
 * mistake during gameplay. Supports a compact mode for the merged Header.
 */
export default function GameResetButton({
  onReset,
  label = 'إعادة ضبط',
  compact = false,
}: GameResetButtonProps) {
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(timer);
  }, [confirming]);

  return (
    <div
      className="relative inline-flex items-center shrink-0 select-none print:hidden"
      dir="rtl"
    >
      {!confirming ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className={
            compact
              ? 'px-2 py-1 min-h-[28px] rounded-lg surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-rose-300 hover:border-rose-500/40 text-[10px] font-display font-bold flex items-center gap-1 shadow-xs cursor-pointer transition-all opacity-85 hover:opacity-100 whitespace-nowrap touch-manipulation'
              : 'px-2.5 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-rose-300 hover:border-rose-500/40 text-[11px] font-display font-bold flex items-center gap-1.5 shadow-md cursor-pointer transition-all opacity-75 hover:opacity-100 whitespace-nowrap touch-manipulation'
          }
          title="إعادة ضبط اللعبة وإعداد المتسابقين من جديد (منفصل لمنع الضغط بالخطأ)"
        >
          <Icon name="RotateCcw" size={compact ? 11 : 13} />
          <span className={compact ? 'hidden sm:inline' : ''}>{label}</span>
        </button>
      ) : (
        <div
          className={`flex items-center gap-1.5 p-1.5 rounded-2xl surface border-2 border-rose-500/60 shadow-2xl animate-pop ${
            compact ? 'absolute top-full left-0 mt-1.5 z-[70]' : ''
          }`}
        >
          <span className="text-[11px] font-display font-black text-rose-300 px-1.5 whitespace-nowrap">
            تأكيد إعادة الضبط؟
          </span>
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              onReset();
            }}
            className="px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display font-black text-[11px] cursor-pointer active:scale-95 transition-all"
          >
            نعم
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="px-2 py-1 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] font-display font-bold text-[11px] cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      )}
    </div>
  );
}
