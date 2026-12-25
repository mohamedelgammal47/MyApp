import React, { useState } from 'react';
import { Icon } from './ui';
import { QUESTION_TYPES, LEGACY_TYPE_MAP } from '../appData';

/**
 * Format questions into a clean, beautifully formatted WhatsApp text message with emojis
 */
export function formatQuizForWhatsApp(quizTitle: string, questions: any[]): string {
  if (!questions || !questions.length) return '';

  const header = `🌟 *${quizTitle || 'أسئلة وتحديات الحصة التفاعلية'}* 🌟\n📅 التاريخ: ${new Date().toLocaleDateString('ar-EG')}\n📝 إجمالي الأسئلة: ${questions.length} سؤال\n━━━━━━━━━━━━━━━━━━━━\n\n`;

  const body = questions
    .map((q, i) => {
      const typeKey = QUESTION_TYPES.some(t => t.id === q.type) ? q.type : (LEGACY_TYPE_MAP[q.type] || q.type);
      const typeInfo = QUESTION_TYPES.find(t => t.id === typeKey) || { name: 'سؤال' };

      let txt = `*السؤال (${i + 1})* [${typeInfo.name}]\n❓ ${q.question || ''}\n`;

      if (q.choices && q.choices.length > 0) {
        const letters = ['( أ )', '( ب )', '( ج )', '( د )', '( هـ )', '( و )'];
        const choicesTxt = q.choices
          .map((c: string, ci: number) => `  ${letters[ci] || '•'} ${c}`)
          .join('\n');
        txt += choicesTxt + '\n';
      }

      if (q.pairs && q.pairs.length > 0) {
        const pairsTxt = q.pairs
          .map((p: any) => `  • ${p.left || ''}  ⟵  ${p.right || ''}`)
          .join('\n');
        txt += pairsTxt + '\n';
      }

      if (q.ordered && q.ordered.length > 0) {
        const orderTxt = q.ordered
          .map((item: string, oi: number) => `  ${oi + 1}- ${item}`)
          .join('\n');
        txt += `*الترتيب:* \n` + orderTxt + '\n';
      }

      if (q.answer) {
        txt += `✅ *الإجابة الصحيحة:* ${q.answer}\n`;
      }

      return txt;
    })
    .join('\n━━━━━━━━━━━━━━━━━━━━\n\n');

  const footer = `\n━━━━━━━━━━━━━━━━━━━━\n🎯 بالتوفيق والتفوق لجميع أبطالنا الطلاب! ✨`;

  return header + body + footer;
}

/**
 * Trigger direct WhatsApp Web / App share or copy to clipboard
 */
export function shareToWhatsApp(text: string) {
  const encoded = encodeURIComponent(text);
  const url = `https://api.whatsapp.com/send?text=${encoded}`;
  try {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (document.body.contains(a)) document.body.removeChild(a);
    }, 100);
  } catch (err) {
    console.error('Failed to open link:', err);
  }
}

export const WhatsAppShareButton = React.memo(function WhatsAppShareButton({
  quizTitle,
  questions,
  label = 'مشاركة الأسئلة على واتساب 📲',
  className = '',
}: {
  quizTitle: string;
  questions: any[];
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleShare = () => {
    const formatted = formatQuizForWhatsApp(quizTitle, questions);
    shareToWhatsApp(formatted);
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const formatted = formatQuizForWhatsApp(quizTitle, questions);
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Clipboard copy error:', err);
    }
  };

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      <button
        type="button"
        onClick={handleShare}
        className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-display text-xs sm:text-sm font-bold shadow-md cursor-pointer active:scale-95 transition-colors"
        title="فتح واتساب مباشرة وإرسال الأسئلة والإجابات للمجموعة"
      >
        <Icon name="Share2" size={16} />
        <span>{label}</span>
      </button>

      <button
        type="button"
        onClick={handleCopy}
        className="w-9 h-9 rounded-full surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-emerald-500 font-display text-xs font-bold transition-colors cursor-pointer flex items-center justify-center shrink-0"
        title="نسخ نص الرسالة بالكامل لمشاركته في تليجرام أو واتساب"
      >
        <Icon name={copied ? 'Check' : 'Copy'} size={15} className={copied ? 'text-emerald-400' : ''} />
      </button>
    </div>
  );
});

export function formatCertificateForWhatsApp({
  name,
  customTitle,
  teacherName,
  appreciationText,
  score,
  dateStr,
  isTeam,
}: {
  name: string;
  customTitle?: string;
  teacherName?: string;
  appreciationText?: string;
  score?: number;
  dateStr?: string;
  isTeam?: boolean;
}): string {
  const now = new Date();
  const date =
    dateStr ||
    `${String(now.getDate()).padStart(2, '0')} / ${String(now.getMonth() + 1).padStart(2, '0')} / ${now.getFullYear()}`;
  const roleLabel = isTeam ? 'للفريق البطل / المجموعة المتفوقة' : 'للطالب المتفوق / البطل المتميز';
  const defaultBody =
    appreciationText ||
    'وذلك نظراً للتميز والتفوق في الامتحانات الجزئية والمسابقات التفاعلية';

  const scoreLine = score !== undefined && Number(score) > 0 ? `\n⭐ *الرصيد المنجز:* ${score} نقطة ذهبية` : '';
  const teacher = teacherName ? `👨‍🏫 *تمنح هذه الشهادة من:* ${teacherName}\n` : `👨‍🏫 *تمنح هذه الشهادة من:* مستر محمد الجمال\n`;

  return (
    `🏆✨ *CERTIFICATE OF ACHIEVEMENT · شهادة إنجاز وتكريم* ✨🏆\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `🎖️ نمنحها بكل فخر واعتزاز ${roleLabel}:\n` +
    `👑 *« ${name || 'البطل الفائز'} »* 👑\n\n` +
    `📜 ${defaultBody} على:\n` +
    `🎯 *${customTitle || 'UNIT ONE'}*` +
    `${scoreLine}\n` +
    `📅 *التاريخ:* ${date}\n\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `${teacher}` +
    `🥇 *الختم:* معتمد كبطل التميّز والتفوق ✨`
  );
}
