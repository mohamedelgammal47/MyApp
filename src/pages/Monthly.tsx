import { useState, useMemo, useEffect, useRef, useDeferredValue } from 'react';
import type React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuizSession } from '../store';
import { useLive } from '../lib/useLive';
import { storage } from '../lib/storage';
import {
  saveQuiz,
  deleteQuiz,
  updateQuiz,
  normalize,
  generateMonthlyExam,
  extractFaithfulQuestions,
} from '../quizApi';
import { GRADES_LIST } from '../appData';
import { Btn, Icon, Spinner } from '../components/ui';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';
import { prefetchRoute } from '../lib/prefetch';
import { formatQuizDate } from '../lib/dateHelper';

export default function Monthly() {
  const nav = useNavigate();
  const { setActiveQuiz } = useQuizSession();

  const [activeTab, setActiveTab] = useState<'saved' | 'create'>('saved');
  const { data: allQuizzes, loading: loadingSaved } = useLive('quizzes', { order: '-createdAt', limit: 200 });

  const [savedSearch, setSavedSearch] = useState('');
  const [showAllSavedQuizzes, setShowAllSavedQuizzes] = useState(true);

  const deferredSearch = useDeferredValue(savedSearch);

  const displayedQuizzes = useMemo(() => {
    const base = showAllSavedQuizzes
      ? allQuizzes || []
      : (allQuizzes || []).filter((q: any) => q.category === 'monthly');
    if (!deferredSearch.trim()) return base;
    const s = deferredSearch.trim().toLowerCase();
    return base.filter((q: any) => (q.name || '').toLowerCase().includes(s));
  }, [allQuizzes, deferredSearch, showAllSavedQuizzes]);

  const [visibleCount, setVisibleCount] = useState(24);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(24);
  }, [deferredSearch, showAllSavedQuizzes]);

  const visibleQuizzes = useMemo(() => displayedQuizzes.slice(0, visibleCount), [displayedQuizzes, visibleCount]);
  const hasMoreQuizzes = visibleCount < displayedQuizzes.length;

  useEffect(() => {
    if (!hasMoreQuizzes) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      entries => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount(prev => Math.min(prev + 24, displayedQuizzes.length));
        }
      },
      { rootMargin: '400px' }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [hasMoreQuizzes, displayedQuizzes.length]);

  // Rename & Delete Modals
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);

  // Unified Creation Box State
  const [examTitle, setExamTitle] = useState('');
  const [examGrade, setExamGrade] = useState('');
  const [text, setText] = useState('');
  const [images, setImages] = useState<{ url: string; name: string }[]>([]);
  const [files, setFiles] = useState<{ url: string; name: string; textContent?: string; isPdf: boolean }[]>([]);
  const [mode, setMode] = useState<'similar' | 'literal'>('similar');
  const [busy, setBusy] = useState('');
  const [extractProgress, setExtractProgress] = useState<{ done: number; total: number; extractedCount: number } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (renameTarget) {
        e.preventDefault();
        setRenameTarget(null);
      } else if (deleteTarget) {
        e.preventDefault();
        setDeleteTarget(null);
      } else if (activeTab === 'create') {
        e.preventDefault();
        setActiveTab('saved');
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [renameTarget, deleteTarget, activeTab]);

  const launchQuiz = (q: any) => {
    if (!q || !Array.isArray(q.questions) || !q.questions.length) {
      setError('هذا الاختبار لا يحتوي على أسئلة صالحة.');
      return;
    }
    const cleanQs = normalize(q.questions);
    setActiveQuiz({
      id: q.id,
      name: q.name || 'اختبار شهري',
      questions: cleanQs,
      category: 'monthly',
      meta: q.meta || {},
    });
    nav('/monthly-view');
  };

  const editMonthlyQuiz = (q: any) => {
    if (!q || !Array.isArray(q.questions) || !q.questions.length) return;
    const cleanQs = normalize(q.questions);
    setActiveQuiz({
      id: q.id,
      name: q.name || 'اختبار شهري',
      questions: cleanQs,
      category: q.category || 'monthly',
      meta: q.meta || {},
    });
    nav('/review', { state: { from: '/monthly' } });
  };

  const handleAttachments = async (incomingFiles: File[]) => {
    if (!incomingFiles.length) return;
    setBusy('upload');
    setError('');
    try {
      for (const f of incomingFiles) {
        if (/\.(docx?|pptx?|xlsx?)$/i.test(f.name)) {
          setError('ملفات Word/Office الثنائية غير مدعومة مباشرة؛ يرجى حفظ الملف كـ PDF أو لصق النص هنا.');
          continue;
        }
        if (f.type.startsWith('image/')) {
          const { url } = await storage.upload(f, f.name);
          setImages(prev => [...prev, { url, name: f.name }]);
        } else if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
          const { url } = await storage.upload(f, f.name);
          setFiles(prev => [...prev, { url, name: f.name, isPdf: true }]);
        } else {
          const content = await f.text();
          setFiles(prev => [...prev, { url: '', name: f.name, textContent: content, isPdf: false }]);
        }
      }
    } catch {
      setError('تعذّر قراءة أو رفع المرفق.');
    } finally {
      setBusy('');
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []) as File[];
    await handleAttachments(list);
    e.target.value = '';
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items || []);
    const attached: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) attached.push(f);
      }
    }
    if (attached.length > 0) {
      e.preventDefault();
      await handleAttachments(attached);
    }
  };

  const combinedText = [
    text.trim(),
    ...files.filter(f => !f.isPdf && f.textContent).map(f => f.textContent!.trim()),
  ]
    .filter(Boolean)
    .join('\n\n');

  const pdfUrls = files.filter(f => f.isPdf && f.url).map(f => f.url);
  const imageUrls = images.map(img => img.url);
  const hasContent = combinedText.length > 2 || imageUrls.length > 0 || pdfUrls.length > 0;

  const handleCreateMonthlyExam = async () => {
    if (!hasContent) {
      setError('يرجى لصق النص أو الكود أو إرفاق الصور أو الملفات أولاً.');
      return;
    }
    setBusy('gen');
    setExtractProgress(null);
    setError('');
    try {
      const questions =
        mode === 'literal'
          ? await extractFaithfulQuestions({
              contentText: combinedText,
              pdfUrls,
              imageUrls,
              extractAll: true,
              onProgress: info => setExtractProgress(info),
            })
          : await generateMonthlyExam({
              name: examTitle.trim() || 'اختبار شهري',
              contentText: combinedText,
              pdfUrls,
              imageUrls,
            });

      if (!questions || !questions.length) {
        setError('تعذّر توليد أو استخراج أسئلة من المحتوى المرفق.');
        setBusy('');
        setExtractProgress(null);
        return;
      }

      const title = examTitle.trim() || `اختبار شهري (${questions.length} سؤالاً)`;
      const saved = await saveQuiz({
        name: title,
        questions,
        category: 'monthly',
        meta: { isMonthlyExam: true, grade: examGrade, count: questions.length, processMode: mode },
      });

      setActiveQuiz({
        id: saved?.id || `m_${Date.now()}`,
        name: title,
        questions,
        category: 'monthly',
        meta: { isMonthlyExam: true, grade: examGrade, processMode: mode },
      });
      nav('/monthly-view');
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء إعداد الاختبار الشهري.');
    } finally {
      setBusy('');
      setExtractProgress(null);
    }
  };

  const handleConfirmRename = async () => {
    if (!renameTarget || !renameValue.trim()) return;
    const id = renameTarget.id;
    const nextName = renameValue.trim();
    setRenameTarget(null);
    try {
      await updateQuiz(id, { name: nextName });
    } catch {}
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleteTarget(null);
    try {
      await deleteQuiz(id);
    } catch {}
  };

  return (
    <div className="max-w-6xl mx-auto w-full p-4 md:p-8 pb-20 space-y-6">
      {/* Top Header & Mode Switcher */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3.5">
          <div
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center text-white shadow-xl shrink-0"
            style={{ background: 'radial-gradient(circle at 30% 25%, #fb7185 0%, #e11d48 55%, #4c0519 100%)' }}
          >
            <Icon name="FileCheck2" size={30} />
          </div>
          <h1 className="font-display text-2xl sm:text-4xl font-black text-[rgb(var(--c-text))]">
            الاختبارات الشهرية
          </h1>
        </div>

        <div className="flex items-center gap-2 p-1.5 surface rounded-full border border-[rgb(var(--c-border))]">
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`px-5 py-2.5 rounded-full font-display text-sm sm:text-base font-black flex items-center gap-2 cursor-pointer transition-all ${
              activeTab === 'saved'
                ? 'bg-rose-600 text-white shadow-md'
                : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
            }`}
          >
            <Icon name="FolderOpen" size={18} />
            <span>الاختبارات الجاهزة</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('create')}
            className={`px-5 py-2.5 rounded-full font-display text-sm sm:text-base font-black flex items-center gap-2 cursor-pointer transition-colors active:scale-95 ${
              activeTab === 'create'
                ? 'bg-rose-600 text-white shadow-md'
                : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
            }`}
          >
            <Icon name="WandSparkles" size={18} />
            <span>+ إنشاء اختبار شهري</span>
          </button>
        </div>
      </div>

      {activeTab === 'saved' ? (
        <div className="space-y-5">
          {/* Search & Toggle All Quizzes */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex-1 min-w-[240px] flex items-center gap-2 surface2 px-4 py-2.5 rounded-full border border-[rgb(var(--c-border))]">
              <Icon name="Search" size={18} className="text-[rgb(var(--c-muted))]" />
              <input
                type="text"
                value={savedSearch}
                onChange={e => setSavedSearch(e.target.value)}
                placeholder="ابحث في الاختبارات الشهرية..."
                className="w-full bg-transparent outline-none font-display text-sm sm:text-base font-bold text-[rgb(var(--c-text))]"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAllSavedQuizzes(v => !v)}
              className={`px-5 py-2.5 rounded-full font-display text-sm sm:text-base font-black border cursor-pointer transition-colors active:scale-95 ${
                showAllSavedQuizzes
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                  : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
              }`}
            >
              {showAllSavedQuizzes ? 'عرض الاختبارات الشهرية فقط' : 'عرض كل اختبارات المكتبة كورقة شهرية'}
            </button>
          </div>

          {loadingSaved ? (
            <Spinner label="جارٍ التحميل..." />
          ) : displayedQuizzes.length === 0 ? (
            <div className="surface rounded-3xl border border-[rgb(var(--c-border))] p-12 text-center space-y-4">
              <Icon name="FileCheck2" size={56} className="mx-auto text-rose-400/60" />
              <p className="font-display text-xl font-black text-[rgb(var(--c-text))]">
                لا توجد اختبارات شهرية محفوظة حالياً
              </p>
              <Btn className="rounded-full font-black" onClick={() => setActiveTab('create')}>
                <Icon name="WandSparkles" size={18} /> إنشاء اختبار شهري الآن
              </Btn>
            </div>
          ) : (
            <>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {visibleQuizzes.map((q: any) => (
                <div
                  key={q.id}
                  className="cv-auto w-full surface rounded-3xl border border-[rgb(var(--c-border))] p-5 flex flex-col justify-between hover:border-rose-400/50 transition-colors shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <span
                        className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0 shadow-md"
                        style={{ background: 'linear-gradient(135deg, #e11d48, #ea580c)' }}
                      >
                        <Icon name="FileCheck2" size={22} />
                      </span>

                      <div className="flex items-center gap-1.5">
                        <WhatsAppShareButton
                          quizTitle={q.name || 'اختبار شهري'}
                          questions={q.questions || []}
                          label="واتساب"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setRenameTarget({ id: q.id, name: q.name || '' });
                            setRenameValue(q.name || '');
                          }}
                          className="w-9 h-9 rounded-full surface2 flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer shrink-0"
                          title="إعادة تسمية"
                        >
                          <Icon name="Edit2" size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ id: q.id, name: q.name || 'الاختبار' })}
                          className="w-9 h-9 rounded-full surface2 flex items-center justify-center text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                          title="حذف"
                        >
                          <Icon name="Trash2" size={15} />
                        </button>
                      </div>
                    </div>

                    <h3 className="font-display text-xl sm:text-2xl font-black text-[rgb(var(--c-text))] mb-1.5 leading-snug">
                      {q.name}
                    </h3>
                    <div className="text-sm font-display font-black text-rose-400 mb-4 flex items-center gap-2 flex-wrap tabular-nums">
                      <span>{(q.questions || []).length} سؤالاً</span>
                      {q.meta?.grade && <span>· {q.meta.grade}</span>}
                      {formatQuizDate(q.createdAt) && (
                        <span className="text-xs font-normal text-[rgb(var(--c-muted))]">
                          · {formatQuizDate(q.createdAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onPointerDown={() => prefetchRoute('/monthly-view')}
                      onClick={() => launchQuiz(q)}
                      className="flex-1 py-3 rounded-full text-white font-display text-base font-black flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-transform duration-150 active:scale-95"
                      style={{ background: 'linear-gradient(135deg, #e11d48, #ea580c)' }}
                    >
                      <Icon name="Play" size={18} />
                      <span>فتح الورقة الامتحانية</span>
                    </button>
                    <button
                      type="button"
                      onPointerDown={() => prefetchRoute('/review')}
                      onClick={() => editMonthlyQuiz(q)}
                      className="px-3.5 py-3 rounded-full surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-text))] font-display text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-transform duration-100 shrink-0"
                      title="تعديل أسئلة هذا الاختبار"
                    >
                      <Icon name="Edit3" size={16} />
                      <span>تعديل</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {hasMoreQuizzes && (
              <div ref={loadMoreRef} className="mt-6 flex justify-center">
                <Btn
                  variant="outline"
                  size="sm"
                  onClick={() => setVisibleCount(prev => Math.min(prev + 24, displayedQuizzes.length))}
                >
                  <span>عرض المزيد ({displayedQuizzes.length - visibleCount} اختبار متبقٍ)</span>
                </Btn>
              </div>
            )}
            </>
          )}
        </div>
      ) : (
        /* Unified Monthly Exam Creation Box */
        <div className="space-y-5">
          <div className="surface rounded-3xl border border-[rgb(var(--c-border))] p-5 space-y-4 shadow-xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-display text-sm sm:text-base font-black text-amber-300 mb-1.5">
                  اسم الاختبار الشهري
                </label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={e => setExamTitle(e.target.value)}
                  placeholder="مثال: اختبار شهر أكتوبر - العلوم..."
                  className="w-full px-4 py-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] focus:border-rose-400 outline-none font-display text-base font-bold text-[rgb(var(--c-text))]"
                />
              </div>

              <div>
                <label className="block font-display text-sm sm:text-base font-black text-sky-300 mb-1.5">
                  الصف الدراسي
                </label>
                <select
                  value={examGrade}
                  onChange={e => setExamGrade(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] focus:border-sky-400 outline-none font-display text-base font-bold text-[rgb(var(--c-text))] cursor-pointer"
                >
                  <option value="">-- اختر الصف الدراسي --</option>
                  {GRADES_LIST.map(g => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap pt-2">
              <span className="font-display font-black text-lg sm:text-xl text-[rgb(var(--c-text))]">
                النص أو الصور أو الملفات
              </span>

              <div className="flex items-center gap-2 flex-wrap">
                <label className="px-5 py-2.5 rounded-full bg-sky-500/15 border border-sky-400/40 text-sky-300 font-display text-sm sm:text-base font-black flex items-center gap-2 cursor-pointer">
                  <Icon name="Images" size={18} />
                  <span>إرفاق صور</span>
                  <input type="file" accept="image/*" multiple onChange={handleFileInput} className="hidden" />
                </label>

                <label className="px-5 py-2.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-display text-sm sm:text-base font-black flex items-center gap-2 cursor-pointer">
                  <Icon name="FileUp" size={18} />
                  <span>إرفاق ملفات</span>
                  <input
                    type="file"
                    accept=".pdf,.txt,.md,.json,image/*"
                    multiple
                    onChange={handleFileInput}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <textarea
              value={text}
              onChange={e => setText(e.target.value)}
              onPaste={handlePaste}
              rows={5}
              placeholder="الصق النص أو الأسئلة أو الكود أو اضغط Ctrl+V للصق الصور مباشرة..."
              className="w-full p-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] focus:border-rose-400 outline-none font-display text-base sm:text-lg font-bold text-[rgb(var(--c-text))]"
            />

            {(images.length > 0 || files.length > 0 || busy === 'upload') && (
              <div className="flex items-center gap-2.5 flex-wrap pt-2">
                {busy === 'upload' && <Spinner size="sm" label="جاري الرفع..." />}
                {images.map((img, i) => (
                  <div
                    key={i}
                    className="relative w-18 h-18 rounded-2xl overflow-hidden border-2 border-rose-400/50"
                  >
                    <img src={img.url} alt={img.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setImages(prev => prev.filter((_, idx) => idx !== i))}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/80 text-rose-400 flex items-center justify-center cursor-pointer"
                    >
                      <Icon name="X" size={13} />
                    </button>
                  </div>
                ))}
                {files.map((f, i) => (
                  <div
                    key={i}
                    className="px-4 py-2 rounded-full surface2 border border-emerald-400/40 text-emerald-300 font-display text-sm font-black flex items-center gap-2"
                  >
                    <Icon name="FileText" size={16} />
                    <span>{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles(prev => prev.filter((_, idx) => idx !== i))}
                      className="text-rose-400 cursor-pointer"
                    >
                      <Icon name="X" size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3.5 pt-2">
              <button
                type="button"
                onClick={() => setMode('similar')}
                className={`p-4 rounded-3xl border-2 text-center transition-all cursor-pointer flex items-center justify-center gap-2.5 font-display font-black text-base sm:text-xl ${
                  mode === 'similar'
                    ? 'bg-rose-500/20 border-rose-400 text-[rgb(var(--c-text))]'
                    : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                }`}
              >
                <Icon name="Sparkles" size={22} className="text-rose-400" />
                <span>توليد مشابه</span>
              </button>

              <button
                type="button"
                onClick={() => setMode('literal')}
                className={`p-4 rounded-3xl border-2 text-center transition-all cursor-pointer flex items-center justify-center gap-2.5 font-display font-black text-base sm:text-xl ${
                  mode === 'literal'
                    ? 'bg-emerald-500/20 border-emerald-400 text-[rgb(var(--c-text))]'
                    : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                }`}
              >
                <Icon name="ScanText" size={22} className="text-emerald-400" />
                <span>مطابق حرفياً للمرفق</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="px-4 py-3 rounded-2xl bg-rose-500/20 border border-rose-400/50 text-rose-200 font-display text-base font-bold">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleCreateMonthlyExam}
            disabled={busy !== '' || !hasContent}
            className="w-full py-5 rounded-full text-white font-display text-xl sm:text-2xl font-black shadow-2xl flex items-center justify-center gap-3 cursor-pointer transition-transform duration-150 active:scale-98 disabled:opacity-40"
            style={{ background: 'linear-gradient(135deg, #e11d48 0%, #ea580c 100%)' }}
          >
            {busy === 'gen' ? (
              <span>
                {mode === 'literal' && extractProgress && extractProgress.total > 0
                  ? `جاري استخراج الأسئلة حرفياً (${extractProgress.done}/${extractProgress.total} · ${extractProgress.extractedCount} سؤال)...`
                  : 'جاري إعداد الورقة الامتحانية الشهرية...'}
              </span>
            ) : (
              <>
                <Icon name="FileCheck2" size={26} />
                <span>إنشاء وفتح الاختبار الشهري الآن</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="surface rounded-3xl p-6 max-w-md w-full border border-[rgb(var(--c-border))] space-y-4">
            <h3 className="font-display text-xl font-black">تعديل اسم الاختبار الشهري</h3>
            <input
              type="text"
              value={renameValue}
              onChange={e => setRenameValue(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] font-display text-base font-bold"
            />
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="flex-1 py-2.5 rounded-full surface2 font-display font-black cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmRename}
                className="flex-1 py-2.5 rounded-full bg-rose-600 text-white font-display font-black cursor-pointer"
              >
                حفظ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="surface rounded-3xl p-6 max-w-md w-full border border-rose-500/30 text-center space-y-4">
            <h3 className="font-display text-xl font-black">حذف &ldquo;{deleteTarget.name}&rdquo;؟</h3>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 rounded-full surface2 font-display font-black cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 py-2.5 rounded-full bg-rose-600 text-white font-display font-black cursor-pointer"
              >
                حذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
