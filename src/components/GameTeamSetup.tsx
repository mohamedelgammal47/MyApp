import { useState } from 'react';
import { Icon } from './ui';
import { NamingCategoryOption } from '../lib/teamPresets';

export type SetupAccent = 'blue' | 'amber' | 'primary' | 'red';

const ACCENT_STYLES: Record<
  SetupAccent,
  {
    catActive: string;
    catIcon: string;
    catHover: string;
    countText: string;
    pillActive: string;
    slider: string;
    btnHover: string;
  }
> = {
  blue: {
    catActive: 'border-blue-500 bg-blue-500/10 text-[rgb(var(--c-text))] shadow-md',
    catIcon: 'text-blue-500',
    catHover: 'hover:border-blue-400',
    countText: 'text-blue-500',
    pillActive: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-400 shadow-md scale-105',
    slider: 'accent-blue-600',
    btnHover: 'hover:bg-blue-600 hover:text-white',
  },
  amber: {
    catActive: 'border-amber-500 bg-amber-500/10 text-[rgb(var(--c-text))] shadow-md',
    catIcon: 'text-amber-500',
    catHover: 'hover:border-amber-400',
    countText: 'text-amber-500',
    pillActive: 'bg-amber-500 text-slate-950 font-bold border-amber-400 shadow-md scale-105',
    slider: 'accent-amber-500',
    btnHover: 'hover:bg-amber-500 hover:text-slate-950',
  },
  primary: {
    catActive: 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/10 shadow-md',
    catIcon: 'text-[rgb(var(--color-primary))]',
    catHover: 'hover:border-[rgb(var(--c-border))]/80',
    countText: 'text-[rgb(var(--color-primary))]',
    pillActive: 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))] shadow-md scale-105',
    slider: 'accent-[rgb(var(--color-primary))]',
    btnHover: 'hover:bg-[rgb(var(--color-primary))] hover:text-white',
  },
  red: {
    catActive: 'border-red-400 bg-red-500/15 font-bold text-[rgb(var(--c-text))]',
    catIcon: 'text-red-400',
    catHover: 'hover:border-red-400/60',
    countText: 'text-red-400',
    pillActive: 'bg-red-500 text-white border-red-300 shadow-sm',
    slider: 'accent-red-500',
    btnHover: 'hover:bg-red-500 hover:text-white',
  },
};

interface TeamCategorySelectorProps<T extends string> {
  value: T;
  options: NamingCategoryOption<T>[];
  onChange: (id: T) => void;
  accent?: SetupAccent;
  columnsClass?: string;
  compact?: boolean;
  label?: string;
  onShuffleNames?: () => void;
  previewNames?: string[];
  shuffleLabel?: string;
}

