import { useSettings } from '../store';
import { Icon } from './ui';

const TIMER_PRESETS = [
  { value: 15, label: '15 ثانية', shortLabel: '15ث', desc: 'إيقاع سريع وتنافسي' },
  { value: 30, label: '30 ثانية', shortLabel: '30ث', desc: 'تفكير متوازن' },
  { value: 45, label: '45 ثانية', shortLabel: '45ث ⭐', desc: 'الافتراضي الموصى به' },
  { value: 60, label: '60 ثانية', shortLabel: '60ث', desc: 'دقيقة للشرح والتفكير' },
  { value: 90, label: '90 ثانية', shortLabel: '90ث', desc: 'مسائل وتفكير أعمق' },
  { value: 120, label: '120 ثانية', shortLabel: '120ث', desc: 'دقيقتان للنقاش' },
  { value: 0, label: 'بدون مؤقت', shortLabel: 'مفتوح ⏳', desc: 'وقت مفتوح للنقاش الصفي' },
];

/**
 * Reusable banner embedded in all Game Setup screens before starting the game
 */
export function GameSetupTimerSection({ className = '' }: { className?: string }) {
  const { settings, update } = useSettings();
  const currentTimer = typeof settings?.quizTimer === 'number' ? settings.quizTimer : 45;

  const handleSelect = (val: number) => {
    update({ quizTimer: val, explicitZeroTimer: val === 0 });
  };

  return (
    <div className={`p-3.5 sm:p-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] shadow-xs text-right ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Icon name="Timer" size={17} />
          </div>
          <div>
            <div className="font-display font-black text-xs sm:text-sm text-[rgb(var(--c-text))] flex items-center gap-1.5">
              <span>تحديد وقت السؤال لهذه الجولة</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-normal">
                {currentTimer > 0 ? `${currentTimer} ثانية` : 'وقت مفتوح'}
              </span>
            </div>
            <p className="text-[11px] text-[rgb(var(--c-muted))]">
              يظهر العداد في منتصف الشاشة أسفل السؤال مع إمكانية إيقافه أو زيادته
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
        {TIMER_PRESETS.map(opt => {
          const isSelected = currentTimer === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => handleSelect(opt.value)}
              className={`px-2 py-1.5 rounded-xl text-xs font-display font-bold transition-all cursor-pointer border text-center flex flex-col items-center justify-center gap-0.5 ${
                isSelected
                  ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 border-amber-300 shadow-xs scale-[1.02] ring-2 ring-amber-300/60 font-black'
                  : 'surface border-[rgb(var(--c-border))] hover:border-amber-400/50 text-[rgb(var(--c-text))] hover:text-amber-300'
              }`}
            >
              <span>{opt.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
