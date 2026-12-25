import { useMemo } from 'react';
import GameVictoryScreen, { PlayerScore } from './GameVictoryScreen';
import { TeamPenaltyPopover, TeamPenalty } from './TeamPenaltyPopover';
export type { TeamPenalty };

const MEDALS = ['🥇', '🥈', '🥉'];
const FALLBACK = ['#1589FF', '#FF5E6D', '#2EC484', '#A86CFF', '#FFA84C', '#63B3FF', '#F679D2', '#8AC95B'];

export interface StripPlayer {
  id?: string;
  name: string;
  score: number;
  color?: string;
  penalty?: TeamPenalty;
  streak?: number;
  eliminated?: boolean;
}

export function ScoreStrip({
  players,
  onSetPenalty,
  onAdjustScore,
  onAdjustStreak,
  onRevive,
  onExpel,
  activePlayerIndex,
  compact = false,
}: {
  players: StripPlayer[];
  onSetPenalty?: (playerIndexOrName: number | string, penalty: TeamPenalty) => void;
  onAdjustScore?: (playerIndexOrName: number | string, delta: number) => void;
  onAdjustStreak?: (playerIndexOrName: number | string, delta: number) => void;
  onRevive?: (playerIndexOrName: number | string) => void;
  onExpel?: (playerIndexOrName: number | string) => void;
  activePlayerIndex?: number;
  compact?: boolean;
}) {
  const sorted = useMemo(() => {
    // Preserve original index reference for accurate mutation
    return players.map((p, originalIndex) => ({ ...p, originalIndex }))
      .sort((a, b) => b.score - a.score);
  }, [players]);

  if (!sorted.length) return null;

  return (
    <div className={`flex items-center ${compact ? 'gap-1 py-0' : 'gap-2 py-1.5'} overflow-x-auto no-select scrollbar-thin max-w-full`}>
      {sorted.map((p, i) => {
        const isCurrentTurn = activePlayerIndex === p.originalIndex;
        const color = p.color || FALLBACK[p.originalIndex % FALLBACK.length];
        
        const pillContent = (
          <div
            className={`shrink-0 flex items-center rounded-full font-display transition-all cursor-pointer select-none ${
              compact
                ? 'gap-1 px-2 py-0.5 text-[11px] min-h-[28px]'
                : 'gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm'
            } ${
              isCurrentTurn
                ? compact
                  ? 'active-turn-team font-black'
                  : 'active-turn-team font-black scale-[1.04]'
                : 'surface2 hover:brightness-110 active:scale-95'
            }`}
            style={{
              ['--turn-color' as any]: color,
              border: isCurrentTurn
                ? `${compact ? 2 : 3}px solid ${color}`
                : `${compact ? 1 : 1.5}px solid ${color}`,
            }}
          >
            {isCurrentTurn && <span className={compact ? 'text-[10px]' : 'text-sm'}>🎯</span>}
            {i < 3 && !isCurrentTurn && <span className={compact ? 'text-[10px]' : ''}>{MEDALS[i]}</span>}
            <span
              dir="auto"
              className={isCurrentTurn ? 'active-turn-name font-black tracking-wide' : 'font-bold text-[rgb(var(--c-text))]'}
            >
              {(p.name || '').replace(/^(مجموعة|فريق)\s+/i, '')}
            </span>
            <span className="tabular-nums font-black" dir="ltr" style={{ color }}>
              {p.score}
            </span>
            {(p.streak || 0) >= 2 ? (
              <span
                className={`rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 font-black flex items-center gap-0.5 ${compact ? 'px-1 text-[9px]' : 'px-1.5 py-0.2 text-[10px]'}`}
                title={`سلسلة توالي (${Math.min(4, p.streak || 0)}/4) · الإجابة الصحيحة القادمة تمنح +${Math.min(4, p.streak || 0) * 5} نقطة إضافية`}
              >
                🔥×{Math.min(4, p.streak || 0)}
              </span>
            ) : (p.streak || 0) === 1 ? (
              <span
                className={`${compact ? 'text-[9px]' : 'text-[10px]'} text-amber-400/90 font-bold`}
                title="إجابة صحيحة أولى · الإجابة الصحيحة القادمة تمنح +5 نقاط توالي إضافية"
              >
                🔥1
              </span>
            ) : null}
          </div>
        );

        if (onSetPenalty || onAdjustScore || onAdjustStreak || onRevive || onExpel) {
          return (
            <TeamPenaltyPopover
              key={p.id || p.name || p.originalIndex}
              teamName={p.name}
              penalty={p.penalty}
              currentScore={p.score}
              currentStreak={p.streak}
              isEliminated={p.eliminated}
              onSetPenalty={(pen) => {
                if (onSetPenalty) {
                  onSetPenalty(p.originalIndex, pen);
                }
              }}
              onAdjustScore={onAdjustScore ? (delta) => onAdjustScore(p.originalIndex, delta) : undefined}
              onAdjustStreak={onAdjustStreak ? (delta) => onAdjustStreak(p.originalIndex, delta) : undefined}
              onRevive={onRevive ? () => onRevive(p.originalIndex) : undefined}
              onExpel={onExpel ? () => onExpel(p.originalIndex) : undefined}
            >
              {pillContent}
            </TeamPenaltyPopover>
          );
        }

        return <div key={p.id || p.name || p.originalIndex}>{pillContent}</div>;
      })}
    </div>
  );
}

export default function Leaderboard({
  players,
  burst = 0,
  title = 'لوحة النتائج',
  onReplay,
  onExit,
}: {
  players: Array<{ name: string; score: number; color?: string }>;
  burst?: number;
  title?: string;
  onReplay?: () => void;
  onExit?: () => void;
}) {
  return (
    <GameVictoryScreen
      title={title}
      burst={burst}
      players={players as PlayerScore[]}
      onReplay={onReplay}
      onExit={onExit}
    />
  );
}



