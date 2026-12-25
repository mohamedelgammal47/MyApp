import React, { useState, useMemo, useEffect, useRef, useDeferredValue } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLive } from '../lib/useLive';
import { useQuizSession } from '../store';
import {
  db,
  syncLocalToCloud,
  syncTableNow,
  hasLocalStorageQuotaWarning,
  onStorageQuotaWarning,
} from '../lib/db';
import { saveQuiz } from '../quizApi';
import {
  QUESTION_TYPES,
  GRADES_LIST,
  TERMS_LIST,
  parseComparisonTable,
} from '../appData';
import {
  BANK_TABLE,
  BANK_SOURCES,
  MONTHS_LIST,
  toPlayableQuestions,
  purgeBankTestSamplesOnce,
  isBankTestSample,
  parseFlexibleJsonBlocks,
  runSequentialBankImport,
  loadImportCheckpoint,
  saveImportCheckpoint,
  loadLastImportReport,
  saveLastImportReport,
  markDuplicateRestoredInReport,
  exportBankQuestionsJson,
  normalizeBankSearchText,
  normalizeBankSource,
  buildBankSearchHaystack,
  getSampleBankJsonTemplate,
  type BankQuestion,
  type BankImportDefaults,
  type BulkImportInputSource,
  type BulkImportProgress,
  type DuplicateDetail,
  type ImportCheckpoint,
  type ImportSessionReport,
} from '../lib/questionBank';
import { clearDeferredSyncNotices } from '../lib/deferredNotices';
import { Btn, Icon, Spinner } from '../components/ui';
import { BankImportReport } from '../components/BankImportReport';
import { BankCoveragePanel } from '../components/BankCoveragePanel';
import DeferredNoticesBadge from '../components/DeferredNoticesBadge';

const TYPE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  QUESTION_TYPES.map(t => [t.id, t.name])
);

const QUICK_DRAW_COUNTS = [0, 10, 20, 30, 50];