export function TeamCategorySelector<T extends string>({
  value,
  options,
  onChange,
  accent = 'primary',
  columnsClass = 'grid grid-cols-2 gap-3',
  compact = false,
  label,
  onShuffleNames,
  previewNames,
  shuffleLabel = 'خلط أسماء المجموعات عشوائياً',
}: TeamCategorySelectorProps<T>) {
  const styles = ACCENT_STYLES[accent];
  const [shuffleTick, setShuffleTick] = useState(0);

  const handleShuffle = () => {
    if (!onShuffleNames) return;
    setShuffleTick(t => t + 1);
    onShuffleNames();
  };

  return (
    <div>
      {label && (
        <label className="block text-sm font-bold text-[rgb(var(--c-muted))] mb-2 text-right">
          {label}
        </label>
      )}
      <div className={columnsClass}>
        {options.map(opt => {
          const isActive = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`${
                compact ? 'p-3 border' : 'p-3.5 sm:p-4 border-2'
              } rounded-2xl text-right transition-all cursor-pointer flex items-center justify-between ${
                isActive
                  ? styles.catActive
                  : `border-[rgb(var(--c-border))] surface2 ${styles.catHover}`
              }`}
            >
              <span className={`font-display ${compact ? 'text-xs sm:text-sm whitespace-nowrap' : 'text-sm sm:text-base font-bold'}`}>
                {opt.label}
              </span>
              <Icon
                name={opt.icon}
                size={compact ? 18 : 20}
                className={isActive ? styles.catIcon : 'text-[rgb(var(--c-muted))]'}
              />
            </button>
          );
        })}
      </div>

      {onShuffleNames && (
        <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleShuffle}
            className={`px-3 py-1.5 rounded-xl border text-xs font-display font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0 surface2 border-[rgb(var(--c-border))] ${styles.catHover} text-[rgb(var(--c-text))] shadow-xs`}
            title="تبديل وخلط أسماء المجموعات عشوائياً لتجنب التكرار"
          >
            <Icon
              key={shuffleTick}
              name="Shuffle"
              size={14}
              className={`${styles.catIcon} ${shuffleTick > 0 ? 'animate-pop' : ''}`}
            />
            <span>{shuffleLabel}</span>
          </button>

          {previewNames && previewNames.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap min-w-0 flex-1 justify-end">
              {previewNames.slice(0, 6).map((name, idx) => (
                <span
                  key={`${idx}-${name}`}
                  className="px-2 py-0.5 rounded-lg text-[11px] font-display font-bold surface2 border border-[rgb(var(--c-border))]/80 text-[rgb(var(--c-muted))] truncate max-w-[115px]"
                >
                  {name}
                </span>
              ))}
              {previewNames.length > 6 && (
                <span className="text-[11px] font-display font-bold text-[rgb(var(--c-muted))] px-1">
                  +{previewNames.length - 6}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const DEFAULT_PRESETS = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];

interface TeamCountSelectorProps {
  count: number;
  onChange: (nextCount: number) => void;
  isIndividual: boolean;
  accent?: SetupAccent;
  min?: number;
  maxGroup?: number;
  maxIndividual?: number;
  presets?: number[];
  label?: string;
}

export function TeamCountSelector({
  count,
  onChange,
  isIndividual,
  accent = 'primary',
  min = 2,
  maxGroup = 20,
  maxIndividual = 35,
  presets = DEFAULT_PRESETS,
  label,
}: TeamCountSelectorProps) {
  const styles = ACCENT_STYLES[accent];
  const max = isIndividual ? maxIndividual : maxGroup;

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <label className="text-sm font-bold text-[rgb(var(--c-muted))]">
          {label || `عدد ${isIndividual ? 'الطلاب' : 'المجموعات'}:`}
        </label>
        <span className={`font-display font-black text-2xl tabular-nums ${styles.countText}`}>
          {count}
        </span>
      </div>

      {presets.length > 0 && (
        <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5 mb-2.5">
          {presets.map(num => (
            <button
              key={num}
              type="button"
              onClick={() => onChange(num)}
              className={`py-1.5 px-1 rounded-xl text-xs font-black transition-all cursor-pointer border tabular-nums ${
                count === num
                  ? styles.pillActive
                  : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
              }`}
            >
              {num}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3 surface2 p-2.5 rounded-2xl border border-[rgb(var(--c-border))]">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, count - 1))}
          className={`w-11 h-11 rounded-xl bg-[rgb(var(--c-surface))] flex items-center justify-center font-bold text-xl cursor-pointer transition-colors ${styles.btnHover}`}
          aria-label="تقليل العدد"
        >
          <Icon name="Minus" size={20} />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          value={count}
          onChange={e => onChange(Number(e.target.value))}
          className={`flex-1 ${styles.slider} cursor-pointer h-2.5`}
        />
        <button
          type="button"
          onClick={() => onChange(Math.min(max, count + 1))}
          className={`w-11 h-11 rounded-xl bg-[rgb(var(--c-surface))] flex items-center justify-center font-bold text-xl cursor-pointer transition-colors ${styles.btnHover}`}
          aria-label="زيادة العدد"
        >
          <Icon name="Plus" size={20} />
        </button>
      </div>
    </div>
  );
}
