import { useState, useEffect } from 'react';
import type React from 'react';
import { useNavigate } from 'react-router-dom';
import { storage } from '../lib/storage';
import { useQuizSession } from '../store';
import {
  QUESTION_TYPES,
  GRADES_LIST,
  TERMS_LIST,
  detectQuestionType,
  LEGACY_TYPE_MAP,
  resolveCorrectIndex,
  resolveCorrectSet,
} from '../appData';
import {
  generateQuestions,
  extractFaithfulQuestions,
  saveQuiz,
  normalize as normalizeQuestions,
  interleaveQuestionTypes,
  selectBalancedSubset,
  shuffleQuestionChoices,
  EGYPTIAN_CORE_7_TYPES,
} from '../quizApi';
import { Icon, Spinner } from '../components/ui';
import { PromptHubModal } from '../components/PromptHubModal';

const QUICK_COUNTS = [5, 10, 15, 20, 25, 30, 40, 50];

function getTypeMeta(typeId: string, q?: any) {
  let key = QUESTION_TYPES.some(t => t.id === typeId) ? typeId : (LEGACY_TYPE_MAP[typeId] || typeId);
  if ((!key || key === 'analysis' || key === 'open') && q) {
    key = detectQuestionType(q);
  }
  return (
    QUESTION_TYPES.find(t => t.id === key) || {
      id: key || 'mcq',
      name: 'سؤال منهجي',
      icon: 'HelpCircle',
    }
  );
}

