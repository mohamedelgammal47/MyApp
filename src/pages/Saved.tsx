import React, { useState, useMemo, useEffect, useRef, useDeferredValue } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLive } from '../lib/useLive';
import { useQuizSession } from '../store';
import {
  deleteQuiz,
  deleteQuizzesBatch,
  saveQuiz,
  updateQuiz,
} from '../quizApi';
import { deduplicateQuestionList } from '../lib/jokerEngine';
import { syncLocalToCloud } from '../lib/db';
import { TERMS_LIST as TERMS } from '../appData';
import { Btn, Icon, Spinner } from '../components/ui';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';
import { prefetchRoute } from '../lib/prefetch';
import { formatQuizDate } from '../lib/dateHelper';
import { ImportSummaryBanner } from '../components/ImportSummaryBanner';
import {
  BANK_TABLE,
  validateAndDedupeBankQuestions,
  validateAndDedupeQuizQuestions,
  type ImportSummary,
} from '../lib/questionBank';
import { db, getLocalTableData } from '../lib/db';

type SortMode = 'newest' | 'most_questions' | 'alpha';

export default function Saved() {
  const nav = useNavigate();
  const { setActiveQuiz } = useQuizSession();
  const { data: quizzes, loading } = useLive('quizzes', { order: '-createdAt', limit: 200 });
  const [msg, setMsg] = useState('');
  const [selectedQuizIds, setSelectedQuizIds] = useState<string[]>([]);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [batchDeleteModalOpen, setBatchDeleteModalOpen] = useState(false);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeTitle, setMergeTitle] = useState('');
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [filterGrade, setFilterGrade] = useState('');
  const [filterTerm, setFilterTerm] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [visibleCount, setVisibleCount] = useState(24);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const flashMsg = (text: string, ms = 3000) => {
    setMsg(text);
    window.setTimeout(() => setMsg(prev => (prev === text ? '' : prev)), ms);
  };

  useEffect(() => {
    const run = () => {
      // Dirty-only sync: pushes any offline-created local quizzes quietly; useLive streams cloud reads via onSnapshot
      syncLocalToCloud().catch(() => {});
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = (window as any).requestIdleCallback(run, { timeout: 1200 });
      return () => (window as any).cancelIdleCallback?.(id);
    }
    const t = setTimeout(run, 400);
    return () => clearTimeout(t);
  }, []);

  const play = (q: any) => {
    setActiveQuiz({ id: q.id, name: q.name, questions: q.questions || [], meta: q.meta || {} });
    nav('/games', { state: { from: '/saved' } });
  };

  const exportQuiz = (q: any) => {
    try {
      const blob = new Blob(
        [JSON.stringify({ name: q.name, meta: q.meta || {}, questions: q.questions }, null, 2)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(q.name || 'quiz').replace(/[\\/:*?"<>|]/g, '_')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      flashMsg('✓ تم حفظ نسخة JSON على الجهاز', 2400);
    } catch {
      flashMsg('تعذّر حفظ الملف على الجهاز', 2600);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportSummary(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const isFullBackup =
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        (Array.isArray(parsed.quizzes) || Array.isArray(parsed.questionBank));

      const rawItems = isFullBackup
        ? Array.isArray(parsed.quizzes)
          ? parsed.quizzes
          : []
        : Array.isArray(parsed)
        ? parsed
        : [parsed];

      let importedQuizCount = 0;
      let totalAccepted = 0;
      let totalDuplicate = 0;
      let totalIncomplete = 0;
      let totalUnsupported = 0;

      for (const item of rawItems) {
        if (!item || typeof item !== 'object') continue;
        const rawQs = Array.isArray(item.questions) ? item.questions : [];
        if (rawQs.length === 0) continue;
        const check = validateAndDedupeQuizQuestions(rawQs);
        totalDuplicate += check.duplicate;
        totalIncomplete += check.incomplete;
        totalUnsupported += check.unsupportedType;
        if (check.acceptedItems.length === 0) continue;
        const fallbackName = file.name.replace(/\.json$/i, '').trim() || 'اختبار مستورد';
        await saveQuiz({
          name: String(item.name || fallbackName).trim(),
          questions: check.acceptedItems,
          meta: item.meta && typeof item.meta === 'object' ? item.meta : {},
          category: item.category === 'monthly' ? 'monthly' : 'generated',
          source: item.source || 'import',
        });
        totalAccepted += check.acceptedItems.length;
        importedQuizCount++;
      }

      if (isFullBackup && Array.isArray(parsed.questionBank) && parsed.questionBank.length > 0) {
        const existingBank = getLocalTableData(BANK_TABLE);
        const bankRes = validateAndDedupeBankQuestions(
          parsed.questionBank,
          existingBank,
          {},
          file.name
        );
        if (bankRes.acceptedItems.length > 0) {
          await db.insertMany(BANK_TABLE, bankRes.acceptedItems);
        }
        totalAccepted += bankRes.summary.accepted;
        totalDuplicate += bankRes.summary.duplicate;
        totalIncomplete += bankRes.summary.incomplete;
        totalUnsupported += bankRes.summary.unsupportedType;
      }

      setImportSummary({
        accepted: totalAccepted,
        removed: totalDuplicate + totalIncomplete + totalUnsupported,
        duplicate: totalDuplicate,
        incomplete: totalIncomplete,
        unsupportedType: totalUnsupported,
        fileName: file.name,
      });

      if (importedQuizCount > 0) {
        flashMsg(`✓ تم استيراد ${importedQuizCount} اختبار إلى المكتبة`, 3200);
      } else if (totalAccepted === 0) {
        flashMsg('لم يتم العثور على أسئلة صالحة داخل الملف المحدد', 3200);
      }
    } catch {
      flashMsg('تعذّر قراءة ملف JSON — تأكد من صحة تنسيق الملف', 3200);
    }
  };

  const handleDuplicateQuiz = async (q: any) => {
    try {
      const copyName = `${q.name || 'اختبار'} (نسخة)`;
      await saveQuiz({
        name: copyName,
        questions: Array.isArray(q.questions) ? q.questions.map((item: any) => ({ ...item })) : [],
        meta: q.meta ? { ...q.meta } : {},
        category: 'generated',
        source: q.source || 'duplicate',
      });
      flashMsg(`✓ تم إنشاء نسخة "${copyName}"`, 2800);
    } catch {
      flashMsg('تعذّر نسخ الاختبار حالياً', 2600);
    }
  };

  const openRenameModal = (q: any) => {
    const currentName = String(q.name || '');
    setRenameTarget({ id: String(q.id), name: currentName });
    setRenameDraft(currentName);
  };

  const executeRename = async () => {
    if (!renameTarget) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    const targetId = renameTarget.id;
    setRenameTarget(null);
    try {
      await updateQuiz(targetId, { name: trimmed });
      flashMsg(`✓ تم تعديل اسم الاختبار إلى "${trimmed}"`, 2800);
    } catch {
      flashMsg('تعذّر حفظ الاسم الجديد', 2600);
    }
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    const targetId = String(deleteTarget.id);
    const targetName = deleteTarget.name;
    setDeleteTarget(null);
    setSelectedQuizIds(prev => prev.filter(x => x !== targetId));
    flashMsg(`✓ تم حذف "${targetName}" بنجاح`, 3000);
    try {
      await deleteQuiz(targetId);
    } catch {}
  };

  const handleToggleSelectQuiz = (id: string) => {
    setSelectedQuizIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleToggleSelectAll = () => {
    const displayedIds = filtered.map((q: any) => String(q.id));
    const allSelected = displayedIds.length > 0 && displayedIds.every(id => selectedQuizIds.includes(id));
    if (allSelected) {
      setSelectedQuizIds(prev => prev.filter(id => !displayedIds.includes(id)));
    } else {
      setSelectedQuizIds(prev => Array.from(new Set([...prev, ...displayedIds])));
    }
  };

  const executeBatchDelete = async () => {
    if (selectedQuizIds.length === 0) return;
    const idsToDelete = [...selectedQuizIds];
    setSelectedQuizIds([]);
    setIsSelectionMode(false);
    setBatchDeleteModalOpen(false);
    flashMsg(`✓ تم حذف (${idsToDelete.length}) اختبارات بنجاح`, 3500);
    try {
      await deleteQuizzesBatch(idsToDelete);
    } catch {}
  };

  const openMergeModal = () => {
    if (selectedQuizIds.length < 2) return;
    setMergeTitle(`مراجعة شاملة (${selectedQuizIds.length} اختبارات)`);
    setMergeModalOpen(true);
  };

  const executeMerge = async () => {
    const selectedDocs = generalQuizzes.filter((q: any) => selectedQuizIds.includes(String(q.id)));
    if (selectedDocs.length < 2) return;
    const combinedQuestions = deduplicateQuestionList(
      selectedDocs.flatMap((q: any) => (Array.isArray(q.questions) ? q.questions : []))
    );
    const finalName = mergeTitle.trim() || `مراجعة شاملة (${selectedDocs.length} اختبارات)`;
    const firstMeta = selectedDocs.find((q: any) => q.meta?.grade || q.meta?.term)?.meta || {};

    setMergeModalOpen(false);
    setSelectedQuizIds([]);
    setIsSelectionMode(false);

    try {
      await saveQuiz({
        name: finalName,
        questions: combinedQuestions,
        meta: {
          grade: firstMeta.grade || '',
          term: firstMeta.term || '',
        },
        category: 'generated',
        source: 'merged',
      });
      flashMsg(`✓ تم دمج ${selectedDocs.length} اختبارات في "${finalName}" (${combinedQuestions.length} سؤالاً)`, 3800);
    } catch {
      flashMsg('تعذّر دمج الاختبارات حالياً', 2800);
    }
  };

  const generalQuizzes = useMemo(() => {
    return (quizzes || []).filter((q: any) => q.category !== 'monthly');
  }, [quizzes]);

  const totalQuestionsAcrossLibrary = useMemo(() => {
    return generalQuizzes.reduce(
      (sum: number, q: any) => sum + (Array.isArray(q.questions) ? q.questions.length : 0),
      0
    );
  }, [generalQuizzes]);

  const availableGrades = useMemo(() => {
    const set = new Set<string>();
    generalQuizzes.forEach((q: any) => {
      if (q.meta?.grade) set.add(String(q.meta.grade));
    });
    return Array.from(set);
  }, [generalQuizzes]);

  const deferredSearch = useDeferredValue(searchQuery);

  const filtered = useMemo(() => {
    const qLower = deferredSearch.trim().toLowerCase();
    const list = generalQuizzes.filter((q: any) => {
      if (filterGrade && q.meta?.grade !== filterGrade) return false;
      if (filterTerm && q.meta?.term !== filterTerm) return false;
      if (qLower) {
        const nameMatch = String(q.name || '').toLowerCase().includes(qLower);
        const gradeMatch = String(q.meta?.grade || '').toLowerCase().includes(qLower);
        if (!nameMatch && !gradeMatch) return false;
      }
      return true;
    });

    if (sortMode === 'most_questions') {
      return [...list].sort((a: any, b: any) => (b.questions?.length || 0) - (a.questions?.length || 0));
    }
    if (sortMode === 'alpha') {
      return [...list].sort((a: any, b: any) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
    }
    return list;
  }, [generalQuizzes, filterGrade, filterTerm, deferredSearch, sortMode]);

  useEffect(() => {
    setVisibleCount(24);
  }, [filterGrade, filterTerm, deferredSearch, sortMode]);

  const visibleQuizzes = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  const hasMoreQuizzes = visibleCount < filtered.length;

  useEffect(() => {
    if (!hasMoreQuizzes) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      entries => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount(prev => Math.min(prev + 24, filtered.length));
        }
      },
      { rootMargin: '400px' }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [hasMoreQuizzes, filtered.length]);

  return (
    <div className="max-w-6xl mx-auto w-full p-4 md:p-8 pb-16">
      {/* Hidden JSON Import Input */}
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportJson}
      />

      {/* Top Bar */}
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3 mb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-4xl font-black text-[rgb(var(--c-text))]">
            مكتبة الاختبارات المحفوظة
          </h1>
          {/* Clean Unboxed Library Metrics */}
          <div className="flex items-center gap-2 mt-1 text-xs sm:text-sm font-display font-bold text-[rgb(var(--c-muted))] tabular-nums flex-wrap">
            <span>{generalQuizzes.length} اختبار محفوظ</span>
            <span aria-hidden="true">·</span>
            <span>{totalQuestionsAcrossLibrary} إجمالي الأسئلة</span>
            {(filterGrade || filterTerm || searchQuery) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[rgb(var(--color-primary))] font-black">
                  المعروض: {filtered.length}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex gap-2 flex-wrap items-center">
          <Btn
            size="sm"
            onPointerDown={() => prefetchRoute('/generate')}
            onClick={() => nav('/generate')}
            className="bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-800/60"
          >
            <Icon name="WandSparkles" size={18} className="text-white" />
            <span>توليد اختبار جديد</span>
          </Btn>

          <Btn
            variant="outline"
            size="sm"
            onPointerDown={() => prefetchRoute('/bank')}
            onClick={() => nav('/bank', { state: { from: '/saved' } })}
            title="بنك الأسئلة المحلية"
          >
            <Icon name="Database" size={17} />
            <span>بنك الأسئلة</span>
          </Btn>

          <Btn
            variant="outline"
            size="sm"
            onClick={() => importInputRef.current?.click()}
            title="استيراد ملف اختبار بصيغة JSON"
          >
            <Icon name="FileUp" size={17} />
            <span>استيراد JSON</span>
          </Btn>

          <Btn
            variant={isSelectionMode || selectedQuizIds.length > 0 ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => {
              setIsSelectionMode(prev => !prev);
              if (isSelectionMode) setSelectedQuizIds([]);
            }}
          >
            <Icon
              name={isSelectionMode || selectedQuizIds.length > 0 ? 'CheckSquare' : 'ListChecks'}
              size={17}
            />
            <span>
              {isSelectionMode || selectedQuizIds.length > 0
                ? `تحديد (${selectedQuizIds.length})`
                : 'تحديد / دمج'}
            </span>
          </Btn>
        </div>
      </div>

      <ImportSummaryBanner
        summary={importSummary}
        onClose={() => setImportSummary(null)}
      />

      {msg && (
        <div className="mb-4 rounded-2xl surface border border-[rgb(var(--color-primary))]/40 px-4 py-3 font-display font-bold text-sm text-[rgb(var(--c-text))] animate-rise">
          {msg}
        </div>
      )}

      {/* Multiselect Action Bar (Merge + Batch Delete) */}
      {(selectedQuizIds.length > 0 || isSelectionMode) && (
        <div className="mb-5 surface rounded-3xl p-4 border-2 border-[rgb(var(--color-primary))]/40 shadow-md flex items-center justify-between flex-wrap gap-3 animate-rise">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[rgb(var(--color-primary))]/15 text-[rgb(var(--color-primary))] border border-[rgb(var(--color-primary))]/30 flex items-center justify-center font-black text-base tabular-nums">
              {selectedQuizIds.length}
            </span>
            <p className="font-display font-black text-sm sm:text-base text-[rgb(var(--c-text))]">
              {selectedQuizIds.length > 0
                ? `تم تحديد ${selectedQuizIds.length} من ${filtered.length} اختبار`
                : 'انقر على البطاقات لتحديدها للدمج أو الحذف'}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Btn variant="ghost" size="sm" onClick={handleToggleSelectAll}>
              {filtered.length > 0 && filtered.every((q: any) => selectedQuizIds.includes(String(q.id)))
                ? 'إلغاء الكل'
                : 'تحديد الكل'}
            </Btn>
            <Btn
              variant="accent"
              size="sm"
              disabled={selectedQuizIds.length < 2}
              onClick={openMergeModal}
              title="دمج الاختبارات المحددة في اختبار مراجعة واحد"
            >
              <Icon name="GitBranch" size={16} />
              <span>دمج في مراجعة واحدة ({selectedQuizIds.length})</span>
            </Btn>
            <Btn
              variant="danger"
              size="sm"
              onClick={() => setBatchDeleteModalOpen(true)}
              disabled={selectedQuizIds.length === 0}
            >
              <Icon name="Trash2" size={16} />
              <span>حذف ({selectedQuizIds.length})</span>
            </Btn>
            <Btn
              variant="outline"
              size="sm"
              onClick={() => {
                setIsSelectionMode(false);
                setSelectedQuizIds([]);
              }}
            >
              إغلاق
            </Btn>
          </div>
        </div>
      )}

      {/* Search, Sort & One-Tap Smart Filter Controls */}
      <div className="surface rounded-3xl border border-[rgb(var(--c-border))] p-4 mb-6 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Input */}
          <div className="flex-1 min-w-[220px] flex items-center gap-2 surface2 px-4 py-2.5 rounded-2xl border border-[rgb(var(--c-border))] focus-within:border-[rgb(var(--color-primary))]">
            <Icon name="Search" size={18} className="text-[rgb(var(--c-muted))] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم الدرس أو الصف..."
              className="w-full bg-transparent outline-none text-sm sm:text-base font-display font-bold text-[rgb(var(--c-text))]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer"
                aria-label="مسح البحث"
              >
                <Icon name="X" size={16} />
              </button>
            )}
          </div>

          {/* Sort Segmented Control */}
          <div className="flex items-center gap-1 p-1 rounded-2xl surface2 border border-[rgb(var(--c-border))]">
            {(
              [
                { id: 'newest' as SortMode, label: 'الأحدث' },
                { id: 'most_questions' as SortMode, label: 'الأكثر أسئلة' },
                { id: 'alpha' as SortMode, label: 'أبجدياً' },
              ] as const
            ).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortMode(opt.id)}
                className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-display font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  sortMode === opt.id
                    ? 'btn-primary-themed text-white shadow-xs'
                    : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* One-Tap Quick Filter Buttons (Term + Active Grades) */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[rgb(var(--c-border))]/50">
          {/* Term Segmented Buttons */}
          <div className="flex items-center gap-1 p-1 rounded-xl surface2 border border-[rgb(var(--c-border))]">
            {['', ...TERMS].map(term => {
              const active = filterTerm === term;
              return (
                <button
                  key={term || 'all-terms'}
                  type="button"
                  onClick={() => setFilterTerm(term)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-display font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'btn-primary-themed text-white shadow-xs'
                      : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                  }`}
                >
                  {term || 'كل الترمين'}
                </button>
              );
            })}
          </div>

          {/* Active Grade Quick Filter Buttons */}
          {availableGrades.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterGrade('')}
                className={`px-3 py-1.5 rounded-xl text-xs font-display font-bold whitespace-nowrap cursor-pointer border transition-colors ${
                  filterGrade === ''
                    ? 'btn-primary-themed text-white border-transparent shadow-xs'
                    : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                }`}
              >
                كل الصفوف
              </button>
              {availableGrades.map(g => {
                const active = filterGrade === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setFilterGrade(active ? '' : g)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-display font-bold whitespace-nowrap cursor-pointer border transition-colors ${
                      active
                        ? 'btn-primary-themed text-white border-transparent shadow-xs'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          )}

          {(filterGrade || filterTerm || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setFilterGrade('');
                setFilterTerm('');
                setSearchQuery('');
              }}
              className="mr-auto text-xs font-display font-bold text-rose-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              إعادة ضبط الفلاتر
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <Spinner label="جارٍ التحميل..." />
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 text-[rgb(var(--c-muted))]">
          <Icon name="FolderOpen" size={64} className="mx-auto mb-4 opacity-50" />
          <p className="font-display text-xl font-black">
            {generalQuizzes.length === 0
              ? 'لا توجد اختبارات محفوظة بعد'
              : 'لا توجد اختبارات مطابقة لهذا التصنيف'}
          </p>
          {generalQuizzes.length === 0 && (
            <Btn className="mt-4" onClick={() => nav('/generate')}>
              <Icon name="WandSparkles" size={20} /> ابدأ بتوليد اختبار الآن
            </Btn>
          )}
        </div>
      ) : (
        <>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleQuizzes.map((q: any) => {
            const isSelected = selectedQuizIds.includes(String(q.id));
            const showSelectBox = isSelectionMode || selectedQuizIds.length > 0;
            return (
              <div
                key={q.id}
                role={showSelectBox ? 'button' : undefined}
                onClick={() => {
                  if (showSelectBox) handleToggleSelectQuiz(String(q.id));
                }}
                className={`cv-auto w-full surface rounded-3xl border-2 transition-colors duration-100 p-5 flex flex-col relative shadow-sm ${
                  isSelected
                    ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/5 ring-2 ring-[rgb(var(--color-primary))]/25 cursor-pointer touch-manipulation'
                    : showSelectBox
                    ? 'border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))]/60 cursor-pointer touch-manipulation'
                    : 'border-[rgb(var(--c-border))]'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    {showSelectBox && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleToggleSelectQuiz(String(q.id));
                        }}
                        className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                          isSelected
                            ? 'btn-primary-themed text-white shadow-sm'
                            : 'surface2 border-2 border-dashed border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                        }`}
                      >
                        <Icon name={isSelected ? 'Check' : 'Square'} size={17} />
                      </button>
                    )}
                    <span
                      className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shrink-0 shadow-sm border-b-2 border-black/25"
                      style={{ background: 'rgb(var(--color-primary))' }}
                    >
                      <Icon name="FileText" size={20} />
                    </span>
                  </div>

                  <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                    <WhatsAppShareButton
                      quizTitle={q.name || 'أسئلة الحصة'}
                      questions={q.questions || []}
                      label="واتساب"
                    />
                    <button
                      type="button"
                      onClick={() => openRenameModal(q)}
                      title="تعديل الاسم"
                      className="w-8 h-8 rounded-xl surface2 border border-[rgb(var(--c-border))]/70 flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer shrink-0"
                    >
                      <Icon name="PenLine" size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateQuiz(q)}
                      title="نسخ الاختبار"
                      className="w-8 h-8 rounded-xl surface2 border border-[rgb(var(--c-border))]/70 flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer shrink-0"
                    >
                      <Icon name="Copy" size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => exportQuiz(q)}
                      title="تصدير نسخة JSON"
                      className="w-8 h-8 rounded-xl surface2 border border-[rgb(var(--c-border))]/70 flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer shrink-0"
                    >
                      <Icon name="Download" size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ id: String(q.id), name: q.name || 'هذا الاختبار' })}
                      title="حذف"
                      className="w-8 h-8 rounded-xl surface2 border border-[rgb(var(--c-border))]/70 flex items-center justify-center text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                    >
                      <Icon name="Trash2" size={15} />
                    </button>
                  </div>
                </div>

                <h3 className="font-display text-lg sm:text-xl font-black mb-1.5 leading-snug text-[rgb(var(--c-text))]">
                  {q.name}
                </h3>

                <div className="flex items-center gap-2 text-xs sm:text-sm font-display font-bold text-[rgb(var(--c-muted))] mb-4 flex-wrap tabular-nums">
                  <span className="text-[rgb(var(--color-primary))] font-black">
                    {(q.questions || []).length} سؤالاً
                  </span>
                  {q.meta?.grade && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{q.meta.grade}</span>
                    </>
                  )}
                  {q.meta?.term && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{q.meta.term}</span>
                    </>
                  )}
                  {formatQuizDate(q.createdAt) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[11px] text-[rgb(var(--c-muted))] font-normal">
                        {formatQuizDate(q.createdAt)}
                      </span>
                    </>
                  )}
                </div>

                <div className="mt-auto flex flex-col gap-2 pt-2">
                  <Btn
                    variant="ghost"
                    size="sm"
                    className="w-full"
                    onPointerDown={() => prefetchRoute('/review')}
                    onClick={() => {
                      setActiveQuiz({
                        id: q.id,
                        name: q.name,
                        questions: q.questions || [],
                        meta: q.meta || {},
                        source: q.source,
                      });
                      nav('/review', { state: { from: '/saved' } });
                    }}
                  >
                    <Icon name="Edit3" size={16} />
                    <span>معاينة وتعديل الأسئلة</span>
                  </Btn>

                  <Btn
                    className="w-full font-black text-base"
                    onClick={() => play(q)}
                  >
                    <Icon name="Play" size={19} /> بدء اللعب
                  </Btn>
                </div>
              </div>
            );
          })}
        </div>
        {hasMoreQuizzes && (
          <div ref={loadMoreRef} className="mt-6 flex justify-center">
            <Btn
              variant="outline"
              size="sm"
              onClick={() => setVisibleCount(prev => Math.min(prev + 24, filtered.length))}
            >
              <span>عرض المزيد ({filtered.length - visibleCount} اختبار متبقٍ)</span>
            </Btn>
          </div>
        )}
        </>
      )}

      {/* Rename Quiz Modal */}
      {renameTarget && (
        <div
          className="fixed inset-0 bg-black/82 z-50 flex items-center justify-center p-4"
          onClick={() => setRenameTarget(null)}
        >
          <div
            className="w-full max-w-md surface rounded-3xl p-6 border-2 border-[rgb(var(--c-border))] shadow-2xl animate-rise space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="font-display text-xl font-black text-[rgb(var(--c-text))]">
              تعديل اسم الاختبار
            </h3>
            <input
              type="text"
              value={renameDraft}
              onChange={e => setRenameDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') executeRename();
              }}
              autoFocus
              className="w-full px-4 py-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] focus:border-[rgb(var(--color-primary))] outline-none font-display font-bold text-base text-[rgb(var(--c-text))]"
            />
            <div className="flex gap-3">
              <Btn variant="outline" className="flex-1" onClick={() => setRenameTarget(null)}>
                إلغاء
              </Btn>
              <Btn className="flex-1" disabled={!renameDraft.trim()} onClick={executeRename}>
                <Icon name="Check" size={18} /> حفظ الاسم
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Merge Quizzes Modal */}
      {mergeModalOpen && (
        <div
          className="fixed inset-0 bg-black/82 z-50 flex items-center justify-center p-4"
          onClick={() => setMergeModalOpen(false)}
        >
          <div
            className="w-full max-w-md surface rounded-3xl p-6 border-2 border-[rgb(var(--color-primary))]/40 shadow-2xl animate-rise space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
                <Icon name="GitBranch" size={22} />
              </div>
              <div>
                <h3 className="font-display text-xl font-black text-[rgb(var(--c-text))]">
                  دمج {selectedQuizIds.length} اختبارات في مراجعة واحدة
                </h3>
                <p className="text-xs text-[rgb(var(--c-muted))] font-display">
                  سيتم جمع كل الأسئلة وإزالة المكرر تلقائياً في اختبار جديد مع إبقاء النسخ الأصلية.
                </p>
              </div>
            </div>

            <input
              type="text"
              value={mergeTitle}
              onChange={e => setMergeTitle(e.target.value)}
              placeholder="اسم اختبار المراجعة المدمج..."
              autoFocus
              className="w-full px-4 py-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] focus:border-[rgb(var(--color-primary))] outline-none font-display font-bold text-base text-[rgb(var(--c-text))]"
            />

            <div className="flex gap-3">
              <Btn variant="outline" className="flex-1" onClick={() => setMergeModalOpen(false)}>
                إلغاء
              </Btn>
              <Btn variant="accent" className="flex-1" onClick={executeMerge}>
                <Icon name="Check" size={18} /> إنشاء الاختبار المدمج
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Single Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md surface rounded-3xl p-6 border border-red-500/30 shadow-2xl animate-rise text-center">
            <div className="w-16 h-16 rounded-full bg-red-500/15 text-red-400 mx-auto flex items-center justify-center mb-4">
              <Icon name="Trash2" size={30} />
            </div>
            <h3 className="font-display text-2xl font-black mb-2 text-[rgb(var(--c-text))]">
              حذف &ldquo;{deleteTarget.name}&rdquo;؟
            </h3>
            <div className="flex gap-3 mt-6">
              <Btn variant="outline" className="flex-1" onClick={() => setDeleteTarget(null)}>
                إلغاء
              </Btn>
              <Btn
                className="flex-1 bg-red-600 hover:bg-red-500 border-red-800/60"
                onClick={executeDelete}
              >
                <Icon name="Trash2" size={18} />
                <span>تأكيد الحذف</span>
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Batch Delete Confirmation Modal */}
      {batchDeleteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="surface rounded-3xl p-6 max-w-md w-full border border-red-500/30 shadow-2xl text-center animate-rise">
            <div className="w-16 h-16 rounded-full bg-red-500/20 text-red-400 mx-auto flex items-center justify-center mb-4">
              <Icon name="AlertTriangle" size={30} />
            </div>
            <h3 className="font-display text-2xl font-black text-[rgb(var(--c-text))] mb-4">
              حذف ({selectedQuizIds.length}) اختبارات محددة؟
            </h3>
            <div className="flex gap-3">
              <Btn variant="outline" className="flex-1" onClick={() => setBatchDeleteModalOpen(false)}>
                إلغاء
              </Btn>
              <Btn
                className="flex-1 bg-red-600 hover:bg-red-500 border-red-800/60"
                onClick={executeBatchDelete}
              >
                <Icon name="Trash2" size={18} />
                <span>تأكيد الحذف</span>
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
