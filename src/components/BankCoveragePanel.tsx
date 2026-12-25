import { useState, useMemo } from 'react';
import { Btn, Icon } from './ui';
import { GRADES_LIST, TERMS_LIST, QUESTION_TYPES } from '../appData';
import {
  computeBankCoverageReport,
  downloadTextFile,
  formatCoverageReportText,
  loadExpectedLessonsText,
  saveExpectedLessonsText,
  type BankQuestion,
} from '../lib/questionBank';
import { getLocalTableData } from '../lib/db';

const TYPE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  QUESTION_TYPES.map(t => [t.id, t.name])
);

interface BankCoveragePanelProps {
  items: BankQuestion[];
  onFilterByLesson?: (lesson: string, grade?: string, unit?: string) => void;
  onFilterMissing?: (missingKey: 'noLesson' | 'noPage' | 'noSource' | 'noMonth' | 'noUnit') => void;
}

export function BankCoveragePanel({
  items,
  onFilterByLesson,
  onFilterMissing,
}: BankCoveragePanelProps) {
  const [scopeGrade, setScopeGrade] = useState('');
  const [scopeTerm, setScopeTerm] = useState('');
  const [lowThreshold, setLowThreshold] = useState<number>(5);
  const [expectedOpen, setExpectedOpen] = useState(false);
  const [expectedText, setExpectedText] = useState<string>(() => loadExpectedLessonsText());
  const [copied, setCopied] = useState(false);

  const libraryQuizzes = useMemo(() => getLocalTableData('quizzes'), []);

  const report = useMemo(
    () =>
      computeBankCoverageReport(
        items,
        libraryQuizzes,
        expectedText,
        lowThreshold,
        scopeGrade,
        scopeTerm
      ),
    [items, libraryQuizzes, expectedText, lowThreshold, scopeGrade, scopeTerm]
  );

  const gradeOptions = useMemo(() => {
    const s = new Set<string>(GRADES_LIST);
    items.forEach(i => {
      if (i.grade) s.add(i.grade);
    });
    return Array.from(s);
  }, [items]);

  const handleSaveExpected = (val: string) => {
    setExpectedText(val);
    saveExpectedLessonsText(val);
  };

  const handleCopy = async () => {
    const txt = formatCoverageReportText(report, lowThreshold, TYPE_LABEL_MAP);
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

  const handleDownload = () => {
    const now = new Date();
    const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    downloadTextFile(
      `bank-coverage-report_${datePart}.txt`,
      formatCoverageReportText(report, lowThreshold, TYPE_LABEL_MAP),
      'text/plain;charset=utf-8'
    );
  };

  return (
    <div className="mb-5 surface rounded-3xl border border-[rgb(var(--c-border))] p-4 space-y-4 animate-rise">
      {/* Header & Controls */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="space-y-0.5">
          <h2 className="font-display text-base sm:text-lg font-black text-[rgb(var(--c-text))] flex items-center gap-2">
            <Icon name="LayoutGrid" size={18} className="text-[rgb(var(--color-primary))]" />
            <span>تقرير التغطية والنقص</span>
            <span className="text-xs font-bold text-[rgb(var(--c-muted))] tabular-nums">
              ({report.totalQuestions} سؤال)
            </span>
          </h2>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={scopeGrade}
            onChange={e => setScopeGrade(e.target.value)}
            aria-label="نطاق الصف"
            className="px-2.5 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل الصفوف</option>
            {gradeOptions.map(g => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>

          <select
            value={scopeTerm}
            onChange={e => setScopeTerm(e.target.value)}
            aria-label="نطاق الترم"
            className="px-2.5 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل الترمين</option>
            {TERMS_LIST.map(t => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>

          <select
            value={lowThreshold}
            onChange={e => setLowThreshold(Number(e.target.value))}
            aria-label="حد الدروس القليلة"
            className="px-2.5 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value={3}>نقص: أقل من 3</option>
            <option value={5}>نقص: أقل من 5</option>
            <option value={10}>نقص: أقل من 10</option>
          </select>

          <Btn variant="outline" size="sm" onClick={handleCopy}>
            <Icon name={copied ? 'Check' : 'Copy'} size={14} />
            <span>{copied ? 'تم النسخ' : 'نسخ التقرير'}</span>
          </Btn>
          <Btn variant="outline" size="sm" onClick={handleDownload}>
            <Icon name="Download" size={14} />
            <span>تنزيل التقرير</span>
          </Btn>
        </div>
      </div>

      {/* Primary Hierarchy Counters: Grade, Term, Month, Source */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-display">
        <CounterBox title="حسب الصف" entries={report.byGrade} />
        <CounterBox title="حسب الترم" entries={report.byTerm} />
        <CounterBox title="حسب الشهر" entries={report.byMonth} />
        <CounterBox title="حسب المصدر" entries={report.bySource} />
      </div>

      {/* Unit, Lesson, Type Counters */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs font-display">
        <CounterBox title={`حسب الوحدة (${report.byUnit.length})`} entries={report.byUnit} maxHeight="max-h-44" />

        <div className="surface2 rounded-2xl p-3 border border-[rgb(var(--c-border))]/70">
          <div className="font-black text-[rgb(var(--c-muted))] mb-2">
            حسب الدرس ({report.byLesson.length})
          </div>
          <div className="space-y-1 max-h-44 overflow-y-auto tabular-nums">
            {report.byLesson.length === 0 ? (
              <span className="text-[rgb(var(--c-muted))]">—</span>
            ) : (
              report.byLesson.map(row => (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => onFilterByLesson?.(row.lesson === 'بدون درس' ? '' : row.lesson, row.grade === 'بدون صف' ? '' : row.grade, row.unit === 'بدون وحدة' ? '' : row.unit)}
                  className="w-full flex items-center justify-between gap-2 font-bold text-right hover:text-[rgb(var(--color-primary))] cursor-pointer py-0.5"
                >
                  <span className="truncate">
                    {row.unit !== 'بدون وحدة' ? `${row.unit} · ` : ''}
                    {row.lesson}
                  </span>
                  <span className="text-[rgb(var(--color-primary))] font-black shrink-0">{row.count}</span>
                </button>
              ))
            )}
          </div>
        </div>

        <CounterBox
          title="حسب النمط"
          entries={report.byType.map(([k, v]) => [TYPE_LABEL_MAP[k] || k, v])}
          maxHeight="max-h-44"
        />
      </div>

      {/* Gaps & Missing Metadata */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs font-display">
        {/* Empty & Low Lessons */}
        <div className="surface2 rounded-2xl p-3 border border-amber-500/30 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-black text-amber-300 flex items-center gap-1.5">
              <Icon name="AlertTriangle" size={14} />
              دروس فارغة ({report.emptyLessons.length}) وقليلة الأسئلة ({report.lowLessons.length})
            </span>
            <button
              type="button"
              onClick={() => setExpectedOpen(v => !v)}
              className="text-[11px] font-bold text-[rgb(var(--color-primary))] hover:underline cursor-pointer"
            >
              {expectedOpen ? 'إخفاء قائمة الدروس المرجعية' : 'قائمة دروس المنهج المرجعية'}
            </button>
          </div>

          {expectedOpen && (
            <div className="space-y-1.5 pt-1 border-t border-[rgb(var(--c-border))]/50">
              <p className="text-[11px] text-[rgb(var(--c-muted))]">
                اكتب أسماء دروس المنهج (سطر لكل درس بصيغة: <code>الصف | الترم | الوحدة | الدرس</code> أو <code>اسم الدرس</code>) ليتم رصد الدروس ذات 0 سؤال تلقائياً:
              </p>
              <textarea
                rows={4}
                value={expectedText}
                onChange={e => handleSaveExpected(e.target.value)}
                placeholder={'الرابع الابتدائي | الترم الأول | الوحدة الأولى | التكيف والبقاء\nالرابع الابتدائي | الترم الأول | الوحدة الأولى | كيف تعمل الحواس'}
                className="w-full px-3 py-2 rounded-xl surface border border-[rgb(var(--c-border))] text-xs font-display text-[rgb(var(--c-text))] outline-none focus:border-[rgb(var(--color-primary))]"
              />
            </div>
          )}

          <div className="space-y-1 max-h-44 overflow-y-auto tabular-nums">
            {report.emptyLessons.length === 0 && report.lowLessons.length === 0 ? (
              <div className="text-[rgb(var(--c-muted))] font-bold py-2">
                لا توجد دروس ناقصة مسجلة ضمن الحد الحالي.
              </div>
            ) : (
              <>
                {report.emptyLessons.map(row => (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-2 font-bold text-rose-300 py-0.5"
                  >
                    <span className="truncate">
                      {row.grade !== 'عام' ? `${row.grade} · ` : ''}
                      {row.unit !== '—' ? `${row.unit} · ` : ''}
                      {row.lesson}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-400 text-[10px] font-black shrink-0">
                      فارغ (0)
                    </span>
                  </div>
                ))}
                {report.lowLessons.map(row => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() =>
                      onFilterByLesson?.(
                        row.lesson,
                        row.grade === 'بدون صف' ? '' : row.grade,
                        row.unit === 'بدون وحدة' ? '' : row.unit
                      )
                    }
                    className="w-full flex items-center justify-between gap-2 font-bold text-amber-200 hover:text-[rgb(var(--color-primary))] cursor-pointer py-0.5 text-right"
                  >
                    <span className="truncate">
                      {row.grade !== 'بدون صف' ? `${row.grade} · ` : ''}
                      {row.unit !== 'بدون وحدة' ? `${row.unit} · ` : ''}
                      {row.lesson}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[10px] font-black shrink-0">
                      {row.count} سؤال
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>

        {/* Missing Metadata Gaps (Clickable to Filter & Fix!) */}
        <div className="surface2 rounded-2xl p-3 border border-[rgb(var(--c-border))]/70 space-y-2">
          <div className="font-black text-[rgb(var(--c-muted))]">
            أسئلة ينقصها تصنيف أو مصدر (اضغط للتصفية والتعديل)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 tabular-nums">
            {[
              { label: 'بدون درس', count: report.missingMetadata.noLesson, key: 'noLesson' as const },
              { label: 'بدون وحدة', count: report.missingMetadata.noUnit, key: 'noUnit' as const },
              { label: 'بدون شهر', count: report.missingMetadata.noMonth, key: 'noMonth' as const },
              { label: 'بدون مصدر', count: report.missingMetadata.noSource, key: 'noSource' as const },
              { label: 'بدون صفحة', count: report.missingMetadata.noPage, key: 'noPage' as const },
            ].map(item => (
              <button
                key={item.key}
                type="button"
                disabled={item.count === 0 || !onFilterMissing}
                onClick={() => onFilterMissing?.(item.key)}
                className="surface rounded-xl border border-[rgb(var(--c-border))] px-2.5 py-2 text-right flex items-center justify-between gap-2 font-bold disabled:opacity-45 cursor-pointer hover:border-[rgb(var(--color-primary))]"
              >
                <span className="text-[11px]">{item.label}</span>
                <span className={item.count > 0 ? 'text-amber-400 font-black' : 'text-emerald-400 font-black'}>
                  {item.count}
                </span>
              </button>
            ))}
            <div className="surface rounded-xl border border-[rgb(var(--c-border))] px-2.5 py-2 flex items-center justify-between gap-2 font-bold">
              <span className="text-[11px]">بدون صف/ترم</span>
              <span className="text-[rgb(var(--c-muted))] font-black">
                {report.missingMetadata.noGrade}/{report.missingMetadata.noTerm}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CounterBox({
  title,
  entries,
  maxHeight = 'max-h-36',
}: {
  title: string;
  entries: [string, number][];
  maxHeight?: string;
}) {
  return (
    <div className="surface2 rounded-2xl p-3 border border-[rgb(var(--c-border))]/70">
      <div className="font-black text-[rgb(var(--c-muted))] mb-2">{title}</div>
      <div className={`space-y-1 ${maxHeight} overflow-y-auto tabular-nums`}>
        {entries.length === 0 ? (
          <span className="text-[rgb(var(--c-muted))]">—</span>
        ) : (
          entries.map(([k, count]) => (
            <div key={k} className="flex items-center justify-between gap-2 font-bold">
              <span className="truncate">{k}</span>
              <span className="text-[rgb(var(--color-primary))] font-black shrink-0">{count}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
