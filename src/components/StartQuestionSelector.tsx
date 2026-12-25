import { Icon } from './ui';

export function StartQuestionSelector({
  startQuestionNum,
  setStartQuestionNum,
  totalQuestions,
  className = '',
}: {
  startQuestionNum: number;
  setStartQuestionNum: (n: number) => void;
  totalQuestions: number;
  className?: string;
}) {
  return (
    <div className={`p-3.5 sm:p-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] shadow-xs text-right space-y-2 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-400 shrink-0">
            <Icon name="Hash" size={17} />
          </div>
          <div>
            <div className="font-display font-black text-xs sm:text-sm text-[rgb(var(--c-text))]">
              البدء من السؤال رقم (لاستكمال اختبار سابق)
            </div>
            <p className="text-[11px] text-[rgb(var(--c-muted))]">
              إجمالي الأسئلة المتاحة: <span className="font-bold text-[rgb(var(--c-text))] tabular-nums">{totalQuestions}</span> سؤال
            </p>
          </div>
        </div>
        <input
          type="number"
          min={1}
          max={Math.max(1, totalQuestions)}
          value={startQuestionNum}
          onChange={e => setStartQuestionNum(Math.max(1, parseInt(e.target.value) || 1))}
          className="w-20 px-3 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] font-display font-black text-sm text-center outline-none focus:border-orange-400 tabular-nums shadow-xs"
        />
      </div>
    </div>
  );
}
