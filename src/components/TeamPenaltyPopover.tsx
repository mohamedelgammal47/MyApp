import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Snowflake, TrendingDown, Sparkles, X, ShieldAlert, Plus, Minus, CheckCircle2, Flame, RotateCcw, ShieldCheck, UserX } from 'lucide-react';
import { useAudio } from '../store';

export type TeamPenalty = 'freeze' | 'half_points' | null;

interface TeamPenaltyPopoverProps {
  teamName: string;
  penalty?: TeamPenalty;
  onSetPenalty: (penalty: TeamPenalty) => void;
  onAdjustScore?: (delta: number) => void;
  currentScore?: number;
  currentStreak?: number;
  onAdjustStreak?: (delta: number) => void;
  isEliminated?: boolean;
  onRevive?: () => void;
  onExpel?: () => void;
  className?: string;
  children?: React.ReactNode;
  align?: 'left' | 'right' | 'center';
  hideTriggerBadges?: boolean;
  isJoker?: boolean;
}

export const TeamPenaltyPopover: React.FC<TeamPenaltyPopoverProps> = ({
  teamName,
  penalty = null,
  onSetPenalty,
  onAdjustScore,
  currentScore,
  currentStreak,
  onAdjustStreak,
  isEliminated = false,
  onRevive,
  onExpel,
  className = '',
  children,
  hideTriggerBadges = false,
  isJoker = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [confirmExpel, setConfirmExpel] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; isCentered: boolean }>({
    top: 0,
    left: 0,
    isCentered: false,
  });

  const { playSfx } = useAudio();

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // If screen is narrow (mobile or tablet portrait), center nicely
    if (vw < 640) {
      setCoords({ top: vh / 2, left: vw / 2, isCentered: true });
      return;
    }

    const popoverWidth = 340;
    const popoverHeight = 440;

    // Horizontal placement: try to center under the trigger, clamp inside viewport
    let left = rect.left + rect.width / 2 - popoverWidth / 2;
    if (left < 16) left = 16;
    if (left + popoverWidth > vw - 16) left = vw - popoverWidth - 16;

    // Vertical placement: place below if room, otherwise place above
    let top = rect.bottom + 8;
    if (top + popoverHeight > vh - 16 && rect.top - popoverHeight - 8 > 16) {
      top = rect.top - popoverHeight - 8;
    }

    setCoords({ top, left, isCentered: false });
  };

  const handleOpen = (e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    e.preventDefault();
    updatePosition();
    setIsOpen(true);
  };

  const handleClose = () => {
    setIsOpen(false);
    setConfirmExpel(false);
  };

  // Close on Escape or click outside
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  const handleSelectPenalty = (type: TeamPenalty) => {
    onSetPenalty(type);
    setIsOpen(false);
    if (type === 'freeze') {
      playSfx('freeze');
    } else if (type === 'half_points') {
      playSfx('penalty');
    } else {
      playSfx('unfreeze');
    }
  };

  const handleScoreAdjust = (delta: number) => {
    if (onAdjustScore) {
      onAdjustScore(delta);
      if (delta > 0) {
        playSfx('correct');
      } else {
        playSfx('penalty');
      }
    }
  };

  const handleStreakAdjust = (delta: number) => {
    if (onAdjustStreak) {
      onAdjustStreak(delta);
      if (delta > 0) {
        playSfx('correct');
      } else {
        playSfx('unfreeze');
      }
    }
  };

  const handleQuickCompensate = () => {
    if (onAdjustScore) onAdjustScore(10);
    if (onAdjustStreak) onAdjustStreak(1);
    if (onRevive && isEliminated) onRevive();
    playSfx('correct');
  };

  const handleReviveClick = () => {
    if (onRevive) {
      onRevive();
      playSfx('correct');
      setIsOpen(false);
    }
  };

  return (
    <div className={`relative inline-block ${className}`} ref={triggerRef}>
      {/* Trigger element */}
      <div
        role="button"
        tabIndex={0}
        onClick={handleOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            handleOpen(e as any);
          }
        }}
        className={`group relative text-right transition-all duration-200 focus:outline-none select-none cursor-pointer ${
          hideTriggerBadges
            ? 'hover:opacity-90 active:scale-95'
            : penalty === 'freeze'
            ? 'ring-2 ring-cyan-400 rounded-xl bg-cyan-500/15 p-1'
            : penalty === 'half_points'
            ? 'ring-2 ring-amber-400 rounded-xl bg-amber-500/15 p-1'
            : 'hover:opacity-90 active:scale-95'
        }`}
        title="انقر لتعديل النقاط أو استعادة التقدم التراكمي أو إدارة العقوبات"
      >
        <div className="flex items-center gap-1.5 flex-wrap pointer-events-none">
          {children || <span className="font-black text-[rgb(var(--c-text))]">{teamName}</span>}

          {/* Penalty Indicator Badges (hidden from status bar when hideTriggerBadges is enabled) */}
          {!hideTriggerBadges && penalty === 'freeze' && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs font-black bg-cyan-500 text-white shadow-sm shadow-cyan-500/50 animate-pulse">
              <Snowflake className="w-3 h-3 animate-spin" style={{ animationDuration: '6s' }} />
              <span>مُجمّد</span>
            </span>
          )}

          {!hideTriggerBadges && penalty === 'half_points' && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs font-black bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/50">
              <TrendingDown className="w-3 h-3" />
              <span>نصف نقاط</span>
            </span>
          )}
        </div>
      </div>

      {/* Floating Penalty Popover rendered via Portal directly in body to avoid overflow clipping */}
      {isOpen &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center pointer-events-auto">
            {/* Backdrop */}
            <div
              className="fixed inset-0 bg-slate-950/75 transition-opacity animate-fade-in"
              onClick={handleClose}
            />

            {/* Content Card */}
            <div
              ref={popoverRef}
              onClick={(e) => e.stopPropagation()}
              style={
                coords.isCentered
                  ? { position: 'relative', width: '92%', maxWidth: '350px' }
                  : {
                      position: 'fixed',
                      top: `${coords.top}px`,
                      left: `${coords.left}px`,
                      width: '340px',
                    }
              }
              className="z-[10000] p-4 rounded-3xl surface border-2 border-amber-500/40 shadow-2xl text-[rgb(var(--c-text))] text-right animate-scaleup select-none max-h-[90vh] overflow-y-auto"
              dir="rtl"
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-[rgb(var(--c-border))]/60">
                <div className="flex items-center gap-2 text-sm font-black text-amber-400">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                    <ShieldAlert className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs text-[rgb(var(--c-muted))] font-normal">تحكم المعلم الفوري والنقاط</div>
                    <div className="truncate max-w-[190px] text-[rgb(var(--c-text))] font-bold">{teamName}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  className="p-1.5 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] rounded-xl hover:bg-white/10 transition cursor-pointer"
                  title="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Status Banner */}
              <div className="mb-3 p-2 rounded-2xl surface2 border border-[rgb(var(--c-border))]/60 flex items-center justify-between">
                <span className="text-xs text-[rgb(var(--c-muted))] font-bold">الحالة الحالية:</span>
                {isEliminated ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-black bg-red-500/20 text-red-300 border border-red-500/40">
                    <span>مُقصى / خارج المنافسة 💥</span>
                  </span>
                ) : penalty === 'freeze' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-black bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                    <Snowflake className="w-3.5 h-3.5 animate-spin" style={{ animationDuration: '6s' }} />
                    <span>الدور مجمّد ❄️</span>
                  </span>
                ) : penalty === 'half_points' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-black bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    <TrendingDown className="w-3.5 h-3.5" />
                    <span>نصف نقاط ✂️</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>منضبط ومستمر باللعب</span>
                  </span>
                )}
              </div>

              {/* Joker Question Indicator (shown only inside popover after tapping team chip) */}
              {isJoker && (
                <div className="mb-3 px-3 py-1.5 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-black flex items-center gap-1.5 justify-center">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>سؤال جوكر (+50 / -50)</span>
                </div>
              )}

              {/* Revive / Cancel Elimination Action (for Survival & Knockout Games) */}
              {onRevive && (
                <div className="mb-3">
                  <button
                    type="button"
                    onClick={handleReviveClick}
                    className={`w-full py-2.5 px-3 rounded-2xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer active:scale-95 border shadow-md ${
                      isEliminated
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 border-emerald-300 animate-pulse'
                        : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/40'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>🛡️ إلغاء الإقصاء / إعادة للمنافسة فوراً</span>
                  </button>
                </div>
              )}

              {/* Score Adjustments (Quick Deduction / Bonus / Compensation) */}
              {onAdjustScore && (
                <div className="mb-3 p-2.5 rounded-2xl surface2 border border-[rgb(var(--c-border))]/60">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[rgb(var(--c-text))]">الرصيد الفوري والتعويض:</span>
                    {typeof currentScore === 'number' && (
                      <span className="text-xs font-black text-amber-400 tabular-nums">{currentScore}</span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 mb-2">
                    <button
                      type="button"
                      onClick={() => handleScoreAdjust(-10)}
                      className="py-1.5 px-1 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/40 text-xs font-black flex items-center justify-center gap-0.5 transition cursor-pointer active:scale-95"
                      title="خصم 10"
                    >
                      <Minus className="w-3 h-3" />10
                    </button>
                    <button
                      type="button"
                      onClick={() => handleScoreAdjust(-5)}
                      className="py-1.5 px-1 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 text-xs font-black flex items-center justify-center gap-0.5 transition cursor-pointer active:scale-95"
                      title="خصم 5"
                    >
                      <Minus className="w-3 h-3" />5
                    </button>
                    <button
                      type="button"
                      onClick={() => handleScoreAdjust(5)}
                      className="py-1.5 px-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-black flex items-center justify-center gap-0.5 transition cursor-pointer active:scale-95"
                      title="إضافة 5"
                    >
                      <Plus className="w-3 h-3" />5
                    </button>
                    <button
                      type="button"
                      onClick={() => handleScoreAdjust(10)}
                      className="py-1.5 px-1 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-black flex items-center justify-center gap-0.5 transition cursor-pointer active:scale-95"
                      title="تعويض / مكافأة 10 نقاط"
                    >
                      <Plus className="w-3 h-3" />10
                    </button>
                    <button
                      type="button"
                      onClick={() => handleScoreAdjust(20)}
                      className="py-1.5 px-1 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/50 text-xs font-black flex items-center justify-center gap-0.5 transition cursor-pointer active:scale-95"
                      title="تعويض / مكافأة 20 نقطة"
                    >
                      <Plus className="w-3 h-3" />20
                    </button>
                    <button
                      type="button"
                      onClick={() => handleScoreAdjust(50)}
                      className="py-1.5 px-1 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 text-amber-200 border border-amber-400/50 text-xs font-black flex items-center justify-center gap-0.5 transition cursor-pointer active:scale-95"
                      title="تعويض سؤال جوكر (+50 نقطة)"
                    >
                      <Plus className="w-3 h-3" />50🃏
                    </button>
                  </div>

                  {onAdjustStreak && (
                    <button
                      type="button"
                      onClick={handleQuickCompensate}
                      className="w-full py-1.5 px-2 rounded-xl bg-gradient-to-r from-emerald-500/25 to-amber-500/25 hover:from-emerald-500/35 hover:to-amber-500/35 text-amber-200 border border-amber-400/40 text-[11px] font-black flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95"
                      title="تعويض شامل لإجابة صحيحة (+10 نقاط واستعادة +1 سلسلة توالي)"
                    >
                      <span>⚡ تعويض إجابة صحيحة (+10 و +1 توالي 🔥)</span>
                    </button>
                  )}
                </div>
              )}

              {/* Cumulative Progress / Streak Controls */}
              {onAdjustStreak && (
                <div className="mb-3 p-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/30">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-amber-200 flex items-center gap-1">
                      <Flame className="w-3.5 h-3.5 text-amber-400" />
                      <span>التقدم التراكمي (سلسلة التوالي):</span>
                    </span>
                    <span className="text-xs font-black text-amber-400 tabular-nums">
                      🔥 ×{Math.min(4, currentStreak || 0)} / 4
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStreakAdjust(1)}
                      className="py-1.5 px-1.5 rounded-xl bg-amber-500/25 hover:bg-amber-500/35 text-amber-200 border border-amber-400/50 text-xs font-black flex items-center justify-center gap-1 transition cursor-pointer active:scale-95"
                      title="استعادة / زيادة سلسلة التوالي بمقدار +1"
                    >
                      <Plus className="w-3 h-3" />1 توالي 🔥
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStreakAdjust(2)}
                      className="py-1.5 px-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-black flex items-center justify-center gap-1 transition cursor-pointer active:scale-95"
                      title="زيادة سلسلة التوالي بمقدار +2"
                    >
                      <Plus className="w-3 h-3" />2 توالي 🔥
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStreakAdjust(-(currentStreak && currentStreak > 0 ? currentStreak : 99))}
                      className="py-1.5 px-1.5 rounded-xl surface border border-[rgb(var(--c-border))] hover:bg-rose-500/20 text-[rgb(var(--c-text))] hover:text-rose-300 text-xs font-bold flex items-center justify-center gap-1 transition cursor-pointer active:scale-95"
                      title="تصفير سلسلة التوالي (0)"
                    >
                      <RotateCcw className="w-3 h-3" />تصفير
                    </button>
                  </div>
                </div>
              )}

              {/* Penalty Actions */}
              <div className="space-y-2 mb-3">
                <div className="text-[11px] font-bold text-[rgb(var(--c-muted))]">عقوبات الجولة القادمة:</div>

                {/* Option 1: Freeze Turn */}
                <button
                  type="button"
                  onClick={() => handleSelectPenalty(penalty === 'freeze' ? null : 'freeze')}
                  className={`w-full flex items-center justify-between p-2.5 rounded-2xl text-xs font-bold transition text-right cursor-pointer border active:scale-[0.98] ${
                    penalty === 'freeze'
                      ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400 shadow-md ring-1 ring-cyan-400/40'
                      : 'surface2 hover:bg-cyan-500/15 text-[rgb(var(--c-text))] border-[rgb(var(--c-border))] hover:border-cyan-400/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
                      <Snowflake className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-black text-[rgb(var(--c-text))]">تجميد الدور القادم ❄️</div>
                      <div className="text-[10px] text-[rgb(var(--c-muted))]">تخطي دورهم تلقائياً عند وصول الدور إليهم</div>
                    </div>
                  </div>
                  {penalty === 'freeze' && (
                    <span className="text-[10px] bg-cyan-500 text-slate-950 font-black px-2 py-0.5 rounded-lg">
                      مفعّل
                    </span>
                  )}
                </button>

                {/* Option 2: Half Points */}
                <button
                  type="button"
                  onClick={() => handleSelectPenalty(penalty === 'half_points' ? null : 'half_points')}
                  className={`w-full flex items-center justify-between p-2.5 rounded-2xl text-xs font-bold transition text-right cursor-pointer border active:scale-[0.98] ${
                    penalty === 'half_points'
                      ? 'bg-amber-500/25 text-amber-200 border-amber-400 shadow-md ring-1 ring-amber-400/40'
                      : 'surface2 hover:bg-amber-500/15 text-[rgb(var(--c-text))] border-[rgb(var(--c-border))] hover:border-amber-400/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                      <TrendingDown className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-black text-[rgb(var(--c-text))]">خصم نصف النقاط ✂️</div>
                      <div className="text-[10px] text-[rgb(var(--c-muted))]">منح 50% فقط من نقاط سؤاله القادم</div>
                    </div>
                  </div>
                  {penalty === 'half_points' && (
                    <span className="text-[10px] bg-amber-500 text-slate-950 font-black px-2 py-0.5 rounded-lg">
                      مفعّل
                    </span>
                  )}
                </button>

                {/* Option 3: Clear / Pardon */}
                {penalty && (
                  <button
                    type="button"
                    onClick={() => handleSelectPenalty(null)}
                    className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-2xl text-xs font-black bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 transition cursor-pointer active:scale-95 shadow-sm"
                  >
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                    <span>إلغاء العقوبة / عفو فوري عن الفريق ✨</span>
                  </button>
                )}

                {/* Option 4: Expel / Disqualify Team Penalty */}
                {onExpel && !isEliminated && (
                  <div className="pt-1.5 border-t border-[rgb(var(--c-border))]/50">
                    {!confirmExpel ? (
                      <button
                        type="button"
                        onClick={() => setConfirmExpel(true)}
                        className="w-full flex items-center justify-between p-2.5 rounded-2xl text-xs font-bold transition text-right cursor-pointer border bg-rose-500/12 hover:bg-rose-500/22 text-rose-300 border-rose-500/45 active:scale-[0.98]"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-rose-500/25 text-rose-400 flex items-center justify-center shrink-0">
                            <UserX className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-black text-rose-300">إزالة / طرد الفريق من اللعبة 🚫</div>
                            <div className="text-[10px] text-[rgb(var(--c-muted))]">استبعاد الفريق فوراً بسبب المشاغبة أو الإخلال بالنظام</div>
                          </div>
                        </div>
                      </button>
                    ) : (
                      <div className="p-2.5 rounded-2xl bg-rose-600/20 border-2 border-rose-500 space-y-2 animate-fade">
                        <div className="text-xs font-black text-rose-200 text-center">
                          هل أنت متأكد من طرد «{teamName}» وإزالته من اللعبة؟
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              playSfx('penalty');
                              onExpel();
                              handleClose();
                            }}
                            className="py-2 px-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer active:scale-95 transition shadow-md"
                          >
                            نعم، اطرد الفريق 🚫
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmExpel(false)}
                            className="py-2 px-2 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-xs font-bold cursor-pointer active:scale-95 transition"
                          >
                            تراجع
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Close Button */}
              <button
                type="button"
                onClick={handleClose}
                className="w-full py-2 rounded-xl text-xs font-bold text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] surface2 border border-[rgb(var(--c-border))] transition cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
