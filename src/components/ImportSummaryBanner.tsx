import { Icon } from './ui';
import type { ImportSummary } from '../lib/questionBank';

export function ImportSummaryBanner({
  summary,
  onClose,
}: {
  summary: ImportSummary | null;
  onClose: () => void;
}) {
  if (!summary) return null;

  const reasonParts: string[] = [];
  if (summary.duplicate > 0) reasonParts.push(`تكرار: ${summary.duplicate}`);
  if (summary.incomplete > 0) reasonParts.push(`ناقص: ${summary.incomplete}`);
  if (summary.unsupportedType > 0) reasonParts.push(`نمط غير مدعوم: ${summary.unsupportedType}`);

  const hasRemoved = summary.removed > 0;

  return (
    <div
      className={`mb-4 rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 animate-rise ${
        summary.accepted > 0
          ? 'surface border-emerald-500/40'
          : 'surface border-amber-500/40'
      }`}
    >
      <div className="flex items-center gap-2.5 flex-wrap text-xs sm:text-sm font-display font-bold text-[rgb(var(--c-text))] tabular-nums">
        <Icon
          name={summary.accepted > 0 ? 'CheckCircle2' : 'AlertCircle'}
          size={18}
          className={summary.accepted > 0 ? 'text-emerald-400 shrink-0' : 'text-amber-400 shrink-0'}
        />
        <span>
          قُبل <strong className="text-emerald-400">{summary.accepted}</strong>
        </span>
        <span aria-hidden="true" className="text-[rgb(var(--c-muted))]">·</span>
        <span>
          حُذف <strong className={hasRemoved ? 'text-amber-400' : 'text-[rgb(var(--c-muted))]'}>{summary.removed}</strong>
        </span>
        {reasonParts.length > 0 && (
          <>
            <span aria-hidden="true" className="text-[rgb(var(--c-muted))]">·</span>
            <span className="text-[rgb(var(--c-muted))]">{reasonParts.join(' · ')}</span>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="إغلاق ملخص الاستيراد"
        className="w-7 h-7 rounded-lg surface2 flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer shrink-0"
      >
        <Icon name="X" size={14} />
      </button>
    </div>
  );
}