export default function Generate() {
  const nav = useNavigate();
  const { setActiveQuiz } = useQuizSession();

  // Unified Input State (Text / Code / Images / Files)
  const [text, setText] = useState('');
  const [images, setImages] = useState<{ url: string; name: string }[]>([]);
  const [files, setFiles] = useState<{ url: string; name: string; textContent?: string; isPdf: boolean }[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Streamlined Generation Controls
  const [count, setCount] = useState<number>(15);
  const [mode, setMode] = useState<'similar' | 'literal'>('similar');
  const [extractAllLiteral, setExtractAllLiteral] = useState<boolean>(true);

  // Status
  const [busy, setBusy] = useState<'' | 'upload' | 'gen' | 'save'>('');
  const [extractProgress, setExtractProgress] = useState<{ done: number; total: number; extractedCount: number } | null>(null);
  const [error, setError] = useState('');

  // Post-Generation Preview & Mandatory Naming/Classification State
  const [generatedQuestions, setGeneratedQuestions] = useState<any[] | null>(null);
  const [quizName, setQuizName] = useState('');
  const [selectedGrade, setSelectedGrade] = useState('');
  const [selectedTerm, setSelectedTerm] = useState(TERMS_LIST[0]);
  const [classificationError, setClassificationError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [promptModalOpen, setPromptModalOpen] = useState(false);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (generatedQuestions) {
        e.preventDefault();
        setGeneratedQuestions(null);
        setClassificationError('');
        setEditingId(null);
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [generatedQuestions]);

  const handleAttachments = async (incomingFiles: File[]) => {
    if (!incomingFiles.length) return;
    setBusy('upload');
    setError('');
    try {
      for (const f of incomingFiles) {
        if (/\.(docx?|pptx?|xlsx?)$/i.test(f.name)) {
          setError('ملفات Word/Office الثنائية (.doc / .docx) غير مدعومة مباشرة؛ يرجى حفظ الملف بصيغة PDF أو نسخ النص ولصقه هنا.');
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
      setError('تعذّر قراءة أو رفع بعض المرفقات، يرجى المحاولة مرة أخرى.');
    } finally {
      setBusy('');
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []) as File[];
    await handleAttachments(list);
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const list = Array.from(e.dataTransfer.files || []) as File[];
    await handleAttachments(list);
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

  const tryParseDirectJson = (raw: string, literalMode = false): any[] | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (
      !trimmed.startsWith('[') &&
      !trimmed.startsWith('{') &&
      !trimmed.includes('```json') &&
      !trimmed.includes('"question"')
    ) {
      return null;
    }
    try {
      const normalized = normalizeQuestions(trimmed, { literalMode });
      return normalized.length > 0 ? normalized : null;
    } catch {
      return null;
    }
  };

  const handleGenerate = async () => {
    if (!hasContent) {
      setError('يرجى لصق نص أو كود أو إرفاق صورة أو ملف أولاً.');
      return;
    }

    setBusy('gen');
    setExtractProgress(null);
    setError('');
    setClassificationError('');

    try {
      let questions: any[] = [];
      const directJsonQuestions =
        imageUrls.length === 0 && pdfUrls.length === 0 ? tryParseDirectJson(combinedText, mode === 'literal') : null;

      if (directJsonQuestions && directJsonQuestions.length > 0 && mode === 'literal') {
        questions =
          !extractAllLiteral && count > 0
            ? selectBalancedSubset(directJsonQuestions, count, { literalMode: true })
            : interleaveQuestionTypes(directJsonQuestions, { literalMode: true });
      } else if (mode === 'literal') {
        questions = await extractFaithfulQuestions({
          contentText: combinedText,
          pdfUrls,
          imageUrls,
          targetCount: extractAllLiteral ? undefined : count,
          extractAll: extractAllLiteral,
          onProgress: info => setExtractProgress(info),
        });
      } else {
        questions = await generateQuestions({
          count,
          difficulty: 'medium',
          typeIds: EGYPTIAN_CORE_7_TYPES,
          contentText: combinedText,
          pdfUrls,
          imageUrls,
        });
      }

      if (!questions || questions.length === 0) {
        setError('تعذّر استخلاص أو توليد أسئلة من المحتوى المرفق.');
        setBusy('');
        setExtractProgress(null);
        return;
      }

      const finalQuestions = questions.map(q => shuffleQuestionChoices(q));
      setGeneratedQuestions(finalQuestions);
    } catch (err: any) {
      setError(err?.message || 'حدث خطأ أثناء توليد الأسئلة.');
    } finally {
      setBusy('');
      setExtractProgress(null);
    }
  };

  const handleDeleteQuestion = (id: string) => {
    setGeneratedQuestions(prev => (prev ? prev.filter(q => q.id !== id) : null));
  };

  const handleUpdateQuestionField = (id: string, patch: Record<string, any>) => {
    setGeneratedQuestions(prev =>
      prev ? prev.map(q => (q.id === id ? { ...q, ...patch } : q)) : null
    );
  };

  const validateAndFinalize = async (destination: 'play' | 'saved' | 'review') => {
    if (!generatedQuestions || generatedQuestions.length === 0) return;

    const cleanName = quizName.trim();
    if (!cleanName) {
      setClassificationError('⚠️ يجب كتابة اسم الاختبار أولاً قبل الحفظ أو البدء.');
      const el = document.getElementById('quiz-name-input');
      el?.focus();
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (!selectedGrade) {
      setClassificationError('⚠️ يجب اختيار المرحلة الدراسية لتصنيف الاختبار قبل الحفظ أو البدء.');
      const el = document.getElementById('quiz-grade-select');
      el?.focus();
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setClassificationError('');
    setBusy('save');

    try {
      const meta = {
        grade: selectedGrade,
        term: selectedTerm,
        difficulty: 'medium',
        types: EGYPTIAN_CORE_7_TYPES,
        processMode: mode,
      };

      const savedRow = await saveQuiz({
        name: cleanName,
        questions: generatedQuestions,
        meta,
        category: mode === 'literal' ? 'imported' : 'generated',
        source: {
          contentText: combinedText.slice(0, 500),
          pdfUrls,
          imageUrls,
        },
      });

      const quizObj = {
        id: savedRow?.id || `qz_${Date.now()}`,
        name: cleanName,
        questions: generatedQuestions,
        meta,
      };

      setActiveQuiz(quizObj);

      if (destination === 'play') {
        nav('/games', { state: { from: '/generate' } });
      } else if (destination === 'review') {
        nav('/review', { state: { from: '/generate' } });
      } else {
        nav('/saved', { replace: true });
      }
    } catch (err: any) {
      setClassificationError(err?.message || 'تعذّر حفظ الاختبار.');
    } finally {
      setBusy('');
    }
  };

  // STEP 2: POST-GENERATION PREVIEW + MANDATORY NAMING & STAGE CLASSIFICATION
  if (generatedQuestions) {
    return (
      <div className="min-h-full p-3 sm:p-5 md:p-7 max-w-6xl mx-auto w-full pb-20 space-y-5 animate-fade">
        <div className="surface rounded-3xl border-2 border-amber-400/60 p-4 sm:p-6 shadow-2xl relative overflow-hidden">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <div className="flex items-center gap-3">
              <div
                className="w-14 h-14 rounded-full flex items-center justify-center text-white shadow-lg shrink-0"
                style={{ background: 'linear-gradient(135deg, #f59e0b, #ea580c)' }}
              >
                <Icon name="Tag" size={28} />
              </div>
              <h1 className="font-display text-xl sm:text-3xl font-black text-[rgb(var(--c-text))]">
                تسمية وتصنيف الاختبار ({generatedQuestions.length} سؤالاً)
              </h1>
            </div>

            <button
              type="button"
              onClick={() => {
                setGeneratedQuestions(null);
                setClassificationError('');
              }}
              className="px-5 py-2.5 rounded-full surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-sm sm:text-base font-display font-black text-[rgb(var(--c-text))] flex items-center gap-2 cursor-pointer transition-all"
            >
              <Icon name="ArrowRight" size={18} />
              <span>رجوع للتوليد</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
            <div className="md:col-span-5">
              <label
                htmlFor="quiz-name-input"
                className="block font-display text-sm sm:text-base font-black text-amber-300 mb-1.5"
              >
                1. اسم الاختبار <span className="text-rose-400">*</span>
              </label>
              <input
                id="quiz-name-input"
                type="text"
                value={quizName}
                onChange={e => {
                  setQuizName(e.target.value);
                  if (classificationError) setClassificationError('');
                }}
                placeholder="اكتب اسم الدرس أو الاختبار..."
                className="w-full px-4 py-3.5 rounded-2xl surface2 border-2 border-[rgb(var(--c-border))] focus:border-amber-400 focus:outline-none font-display text-base sm:text-lg font-bold text-[rgb(var(--c-text))]"
              />
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="quiz-grade-select"
                className="block font-display text-sm sm:text-base font-black text-sky-300 mb-1.5"
              >
                2. المرحلة / الصف الدراسي <span className="text-rose-400">*</span>
              </label>
              <select
                id="quiz-grade-select"
                value={selectedGrade}
                onChange={e => {
                  setSelectedGrade(e.target.value);
                  if (classificationError) setClassificationError('');
                }}
                className="w-full px-4 py-3.5 rounded-2xl surface2 border-2 border-[rgb(var(--c-border))] focus:border-sky-400 focus:outline-none font-display text-base sm:text-lg font-bold text-[rgb(var(--c-text))] cursor-pointer"
              >
                <option value="">-- اختر الصف الدراسي --</option>
                {GRADES_LIST.map(g => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="quiz-term-select"
                className="block font-display text-sm sm:text-base font-black text-emerald-300 mb-1.5"
              >
                3. الفصل الدراسي
              </label>
              <select
                id="quiz-term-select"
                value={selectedTerm}
                onChange={e => setSelectedTerm(e.target.value)}
                className="w-full px-4 py-3.5 rounded-2xl surface2 border-2 border-[rgb(var(--c-border))] focus:border-emerald-400 focus:outline-none font-display text-base sm:text-lg font-bold text-[rgb(var(--c-text))] cursor-pointer"
              >
                {TERMS_LIST.map(t => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {classificationError && (
            <div className="mt-3 px-4 py-2.5 rounded-2xl bg-rose-500/20 border border-rose-400/50 text-rose-200 font-display text-sm sm:text-base font-bold flex items-center gap-2">
              <Icon name="AlertCircle" size={18} className="text-rose-400 shrink-0" />
              <span>{classificationError}</span>
            </div>
          )}

          <div className="mt-5 pt-4 border-t border-[rgb(var(--c-border))] flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => validateAndFinalize('review')}
              disabled={busy === 'save'}
              className="px-5 py-3 rounded-2xl surface2 border-2 border-[rgb(var(--c-border))] hover:border-amber-400 text-sm sm:text-base font-display font-black text-[rgb(var(--c-text))] flex items-center gap-2 cursor-pointer transition-all"
            >
              <Icon name="SlidersHorizontal" size={17} />
              <span>تعديل الأسئلة أولاً</span>
            </button>

            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => validateAndFinalize('saved')}
                disabled={busy === 'save'}
                className="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 border-b-4 border-emerald-800 text-white font-display text-sm sm:text-base font-black flex items-center gap-2 shadow-md cursor-pointer transition-all active:scale-95 disabled:opacity-50"
              >
                <Icon name="BookmarkCheck" size={20} />
                <span>حفظ في المكتبة</span>
              </button>

              <button
                type="button"
                onClick={() => validateAndFinalize('play')}
                disabled={busy === 'save'}
                className="px-7 py-3 rounded-2xl bg-[rgb(var(--color-primary))] hover:brightness-110 border-b-4 border-black/30 text-white font-display text-base sm:text-lg font-black flex items-center gap-2 shadow-lg cursor-pointer transition-all active:scale-95 disabled:opacity-50"
              >
                <Icon name="Play" size={20} />
                <span>حفظ واختيار اللعبة</span>
              </button>
            </div>
          </div>
        </div>

        {/* Questions Preview List */}
        <div className="space-y-3">
          {generatedQuestions.map((q, idx) => {
            const tMeta = getTypeMeta(q.type, q);
            const isEditing = editingId === q.id;
            return (
              <div
                key={q.id || idx}
                className="surface rounded-3xl border border-[rgb(var(--c-border))] p-4 sm:p-5 shadow-md space-y-3 transition-all hover:border-sky-500/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="w-9 h-9 rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-300 font-display font-black text-base flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <span className="text-sm font-display font-black text-amber-300 flex items-center gap-1.5">
                      <Icon name={tMeta.icon} size={16} />
                      <span>{tMeta.name}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingId(isEditing ? null : q.id)}
                      className="w-9 h-9 rounded-full surface2 border border-[rgb(var(--c-border))] hover:border-sky-400 text-[rgb(var(--c-muted))] hover:text-sky-300 flex items-center justify-center cursor-pointer"
                    >
                      <Icon name={isEditing ? 'Check' : 'Edit2'} size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(q.id)}
                      className="w-9 h-9 rounded-full surface2 border border-[rgb(var(--c-border))] hover:border-rose-400 text-[rgb(var(--c-muted))] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                    >
                      <Icon name="Trash2" size={15} />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2.5 pt-1">
                    <textarea
                      value={q.question}
                      onChange={e => handleUpdateQuestionField(q.id, { question: e.target.value })}
                      rows={2}
                      className="w-full p-3 rounded-2xl surface2 border border-sky-400/50 font-display text-base font-bold text-[rgb(var(--c-text))]"
                    />
                    {Array.isArray(q.choices) && q.choices.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.choices.map((c: string, cIdx: number) => (
                          <input
                            key={cIdx}
                            type="text"
                            value={c}
                            onChange={e => {
                              const nextVal = e.target.value;
                              const nextChoices = q.choices.map((item: string, idx2: number) =>
                                idx2 === cIdx ? nextVal : item
                              );
                              const patchObj: Record<string, any> = { choices: nextChoices };
                              if (String(q.answer || '').trim() === String(c || '').trim()) {
                                patchObj.answer = nextVal;
                              }
                              handleUpdateQuestionField(q.id, patchObj);
                            }}
                            className="px-3 py-2 rounded-xl surface2 border border-[rgb(var(--c-border))] focus:border-sky-400 font-display text-sm font-bold text-[rgb(var(--c-text))]"
                          />
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-display font-bold text-emerald-400 shrink-0">الإجابة:</span>
                      <input
                        type="text"
                        value={q.answer || ''}
                        onChange={e => handleUpdateQuestionField(q.id, { answer: e.target.value })}
                        className="flex-1 px-3 py-2 rounded-xl surface2 border border-emerald-400/50 font-display text-base font-bold text-emerald-300"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-display font-bold text-sky-400 shrink-0">التفسير:</span>
                      <input
                        type="text"
                        value={q.explanation || ''}
                        onChange={e => handleUpdateQuestionField(q.id, { explanation: e.target.value })}
                        placeholder="تفسير علمي اختياري..."
                        className="flex-1 px-3 py-2 rounded-xl surface2 border border-sky-400/40 font-display text-sm text-[rgb(var(--c-text))]"
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="font-display text-lg sm:text-xl font-black text-[rgb(var(--c-text))] leading-relaxed">
                      {q.question}
                    </p>

                    {Array.isArray(q.choices) && q.choices.length > 0 && (() => {
                      const correctSingleIdx = resolveCorrectIndex(q);
                      const correctMultiSet = q.type === 'multi' ? new Set(resolveCorrectSet(q)) : null;
                      return (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                          {q.choices.map((c: string, cIdx: number) => {
                            const isAns = correctMultiSet
                              ? correctMultiSet.has(cIdx)
                              : cIdx === correctSingleIdx || c.trim() === String(q.answer || '').trim();
                            return (
                              <div
                                key={cIdx}
                                className={`px-4 py-2.5 rounded-2xl border font-display text-sm sm:text-base font-bold flex items-center justify-between gap-2 ${
                                  isAns
                                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                                    : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                                }`}
                              >
                                <span>{c}</span>
                                {isAns && <Icon name="CheckCircle2" size={17} className="text-emerald-400 shrink-0" />}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}

                    <div className="pt-1 flex items-center justify-between gap-2 flex-wrap text-sm sm:text-base font-display">
                      <div className="text-emerald-300 font-black">
                        <span className="text-[rgb(var(--c-muted))]">الإجابة: </span>
                        <span>{q.answer}</span>
                      </div>
                      {q.explanation && (
                        <div className="text-amber-300/90 text-xs sm:text-sm font-bold">
                          <span>💡 {q.explanation}</span>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // STEP 1: ULTRA-CLEAN UNIFIED INPUT + QUESTION COUNT + GENERATION MODE + CTA
  return (
    <div className="min-h-full p-3 sm:p-5 md:p-8 max-w-5xl mx-auto w-full pb-16 flex flex-col justify-center space-y-5">
      {/* Header Banner */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3.5">
          <div
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center shadow-2xl border-2 border-sky-300/60 shrink-0"
            style={{ background: 'radial-gradient(circle at 30% 25%, #38bdf8 0%, #2563eb 55%, #1e1b4b 100%)' }}
          >
            <Icon name="WandSparkles" size={36} className="text-white" />
          </div>
          <h1 className="font-display text-2xl sm:text-4xl md:text-5xl font-black text-[rgb(var(--c-text))]">
            توليد الأسئلة الذكي
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setPromptModalOpen(true)}
          className="px-5 py-2.5 rounded-full surface2 border border-amber-400/50 hover:border-amber-400 text-amber-300 font-display text-sm font-black flex items-center gap-2 shadow-md cursor-pointer transition-all"
        >
          <Icon name="FileCode" size={18} />
          <span>برومبتات التوليد وعينة JSON</span>
        </button>
      </div>

      <PromptHubModal isOpen={promptModalOpen} onClose={() => setPromptModalOpen(false)} />

      {/* 1. UNIFIED SMART INPUT BOX */}
      <div
        onDragOver={e => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`surface rounded-3xl border-2 p-4 sm:p-6 shadow-xl transition-all ${
          isDragging
            ? 'border-sky-400 bg-sky-500/10 scale-[1.01]'
            : 'border-[rgb(var(--c-border))] hover:border-sky-500/40'
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-full bg-sky-500/20 text-sky-400 font-display font-black text-lg flex items-center justify-center">
              1
            </span>
            <span className="font-display font-black text-lg sm:text-2xl text-[rgb(var(--c-text))]">
              النص أو الصور أو الملفات
            </span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <label className="px-5 py-2.5 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-300 font-display text-sm sm:text-base font-black flex items-center gap-2 cursor-pointer transition-all active:scale-95">
              <Icon name="Images" size={20} />
              <span>إرفاق صور</span>
              <input type="file" accept="image/*" multiple onChange={handleFileInput} className="hidden" />
            </label>

            <label className="px-5 py-2.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-300 font-display text-sm sm:text-base font-black flex items-center gap-2 cursor-pointer transition-all active:scale-95">
              <Icon name="FileUp" size={20} />
              <span>إرفاق ملفات</span>
              <input
                type="file"
                accept=".pdf,.txt,.md,.json,.csv,image/*"
                multiple
                onChange={handleFileInput}
                className="hidden"
              />
            </label>

            {(text || images.length > 0 || files.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setText('');
                  setImages([]);
                  setFiles([]);
                }}
                className="px-4 py-2.5 rounded-full surface2 border border-[rgb(var(--c-border))] hover:border-rose-400 text-sm font-display font-black text-rose-300 flex items-center gap-1.5 cursor-pointer"
              >
                <Icon name="Trash2" size={16} />
                <span>مسح</span>
              </button>
            )}
          </div>
        </div>

        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          onPaste={handlePaste}
          rows={5}
          placeholder="الصق النص أو الكود أو الصور (Ctrl+V) أو اسحب الملفات إلى هنا..."
          className="w-full p-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] focus:border-sky-400 focus:outline-none font-display text-base sm:text-lg font-bold text-[rgb(var(--c-text))] leading-relaxed resize-y"
        />

        {(images.length > 0 || files.length > 0 || busy === 'upload') && (
          <div className="mt-3 pt-3 border-t border-[rgb(var(--c-border))]/60 space-y-2.5">
            {busy === 'upload' && (
              <div className="py-2">
                <Spinner size="sm" label="جاري الرفع..." />
              </div>
            )}

            {images.length > 0 && (
              <div className="flex items-center gap-2.5 flex-wrap">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className="relative group w-18 h-18 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 border-sky-400/50 shadow-md"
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
              </div>
            )}

            {files.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                {files.map((f, i) => (
                  <div
                    key={i}
                    className="px-4 py-2 rounded-full surface2 border border-emerald-400/40 text-emerald-300 font-display text-sm font-black flex items-center gap-2"
                  >
                    <Icon name={f.isPdf ? 'FileText' : 'FileCode'} size={17} />
                    <span className="truncate max-w-[220px]">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles(prev => prev.filter((_, idx) => idx !== i))}
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Icon name="X" size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. QUESTION COUNT & GENERATION MODE ROW */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Question Count Card */}
        <div className="surface rounded-3xl border border-[rgb(var(--c-border))] p-5 shadow-lg flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-full bg-amber-500/20 text-amber-400 font-display font-black text-lg flex items-center justify-center">
                2
              </span>
              <span className="font-display font-black text-lg sm:text-2xl text-[rgb(var(--c-text))]">
                عدد الأسئلة
              </span>
            </div>

            {mode === 'literal' && extractAllLiteral ? (
              <span className="px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-display font-black text-sm">
                الكل · بدون حد أقصى ∞
              </span>
            ) : (
              <input
                type="number"
                min={1}
                max={mode === 'literal' ? 1000 : 100}
                value={count}
                onChange={e => {
                  const maxAllowed = mode === 'literal' ? 1000 : 100;
                  const val = Math.max(1, Math.min(maxAllowed, Number(e.target.value) || 10));
                  setCount(val);
                  if (mode === 'literal') setExtractAllLiteral(false);
                }}
                className="w-24 px-3 py-2 rounded-full surface2 border-2 border-amber-400/50 text-center font-display font-black text-xl text-amber-300 focus:outline-none"
              />
            )}
          </div>

          {mode === 'literal' && extractAllLiteral ? (
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-400/40 text-right space-y-1.5">
              <div className="font-display font-black text-sm sm:text-base text-emerald-300 flex items-center gap-2">
                <Icon name="Infinity" size={18} className="shrink-0" />
                <span>استخراج شامل لجميع أسئلة الملف أو المرفق بالكامل دون الالتزام بحد أقصى</span>
              </div>
              <p className="text-xs text-[rgb(var(--c-muted))] leading-relaxed">
                يتم تقسيم الملفات والصفحات والنصوص الطويلة تلقائياً على دفعات واستخراج كل سؤال وفرع حرفياً حتى آخر صفحة في المرفق.
              </p>
            </div>
          ) : (
            <div className="flex items-center justify-center sm:justify-between gap-2 flex-wrap">
              {QUICK_COUNTS.map(n => {
                const active = count === n && !(mode === 'literal' && extractAllLiteral);
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setCount(n);
                      if (mode === 'literal') setExtractAllLiteral(false);
                    }}
                    className={`w-12 h-12 rounded-full font-display text-base font-black flex items-center justify-center transition-all cursor-pointer ${
                      active
                        ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg scale-110 ring-2 ring-amber-300'
                        : 'surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-amber-400'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          )}

          {mode === 'literal' && (
            <div className="space-y-1.5 pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none text-sm font-display font-black text-emerald-300">
                <input
                  type="checkbox"
                  checked={extractAllLiteral}
                  onChange={e => setExtractAllLiteral(e.target.checked)}
                  className="w-5 h-5 accent-emerald-500 rounded cursor-pointer"
                />
                <span>استخراج كافة الأسئلة بالمرفق بدون حد أقصى</span>
              </label>
              <p className="text-xs text-[rgb(var(--c-muted))] leading-relaxed pr-7">
                تلقائياً: يُزال ترقيم الأسئلة، يُدمج رأس السؤال في بداية كل فرع، وتُرتّب عشوائياً دون تتابع نفس النمط أو الصفحة.
              </p>
            </div>
          )}
        </div>

        {/* Generation Mode Card (Large Buttons Without Clutter) */}
        <div className="surface rounded-3xl border border-[rgb(var(--c-border))] p-5 shadow-lg flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 font-display font-black text-lg flex items-center justify-center">
              3
            </span>
            <span className="font-display font-black text-lg sm:text-2xl text-[rgb(var(--c-text))]">
              نوع التوليد
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3.5 flex-1">
            <button
              type="button"
              onClick={() => setMode('similar')}
              className={`p-4 rounded-3xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-2.5 ${
                mode === 'similar'
                  ? 'bg-sky-500/20 border-sky-400 shadow-lg scale-[1.02]'
                  : 'surface2 border-[rgb(var(--c-border))] opacity-75 hover:opacity-100'
              }`}
            >
              <div className="w-14 h-14 rounded-full bg-sky-500 text-white flex items-center justify-center shadow-md shrink-0">
                <Icon name="Sparkles" size={28} />
              </div>
              <span className="font-display font-black text-lg sm:text-xl text-[rgb(var(--c-text))]">
                توليد مشابه
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('literal');
                setExtractAllLiteral(true);
              }}
              className={`p-4 rounded-3xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-2.5 ${
                mode === 'literal'
                  ? 'bg-emerald-500/20 border-emerald-400 shadow-lg scale-[1.02]'
                  : 'surface2 border-[rgb(var(--c-border))] opacity-75 hover:opacity-100'
              }`}
            >
              <div className="w-14 h-14 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md shrink-0">
                <Icon name="ScanText" size={28} />
              </div>
              <span className="font-display font-black text-lg sm:text-xl text-[rgb(var(--c-text))]">
                مطابق حرفياً للمرفق
              </span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-2xl bg-rose-500/20 border border-rose-400/50 text-rose-200 font-display text-base font-bold flex items-center gap-2">
          <Icon name="AlertCircle" size={20} className="text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 3. GENERATE ACTION BUTTON */}
      <button
        type="button"
        onClick={handleGenerate}
        disabled={busy !== '' || !hasContent}
        className="w-full py-5 rounded-full text-white font-display text-xl sm:text-2xl font-black shadow-2xl flex items-center justify-center gap-3 cursor-pointer transition-transform duration-150 hover:scale-[1.01] active:scale-98 disabled:opacity-40 disabled:pointer-events-none"
        style={{
          background:
            mode === 'literal'
              ? 'linear-gradient(135deg, #059669 0%, #10b981 50%, #0d9488 100%)'
              : 'linear-gradient(135deg, #0284c7 0%, #2563eb 50%, #4f46e5 100%)',
        }}
      >
        {busy === 'gen' ? (
          <>
            <div className="w-7 h-7 rounded-full border-3 border-white/30 border-t-white animate-spin" />
            <span>
              {mode === 'literal'
                ? extractProgress && extractProgress.total > 1
                  ? `جاري استخراج كل أسئلة المرفق (${extractProgress.done}/${extractProgress.total} · ${extractProgress.extractedCount} سؤال)...`
                  : extractProgress && extractProgress.extractedCount > 0
                  ? `جاري الاستخراج الحرفي الشامل (${extractProgress.extractedCount} سؤال)...`
                  : 'جاري الاستخراج الحرفي الشامل لجميع الأسئلة...'
                : `جاري توليد ${count} سؤالاً...`}
            </span>
          </>
        ) : (
          <>
            <Icon name={mode === 'literal' ? 'ScanText' : 'WandSparkles'} size={28} />
            <span>
              {mode === 'literal'
                ? extractAllLiteral
                  ? 'استخراج جميع أسئلة المرفق حرفياً (بدون حد أقصى)'
                  : `استخراج ${count} سؤالاً حرفياً الآن`
                : `توليد ${count} سؤالاً الآن`}
            </span>
          </>
        )}
      </button>
    </div>
  );
}
