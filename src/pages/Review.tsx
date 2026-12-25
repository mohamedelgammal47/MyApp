import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuizSession } from '../store';
import { QUESTION_TYPES, LEGACY_TYPE_MAP, detectQuestionType, GRADES_LIST, TERMS_LIST } from '../appData';
import { 
  generateQuestionImage, 
  updateQuiz, 
  interleaveQuestionTypes, 
  shuffleQuestionChoices,
  auditAndEnhanceQuestionWithAI
} from '../quizApi';
import { Btn, Icon } from '../components/ui';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';

const typeInfo = (id: string, q?: any) => {
  let key = QUESTION_TYPES.some(t => t.id === id) ? id : (LEGACY_TYPE_MAP[id] || id);
  if ((!key || key === 'analysis' || key === 'open') && q) {
    key = detectQuestionType(q);
  }
  return QUESTION_TYPES.find(t => t.id === key) || { name: 'سؤال', icon: 'HelpCircle', hasChoices: false, needsImage: false };
};

export default function Review() {
  const nav = useNavigate();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const [questions, setQuestions] = useState<any[]>(activeQuiz?.questions || []);
  const [imgBusy, setImgBusy] = useState<string | null>(null);
  const [auditBusy, setAuditBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [shuffledNotice, setShuffledNotice] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [toastError, setToastError] = useState(false);

  const showToast = (msg: string, isErr = false) => {
    setToastError(isErr);
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3200);
  };

  // Edit metadata modal
  const [editMetaOpen, setEditMetaOpen] = useState(false);
  const [editName, setEditName] = useState(activeQuiz?.name || '');
  const [editGrade, setEditGrade] = useState(activeQuiz?.meta?.grade || '');
  const [editTerm, setEditTerm] = useState(activeQuiz?.meta?.term || TERMS_LIST[0]);

  // Compact / Expandable cards state
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [expandAll, setExpandAll] = useState(false);

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  useEffect(() => {
    if (!activeQuiz) nav('/saved', { replace: true });
  }, [activeQuiz, nav]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (editMetaOpen) {
        e.preventDefault();
        setEditMetaOpen(false);
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [editMetaOpen]);

  useEffect(() => {
    if (activeQuiz) {
      setQuestions(activeQuiz.questions || []);
      setEditName(activeQuiz.name || '');
      setEditGrade(activeQuiz.meta?.grade || '');
      setEditTerm(activeQuiz.meta?.term || TERMS_LIST[0]);
    }
  }, [activeQuiz?.id]);

  if (!activeQuiz) return null;

  const patch = (id: string, p: any) => setQuestions(qs => qs.map(q => q.id === id ? { ...q, ...p } : q));
  const patchChoice = (id: string, idx: number, val: string) =>
    setQuestions(qs =>
      qs.map(q => {
        if (q.id !== id) return q;
        const oldVal = String(q.choices?.[idx] || '');
        const nextChoices = (q.choices || []).map((c: string, i: number) => (i === idx ? val : c));
        const extra: any = { choices: nextChoices };
        // Keep model answer synced when editing the text of the correct choice
        if (String(q.answer || '').trim() === oldVal.trim()) {
          extra.answer = val;
        }
        if (Array.isArray(q.answers) && q.answers.some((a: string) => String(a).trim() === oldVal.trim())) {
          extra.answers = q.answers.map((a: string) => (String(a).trim() === oldVal.trim() ? val : a));
          extra.answer = extra.answers.join(' ، ');
        }
        return { ...q, ...extra };
      })
    );
  const addChoice = (id: string) =>
    setQuestions(qs =>
      qs.map(q => (q.id === id ? { ...q, choices: [...(q.choices || []), `خيار ${(q.choices?.length || 0) + 1}`] } : q))
    );
  const removeChoice = (id: string, idx: number) =>
    setQuestions(qs =>
      qs.map(q => {
        if (q.id !== id || !Array.isArray(q.choices) || q.choices.length <= 2) return q;
        const nextChoices = q.choices.filter((_: any, i: number) => i !== idx);
        return { ...q, choices: nextChoices };
      })
    );
  const patchOrdered = (id: string, idx: number, val: string) => setQuestions(qs => qs.map(q => q.id === id ? { ...q, ordered: q.ordered.map((c: string, i: number) => i === idx ? val : c) } : q));
  const addOrdered = (id: string) =>
    setQuestions(qs =>
      qs.map(q => (q.id === id ? { ...q, ordered: [...(q.ordered || []), `الخطوة ${(q.ordered?.length || 0) + 1}`] } : q))
    );
  const removeOrdered = (id: string, idx: number) =>
    setQuestions(qs =>
      qs.map(q => (q.id === id && (q.ordered?.length || 0) > 2 ? { ...q, ordered: q.ordered.filter((_: any, i: number) => i !== idx) } : q))
    );
  const patchPair = (id: string, idx: number, key: 'left' | 'right', val: string) => setQuestions(qs => qs.map(q => q.id === id ? { ...q, pairs: q.pairs.map((p: any, i: number) => i === idx ? { ...p, [key]: val } : p) } : q));
  const addPair = (id: string) =>
    setQuestions(qs =>
      qs.map(q => (q.id === id ? { ...q, pairs: [...(q.pairs || []), { left: 'عنصر جديد', right: 'ما يقابله' }] } : q))
    );
  const removePair = (id: string, idx: number) =>
    setQuestions(qs =>
      qs.map(q => (q.id === id && (q.pairs?.length || 0) > 2 ? { ...q, pairs: q.pairs.filter((_: any, i: number) => i !== idx) } : q))
    );
  const moveQ = (idx: number, dir: -1 | 1) =>
    setQuestions(qs => {
      const target = idx + dir;
      if (target < 0 || target >= qs.length) return qs;
      const next = [...qs];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  const removeQ = (id: string) => setQuestions(qs => qs.filter(q => q.id !== id));

  const addManualQuestion = () => {
    const newId = 'q_' + Date.now();
    const newQ = {
      id: newId,
      type: 'mcq',
      question: 'اكتب نص السؤال الجديد هنا...',
      choices: ['الخيار الأول', 'الخيار الثاني', 'الخيار الثالث', 'الخيار الرابع'],
      answer: 'الخيار الأول',
      explanation: '',
    };
    setQuestions(prev => [newQ, ...prev]);
    setExpandedIds(prev => [...prev, newId]);
  };

  const handleInterleaveShuffle = () => {
    const randomizedChoices = questions.map(q => shuffleQuestionChoices(q));
    const interleaved = interleaveQuestionTypes(randomizedChoices);
    setQuestions(interleaved);
    setShuffledNotice(true);
    setTimeout(() => setShuffledNotice(false), 2000);
  };

  const genImage = async (q: any) => {
    setImgBusy(q.id);
    try {
      const url = await generateQuestionImage(q);
      if (url) {
        patch(q.id, { imageUrl: url, needsImage: true });
        showToast('🖼️ تم توليد الصورة التوضيحية بنجاح!');
      } else {
        showToast('تعذّر توليد صورة لهذا السؤال حالياً، حاول مرة أخرى.', true);
      }
    } catch {
      showToast('حدث خطأ أثناء توليد الصورة، تحقق من الاتصال بالإنترنت.', true);
    }
    setImgBusy(null);
  };

  const handleSaveMeta = async () => {
    const updatedMeta = { ...activeQuiz.meta, grade: editGrade, term: editTerm };
    const updatedQuiz = { ...activeQuiz, name: editName.trim() || activeQuiz.name, meta: updatedMeta, questions };
    setActiveQuiz(updatedQuiz);
    if (activeQuiz.id) {
      try {
        await updateQuiz(activeQuiz.id, { name: updatedQuiz.name, meta: updatedMeta, questions });
      } catch {
        showToast('تم التحديث محلياً، وتعذّرت المزامنة السحابية حالياً.', true);
        setEditMetaOpen(false);
        return;
      }
    }
    setEditMetaOpen(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  const persist = async (): Promise<boolean> => {
    const updatedQuiz = { ...activeQuiz, questions };
    setActiveQuiz(updatedQuiz);
    if (activeQuiz.id) {
      try {
        await updateQuiz(activeQuiz.id, { questions });
      } catch {
        showToast('تعذّر حفظ التعديلات على السحابة، تم الحفظ محلياً فقط.', true);
        return false;
      }
    }
    return true;
  };

  const save = async () => {
    const ok = await persist();
    if (ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    }
  };

  const start = async () => {
    await persist();
    nav('/games', { state: { from: '/review' } });
  };

  const currentGrade = activeQuiz.meta?.grade || 'الصف غير محدد';
  const currentTerm = activeQuiz.meta?.term || 'الترم غير محدد';

  return (
    <div className="max-w-4xl mx-auto w-full p-4 md:p-8 pb-40">
      {/* Luxury Streamlined Header Card */}
      <div className="surface rounded-3xl border border-[rgb(var(--c-border))] p-4 sm:p-5 mb-5 shadow-sm">
        <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-black text-[rgb(var(--c-text))] truncate">
              {activeQuiz.name}
            </h1>
            <div className="flex items-center gap-2 flex-wrap mt-1 text-xs sm:text-sm text-[rgb(var(--c-muted))] font-display">
              <span className="text-[rgb(var(--c-text))] font-semibold">{currentGrade}</span>
              <span aria-hidden="true">·</span>
              <span>{currentTerm}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[rgb(var(--color-primary))] font-bold tabular-nums">{questions.length} سؤالاً</span>
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={addManualQuestion}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-display font-bold bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-200 transition-all cursor-pointer"
            >
              <Icon name="PlusCircle" size={16} className="text-purple-400" />
              <span>+ سؤال جديد</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditName(activeQuiz.name || '');
                setEditGrade(activeQuiz.meta?.grade || '');
                setEditTerm(activeQuiz.meta?.term || TERMS_LIST[0]);
                setEditMetaOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs sm:text-sm font-display font-bold surface2 border border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] transition-all cursor-pointer"
            >
              <Icon name="Edit3" size={15} className="text-[rgb(var(--color-primary))]" />
              <span>تعديل الاسم والصف</span>
            </button>

            <button
              type="button"
              onClick={handleInterleaveShuffle}
              className="flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs sm:text-sm font-display font-bold surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-text))] transition-all cursor-pointer"
            >
              <Icon name="Shuffle" size={15} className="text-amber-400" />
              <span>{shuffledNotice ? '✓ تم الخلط!' : 'خلط الترتيب'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (expandAll) {
                  setExpandAll(false);
                  setExpandedIds([]);
                } else {
                  setExpandAll(true);
                  setExpandedIds(questions.map(q => q.id));
                }
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs sm:text-sm font-display font-bold surface2 border border-[rgb(var(--c-border))] hover:border-emerald-400 text-[rgb(var(--c-text))] transition-all cursor-pointer"
            >
              <Icon name={expandAll ? 'Minimize2' : 'Maximize2'} size={15} className="text-emerald-400" />
              <span>{expandAll ? 'طي الكل' : 'فتح الكل'}</span>
            </button>

            {/* WhatsApp Share / Export Button (Strictly Preserved) */}
            <WhatsAppShareButton
              quizTitle={activeQuiz.name || 'أسئلة الحصة'}
              questions={questions}
            />
          </div>
        </div>
      </div>

      {toastMsg && (
        <div className={`fixed top-20 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl shadow-2xl font-display font-bold text-sm flex items-center gap-2 animate-rise border ${
          toastError
            ? 'bg-rose-600 text-white border-rose-400/40'
            : 'bg-emerald-600 text-white border-emerald-400/40'
        }`}>
          <Icon name={toastError ? 'AlertCircle' : 'CheckCircle2'} size={20} className={toastError ? 'text-rose-200' : 'text-emerald-200'} />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="space-y-3">
        {questions.map((q, i) => {
          const info = typeInfo(q.type, q);
          const isOpen = expandAll || expandedIds.includes(q.id);
          return (
            <div
              key={q.id}
              className={`surface rounded-3xl border transition-all animate-rise ${
                isOpen
                  ? 'border-[rgb(var(--color-primary))]/50 p-4 md:p-5 shadow-lg'
                  : 'border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))]/40 p-3.5 md:px-5 md:py-3.5'
              }`}
            >
              {/* Compact Header Row */}
              <div className="flex items-start justify-between gap-3">
                <div
                  onClick={() => toggleExpand(q.id)}
                  className="flex-1 min-w-0 cursor-pointer select-none"
                >
                  <div className="flex items-center gap-2 flex-wrap mb-1.5">
                    <span className="w-7 h-7 rounded-lg surface2 flex items-center justify-center text-xs font-display font-bold text-[rgb(var(--color-primary))]">
                      {i + 1}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg surface2 text-xs font-display font-bold text-[rgb(var(--c-muted))]">
                      <Icon name={info.icon} size={13} className="text-[rgb(var(--color-primary))]" />
                      <span>{info.name}</span>
                    </span>
                    {q.isJoker && (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-display font-bold">
                        🃏 جوكر
                      </span>
                    )}
                    {q.imageUrl && (
                      <span className="px-2 py-0.5 rounded-lg bg-purple-500/15 text-purple-300 text-[11px] font-display font-bold">
                        🖼️ صورة
                      </span>
                    )}
                    {q.explanation && (
                      <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-300 text-[11px] font-display font-bold">
                        💡 شرح علمي
                      </span>
                    )}
                  </div>

                  <p dir="auto" className={`font-display font-bold text-sm md:text-base text-[rgb(var(--c-text))] leading-relaxed ${isOpen ? '' : 'line-clamp-2'}`}>
                    {q.question}
                  </p>

                  {!isOpen && q.answer && (
                    <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-display font-bold max-w-full truncate">
                        <Icon name="Check" size={12} />
                        <span className="truncate">الإجابة: {q.answer}</span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Quick Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveQ(i, -1)}
                    disabled={i === 0}
                    className="p-1.5 rounded-lg surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] disabled:opacity-30 cursor-pointer"
                    title="تحريك للأعلى"
                  >
                    <Icon name="ChevronUp" size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveQ(i, 1)}
                    disabled={i === questions.length - 1}
                    className="p-1.5 rounded-lg surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] disabled:opacity-30 cursor-pointer"
                    title="تحريك للأسفل"
                  >
                    <Icon name="ChevronDown" size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => patch(q.id, { isJoker: !q.isJoker })}
                    className={`p-1.5 rounded-xl border text-xs font-display font-bold cursor-pointer transition-all ${
                      q.isJoker
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-amber-300'
                    }`}
                    title={q.isJoker ? 'إلغاء علامة الجوكر' : 'تعيين كسؤال جوكر (+50 / -50)'}
                  >
                    🃏
                  </button>
                  <button
                    type="button"
                    disabled={auditBusy === q.id}
                    onClick={async () => {
                      setAuditBusy(q.id);
                      try {
                        const enhanced = await auditAndEnhanceQuestionWithAI(q);
                        if (enhanced) {
                          patch(q.id, {
                            question: enhanced.question,
                            choices: enhanced.choices,
                            answer: enhanced.answer,
                            explanation: enhanced.explanation,
                          });
                          showToast('✨ تم تدقيق السؤال وتوليد التفسير العلمي بنجاح!');
                        } else {
                          showToast('لم يرجع التدقيق تعديلات جديدة لهذا السؤال.', true);
                        }
                      } catch {
                        showToast('تعذّر التدقيق بالذكاء الاصطناعي حالياً، حاول مرة أخرى.', true);
                      }
                      setAuditBusy(null);
                    }}
                    title="تدقيق علمي وتوليد الشرح بالذكاء الاصطناعي"
                    className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-display font-bold flex items-center gap-1 cursor-pointer transition-all disabled:opacity-50"
                  >
                    {auditBusy === q.id ? <Icon name="Loader" size={14} className="animate-spin text-sky-400" /> : <Icon name="Sparkles" size={14} className="text-amber-400" />}
                    <span className="hidden sm:inline">تدقيق بالذكاء</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleExpand(q.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-display font-bold flex items-center gap-1 cursor-pointer transition-all border ${
                      isOpen
                        ? 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))]'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                    }`}
                  >
                    <Icon name={isOpen ? 'ChevronUp' : 'Edit3'} size={14} />
                    <span className="hidden sm:inline">{isOpen ? 'طي' : 'تعديل'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => removeQ(q.id)}
                    className="text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-xl p-1.5 cursor-pointer transition-colors"
                    title="حذف السؤال"
                  >
                    <Icon name="Trash2" size={16} />
                  </button>
                </div>
              </div>

              {/* Expanded Detailed Editor */}
              {isOpen && (
                <div className="mt-4 pt-3 border-t border-[rgb(var(--c-border))]/60 space-y-3 animate-fade">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-xs font-display text-[rgb(var(--c-muted))]">نوع السؤال ونصه:</label>
                    <select
                      value={q.type}
                      onChange={e => {
                        const nextType = e.target.value;
                        const extra: any = { type: nextType };
                        if (nextType === 'truefalse') {
                          extra.choices = ['صواب', 'خطأ'];
                          if (!/صواب|خطأ/.test(String(q.answer || ''))) extra.answer = 'صواب';
                        } else if (['mcq', 'multi', 'oddoneout', 'replace_bracket'].includes(nextType)) {
                          if (!Array.isArray(q.choices) || q.choices.length < 2) {
                            extra.choices = ['الخيار الأول', 'الخيار الثاني', 'الخيار الثالث', 'الخيار الرابع'];
                          }
                        } else if (nextType === 'reorder') {
                          if (!Array.isArray(q.ordered) || q.ordered.length < 2) {
                            extra.ordered = ['الخطوة الأولى', 'الخطوة الثانية', 'الخطوة الثالثة'];
                          }
                        } else if (['matching', 'classify', 'causeeffect'].includes(nextType)) {
                          if (!Array.isArray(q.pairs) || q.pairs.length < 2) {
                            extra.pairs = [
                              { left: 'العنصر 1', right: 'ما يناسبه 1' },
                              { left: 'العنصر 2', right: 'ما يناسبه 2' },
                            ];
                          }
                        }
                        patch(q.id, extra);
                      }}
                      className="surface2 rounded-xl px-2.5 py-1 text-xs font-display outline-none border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] cursor-pointer font-bold"
                    >
                      {QUESTION_TYPES.map(t => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>

                  <textarea
                    dir="auto"
                    value={q.question}
                    onChange={e => patch(q.id, { question: e.target.value })}
                    rows={2}
                    className="w-full surface2 rounded-xl px-3 py-2 outline-none border-2 border-transparent focus:border-[rgb(var(--color-primary))] resize-none font-display"
                  />

                  {q.choices?.length > 0 && (
                    <div className="space-y-2">
                      <div className="grid sm:grid-cols-2 gap-2">
                        {q.choices.map((c: string, idx: number) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            <input
                              dir="auto"
                              value={c}
                              onChange={e => patchChoice(q.id, idx, e.target.value)}
                              className="flex-1 surface2 rounded-xl px-3 py-2 outline-none border-2 border-transparent focus:border-[rgb(var(--color-primary))] text-sm"
                            />
                            {q.choices.length > 2 && q.type !== 'truefalse' && (
                              <button
                                type="button"
                                onClick={() => removeChoice(q.id, idx)}
                                className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                                title="حذف هذا الخيار"
                              >
                                <Icon name="X" size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      {q.type !== 'truefalse' && q.choices.length < 6 && (
                        <button
                          type="button"
                          onClick={() => addChoice(q.id)}
                          className="text-xs font-display font-bold text-[rgb(var(--color-primary))] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Icon name="Plus" size={13} /> إضافة خيار جديد
                        </button>
                      )}
                    </div>
                  )}

                  {q.ordered?.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs text-[rgb(var(--c-muted))] font-display">الترتيب الصحيح (من الأول للأخير)</div>
                      <div className="flex flex-col gap-2">
                        {q.ordered.map((c: string, idx: number) => (
                          <div key={idx} className="flex items-center gap-2">
                            <span className="w-7 h-7 shrink-0 rounded-lg surface2 flex items-center justify-center text-sm font-display text-[rgb(var(--c-muted))]">
                              {idx + 1}
                            </span>
                            <input
                              dir="auto"
                              value={c}
                              onChange={e => patchOrdered(q.id, idx, e.target.value)}
                              className="flex-1 surface2 rounded-xl px-3 py-2 outline-none border-2 border-transparent focus:border-[rgb(var(--color-primary))] text-sm"
                            />
                            {q.ordered.length > 2 && (
                              <button
                                type="button"
                                onClick={() => removeOrdered(q.id, idx)}
                                className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                                title="حذف الخطوة"
                              >
                                <Icon name="X" size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => addOrdered(q.id)}
                        className="text-xs font-display font-bold text-[rgb(var(--color-primary))] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Icon name="Plus" size={13} /> إضافة خطوة
                      </button>
                    </div>
                  )}

                  {q.pairs?.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs text-[rgb(var(--c-muted))] font-display">أزواج التوصيل</div>
                      <div className="flex flex-col gap-2">
                        {q.pairs.map((p: any, idx: number) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input
                              dir="auto"
                              value={p.left}
                              onChange={e => patchPair(q.id, idx, 'left', e.target.value)}
                              className="flex-1 surface2 rounded-xl px-3 py-2 outline-none border-2 border-transparent focus:border-[rgb(var(--color-primary))] text-sm"
                            />
                            <Icon name="ArrowLeftRight" size={16} className="text-[rgb(var(--c-muted))] shrink-0" />
                            <input
                              dir="auto"
                              value={p.right}
                              onChange={e => patchPair(q.id, idx, 'right', e.target.value)}
                              className="flex-1 surface2 rounded-xl px-3 py-2 outline-none border-2 border-transparent focus:border-[rgb(var(--color-primary))] text-sm"
                            />
                            {q.pairs.length > 2 && (
                              <button
                                type="button"
                                onClick={() => removePair(q.id, idx)}
                                className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                                title="حذف الزوج"
                              >
                                <Icon name="X" size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => addPair(q.id)}
                        className="text-xs font-display font-bold text-[rgb(var(--color-primary))] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Icon name="Plus" size={13} /> إضافة زوج توصيل
                      </button>
                    </div>
                  )}

                  <div>
                    <div className="text-xs text-[rgb(var(--c-muted))] mb-1 font-display">
                      {q.type === 'multi' ? 'الإجابات الصحيحة (افصل بينها بفاصلة ،)' : 'الإجابة النموذجية'}
                    </div>
                    <textarea
                      dir="auto"
                      value={q.answer}
                      onChange={e => patch(q.id, q.type === 'multi' ? { answer: e.target.value, answers: [] } : { answer: e.target.value })}
                      rows={2}
                      className="w-full rounded-xl px-3 py-2 outline-none border-2 border-transparent focus:border-[rgb(var(--color-primary))] resize-none text-sm bg-emerald-500/10"
                    />
                  </div>

                  <div>
                    <div className="text-xs text-sky-400/90 mb-1 font-display flex items-center gap-1">
                      <Icon name="Sparkles" size={13} />
                      <span>التفسير العلمي وخطوات الحل (يظهر للطلاب على السبورة بعد الإجابة)</span>
                    </div>
                    <textarea
                      dir="auto"
                      value={q.explanation || ''}
                      placeholder="اكتب التفسير العلمي أو اضغط زر (تدقيق بالذكاء) لتوليده تلقائياً..."
                      onChange={e => patch(q.id, { explanation: e.target.value })}
                      rows={2}
                      className="w-full surface2 rounded-xl px-3 py-2 outline-none border border-sky-500/25 focus:border-sky-400 resize-none text-xs md:text-sm"
                    />
                  </div>

                  {/* Image area */}
                  <div className="flex items-center gap-3 flex-wrap pt-1">
                    {q.imageUrl ? (
                      <div className="relative">
                        <img src={q.imageUrl} alt="" className="h-28 rounded-xl border border-[rgb(var(--c-border))] bg-white object-contain" />
                        <button
                          type="button"
                          onClick={() => patch(q.id, { imageUrl: null })}
                          className="absolute top-1 left-1 w-7 h-7 rounded-lg bg-black/60 text-white flex items-center justify-center cursor-pointer"
                        >
                          <Icon name="X" size={14} />
                        </button>
                      </div>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => genImage(q)}
                      disabled={imgBusy === q.id}
                      className="inline-flex items-center gap-2 text-xs sm:text-sm font-display px-3.5 py-2 rounded-xl border-2 border-dashed border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] disabled:opacity-50 cursor-pointer"
                    >
                      {imgBusy === q.id ? <Icon name="Loader" size={15} className="animate-spin" /> : <Icon name="ImagePlus" size={15} />}
                      {q.imageUrl ? 'إعادة توليد الصورة' : 'توليد صورة توضيحية'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Sticky Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 surface border-t border-[rgb(var(--c-border))] p-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] shadow-2xl">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <Btn variant="ghost" className="px-6" onClick={save}>
            <Icon name={saved ? 'Check' : 'Save'} size={18} /> {saved ? 'تم الحفظ ✓' : 'حفظ التعديلات'}
          </Btn>

          <Btn className="flex-1 max-w-md" size="lg" disabled={!questions.length} onClick={start}>
            <Icon name="Play" size={20} />
            <span>بدء الاختبار واللعب ({questions.length} سؤالاً)</span>
          </Btn>
        </div>
      </div>

      {/* Edit Metadata Modal */}
      {editMetaOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 animate-fade">
          <div className="surface rounded-3xl border-2 border-[rgb(var(--color-primary))] w-full max-w-lg p-6 shadow-2xl animate-rise relative">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-[rgb(var(--c-border))]">
              <div className="flex items-center gap-2">
                <span className="w-10 h-10 rounded-2xl bg-[rgb(var(--color-primary))]/20 text-[rgb(var(--color-primary))] flex items-center justify-center">
                  <Icon name="Edit3" size={20} />
                </span>
                <h3 className="font-display text-lg font-bold text-[rgb(var(--c-text))]">تعديل بيانات وتصنيف الاختبار</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditMetaOpen(false)}
                className="w-8 h-8 rounded-full surface2 hover:bg-red-500/20 text-[rgb(var(--c-muted))] hover:text-red-400 flex items-center justify-center cursor-pointer transition-colors"
              >
                <Icon name="X" size={18} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs text-[rgb(var(--c-muted))] block mb-1.5 font-display font-bold">اسم الاختبار / عنوان الدرس</label>
                <input
                  type="text"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="w-full rounded-xl surface2 px-4 py-3 text-sm font-display border-2 border-[rgb(var(--c-border))] focus:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-[rgb(var(--c-muted))] block mb-1.5 font-display font-bold">الصف الدراسي</label>
                  <select
                    value={editGrade}
                    onChange={e => setEditGrade(e.target.value)}
                    className="w-full rounded-xl surface2 px-3 py-3 text-sm font-display border-2 border-[rgb(var(--c-border))] focus:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] outline-none cursor-pointer"
                  >
                    <option value="">-- اختر الصف الدراسي --</option>
                    {GRADES_LIST.map(g => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-[rgb(var(--c-muted))] block mb-1.5 font-display font-bold">الفصل الدراسي (الترم)</label>
                  <select
                    value={editTerm}
                    onChange={e => setEditTerm(e.target.value)}
                    className="w-full rounded-xl surface2 px-3 py-3 text-sm font-display border-2 border-[rgb(var(--c-border))] focus:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] outline-none cursor-pointer"
                  >
                    {TERMS_LIST.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => setEditMetaOpen(false)}
                className="flex-1 py-3 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] font-display text-sm cursor-pointer hover:text-[rgb(var(--c-text))]"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveMeta}
                className="flex-[2] py-3 rounded-xl bg-[rgb(var(--color-primary))] hover:opacity-95 text-white font-display text-sm font-bold shadow-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <Icon name="Check" size={18} />
                <span>حفظ البيانات والتصنيف</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
