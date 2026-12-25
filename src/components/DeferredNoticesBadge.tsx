import { useState, useEffect } from 'react';
import {
  getDeferredNoticesSummary,
  clearDeferredNotices,
  subscribeDeferredNotices,
  type DeferredNoticesSummary,
} from '../lib/deferredNotices';
import { Icon } from './ui';

interface DeferredNoticesBadgeProps {
  compact?: boolean;
  className?: string;
}

/**
 * Quiet, collapsed-by-default badge shown ONLY after finishing a quiz,
 * or inside Bank & Settings management areas. Never interrupts live gameplay.
 */
export default function DeferredNoticesBadge({ compact = false, className = '' }: DeferredNoticesBadgeProps) {
  const [summary, setSummary] = useState<DeferredNoticesSummary>(() => getDeferredNoticesSummary());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setSummary(getDeferredNoticesSummary());
    return subscribeDeferredNotices(() => {
      setSummary(getDeferredNoticesSummary());
    });
  }, []);

  if (summary.total <= 0) return null;

  return (
    <div
      className={
        compact
          ? `flex flex-col items-start gap-2 print:hidden ${className}`
          : `w-full max-w-2xl mx-auto mt-4 flex flex-col items-center gap-2 print:hidden ${className}`
      }
      dir="rtl"
    >
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl surface2 border border-amber-500/40 hover:border-amber-400/70 text-[rgb(var(--c-text))] text-[11px] sm:text-xs font-display font-bold transition-colors cursor-pointer"
        title="ملاحظات تقنية مؤجلة"
      >
        <Icon name="AlertCircle" size={13} className="text-amber-400 shrink-0" />
        <span>ملاحظات المزامنة والتخزين ({summary.total})</span>
      </button>

      {open && (
        <div className="w-full max-w-md rounded-2xl surface border border-[rgb(var(--c-border))] p-3 text-right text-xs font-display space-y-2 shadow-sm">
          <div className="space-y-1 text-[rgb(var(--c-muted))]">
            {summary.syncFail > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span>فشل مزامنة سحابية (محفوظ محلياً بانتظار الرفع)</span>
                <span className="font-black text-amber-400 tabular-nums">{summary.syncFail}</span>
              </div>
            )}
            {summary.imageFail > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span>صور تعذّر تحميلها أو أُسقطت</span>
                <span className="font-black text-amber-400 tabular-nums">{summary.imageFail}</span>
              </div>
            )}
            {summary.dedupeRemoved > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span>أسئلة مكررة أُزيلت تلقائياً</span>
                <span className="font-black text-sky-400 tabular-nums">{summary.dedupeRemoved}</span>
              </div>
            )}
          </div>

          <div className="flex justify-end pt-1 border-t border-[rgb(var(--c-border))]/60">
            <button
              type="button"
              onClick={() => {
                clearDeferredNotices();
                setOpen(false);
              }}
              className="px-2.5 py-1 rounded-lg surface2 hover:bg-white/10 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] text-[11px] font-bold cursor-pointer"
            >
              مسح الملاحظات
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
