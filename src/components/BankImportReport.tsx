import { useState, useEffect } from 'react';
import { Btn, Icon } from './ui';
import {
  downloadTextFile,
  formatImportReportText,
  type BankQuestion,
  type DuplicateDetail,
  type ImportSessionReport,
} from '../lib/questionBank';

export type RestoreDuplicateResult =
  | boolean
  | { ok: boolean; cloudSynced?: boolean }
  | void;

interface BankImportReportProps {
  report: ImportSessionReport | null;
  onClose: () => void;
  onRestoreDuplicate?: (dup: DuplicateDetail, dupKey: string) => Promise<RestoreDuplicateResult> | RestoreDuplicateResult;
  onAcceptAllDuplicates?: () => Promise<void> | void;
  onClearCheckpoint?: () => void;
}

export function BankImportReport({
  report,
  onClose,
  onRestoreDuplicate,
  onAcceptAllDuplicates,
  onClearCheckpoint,
}: BankImportReportProps) {
  const [copied, setCopied] = useState(false);
  const [showFiles, setShowFiles] = useState(true);
  const [showDuplicates, setShowDuplicates] = useState(() => Boolean(report?.restoredKeys && report.restoredKeys.length > 0));
  const [showRejected, setShowRejected] = useState(false);
  const [restoredKeys, setRestoredKeys] = useState<Set<string>>(() => new Set(report?.restoredKeys || []));
  const [restoringKey, setRestoringKey] = useState<string | null>(null);

  useEffect(() => {
    setRestoredKeys(new Set(report?.restoredKeys || []));
  }, [report]);

  if (!report) return null;

  const isPausedOrError = report.status !== 'completed' || report.errorFiles > 0;

  const handleCopyReport = async () => {
    const txt = formatImportReportText(report);
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  const handleDownloadTxt = () => {
    const now = new Date();
    const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    downloadTextFile(
      `bank-import-report_${datePart}.txt`,
      formatImportReportText(report),
      'text/plain;charset=utf-8'
    );
  };

  const handleDownloadDuplicatesJson = () => {
    const items: BankQuestion[] = report.duplicateDetails.map(d => d.candidateItem);
    const now = new Date();
    const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    downloadTextFile(
      `bank-removed-duplicates_${datePart}_${items.length}.json`,
      JSON.stringify(
        {
          app: 'QuizMaster',
          note: 'أسئلة محذوفة بسبب التشابه أو التكرار أثناء الاستيراد للمراجعة',
          count: items.length,
          questions: items,
        },
        null,
        2
      ),
      'application/json;charset=utf-8'
    );
  };

  const handleRestoreOne = async (dup: DuplicateDetail, key: string) => {
    if (!onRestoreDuplicate || restoringKey) return;
    setRestoringKey(key);
    try {
      const res = await onRestoreDuplicate(dup, key);
      const succeeded =
        res === undefined || res === true || (typeof res === 'object' && res !== null && res.ok);
      if (succeeded) {
        setRestoredKeys(prev => {
          const next = new Set(prev);
          next.add(key);
          return next;
        });
      }
    } finally {
      setRestoringKey(null);
    }
  };

  return (
    <div
      className={`mb-5 rounded-3xl border-2 p-4 space-y-3 animate-rise ${
        isPausedOrError
          ? 'surface border-amber-500/45'
          : report.accepted > 0
          ? 'surface border-emerald-500/45'
          : 'surface border-[rgb(var(--c-border))]'
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap font-display text-sm sm:text-base font-black text-[rgb(var(--c-text))]">
            <Icon
              name={isPausedOrError ? 'AlertCircle' : 'CheckCircle2'}
              size={19}
              className={isPausedOrError ? 'text-amber-400 shrink-0' : 'text-emerald-400 shrink-0'}
            />
            <span>
              {report.status === 'paused'
                ? 'توقف الاستيراد مع حفظ ما تم استيراده'
                : report.status === 'stopped_error'
                ? 'اكتمل الاستيراد مع وجود أخطاء في ملفات'
                : 'ملخص الاستيراد الجماعي للبنك'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap text-xs font-display font-bold tabular-nums">
            <span className="text-[rgb(var(--c-muted))]">
              الملفات: {report.processedFiles} / {report.totalFiles}
            </span>
            <span>·</span>
            <span>
              قُبل: <strong className="text-emerald-400">{report.accepted}</strong>
            </span>
            <span>·</span>
            <span>
              حُذف: <strong className={report.removed > 0 ? 'text-amber-400' : 'text-[rgb(var(--c-muted))]'}>{report.removed}</strong>
            </span>
            {report.duplicate > 0 && <span className="text-[rgb(var(--c-muted))]">(تكرار: {report.duplicate})</span>}
            {report.incomplete > 0 && <span className="text-[rgb(var(--c-muted))]">(ناقص: {report.incomplete})</span>}
            {report.unsupportedType > 0 && (
              <span className="text-[rgb(var(--c-muted))]">(نمط غير مدعوم: {report.unsupportedType})</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <Btn variant="outline" size="sm" onClick={handleCopyReport}>
            <Icon name={copied ? 'Check' : 'Copy'} size={14} />
            <span>{copied ? 'تم النسخ' : 'نسخ التقرير'}</span>
          </Btn>
          <Btn variant="outline" size="sm" onClick={handleDownloadTxt}>
            <Icon name="Download" size={14} />
            <span>تنزيل التقرير</span>
          </Btn>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق التقرير"
            className="w-8 h-8 rounded-xl surface2 flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer"
          >
            <Icon name="X" size={15} />
          </button>
        </div>
      </div>

      {/* Stopped-at safe resume note */}
      {report.stoppedAt && (
        <div className="rounded-2xl surface2 border border-amber-500/35 px-3.5 py-2.5 text-xs font-display font-bold text-amber-200 flex items-center justify-between gap-2 flex-wrap">
          <div>
            <span>
              نقطة التوقف: الملف {report.stoppedAt.fileIndex} ({report.stoppedAt.fileName})
              {report.stoppedAt.questionOffset > 0 ? ` — عند السؤال ${report.stoppedAt.questionOffset + 1}` : ''}
              {' · '}
              {report.stoppedAt.reason}
            </span>
            <div className="text-[11px] text-[rgb(var(--c-muted))] mt-0.5">
              كل الأسئلة المقبولة قبل التوقف محفوظة بالفعل ولن تتكرر عند إعادة اختيار الملفات للاستئناف.
            </div>
          </div>
          {onClearCheckpoint && (
            <button
              type="button"
              onClick={onClearCheckpoint}
              className="text-[11px] underline text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer shrink-0"
            >
              مسح نقطة التوقف
            </button>
          )}
        </div>
      )}

      {/* Quick Toggle Tabs for Details */}
      <div className="flex items-center gap-2 flex-wrap text-xs font-display font-bold">
        {report.fileReports.length > 0 && (
          <button
            type="button"
            onClick={() => setShowFiles(v => !v)}
            className={`px-3 py-1.5 rounded-xl border cursor-pointer transition-colors ${
              showFiles
                ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/10 text-[rgb(var(--c-text))]'
                : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
            }`}
          >
            تفاصيل الملفات ({report.fileReports.length})
          </button>
        )}

        {report.duplicateDetails.length > 0 && (
          <button
            type="button"
            onClick={() => setShowDuplicates(v => !v)}
            className={`px-3 py-1.5 rounded-xl border cursor-pointer transition-colors ${
              showDuplicates
                ? 'border-amber-500/60 bg-amber-500/10 text-amber-300'
                : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
            }`}
          >
            المكررات المحذوفة ونصوصها ({report.duplicateDetails.length})
          </button>
        )}

        {report.rejectedDetails.length > 0 && (
          <button
            type="button"
            onClick={() => setShowRejected(v => !v)}
            className={`px-3 py-1.5 rounded-xl border cursor-pointer transition-colors ${
              showRejected
                ? 'border-rose-500/60 bg-rose-500/10 text-rose-300'
                : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
            }`}
          >
            الناقصة وغير المدعومة ({report.rejectedDetails.length})
          </button>
        )}
      </div>

      {/* Per-file summary */}
      {showFiles && report.fileReports.length > 0 && (
        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
          {report.fileReports.map((f, idx) => (
            <div
              key={`${f.fileName}_${idx}`}
              className="surface2 rounded-xl border border-[rgb(var(--c-border))]/70 px-3 py-2 text-xs font-display flex items-center justify-between gap-2 flex-wrap tabular-nums"
            >
              <div className="min-w-0 flex-1">
                <div className="font-black text-[rgb(var(--c-text))] truncate" dir="auto">
                  {f.fileName}
                </div>
                {f.errorMessage && (
                  <div className="text-[11px] text-rose-400 font-bold mt-0.5">{f.errorMessage}</div>
                )}
              </div>
              <div className="flex items-center gap-2 font-bold text-[11px] shrink-0">
                {f.status === 'skipped_resumed' ? (
                  <span className="text-sky-400">تُخطي (مستورد سابقاً)</span>
                ) : f.status === 'error' ? (
                  <span className="text-rose-400">خطأ قراءة</span>
                ) : (
                  <>
                    <span className="text-emerald-400">قُبل {f.accepted}</span>
                    <span className={f.removed > 0 ? 'text-amber-400' : 'text-[rgb(var(--c-muted))]'}>
                      حُذف {f.removed}
                    </span>
                    {f.duplicate > 0 && <span className="text-[rgb(var(--c-muted))]">تكرار {f.duplicate}</span>}
                    {f.incomplete > 0 && <span className="text-[rgb(var(--c-muted))]">ناقص {f.incomplete}</span>}
                    {f.unsupportedType > 0 && (
                      <span className="text-[rgb(var(--c-muted))]">غير مدعوم {f.unsupportedType}</span>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Duplicate Details with exact text & 1-click confirmed restore */}
      {showDuplicates && report.duplicateDetails.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs font-display font-bold">
            <span className="text-[rgb(var(--c-muted))]">
              راجع المكررات المحذوفة — يمكنك إضافة أي سؤال مقصود حرفياً وتثبيته محلياً وسحابياً:
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {onAcceptAllDuplicates && (
                <Btn
                  variant="primary"
                  size="sm"
                  onClick={onAcceptAllDuplicates}
                >
                  <Icon name="CheckCheck" size={14} />
                  <span>قبول كل المحذوف رغم التشابه ({report.duplicateDetails.length})</span>
                </Btn>
              )}
              <Btn variant="outline" size="sm" onClick={handleDownloadDuplicatesJson}>
                <Icon name="Download" size={13} />
                <span>تنزيل المكررات JSON</span>
              </Btn>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {report.duplicateDetails.map((d, idx) => {
              const dupKey = `${d.fileName}_${d.indexInFile}_${idx}`;
              const isRestored = restoredKeys.has(dupKey);
              const isBusy = restoringKey === dupKey;
              return (
                <div
                  key={dupKey}
                  className="surface2 rounded-xl border border-amber-500/25 p-2.5 text-xs font-display space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-amber-400">
                      {d.fileName} (#{d.indexInFile}) · {d.reasonLabel}
                    </span>
                    {onRestoreDuplicate && (
                      <button
                        type="button"
                        disabled={isRestored || isBusy}
                        onClick={() => handleRestoreOne(d, dupKey)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-colors inline-flex items-center gap-1 ${
                          isRestored
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 cursor-default'
                            : isBusy
                            ? 'surface border-[rgb(var(--color-primary))]/50 text-[rgb(var(--c-muted))] cursor-wait'
                            : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--color-primary))] hover:border-[rgb(var(--color-primary))]'
                        }`}
                      >
                        {isBusy && <Icon name="Loader" size={11} className="animate-spin" />}
                        <span>
                          {isRestored
                            ? 'تمت الإضافة للبنك'
                            : isBusy
                            ? 'جارٍ الحفظ...'
                            : 'قبول وإضافة رغم التشابه'}
                        </span>
                      </button>
                    )}
                  </div>
                  <div className="font-bold text-[rgb(var(--c-text))] leading-relaxed">
                    المحذوف: {d.question}
                  </div>
                  <div className="text-[11px] text-[rgb(var(--c-muted))] leading-relaxed">
                    طابق في البنك: {d.matchedQuestion}
                    {d.matchedLesson ? ` (${d.matchedLesson})` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Rejected Incomplete / Unsupported Details */}
      {showRejected && report.rejectedDetails.length > 0 && (
        <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
          {report.rejectedDetails.map((r, idx) => (
            <div
              key={`${r.fileName}_${r.indexInFile}_${idx}`}
              className="surface2 rounded-xl border border-rose-500/25 px-3 py-2 text-xs font-display space-y-0.5"
            >
              <div className="text-[11px] font-bold text-rose-400">
                {r.fileName} (#{r.indexInFile}) · {r.reasonLabel}
              </div>
              <div className="font-bold text-[rgb(var(--c-text))]">{r.question}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