function seededShuffle<T>(arr: T[], seed: number): T[] {
  const copy = [...arr];
  let s = (seed + 1) * 2654435761;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

type MissingFieldFilter = '' | 'noLesson' | 'noUnit' | 'noMonth' | 'noSource' | 'noPage';

export default function Bank() {
  const nav = useNavigate();
  const { setActiveQuiz } = useQuizSession();
  const { data: rawItems, loading } = useLive<BankQuestion>(BANK_TABLE, {
    order: '-createdAt',
    limit: 50000,
  });

  const [msg, setMsg] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);

  // Import state & Safe Resume
  const [importReport, setImportReport] = useState<ImportSessionReport | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<BulkImportProgress | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [checkpoint, setCheckpoint] = useState<ImportCheckpoint | null>(() => loadImportCheckpoint());
  const [resumeSkipCompleted, setResumeSkipCompleted] = useState(true);
  const pauseRequestedRef = useRef(false);

  // Optional defaults applied to imported files that omit hierarchy metadata
  const [defaults, setDefaults] = useState<BankImportDefaults>({
    grade: '',
    term: '',
    month: '',
    unit: '',
    lesson: '',
    source: 'كتاب',
    page: '',
  });

  // Search & Filters
  const [filterGrade, setFilterGrade] = useState('');
  const [filterTerm, setFilterTerm] = useState('');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterUnit, setFilterUnit] = useState('');
  const [filterLesson, setFilterLesson] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterSource, setFilterSource] = useState('');
  const [filterMissing, setFilterMissing] = useState<MissingFieldFilter>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Question Details & Inline Edit
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    question: string;
    answer: string;
    type: string;
    grade: string;
    term: string;
    month: string;
    unit: string;
    lesson: string;
    source: string;
    page: string;
    explanation: string;
  } | null>(null);

  // Bulk metadata patch for filtered items
  const [bulkPatch, setBulkPatch] = useState<{
    grade: string;
    term: string;
    month: string;
    unit: string;
    lesson: string;
    source: string;
  }>({ grade: '', term: '', month: '', unit: '', lesson: '', source: '' });
  const [bulkBusy, setBulkBusy] = useState(false);

  // Draw & Sync state
  const [drawCount, setDrawCount] = useState<number>(0);
  const [drawOrder, setDrawOrder] = useState<'ordered' | 'random'>('ordered');
  const [drawSeed, setDrawSeed] = useState<number>(1);
  const [previewDrawnOnly, setPreviewDrawnOnly] = useState<boolean>(false);
  const [drawTitleModal, setDrawTitleModal] = useState(false);
  const [drawTitle, setDrawTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<BankQuestion | null>(null);
  const [visibleCount, setVisibleCount] = useState(30);
  const [quotaWarning, setQuotaWarning] = useState<boolean>(() => hasLocalStorageQuotaWarning());
  const [syncingCloud, setSyncingCloud] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const sampleCheckedRef = useRef(false);

  const flashMsg = (text: string, ms = 3200) => {
    setMsg(text);
    window.setTimeout(() => setMsg(prev => (prev === text ? '' : prev)), ms);
  };

  const items = useMemo(() => (Array.isArray(rawItems) ? rawItems : []), [rawItems]);

  const pendingCloudCount = useMemo(() => {
    let pending = 0;
    for (const q of items) {
      if (!q || !q.id) continue;
      if (!q.cloudSyncedAt || (q.updatedAt && q.updatedAt > q.cloudSyncedAt)) {
        pending++;
      }
    }
    return pending;
  }, [items]);

  useEffect(() => {
    const unsubQuota = onStorageQuotaWarning(setQuotaWarning);
    return unsubQuota;
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [exportMenuOpen]);

  useEffect(() => {
    let active = true;
    loadLastImportReport()
      .then(saved => {
        if (active && saved) setImportReport(saved);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const runSync = () => {
      syncLocalToCloud().catch(() => {});
      purgeBankTestSamplesOnce().catch(() => {});
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    if (typeof ric === 'function') {
      const id = ric(runSync, { timeout: 1200 });
      return () => (window as any).cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(runSync, 400);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (loading || items.length === 0 || sampleCheckedRef.current) return;
    sampleCheckedRef.current = true;
    if (items.some(isBankTestSample)) {
      purgeBankTestSamplesOnce().catch(() => {});
    }
  }, [loading, items]);

  const gradeOptions = useMemo(() => {
    const set = new Set<string>(GRADES_LIST);
    items.forEach(i => {
      if (i.grade) set.add(i.grade);
    });
    return Array.from(set);
  }, [items]);

  const termOptions = useMemo(() => {
    const set = new Set<string>(TERMS_LIST);
    items.forEach(i => {
      if (i.term) set.add(i.term);
    });
    return Array.from(set);
  }, [items]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>(MONTHS_LIST);
    items.forEach(i => {
      if (i.month) set.add(i.month);
    });
    return Array.from(set);
  }, [items]);

  const sourceOptions = useMemo(() => {
    const set = new Set<string>(BANK_SOURCES);
    items.forEach(i => {
      if (i.source) set.add(i.source);
    });
    return Array.from(set);
  }, [items]);

  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    items.forEach(i => {
      if (filterGrade && i.grade !== filterGrade) return;
      if (filterTerm && i.term !== filterTerm) return;
      if (i.unit) set.add(i.unit);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [items, filterGrade, filterTerm]);

  const lessonOptions = useMemo(() => {
    const set = new Set<string>();
    items.forEach(i => {
      if (filterGrade && i.grade !== filterGrade) return;
      if (filterTerm && i.term !== filterTerm) return;
      if (filterUnit && i.unit !== filterUnit) return;
      if (i.lesson) set.add(i.lesson);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [items, filterGrade, filterTerm, filterUnit]);

  // Pre-compute normalized search haystacks once whenever items change (fast search over thousands of questions)
  const searchHaystackMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const i of items) {
      map.set(i.id, buildBankSearchHaystack(i));
    }
    return map;
  }, [items]);

  const deferredSearch = useDeferredValue(searchQuery);

  const filtered = useMemo(() => {
    const qNorm = normalizeBankSearchText(deferredSearch);
    const terms = qNorm ? qNorm.split(' ').filter(Boolean) : [];
    return items.filter(i => {
      if (filterGrade && i.grade !== filterGrade) return false;
      if (filterTerm && i.term !== filterTerm) return false;
      if (filterMonth && i.month !== filterMonth) return false;
      if (filterUnit && i.unit !== filterUnit) return false;
      if (filterLesson && i.lesson !== filterLesson) return false;
      if (filterType && i.type !== filterType) return false;
      if (filterSource && (i.source || '') !== filterSource) return false;
      if (filterMissing === 'noLesson' && i.lesson) return false;
      if (filterMissing === 'noUnit' && i.unit) return false;
      if (filterMissing === 'noMonth' && i.month) return false;
      if (filterMissing === 'noSource' && i.source) return false;
      if (filterMissing === 'noPage' && i.page) return false;

      if (terms.length > 0) {
        const hay = searchHaystackMap.get(i.id) || '';
        for (const t of terms) {
          if (!hay.includes(t)) return false;
        }
      }
      return true;
    });
  }, [
    items,
    filterGrade,
    filterTerm,
    filterMonth,
    filterUnit,
    filterLesson,
    filterType,
    filterSource,
    filterMissing,
    deferredSearch,
    searchHaystackMap,
  ]);

  const optionCounts = useMemo(() => {
    const unit = new Map<string, number>();
    const lesson = new Map<string, number>();
    const type = new Map<string, number>();
    const source = new Map<string, number>();
    const month = new Map<string, number>();
    const grade = new Map<string, number>();
    const term = new Map<string, number>();

    for (const i of items) {
      if (i.grade) grade.set(i.grade, (grade.get(i.grade) || 0) + 1);
      if (filterGrade && i.grade !== filterGrade) continue;
      if (i.term) term.set(i.term, (term.get(i.term) || 0) + 1);
      if (filterTerm && i.term !== filterTerm) continue;
      if (i.month) month.set(i.month, (month.get(i.month) || 0) + 1);
      if (i.unit) unit.set(i.unit, (unit.get(i.unit) || 0) + 1);
      if (filterUnit && i.unit !== filterUnit) continue;
      if (i.lesson) lesson.set(i.lesson, (lesson.get(i.lesson) || 0) + 1);
      if (filterLesson && i.lesson !== filterLesson) continue;
      if (filterMonth && i.month !== filterMonth) continue;
      if (i.type) type.set(i.type, (type.get(i.type) || 0) + 1);
      if (i.source) source.set(i.source, (source.get(i.source) || 0) + 1);
    }

    return { unit, lesson, type, source, month, grade, term };
  }, [items, filterGrade, filterTerm, filterMonth, filterUnit, filterLesson]);

  useEffect(() => {
    setVisibleCount(30);
  }, [
    filterGrade,
    filterTerm,
    filterMonth,
    filterUnit,
    filterLesson,
    filterType,
    filterSource,
    filterMissing,
    deferredSearch,
    drawCount,
    drawOrder,
    drawSeed,
    previewDrawnOnly,
  ]);

  const hasFilters = Boolean(
    filterGrade ||
      filterTerm ||
      filterMonth ||
      filterUnit ||
      filterLesson ||
      filterType ||
      filterSource ||
      filterMissing ||
      searchQuery
  );

  const resetFilters = () => {
    setFilterGrade('');
    setFilterTerm('');
    setFilterMonth('');
    setFilterUnit('');
    setFilterLesson('');
    setFilterType('');
    setFilterSource('');
    setFilterMissing('');
    setSearchQuery('');
  };

  const buildSuggestedTitle = () => {
    const parts = [
      filterLesson || filterUnit || filterMonth || (drawOrder === 'random' ? 'سحب عشوائي من البنك' : 'سحب من البنك'),
      filterGrade,
      filterTerm,
      drawCount > 0 ? `${Math.min(drawCount, filtered.length)} سؤال` : '',
    ].filter(Boolean);
    return parts.join(' - ');
  };

  // Single deterministic extracted array shared across Save, Play, Monthly, Export, and Preview
  const drawnItems = useMemo(() => {
    const pool = drawOrder === 'random' ? seededShuffle(filtered, drawSeed) : filtered;
    return drawCount > 0 ? pool.slice(0, drawCount) : pool;
  }, [filtered, drawCount, drawOrder, drawSeed]);

  const hasCustomDraw = drawCount > 0 && drawnItems.length < filtered.length;
  const listSourceItems = previewDrawnOnly ? drawnItems : filtered;

  const getDrawnQuestions = () => toPlayableQuestions(drawnItems);

  const runBulkSources = async (inputs: BulkImportInputSource[]) => {
    if (inputs.length === 0 || importing) return;
    pauseRequestedRef.current = false;
    setImporting(true);
    setImportReport(null);
    setProgress({
      totalFiles: inputs.length,
      currentFileIndex: 1,
      currentFileName: inputs[0].name,
      chunkDoneInFile: 0,
      chunkTotalInFile: 1,
      acceptedSoFar: 0,
      removedSoFar: 0,
    });

    try {
      const report = await runSequentialBankImport({
        inputs,
        existingItems: items,
        defaults,
        skipCompletedFromCheckpoint: resumeSkipCompleted ? checkpoint : null,
        shouldPause: () => pauseRequestedRef.current,
        onProgress: p => setProgress(p),
      });
      setImportReport(report);
      setCheckpoint(loadImportCheckpoint());
    } finally {
      setImporting(false);
      setProgress(null);
      pauseRequestedRef.current = false;
    }
  };

  const processSelectedFiles = async (files: File[]) => {
    if (!files.length) return;
    const jsonFiles = files.filter(
      f => f.name.toLowerCase().endsWith('.json') || f.type.includes('json')
    );
    if (jsonFiles.length === 0) {
      flashMsg('اختر ملفات بصيغة JSON صالحة', 2800);
      return;
    }
    const inputs: BulkImportInputSource[] = jsonFiles.map(file => ({
      name: file.name,
      loadPayload: async () => JSON.parse(await file.text()),
    }));
    await runBulkSources(inputs);
  };

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    e.target.value = '';
    await processSelectedFiles(files);
  };

  const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []) as File[];
    await processSelectedFiles(files);
  };

  const handleImportPaste = async () => {
    if (!pasteText.trim() || importing) return;
    const { blocks, errors } = parseFlexibleJsonBlocks(pasteText);
    if (blocks.length === 0 && errors.length > 0) {
      flashMsg(errors[0].message, 3200);
      return;
    }
    const inputs: BulkImportInputSource[] = [
      ...blocks.map(b => ({
        name: b.label,
        loadPayload: async () => b.parsed,
      })),
      ...errors.map(err => ({
        name: err.label,
        loadPayload: async () => {
          throw new Error(err.message);
        },
      })),
    ];
    await runBulkSources(inputs);
    if (errors.length === 0) {
      setPasteText('');
    }
  };

  const handleCopyJsonTemplate = async () => {
    const tpl = getSampleBankJsonTemplate();
    try {
      await navigator.clipboard.writeText(tpl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = tpl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    flashMsg('✓ تم نسخ قالب JSON القياسي (مع كل حقول المصدر)', 2600);
  };

  const handleRestoreDuplicate = async (dup: DuplicateDetail, dupKey: string) => {
    const nowIso = new Date().toISOString();
    const itemToAdd: BankQuestion = {
      ...dup.candidateItem,
      id: `qb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      allowSimilar: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      cloudSyncedAt: undefined,
    };

    const res = await db.insertManyConfirmed(BANK_TABLE, [itemToAdd], { awaitCloud: true });
    if (!res.localSaved) {
      flashMsg(res.errorMessage || 'تعذّر حفظ السؤال — تأكد من مساحة المتصفح أو قم بتصدير نسخة احتياطية', 3600);
      return { ok: false, cloudSynced: false };
    }

    const updatedReport = await markDuplicateRestoredInReport(dupKey);
    if (updatedReport) {
      setImportReport(updatedReport);
    }

    if (res.cloudSynced) {
      flashMsg('✓ تم حفظ السؤال وتثبيته محلياً وسحابياً', 2600);
      return { ok: true, cloudSynced: true };
    }

    flashMsg('✓ حُفظ السؤال محلياً وهو بانتظار المزامنة السحابية عند توفر الاتصال', 3400);
    return { ok: true, cloudSynced: false };
  };

  const handleExport = (mode: 'all' | 'filtered' | 'drawn') => {
    setExportMenuOpen(false);
    const target = mode === 'drawn' ? drawnItems : mode === 'filtered' ? filtered : items;
    if (target.length === 0) {
      flashMsg('لا توجد أسئلة للتصدير', 2400);
      return;
    }
    const isSubset = mode !== 'all';
    const res = exportBankQuestionsJson(target, {
      filtered: isSubset,
      filterLabel: isSubset ? buildSuggestedTitle() : undefined,
    });
    flashMsg(`✓ تم تصدير ${res.count} سؤال في ${res.fileName}`, 3200);
  };

  const handleManualCloudSync = async () => {
    if (syncingCloud) return;
    setSyncingCloud(true);
    try {
      const res = await syncTableNow(BANK_TABLE);
      if (res.offline) {
        flashMsg(`لا يوجد اتصال بالإنترنت — بانتظار السحابة: ${res.pending}`, 3200);
      } else if (res.failed > 0 || res.pending > 0) {
        flashMsg(
          `تمت مزامنة ${res.synced}، وما زال ${res.pending} بانتظار السحابة${
            res.failed > 0 ? ` (فشل ${res.failed})` : ''
          }`,
          3600
        );
      } else {
        clearDeferredSyncNotices();
        flashMsg('✓ تمت مزامنة البنك مع السحابة بالكامل', 2600);
      }
    } catch {
      flashMsg('تعذّرت المزامنة حالياً — البيانات محفوظة محلياً بانتظار السحابة', 2800);
    } finally {
      setSyncingCloud(false);
    }
  };

  const startEditItem = (item: BankQuestion) => {
    setExpandedId(item.id);
    setEditingId(item.id);
    setEditDraft({
      question: item.question || '',
      answer: item.answer || '',
      type: item.type || 'mcq',
      grade: item.grade || '',
      term: item.term || '',
      month: item.month || '',
      unit: item.unit || '',
      lesson: item.lesson || '',
      source: item.source || 'كتاب',
      page: item.page ? String(item.page) : '',
      explanation: item.explanation || '',
    });
  };

  const saveEditItem = async (id: string) => {
    if (!editDraft || !editDraft.question.trim()) return;
    const pageNum = Number(editDraft.page);
    const patch: Record<string, any> = {
      question: editDraft.question.trim(),
      answer: editDraft.answer.trim(),
      type: editDraft.type,
      grade: editDraft.grade.trim(),
      term: editDraft.term.trim(),
      month: editDraft.month.trim(),
      unit: editDraft.unit.trim(),
      lesson: editDraft.lesson.trim(),
      source: normalizeBankSource(editDraft.source, 'كتاب'),
      explanation: editDraft.explanation.trim(),
      page: Number.isFinite(pageNum) && pageNum > 0 ? Math.floor(pageNum) : undefined,
    };
    if (!patch.page) delete patch.page;
    const updRes = await db.updateConfirmed(BANK_TABLE, id, patch, { awaitCloud: true });
    setEditingId(null);
    setEditDraft(null);
    flashMsg(
      updRes.cloudSynced
        ? '✓ تم حفظ تعديلات السؤال والمصدر محلياً وسحابياً'
        : '✓ تم حفظ التعديلات محلياً وبانتظار السحابة',
      2400
    );
  };

  const applyBulkMetadataPatch = async () => {
    if (filtered.length === 0 || bulkBusy) return;
    const patch: Record<string, any> = {};
    if (bulkPatch.grade.trim()) patch.grade = bulkPatch.grade.trim();
    if (bulkPatch.term.trim()) patch.term = bulkPatch.term.trim();
    if (bulkPatch.month.trim()) patch.month = bulkPatch.month.trim();
    if (bulkPatch.unit.trim()) patch.unit = bulkPatch.unit.trim();
    if (bulkPatch.lesson.trim()) patch.lesson = bulkPatch.lesson.trim();
    if (bulkPatch.source.trim()) patch.source = normalizeBankSource(bulkPatch.source, 'كتاب');

    if (Object.keys(patch).length === 0) {
      flashMsg('اختر حقلاً واحداً على الأقل لتحديثه', 2400);
      return;
    }

    setBulkBusy(true);
    try {
      await db.updateMany(
        BANK_TABLE,
        filtered.map(item => ({ id: item.id, patch }))
      );
      setBulkEditOpen(false);
      setBulkPatch({ grade: '', term: '', month: '', unit: '', lesson: '', source: '' });
      flashMsg(`✓ تم تحديث التصنيف لـ ${filtered.length} سؤال`, 2800);
    } finally {
      setBulkBusy(false);
    }
  };

  const openSaveModal = () => {
    if (filtered.length === 0) return;
    setDrawTitle(buildSuggestedTitle());
    setDrawTitleModal(true);
  };

  const executeSaveAsQuiz = async () => {
    const drawn = getDrawnQuestions();
    if (drawn.length === 0) return;
    const finalName = drawTitle.trim() || buildSuggestedTitle();
    setDrawTitleModal(false);
    try {
      await saveQuiz({
        name: finalName,
        questions: drawn,
        meta: {
          grade: filterGrade || filtered[0]?.grade || '',
          term: filterTerm || filtered[0]?.term || '',
          month: filterMonth || filtered[0]?.month || '',
        },
        category: 'generated',
        source: 'bank',
      });
      flashMsg(`✓ تم حفظ "${finalName}" (${drawn.length} سؤال) في المكتبة`, 3200);
    } catch {
      flashMsg('تعذّر حفظ الاختبار حالياً', 2600);
    }
  };

  const handlePlayNow = () => {
    const drawn = getDrawnQuestions();
    if (drawn.length === 0) return;
    setActiveQuiz({
      id: `bank_play_${Date.now()}`,
      name: buildSuggestedTitle(),
      questions: drawn,
      meta: {
        grade: filterGrade || filtered[0]?.grade || '',
        term: filterTerm || filtered[0]?.term || '',
      },
      source: 'bank',
    });
    nav('/games', { state: { from: '/bank' } });
  };

  const handleMonthlyNow = () => {
    const drawn = getDrawnQuestions();
    if (drawn.length === 0) return;
    setActiveQuiz({
      id: `bank_monthly_${Date.now()}`,
      name: buildSuggestedTitle(),
      questions: drawn,
      category: 'monthly',
      meta: {
        grade: filterGrade || filtered[0]?.grade || '',
        term: filterTerm || filtered[0]?.term || '',
        month: filterMonth || filtered[0]?.month || '',
      },
      source: 'bank',
    });
    nav('/monthly-view', { state: { from: '/bank' } });
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    setDeleteTarget(null);
    try {
      await db.delete(BANK_TABLE, targetId);
      flashMsg('✓ تم حذف السؤال من البنك', 2200);
    } catch {
      flashMsg('تعذّر حذف السؤال حالياً', 2400);
    }
  };

  const visibleItems = useMemo(() => listSourceItems.slice(0, visibleCount), [listSourceItems, visibleCount]);
  const drawnPreviewCount = drawnItems.length;
  const completedCheckpointCount = checkpoint ? Object.keys(checkpoint.completedFiles || {}).length : 0;

  return (
    <div className="max-w-6xl mx-auto w-full p-4 md:p-8 pb-16">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportFiles}
      />

      {/* Top Bar */}
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3 mb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-4xl font-black text-[rgb(var(--c-text))] flex items-center gap-2.5">
            <Icon name="Database" size={28} className="text-[rgb(var(--color-primary))] shrink-0" />
            <span>بنك الأسئلة المحلية</span>
          </h1>
          <div className="flex items-center gap-2 mt-1 text-xs sm:text-sm font-display font-bold text-[rgb(var(--c-muted))] tabular-nums flex-wrap">
            <span>{items.length} سؤال في البنك</span>
            {hasFilters && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[rgb(var(--color-primary))] font-black">
                  المعروض: {filtered.length}
                </span>
              </>
            )}
            {pendingCloudCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  disabled={syncingCloud}
                  onClick={handleManualCloudSync}
                  className="text-amber-400 hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <Icon name={syncingCloud ? 'Loader' : 'RefreshCw'} size={12} className={syncingCloud ? 'animate-spin' : ''} />
                  <span>بانتظار السحابة: {pendingCloudCount}</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap relative">
          <Btn
            variant={coverageOpen ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setCoverageOpen(v => !v)}
          >
            <Icon name="LayoutGrid" size={16} />
            <span>التغطية والنقص</span>
          </Btn>
          <Btn
            variant={importOpen ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setImportOpen(v => !v)}
          >
            <Icon name="FileUp" size={16} />
            <span>استيراد جماعي</span>
          </Btn>

          <div ref={exportMenuRef} className="relative">
            <Btn
              variant="outline"
              size="sm"
              disabled={items.length === 0}
              onClick={() => {
                if (hasFilters || hasCustomDraw) {
                  setExportMenuOpen(v => !v);
                } else {
                  handleExport('all');
                }
              }}
              data-testid="bank-export-btn"
            >
              <Icon name="Download" size={16} />
              <span>تصدير JSON</span>
            </Btn>
            {exportMenuOpen && (hasFilters || hasCustomDraw) && (
              <div className="absolute left-0 top-full mt-1.5 z-30 w-60 surface rounded-2xl border border-[rgb(var(--c-border))] shadow-xl p-1.5 space-y-1 animate-rise">
                {hasCustomDraw && (
                  <button
                    type="button"
                    onClick={() => handleExport('drawn')}
                    data-testid="bank-export-drawn"
                    className="w-full text-right px-3 py-2 rounded-xl hover:bg-[rgb(var(--c-surface2))] font-display text-xs font-bold text-[rgb(var(--c-text))] cursor-pointer flex items-center justify-between"
                  >
                    <span>تصدير المسحوب ({drawOrder === 'random' ? 'عشوائي' : 'مرتب'})</span>
                    <span className="text-emerald-500 font-black tabular-nums">{drawnItems.length}</span>
                  </button>
                )}
                {hasFilters && (
                  <button
                    type="button"
                    onClick={() => handleExport('filtered')}
                    data-testid="bank-export-filtered"
                    className="w-full text-right px-3 py-2 rounded-xl hover:bg-[rgb(var(--c-surface2))] font-display text-xs font-bold text-[rgb(var(--c-text))] cursor-pointer flex items-center justify-between"
                  >
                    <span>تصدير كل المفلتر</span>
                    <span className="text-[rgb(var(--color-primary))] font-black tabular-nums">{filtered.length}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExport('all')}
                  data-testid="bank-export-all"
                  className="w-full text-right px-3 py-2 rounded-xl hover:bg-[rgb(var(--c-surface2))] font-display text-xs font-bold text-[rgb(var(--c-text))] cursor-pointer flex items-center justify-between"
                >
                  <span>تصدير البنك كله</span>
                  <span className="text-[rgb(var(--c-muted))] font-black tabular-nums">{items.length}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {quotaWarning && (
        <div className="mb-4 rounded-2xl surface border border-rose-500/45 px-4 py-3 text-xs sm:text-sm font-display font-bold text-rose-300 flex items-center justify-between gap-3 flex-wrap">
          <span>
            تنبيه: اقتربت مساحة التخزين المحلية للمتصفح من الحد الأقصى. يُنصح بتصدير نسخة JSON احتياطية والتأكد من اتصال الإنترنت للمزامنة السحابية.
          </span>
          <Btn variant="outline" size="sm" onClick={() => handleExport('all')}>
            <Icon name="Download" size={14} />
            <span>تصدير احتياطي الآن</span>
          </Btn>
        </div>
      )}

      <DeferredNoticesBadge compact className="mb-4" />

      <BankImportReport
        report={importReport}
        onClose={() => {
          setImportReport(null);
          void saveLastImportReport(null);
        }}
        onRestoreDuplicate={handleRestoreDuplicate}
        onAcceptAllDuplicates={async () => {
          if (!importReport || importReport.duplicateDetails.length === 0) return;
          const itemsToAdd: BankQuestion[] = importReport.duplicateDetails.map((d, idx) => ({
            ...d.candidateItem,
            id: d.candidateItem.id?.startsWith('qb_') ? d.candidateItem.id : `qb_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            allowSimilar: true,
            createdAt: d.candidateItem.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            cloudSyncedAt: undefined,
          }));

          const res = await db.insertManyConfirmed(BANK_TABLE, itemsToAdd, { awaitCloud: true });
          if (!res.localSaved) {
            flashMsg(res.errorMessage || 'تعذّر حفظ الأسئلة — تأكد من مساحة التخزين', 3600);
            return;
          }

          const allKeys = importReport.duplicateDetails.map((d, idx) => `${d.fileName}_${d.indexInFile}_${idx}`);
          let updatedRep: ImportSessionReport | null = importReport;
          for (const k of allKeys) {
            updatedRep = await markDuplicateRestoredInReport(k);
          }
          if (updatedRep) setImportReport(updatedRep);

          flashMsg(`✓ تم قبول وإضافة جميع المكررات (${itemsToAdd.length} سؤال) وتثبيتها محلياً وسحابياً`, 3200);
        }}
        onClearCheckpoint={() => {
          saveImportCheckpoint(null);
          setCheckpoint(null);
        }}
      />

      {msg && (
        <div className="mb-4 rounded-2xl surface border border-[rgb(var(--color-primary))]/40 px-4 py-3 font-display font-bold text-sm text-[rgb(var(--c-text))] animate-rise">
          {msg}
        </div>
      )}

      {/* Collapsible Bulk Import Panel */}
      {importOpen && (
        <div className="mb-5 surface rounded-3xl border-2 border-[rgb(var(--color-primary))]/35 p-4 space-y-3.5 animate-rise">
          {/* Safe Resume Checkpoint Banner */}
          {checkpoint && (checkpoint.lastPausedFile || completedCheckpointCount > 0) && (
            <div className="rounded-2xl surface2 border border-amber-500/40 px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs font-display">
              <div className="space-y-0.5">
                <div className="font-black text-amber-300">
                  استئناف آمن متاح ({completedCheckpointCount} ملف مكتمل محفوظ)
                </div>
                {checkpoint.lastPausedFile && (
                  <div className="text-[11px] font-bold text-[rgb(var(--c-muted))]">
                    آخر توقف عند: {checkpoint.lastPausedFile}
                    {checkpoint.lastReason ? ` (${checkpoint.lastReason})` : ''}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                <label className="inline-flex items-center gap-1.5 font-bold text-[rgb(var(--c-text))] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={resumeSkipCompleted}
                    onChange={e => setResumeSkipCompleted(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[rgb(var(--color-primary))]"
                  />
                  <span>تخطي المكتمل تلقائياً</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    saveImportCheckpoint(null);
                    setCheckpoint(null);
                  }}
                  className="text-[11px] font-bold text-rose-400 hover:underline cursor-pointer"
                >
                  بدء دفعة جديدة
                </button>
              </div>
            </div>
          )}

          {/* Optional Defaults for Files Omitting Curriculum / Source Metadata */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-display font-black text-[rgb(var(--c-muted))]">
                قيم افتراضية للأسئلة التي لا تحمل تصنيفاً أو مصدراً داخل الملف:
              </span>
              <button
                type="button"
                onClick={handleCopyJsonTemplate}
                className="text-xs font-display font-bold text-[rgb(var(--color-primary))] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Icon name="Copy" size={13} />
                <span>نسخ قالب JSON جاهز</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              <select
                value={defaults.grade || ''}
                onChange={e => setDefaults(d => ({ ...d, grade: e.target.value }))}
                className="px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
              >
                <option value="">الصف (من الملف)</option>
                {GRADES_LIST.map(g => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>

              <select
                value={defaults.term || ''}
                onChange={e => setDefaults(d => ({ ...d, term: e.target.value }))}
                className="px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
              >
                <option value="">الترم (من الملف)</option>
                {TERMS_LIST.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>

              <select
                value={defaults.month || ''}
                onChange={e => setDefaults(d => ({ ...d, month: e.target.value }))}
                className="px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
              >
                <option value="">الشهر (من الملف)</option>
                {MONTHS_LIST.map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>

              <input
                type="text"
                value={defaults.unit || ''}
                onChange={e => setDefaults(d => ({ ...d, unit: e.target.value }))}
                placeholder="الوحدة الافتراضية"
                className="px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
              />

              <input
                type="text"
                value={defaults.lesson || ''}
                onChange={e => setDefaults(d => ({ ...d, lesson: e.target.value }))}
                placeholder="الدرس الافتراضي"
                className="px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
              />

              <select
                value={defaults.source || 'كتاب'}
                onChange={e => setDefaults(d => ({ ...d, source: e.target.value }))}
                className="px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
              >
                {BANK_SOURCES.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>

              <input
                type="number"
                min={1}
                value={defaults.page || ''}
                onChange={e => setDefaults(d => ({ ...d, page: e.target.value }))}
                placeholder="رقم صفحة اختياري"
                className="px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
              />
            </div>
          </div>

          {/* Drag & Drop + Multi-File Picker + Large Paste */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div
              onDragOver={e => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDropFiles}
              className={`rounded-2xl border-2 border-dashed p-4 flex flex-col items-center justify-center text-center gap-2 transition-colors ${
                dragActive
                  ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/10'
                  : 'surface2 border-[rgb(var(--c-border))]'
              }`}
            >
              <Icon name="FileUp" size={24} className="text-[rgb(var(--color-primary))]" />
              <div className="font-display text-xs font-bold text-[rgb(var(--c-text))]">
                اسحب وأفلت عشرات ملفات JSON هنا دفعة واحدة، أو اخترها من جهازك
              </div>
              <div className="text-[11px] font-display text-[rgb(var(--c-muted))]">
                يُحفظ كل ملف وكل دفعة فورياً مع منع التكرار الذكي وإمكانية الإيقاف والاستئناف
              </div>
              <Btn
                size="sm"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="mt-1"
              >
                <Icon name={importing ? 'Loader' : 'FileUp'} size={15} className={importing ? 'animate-spin' : ''} />
                <span>اختيار ملفات JSON متعددة</span>
              </Btn>
            </div>

            <div className="rounded-2xl surface2 border border-[rgb(var(--c-border))] p-3 flex flex-col gap-2">
              <textarea
                rows={4}
                value={pasteText}
                onChange={e => setPasteText(e.target.value)}
                disabled={importing}
                placeholder="أو الصق نص JSON كبير هنا (مصفوفة أسئلة، كائن { questions: [...] }، أو عدة كتل JSON متتالية)..."
                className="w-full flex-1 px-3 py-2 rounded-xl surface border border-[rgb(var(--c-border))] font-mono text-xs text-[rgb(var(--c-text))] outline-none focus:border-[rgb(var(--color-primary))] resize-y"
                dir="auto"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-display font-bold text-[rgb(var(--c-muted))]">
                  يدعم اللصق الكبير وتعدد الدفعات
                </span>
                <Btn
                  size="sm"
                  variant="outline"
                  disabled={importing || !pasteText.trim()}
                  onClick={handleImportPaste}
                >
                  <Icon name="Plus" size={15} />
                  <span>استيراد النص الملصوق</span>
                </Btn>
              </div>
            </div>
          </div>

          {/* Calm Sequential Progress Bar */}
          {importing && progress && (
            <div className="rounded-2xl surface2 border border-[rgb(var(--color-primary))]/40 p-3 space-y-2 animate-rise">
              <div className="flex items-center justify-between gap-2 flex-wrap text-xs font-display font-bold tabular-nums">
                <div className="flex items-center gap-2 text-[rgb(var(--c-text))]">
                  <Icon name="Loader" size={15} className="animate-spin text-[rgb(var(--color-primary))]" />
                  <span>
                    ملف {progress.currentFileIndex} من {progress.totalFiles}: {progress.currentFileName}
                  </span>
                  <span className="text-[rgb(var(--c-muted))]">
                    ({progress.chunkDoneInFile} / {progress.chunkTotalInFile})
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-emerald-400">قُبل: {progress.acceptedSoFar}</span>
                  <span className="text-amber-400">حُذف: {progress.removedSoFar}</span>
                  <button
                    type="button"
                    onClick={() => {
                      pauseRequestedRef.current = true;
                    }}
                    className="px-2.5 py-1 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[11px] font-black cursor-pointer hover:bg-amber-500/20"
                  >
                    إيقاف آمن
                  </button>
                </div>
              </div>
              <div className="w-full h-2 rounded-full surface overflow-hidden border border-[rgb(var(--c-border))]/60">
                <div
                  className="h-full bg-[rgb(var(--color-primary))] transition-[width] duration-150"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (((progress.currentFileIndex - 1) +
                          progress.chunkDoneInFile / Math.max(1, progress.chunkTotalInFile)) /
                          Math.max(1, progress.totalFiles)) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Coverage & Gaps Report */}
      {coverageOpen && (
        <BankCoveragePanel
          items={items}
          onFilterByLesson={(lesson, grade, unit) => {
            if (grade !== undefined) setFilterGrade(grade);
            if (unit !== undefined) setFilterUnit(unit);
            setFilterLesson(lesson);
            setFilterMissing('');
          }}
          onFilterMissing={missingKey => {
            setFilterMissing(missingKey);
            setFilterLesson('');
          }}
        />
      )}

      {/* Search & Hierarchy Filters */}
      <div className="surface rounded-3xl border border-[rgb(var(--c-border))] p-4 mb-5 space-y-3">
        <div className="flex items-center gap-2 surface2 px-4 py-2.5 rounded-2xl border border-[rgb(var(--c-border))] focus-within:border-[rgb(var(--color-primary))]">
          <Icon name="Search" size={18} className="text-[rgb(var(--c-muted))] shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="ابحث في نص السؤال أو الإجابة أو الدرس أو الوحدة أو المصدر..."
            className="w-full bg-transparent outline-none text-sm font-display font-bold text-[rgb(var(--c-text))]"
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

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          <select
            value={filterGrade}
            onChange={e => {
              setFilterGrade(e.target.value);
              setFilterUnit('');
              setFilterLesson('');
            }}
            className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل الصفوف</option>
            {gradeOptions.map(g => (
              <option key={g} value={g}>
                {g}{optionCounts.grade.get(g) ? ` (${optionCounts.grade.get(g)})` : ''}
              </option>
            ))}
          </select>

          <select
            value={filterTerm}
            onChange={e => {
              setFilterTerm(e.target.value);
              setFilterUnit('');
              setFilterLesson('');
            }}
            className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل الترمين</option>
            {termOptions.map(t => (
              <option key={t} value={t}>
                {t}{optionCounts.term.get(t) ? ` (${optionCounts.term.get(t)})` : ''}
              </option>
            ))}
          </select>

          <select
            value={filterMonth}
            onChange={e => setFilterMonth(e.target.value)}
            className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل الشهور</option>
            {monthOptions.map(m => (
              <option key={m} value={m}>
                {m}{optionCounts.month.get(m) ? ` (${optionCounts.month.get(m)})` : ''}
              </option>
            ))}
          </select>

          <select
            value={filterUnit}
            onChange={e => {
              setFilterUnit(e.target.value);
              setFilterLesson('');
            }}
            className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل الوحدات</option>
            {unitOptions.map(u => (
              <option key={u} value={u}>
                {u}{optionCounts.unit.get(u) ? ` (${optionCounts.unit.get(u)})` : ''}
              </option>
            ))}
          </select>

          <select
            value={filterLesson}
            onChange={e => setFilterLesson(e.target.value)}
            className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل الدروس</option>
            {lessonOptions.map(l => (
              <option key={l} value={l}>
                {l}{optionCounts.lesson.get(l) ? ` (${optionCounts.lesson.get(l)})` : ''}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={e => setFilterType(e.target.value)}
            className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل الأنماط</option>
            {QUESTION_TYPES.map(t => (
              <option key={t.id} value={t.id}>
                {t.name}{optionCounts.type.get(t.id) ? ` (${optionCounts.type.get(t.id)})` : ''}
              </option>
            ))}
          </select>

          <select
            value={filterSource}
            onChange={e => setFilterSource(e.target.value)}
            className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">كل المصادر</option>
            {sourceOptions.map(s => (
              <option key={s} value={s}>
                {s}{optionCounts.source.get(s) ? ` (${optionCounts.source.get(s)})` : ''}
              </option>
            ))}
          </select>

          <select
            value={filterMissing}
            onChange={e => setFilterMissing(e.target.value as MissingFieldFilter)}
            className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
          >
            <option value="">حالة البيانات</option>
            <option value="noLesson">بدون درس</option>
            <option value="noUnit">بدون وحدة</option>
            <option value="noMonth">بدون شهر</option>
            <option value="noSource">بدون مصدر</option>
            <option value="noPage">بدون رقم صفحة</option>
          </select>
        </div>

        {/* Pull / Extract Actions & Optional Bulk Metadata Edit */}
        <div className="space-y-2.5 pt-2.5 border-t border-[rgb(var(--c-border))]/50">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {/* Custom Exact Count Input */}
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl surface2 border border-[rgb(var(--c-border))] text-xs font-display font-bold text-[rgb(var(--c-text))]">
                <span className="text-[rgb(var(--c-muted))]">العدد:</span>
                <input
                  type="number"
                  min={0}
                  max={Math.max(filtered.length, 50000)}
                  value={drawCount > 0 ? drawCount : ''}
                  onChange={e => {
                    const raw = e.target.value.trim();
                    if (!raw) {
                      setDrawCount(0);
                      return;
                    }
                    const n = Math.floor(Number(raw));
                    setDrawCount(Number.isFinite(n) && n > 0 ? n : 0);
                  }}
                  placeholder="الكل"
                  aria-label="العدد المطلوب استخراجه"
                  data-testid="bank-draw-count-input"
                  className="w-16 bg-transparent text-center font-black tabular-nums outline-none text-[rgb(var(--color-primary))]"
                />
              </label>

              {/* Quick Count Presets */}
              <div className="flex items-center gap-1 flex-wrap">
                {QUICK_DRAW_COUNTS.map(val => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDrawCount(val)}
                    data-testid={`bank-draw-preset-${val}`}
                    className={`px-2.5 py-1 rounded-lg text-xs font-display font-black border cursor-pointer tabular-nums transition-colors ${
                      drawCount === val
                        ? 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))]'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                    }`}
                  >
                    {val === 0 ? 'الكل' : val}
                  </button>
                ))}
              </div>

              {/* Order / Random Seeded Toggle */}
              <div className="flex items-center rounded-xl surface2 border border-[rgb(var(--c-border))] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setDrawOrder('ordered')}
                  data-testid="bank-draw-ordered"
                  className={`px-2.5 py-1 text-xs font-display font-bold cursor-pointer transition-colors ${
                    drawOrder === 'ordered'
                      ? 'bg-[rgb(var(--color-primary))] text-white'
                      : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                  }`}
                >
                  بالترتيب
                </button>
                <button
                  type="button"
                  onClick={() => setDrawOrder('random')}
                  data-testid="bank-draw-random"
                  className={`px-2.5 py-1 text-xs font-display font-bold cursor-pointer transition-colors ${
                    drawOrder === 'random'
                      ? 'bg-[rgb(var(--color-primary))] text-white'
                      : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                  }`}
                >
                  عشوائي
                </button>
              </div>

              {drawOrder === 'random' && filtered.length > 1 && (
                <button
                  type="button"
                  onClick={() => setDrawSeed(s => s + 1)}
                  data-testid="bank-draw-reshuffle"
                  className="px-2.5 py-1 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-sky-400 text-xs font-display font-bold text-[rgb(var(--c-text))] inline-flex items-center gap-1 cursor-pointer"
                  title="سحب عينة عشوائية جديدة بنفس العدد"
                >
                  <Icon name="Shuffle" size={13} className="text-sky-400" />
                  <span>تبديل العينة</span>
                </button>
              )}

              {(hasCustomDraw || drawOrder === 'random') && filtered.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPreviewDrawnOnly(v => !v)}
                  data-testid="bank-preview-drawn-toggle"
                  className={`px-2.5 py-1 rounded-xl border text-xs font-display font-bold cursor-pointer inline-flex items-center gap-1 ${
                    previewDrawnOnly
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                  }`}
                >
                  <Icon name="Eye" size={13} />
                  <span>{previewDrawnOnly ? 'عرض كل المفلتر' : `معاينة المسحوب (${drawnItems.length})`}</span>
                </button>
              )}
            </div>

            <span
              className={`font-display text-xs font-black tabular-nums ${
                drawCount > filtered.length && filtered.length > 0
                  ? 'text-amber-500'
                  : 'text-[rgb(var(--c-muted))]'
              }`}
              data-testid="bank-draw-summary"
            >
              {drawCount > filtered.length && filtered.length > 0
                ? `المتاح ${filtered.length} فقط من أصل ${drawCount}`
                : `المسحوب: ${drawnPreviewCount} من ${filtered.length}`}
            </span>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              {hasFilters && (
                <>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-xs font-display font-bold text-rose-400 hover:underline cursor-pointer"
                  >
                    إعادة ضبط الفلاتر
                  </button>
                  <span aria-hidden="true" className="text-[rgb(var(--c-border))]">|</span>
                  <button
                    type="button"
                    onClick={() => setBulkEditOpen(v => !v)}
                    className="text-xs font-display font-bold text-[rgb(var(--color-primary))] hover:underline cursor-pointer"
                  >
                    {bulkEditOpen ? 'إغلاق التعديل الجماعي' : `تعديل جماعي للنتائج (${filtered.length})`}
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Btn
                variant="outline"
                size="sm"
                disabled={drawnItems.length === 0}
                onClick={() => handleExport(hasCustomDraw ? 'drawn' : hasFilters ? 'filtered' : 'all')}
              >
                <Icon name="Download" size={15} />
                <span>تصدير ({drawnPreviewCount})</span>
              </Btn>
              <Btn
                variant="outline"
                size="sm"
                disabled={drawnItems.length === 0}
                onClick={openSaveModal}
              >
                <Icon name="Save" size={15} />
                <span>حفظ كاختبار ({drawnPreviewCount})</span>
              </Btn>
              <Btn
                size="sm"
                disabled={drawnItems.length === 0}
                onClick={handlePlayNow}
              >
                <Icon name="Play" size={15} />
                <span>لعب / مسابقة</span>
              </Btn>
              <Btn
                variant="accent"
                size="sm"
                disabled={drawnItems.length === 0}
                onClick={handleMonthlyNow}
              >
                <Icon name="FileCheck2" size={15} />
                <span>اختبار شهري</span>
              </Btn>
            </div>
          </div>
        </div>

        {/* Collapsible Bulk Metadata Update for Filtered Results */}
        {bulkEditOpen && hasFilters && filtered.length > 0 && (
          <div className="pt-3 border-t border-[rgb(var(--c-border))]/60 space-y-2 animate-rise">
            <div className="text-xs font-display font-bold text-[rgb(var(--c-muted))]">
              تكميل أو تعديل التصنيف دفعة واحدة لـ {filtered.length} سؤال ظاهر (الحقول الفارغة تبقى كما هي):
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              <select
                value={bulkPatch.grade}
                onChange={e => setBulkPatch(p => ({ ...p, grade: e.target.value }))}
                className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
              >
                <option value="">تعيين الصف...</option>
                {GRADES_LIST.map(g => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              <select
                value={bulkPatch.term}
                onChange={e => setBulkPatch(p => ({ ...p, term: e.target.value }))}
                className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
              >
                <option value="">تعيين الترم...</option>
                {TERMS_LIST.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <select
                value={bulkPatch.month}
                onChange={e => setBulkPatch(p => ({ ...p, month: e.target.value }))}
                className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
              >
                <option value="">تعيين الشهر...</option>
                {MONTHS_LIST.map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <input
                type="text"
                value={bulkPatch.unit}
                onChange={e => setBulkPatch(p => ({ ...p, unit: e.target.value }))}
                placeholder="تعيين الوحدة..."
                className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
              />
              <input
                type="text"
                value={bulkPatch.lesson}
                onChange={e => setBulkPatch(p => ({ ...p, lesson: e.target.value }))}
                placeholder="تعيين الدرس..."
                className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
              />
              <select
                value={bulkPatch.source}
                onChange={e => setBulkPatch(p => ({ ...p, source: e.target.value }))}
                className="px-2.5 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
              >
                <option value="">تعيين المصدر...</option>
                {BANK_SOURCES.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end">
              <Btn size="sm" disabled={bulkBusy} onClick={applyBulkMetadataPatch}>
                <Icon name={bulkBusy ? 'Loader' : 'Check'} size={14} className={bulkBusy ? 'animate-spin' : ''} />
                <span>تطبيق على {filtered.length} سؤال</span>
              </Btn>
            </div>
          </div>
        )}
      </div>

      {/* Bank Question List (Clean & Uncluttered; Full Source Fields in Expandable Details) */}
      {loading ? (
        <Spinner label="جارٍ التحميل..." />
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[rgb(var(--c-muted))]">
          <Icon name="Database" size={54} className="mx-auto mb-3 opacity-45" />
          <p className="font-display text-lg font-black">
            {items.length === 0 ? 'البنك فارغ حالياً' : 'لا توجد أسئلة مطابقة للفلتر'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleItems.map(item => {
            const isExpanded = expandedId === item.id;
            const isEditing = editingId === item.id && editDraft !== null;
            const parsedTable =
              isExpanded && (item.type === 'compare' || item.type === 'table')
                ? parseComparisonTable(item.answer)
                : null;

            return (
              <div
                key={item.id}
                className="surface rounded-2xl border border-[rgb(var(--c-border))] p-4 space-y-2.5"
              >
                {/* Compact Row Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap text-[11px] font-display font-bold text-[rgb(var(--c-muted))]">
                      <span className="text-[rgb(var(--color-primary))] font-black">
                        {TYPE_LABEL_MAP[item.type] || item.type}
                      </span>
                      {item.grade && <span>· {item.grade}</span>}
                      {(item.lesson || item.unit) && <span>· {item.lesson || item.unit}</span>}
                    </div>
                    <p className="font-display font-bold text-sm sm:text-base text-[rgb(var(--c-text))] leading-relaxed">
                      {item.question}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (isExpanded) {
                          setExpandedId(null);
                          setEditingId(null);
                          setEditDraft(null);
                        } else {
                          setExpandedId(item.id);
                        }
                      }}
                      title="عرض تفاصيل المصدر والإجابة"
                      className={`px-2.5 h-8 rounded-xl border text-xs font-display font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                        isExpanded
                          ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/10 text-[rgb(var(--color-primary))]'
                          : 'surface2 border-[rgb(var(--c-border))]/70 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                      }`}
                    >
                      <span>التفاصيل</span>
                      <Icon name={isExpanded ? 'ChevronUp' : 'ChevronDown'} size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      title="حذف من البنك"
                      className="w-8 h-8 rounded-xl surface2 border border-[rgb(var(--c-border))]/70 flex items-center justify-center text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                    >
                      <Icon name="Trash2" size={14} />
                    </button>
                  </div>
                </div>

                {/* Expandable Details Drawer (Full Source Metadata + Answer + Inline Edit) */}
                {isExpanded && (
                  <div className="pt-3 border-t border-[rgb(var(--c-border))]/50 space-y-3 animate-rise">
                    {/* Complete Source & Curriculum Metadata Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-display">
                      <MetaCell label="المصدر" value={item.source || 'غير محدد'} highlight />
                      <MetaCell label="رقم الصفحة" value={item.page ? `ص ${item.page}` : '—'} />
                      <MetaCell label="الصف" value={item.grade || '—'} />
                      <MetaCell label="الترم" value={item.term || '—'} />
                      <MetaCell label="الشهر" value={item.month || '—'} />
                      <MetaCell label="الوحدة" value={item.unit || '—'} />
                      <MetaCell label="الدرس" value={item.lesson || '—'} />
                      <MetaCell label="النمط" value={TYPE_LABEL_MAP[item.type] || item.type} />
                    </div>

                    {item.imageUrl && (
                      <img
                        src={item.imageUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="max-h-40 rounded-xl border border-[rgb(var(--c-border))] bg-white object-contain"
                      />
                    )}

                    {Array.isArray(item.choices) && item.choices.length > 0 && (
                      <div className="flex items-center gap-2 flex-wrap text-xs font-display font-bold">
                        {item.choices.map((c, idx) => (
                          <span
                            key={idx}
                            className={`px-2.5 py-1 rounded-lg border ${
                              c === item.answer || (Array.isArray(item.answers) && item.answers.includes(c))
                                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400'
                                : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                            }`}
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    )}

                    {Array.isArray(item.pairs) && item.pairs.length > 0 && (
                      <div className="grid sm:grid-cols-2 gap-1.5 text-xs font-display font-bold text-[rgb(var(--c-muted))]">
                        {item.pairs.map((p, idx) => (
                          <div key={idx} className="surface2 px-2.5 py-1.5 rounded-lg border border-[rgb(var(--c-border))]/60">
                            {p.left} ← {p.right}
                          </div>
                        ))}
                      </div>
                    )}

                    {Array.isArray(item.ordered) && item.ordered.length > 0 && (
                      <div className="text-xs font-display font-bold text-[rgb(var(--c-muted))]">
                        {item.ordered.join(' ← ')}
                      </div>
                    )}

                    {parsedTable ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs font-display border-collapse">
                          <thead>
                            <tr>
                              {parsedTable.header.map((h, i) => (
                                <th key={i} className="border border-[rgb(var(--c-border))] px-2.5 py-1.5 surface2 text-right font-black">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {parsedTable.rows.map((r, ri) => (
                              <tr key={ri}>
                                {r.map((cell, ci) => (
                                  <td key={ci} className="border border-[rgb(var(--c-border))] px-2.5 py-1.5 font-bold text-[rgb(var(--c-muted))]">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      item.answer &&
                      (!Array.isArray(item.choices) || item.choices.length === 0) &&
                      (!Array.isArray(item.ordered) || item.ordered.length === 0) && (
                        <div className="text-xs font-display font-bold text-emerald-400">
                          الإجابة: {item.answer}
                        </div>
                      )
                    )}

                    {item.explanation && (
                      <div className="text-xs font-display text-[rgb(var(--c-muted))] surface2 px-3 py-2 rounded-xl border border-[rgb(var(--c-border))]/60">
                        <strong className="text-[rgb(var(--c-text))]">التوضيح: </strong>
                        {item.explanation}
                      </div>
                    )}

                    {/* Inline Edit Form */}
                    {!isEditing ? (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => startEditItem(item)}
                          className="px-3 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] text-xs font-display font-bold text-[rgb(var(--color-primary))] hover:border-[rgb(var(--color-primary))] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Icon name="Edit2" size={13} />
                          <span>تعديل السؤال أو بيانات المصدر</span>
                        </button>
                      </div>
                    ) : (
                      <div className="surface2 rounded-2xl border border-[rgb(var(--color-primary))]/35 p-3 space-y-2.5">
                        <div className="text-xs font-display font-black text-[rgb(var(--c-text))]">
                          تعديل بيانات السؤال والمصدر
                        </div>
                        <textarea
                          rows={2}
                          value={editDraft.question}
                          onChange={e => setEditDraft(d => (d ? { ...d, question: e.target.value } : d))}
                          className="w-full px-3 py-2 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          placeholder="نص السؤال"
                        />
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <select
                            value={editDraft.source}
                            onChange={e => setEditDraft(d => (d ? { ...d, source: e.target.value } : d))}
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          >
                            {BANK_SOURCES.map(s => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            value={editDraft.page}
                            onChange={e => setEditDraft(d => (d ? { ...d, page: e.target.value } : d))}
                            placeholder="رقم الصفحة"
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          />
                          <select
                            value={editDraft.grade}
                            onChange={e => setEditDraft(d => (d ? { ...d, grade: e.target.value } : d))}
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          >
                            <option value="">الصف...</option>
                            {gradeOptions.map(g => (
                              <option key={g} value={g}>{g}</option>
                            ))}
                          </select>
                          <select
                            value={editDraft.term}
                            onChange={e => setEditDraft(d => (d ? { ...d, term: e.target.value } : d))}
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          >
                            <option value="">الترم...</option>
                            {TERMS_LIST.map(t => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                          <select
                            value={editDraft.month}
                            onChange={e => setEditDraft(d => (d ? { ...d, month: e.target.value } : d))}
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          >
                            <option value="">الشهر...</option>
                            {MONTHS_LIST.map(m => (
                              <option key={m} value={m}>{m}</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={editDraft.unit}
                            onChange={e => setEditDraft(d => (d ? { ...d, unit: e.target.value } : d))}
                            placeholder="الوحدة"
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          />
                          <input
                            type="text"
                            value={editDraft.lesson}
                            onChange={e => setEditDraft(d => (d ? { ...d, lesson: e.target.value } : d))}
                            placeholder="الدرس"
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          />
                          <select
                            value={editDraft.type}
                            onChange={e => setEditDraft(d => (d ? { ...d, type: e.target.value } : d))}
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          >
                            {QUESTION_TYPES.map(t => (
                              <option key={t.id} value={t.id}>{t.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editDraft.answer}
                            onChange={e => setEditDraft(d => (d ? { ...d, answer: e.target.value } : d))}
                            placeholder="الإجابة"
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          />
                          <input
                            type="text"
                            value={editDraft.explanation}
                            onChange={e => setEditDraft(d => (d ? { ...d, explanation: e.target.value } : d))}
                            placeholder="توضيح اختياري"
                            className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-display text-xs font-bold outline-none"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Btn
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingId(null);
                              setEditDraft(null);
                            }}
                          >
                            إلغاء
                          </Btn>
                          <Btn size="sm" onClick={() => saveEditItem(item.id)}>
                            <Icon name="Save" size={14} />
                            <span>حفظ التعديل</span>
                          </Btn>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {visibleCount < listSourceItems.length && (
            <div className="flex justify-center pt-2">
              <Btn
                variant="outline"
                size="sm"
                onClick={() => setVisibleCount(v => Math.min(v + 30, listSourceItems.length))}
              >
                عرض المزيد ({listSourceItems.length - visibleCount})
              </Btn>
            </div>
          )}
        </div>
      )}

      {/* Save Draw as Library Quiz Modal */}
      {drawTitleModal && (
        <div
          className="fixed inset-0 bg-black/82 z-50 flex items-center justify-center p-4"
          onClick={() => setDrawTitleModal(false)}
        >
          <div
            className="w-full max-w-md surface rounded-3xl p-6 border-2 border-[rgb(var(--c-border))] shadow-2xl space-y-4 animate-rise"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="font-display text-xl font-black text-[rgb(var(--c-text))]">
              حفظ كاختبار في المكتبة
            </h3>
            <input
              type="text"
              value={drawTitle}
              onChange={e => setDrawTitle(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') executeSaveAsQuiz();
              }}
              autoFocus
              className="w-full px-4 py-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] focus:border-[rgb(var(--color-primary))] outline-none font-display font-bold text-sm text-[rgb(var(--c-text))]"
            />
            <div className="flex gap-3">
              <Btn variant="outline" className="flex-1" onClick={() => setDrawTitleModal(false)}>
                إلغاء
              </Btn>
              <Btn className="flex-1" onClick={executeSaveAsQuiz}>
                <Icon name="Save" size={16} /> حفظ ({drawnPreviewCount})
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Delete Single Bank Question Confirmation */}
      {deleteTarget && (
        <div
          className="fixed inset-0 bg-black/82 z-50 flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm surface rounded-3xl p-6 border border-red-500/30 shadow-2xl space-y-4 text-center animate-rise"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-black text-[rgb(var(--c-text))]">
              حذف هذا السؤال من البنك؟
            </h3>
            <div className="flex gap-3">
              <Btn variant="outline" className="flex-1" onClick={() => setDeleteTarget(null)}>
                إلغاء
              </Btn>
              <Btn
                className="flex-1 bg-red-600 hover:bg-red-500 border-red-800/60"
                onClick={executeDelete}
              >
                <Icon name="Trash2" size={16} /> حذف
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MetaCell({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div className="surface2 rounded-xl border border-[rgb(var(--c-border))]/60 px-2.5 py-1.5">
      <div className="text-[10px] font-bold text-[rgb(var(--c-muted))]">{label}</div>
      <div
        className={`font-black truncate ${
          highlight ? 'text-[rgb(var(--color-primary))]' : 'text-[rgb(var(--c-text))]'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
