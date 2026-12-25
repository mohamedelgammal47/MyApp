import { useState } from 'react';
import { Icon, Btn } from './ui';

export function PromptHubModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const PROMPTS = {
    extraction: `أنت كبير موجهي وزارة التربية والتعليم المصرية ومؤلف كتاب الامتحان والأضواء والملخصات المصرية.
المطلوب: استخراج جميع الأسئلة والتدريبات حرفياً من المحتوى المرفق (PDF أو صور أو نص) بدقة تامة دون أي تلخيص أو حذف.
قواعد الاستخراج الحرفي:
1. إزالة أي ترقيم خارجي للأسئلة (مثل: 1-، س1:، أولاً، (أ)) مع الحفاظ على صياغة السؤال العلمي دقيقة وصحيحة 100%.
2. تصنيف كل سؤال بدقة إلى أحد الأنماط المنهجية المعتمدة (mcq, truefalse, fillblank, concept, define, reason, results, calc, oddoneout, replace_bracket, analysis, multi, reorder, matching, classify, causeeffect).
3. توفير الخيارات الأربعة كاملة لأسئلة الاختيار من متعدد وعدم بتر أي خيار.
4. تحديد الإجابة النموذجية الصحيحة بدقة لكل سؤال.
5. إرجاع النتيجة حصراً في صورة مصفوفة JSON متكاملة (JSON Array) تبدأ بـ [ وتنتهي بـ ].`,

    formatting: `أنت نظام معالجة وتنسيق الاختبارات التعليمية المتقدم.
قم بتنسيق ومراجعة مصفوفة الأسئلة المرفقة لتتطابق تماماً مع معايير كتب الوزارة المصرية وتكون جاهزة للتشغيل الفوري في منصة QuizMaster:
- التأكد من صحة الحقول: id, type, question, choices (إن وجدت), answer, explanation (إن وجد).
- التأكد من أن أسئلة "صوّب ما تحته خط" (replace_bracket) تضع الكلمة الخطأ بين قوسين وتضع بدائل التصويب في choices وليس ["صواب", "خطأ"].
- التأكد من أن جميع الإجابات الصحيحة مطابقة حرفياً لأحد خيارات الاختيار من متعدد.
- إخراج الناتج حصراً كـ JSON Array صالح للتفديق دون أي نصوص خارجية.`,

    contessa: `أنت خبير إعداد مسابقات وتحديات "الكونتيسا" التعليمية المدرسية الحماسية.
قم بتنسيق الأسئلة المخصصة للعبة الكونتيسا بحيث تكون الأسئلة قصيرة، حاسمة، ومثيرة للتنافس الفوري بين الفرق، مع توفير خيارات دقيقة ومشتتات ذكية تقيس الفهم العميق والسرعة الذهنية.`,

    jsonSample: `[
  {
    "type": "mcq",
    "question": "قوة جذذب الأرض للجسم تُعرف بـ:",
    "choices": ["الكتلة", "الوزن", "السرعة", "العجلة"],
    "answer": "الوزن",
    "explanation": "الوزن هو قوة جذب الأرض للجسم.",
    "isJoker": false
  },
  {
    "type": "truefalse",
    "question": "تتكون المادة من وحدات أصغر تسمى الجزئيات.",
    "choices": ["صواب", "خطأ"],
    "answer": "صواب",
    "explanation": "العبارة صحيحة.",
    "isJoker": false
  },
  {
    "type": "fillblank",
    "question": "تقاس قوة العجلة بوحدة ( ........ ).",
    "choices": [],
    "answer": "م/ث2",
    "explanation": "",
    "isJoker": false
  },
  {
    "type": "replace_bracket",
    "question": "صوّب ما تحته خط: وحدة قياس القوة هي (الجول).",
    "choices": ["النيوتن", "الجول", "الكيلوجرام", "الواط"],
    "answer": "النيوتن",
    "explanation": "التصويب: النيوتن.",
    "isJoker": false
  },
  {
    "type": "multi",
    "question": "أي مما يلي يعتبر من غازات الخلاف الجوي؟ (اختر إجابتين):",
    "choices": ["الأكسجين", "الحديد", "النيتروجين", "النحاس"],
    "answers": ["الأكسجين", "النيتروجين"],
    "answer": "الأكسجين، النيتروجين",
    "explanation": "",
    "isJoker": true
  },
  {
    "type": "matching",
    "question": "صل الكمية بوحدتها المناسبة:",
    "pairs": [
      {"left": "القوة", "right": "النيوتن"},
      {"left": "الشغل", "right": "الجول"}
    ],
    "choices": [],
    "answer": "القوة: النيوتن | الشغل: الجول",
    "explanation": "",
    "isJoker": false
  }
]`,
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/82 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-4xl surface rounded-3xl border-2 border-amber-400/50 p-5 sm:p-7 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto animate-fade">
        <div className="flex items-center justify-between border-b border-[rgb(var(--c-border))] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center shadow-md">
              <Icon name="FileCode" size={26} />
            </div>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-black text-[rgb(var(--c-text))]">
                مركز برومبتات التوليد وهيكل JSON الشامل
              </h2>
              <p className="text-xs sm:text-sm text-[rgb(var(--c-muted))] font-display">
                جميع برومبتات استخراج وتنسيق الأسئلة وعينة هيكل JSON لكافة أنواع الأسئلة (MCQ، Multi، Matching، Essay، وغيرها).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full surface2 hover:bg-rose-500/20 text-[rgb(var(--c-muted))] hover:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
          >
            <Icon name="X" size={20} />
          </button>
        </div>

        <div className="space-y-6">
          {/* 1. Extraction Prompt */}
          <div className="surface2 rounded-2xl p-4 border border-[rgb(var(--c-border))] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-display font-black text-amber-300 text-base">
                1. برومبت التوليد أو الاستخراج الحرفي
              </span>
              <Btn
                size="sm"
                variant="outline"
                onClick={() => handleCopy(PROMPTS.extraction, 'ext')}
              >
                <Icon name={copiedKey === 'ext' ? 'Check' : 'Copy'} size={15} />
                <span>{copiedKey === 'ext' ? 'تم النسخ!' : 'نسخ البرومبت'}</span>
              </Btn>
            </div>
            <pre className="p-3 rounded-xl bg-black/40 text-emerald-300 font-mono text-xs sm:text-sm whitespace-pre-wrap text-right dir-rtl overflow-x-auto max-h-40">
              {PROMPTS.extraction}
            </pre>
          </div>

          {/* 2. Formatting Prompt */}
          <div className="surface2 rounded-2xl p-4 border border-[rgb(var(--c-border))] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-display font-black text-sky-300 text-base">
                2. برومبت تنسيق الاختبار
              </span>
              <Btn
                size="sm"
                variant="outline"
                onClick={() => handleCopy(PROMPTS.formatting, 'fmt')}
              >
                <Icon name={copiedKey === 'fmt' ? 'Check' : 'Copy'} size={15} />
                <span>{copiedKey === 'fmt' ? 'تم النسخ!' : 'نسخ البرومبت'}</span>
              </Btn>
            </div>
            <pre className="p-3 rounded-xl bg-black/40 text-sky-300 font-mono text-xs sm:text-sm whitespace-pre-wrap text-right dir-rtl overflow-x-auto max-h-40">
              {PROMPTS.formatting}
            </pre>
          </div>

          {/* 3. Contessa Prompt */}
          <div className="surface2 rounded-2xl p-4 border border-[rgb(var(--c-border))] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-display font-black text-rose-300 text-base">
                3. برومبت تنسيق أسئلة لعبة الكونتيسا
              </span>
              <Btn
                size="sm"
                variant="outline"
                onClick={() => handleCopy(PROMPTS.contessa, 'con')}
              >
                <Icon name={copiedKey === 'con' ? 'Check' : 'Copy'} size={15} />
                <span>{copiedKey === 'con' ? 'تم النسخ!' : 'نسخ البرومبت'}</span>
              </Btn>
            </div>
            <pre className="p-3 rounded-xl bg-black/40 text-rose-300 font-mono text-xs sm:text-sm whitespace-pre-wrap text-right dir-rtl overflow-x-auto max-h-40">
              {PROMPTS.contessa}
            </pre>
          </div>

          {/* 4. Complete JSON Sample */}
          <div className="surface2 rounded-2xl p-4 border border-[rgb(var(--c-border))] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-display font-black text-emerald-300 text-base">
                4. عينة هيكل JSON الشاملة (تشمل MCQ، Multi، Matching، TrueFalse، FillBlank، وغيرها)
              </span>
              <Btn
                size="sm"
                variant="outline"
                onClick={() => handleCopy(PROMPTS.jsonSample, 'json')}
              >
                <Icon name={copiedKey === 'json' ? 'Check' : 'Copy'} size={15} />
                <span>{copiedKey === 'json' ? 'تم النسخ!' : 'نسخ عينة JSON'}</span>
              </Btn>
            </div>
            <pre className="p-3 rounded-xl bg-black/40 text-amber-200 font-mono text-xs sm:text-sm whitespace-pre-wrap text-right dir-rtl overflow-x-auto max-h-60">
              {PROMPTS.jsonSample}
            </pre>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Btn onClick={onClose} className="px-6">
            إغلاق المركز
          </Btn>
        </div>
      </div>
    </div>
  );
}
