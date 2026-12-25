import React from 'react';
import { Icon } from './ui';

export interface ExtraDockAction {
  label: string;
  icon?: string;
  onClick: () => void;
  className?: string;
  disabled?: boolean;
}

export interface DualSideGameDockProps {
  activeTeamName?: string;
  activeTeamColor?: string;
  teamName?: string;
  teamColor?: string;
  turnLabel?: string;
  onSpin?: () => void;
  spinLabel?: string;
  spinning?: boolean;
  onStartQuestion?: () => void;
  startLabel?: string;
  startIcon?: string;
  startDisabled?: boolean;
  onJoker?: () => void;
  showJoker?: boolean;
  jokerLabel?: string;
  jokerBadgeText?: string;
  jokerAvailable?: boolean;
  jokerUsed?: boolean;
  onSecondaryAction?: () => void;
  secondaryLabel?: string;
  secondaryIcon?: string;
  secondaryDisabled?: boolean;
  secondaryClassName?: string;
  extraActions?: ExtraDockAction[];
  extraContent?: React.ReactNode;
  children?: React.ReactNode;
}

export default function DualSideGameDock({
  activeTeamName,
  activeTeamColor,
  teamName,
  teamColor,
  turnLabel = 'الدور الآن',
  onSpin,
  spinLabel = 'أدِر العجلة',
  spinning = false,
  onStartQuestion,
  startLabel = 'ابدأ السؤال العادي',
  startIcon = 'HelpCircle',
  startDisabled = false,
  onJoker,
  showJoker,
  jokerLabel = 'تفعيل الجوكر',
  jokerBadgeText = '+50 نقطة للصواب · -50 للخطأ',
  jokerAvailable = false,
  jokerUsed = false,
  onSecondaryAction,
  secondaryLabel,
  secondaryIcon = 'Zap',
  secondaryDisabled = false,
  extraActions,
  extraContent,
  children,
}: DualSideGameDockProps) {
  const resolvedTeamName = activeTeamName || teamName;
  const resolvedTeamColor = activeTeamColor || teamColor || '#F59E0B';
  const canShowJoker = Boolean(onJoker && (jokerAvailable || showJoker) && !jokerUsed);

  const hasAnyAction = Boolean(
    onSpin ||
      onStartQuestion ||
      (onSecondaryAction && secondaryLabel) ||
      canShowJoker ||
      jokerUsed ||
      (extraActions && extraActions.length > 0) ||
      extraContent
  );

  const bar = hasAnyAction ? (
    <div
      data-testid="inline-game-dock"
      className="shrink-0 w-full max-w-5xl mx-auto px-2.5 py-1.5 rounded-2xl surface2 border border-[rgb(var(--c-border))] shadow-xs flex items-center justify-between gap-2 flex-wrap select-none"
      style={{
        ['--turn-color' as any]: resolvedTeamColor,
        borderColor: `color-mix(in srgb, ${resolvedTeamColor} 55%, rgb(var(--c-border)))`,
      }}
    >
      <div
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl active-turn-team shrink-0"
        style={{ ['--turn-color' as any]: resolvedTeamColor }}
      >
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: resolvedTeamColor }}
        />
        <span className="text-xs font-display active-turn-name truncate max-w-[160px]">
          {resolvedTeamName || turnLabel}
        </span>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap justify-center">
        {onSpin && (
          <button
            type="button"
            onClick={onSpin}
            disabled={spinning}
            className="py-1.5 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:brightness-110 text-white font-display font-black text-xs shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all disabled:opacity-40"
          >
            <Icon name="Disc3" size={14} className={spinning ? 'animate-spin' : ''} />
            <span>{spinLabel}</span>
          </button>
        )}

        {onStartQuestion && (
          <button
            type="button"
            onClick={onStartQuestion}
            disabled={startDisabled}
            className="py-1.5 px-3.5 rounded-xl text-white font-display font-black text-xs shadow-sm flex items-center gap-1.5 cursor-pointer hover:brightness-110 active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none border border-white/20"
            style={{
              background: `linear-gradient(135deg, ${resolvedTeamColor}, #2563EB)`,
            }}
          >
            <Icon name={startIcon as any} size={14} />
            <span>{startLabel}</span>
          </button>
        )}

        {onSecondaryAction && secondaryLabel && (
          <button
            type="button"
            onClick={onSecondaryAction}
            disabled={secondaryDisabled}
            className="py-1.5 px-3 rounded-xl surface border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all disabled:opacity-40"
          >
            <Icon name={secondaryIcon as any} size={14} />
            <span>{secondaryLabel}</span>
          </button>
        )}

        {canShowJoker && (
          <button
            type="button"
            onClick={onJoker}
            className="py-1.5 px-3 rounded-xl bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-xs shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all border border-amber-200"
            title={jokerBadgeText}
          >
            <Icon name="Sparkles" size={13} strokeWidth={2.5} />
            <span>{jokerLabel}</span>
          </button>
        )}

        {jokerUsed && (
          <span className="py-1 px-2.5 rounded-lg surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] font-display font-bold text-[10px] opacity-65 flex items-center gap-1">
            <Icon name="Sparkles" size={11} />
            <span>تم استخدام الجوكر</span>
          </span>
        )}

        {extraActions &&
          extraActions.map((act, idx) => (
            <button
              key={idx}
              type="button"
              onClick={act.onClick}
              disabled={act.disabled}
              className={
                act.className ||
                'py-1.5 px-3 rounded-xl surface border border-[rgb(var(--c-border))] hover:border-amber-400/50 text-[rgb(var(--c-text))] font-display font-bold text-xs flex items-center gap-1 cursor-pointer active:scale-95 transition-all disabled:opacity-40'
              }
            >
              {act.icon && <Icon name={act.icon as any} size={12} />}
              <span>{act.label}</span>
            </button>
          ))}

        {extraContent}
      </div>
    </div>
  ) : null;

  if (!children) {
    return bar;
  }

  return (
    <div className="w-full flex-1 flex flex-col min-h-0 gap-2">
      <div className="w-full flex-1 flex flex-col min-h-0">{children}</div>
      {bar}
    </div>
  );
}
