import { useState, useRef, useEffect } from 'react';
import { Icon } from './ui';
import { ensureCertificateFontsLoaded } from '../lib/fontLoader';
import {
  shareToWhatsApp,
  parseStudentNames,
  VintageCertificateCanvas,
  ScaledCertificatePreview,
  getGameCertificateDefaults,
  formatVintageDateNumeric,
  exportCertificateElementToPng,
  CertificatePaletteId,
  CERTIFICATE_PALETTES,
  CertificatePalettePicker,
} from './ClassroomRewardTools';

interface DailyChampionCertificateProps {
  isOpen: boolean;
  onClose: () => void;
  winnerName: string;
  quizTitle?: string;
  teacherNameDefault?: string;
  onRestart?: () => void;
}

export function DailyChampionCertificate({
  isOpen,
  onClose,
  winnerName,
  quizTitle = 'UNIT ONE',
  teacherNameDefault = 'مستر محمد الجمال',
  onRestart,
}: DailyChampionCertificateProps) {
  const defaults = getGameCertificateDefaults('daily-champion', { isTeam: false });

  const [name, setName] = useState(winnerName || 'بطل التحدي اليومي');
  const [customTitle, setCustomTitle] = useState(quizTitle || 'UNIT ONE');
  const [teacherName, setTeacherName] = useState(teacherNameDefault);
  const [teacherSignature, setTeacherSignature] = useState('Mohamed Elgammal');
  const [badgeSubtitle, setBadgeSubtitle] = useState(defaults.badgeSubtitle);
  const stampLine1 = defaults.stampLine1;
  const stampLine2 = defaults.stampLine2;
  const appreciationText = defaults.reasonText;
  const [customDate] = useState(() => formatVintageDateNumeric(new Date()));
  const [paletteId, setPaletteId] = useState<CertificatePaletteId>(defaults.paletteId);

  const activePalette = CERTIFICATE_PALETTES[paletteId] || CERTIFICATE_PALETTES.bronze;

  const [isSharingImage, setIsSharingImage] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const certRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      ensureCertificateFontsLoaded();
      setName(winnerName || 'بطل التحدي اليومي');
      setCustomTitle(quizTitle || 'UNIT ONE');
    }
  }, [isOpen, winnerName, quizTitle]);

  if (!isOpen) return null;

  const parsedNames = parseStudentNames(name);

  const handlePrint = () => {
    window.print();
  };

  /**
   * Generates high-res image of the Daily Champion Certificate and shares directly to WhatsApp
   */
  const handleShareImageToWhatsApp = async () => {
    if (!certRef.current) return;
    setIsSharingImage(true);
    setShareFeedback(null);

    try {
      const dataUrl = await exportCertificateElementToPng(certRef.current, activePalette.bgFallbackHex);

      const cleanName = (name || 'بطل_التحدي').trim().replace(/\s+/g, '_');
      const fileName = `شهادة_بطل_التحدي_اليومي_${cleanName}.png`;

      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: 'image/png' });

      let sharedViaNative = false;

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `شهادة بطل التحدي اليومي - ${name}`,
            text: `👑🏆 *شهادة إنجاز وتكريم (بطل التحدي اليومي): ${name}* 🏆👑\n\n⭐ *الإنجاز:* ${badgeSubtitle}\n📚 *على:* ${customTitle}\n👨‍🏫 *المعلم المشرف:* ${teacherName}\n📅 *التاريخ:* ${customDate}\n\n✨ مبروك التتويج بلقب بطل الحصة اليومية!`,
          });
          sharedViaNative = true;
          setShareFeedback('تمت مشاركة صورة شهادة بطل التحدي بنجاح! ✨');
          setTimeout(() => setShareFeedback(null), 3000);
        } catch (shareErr: any) {
          console.warn('Native share dismissed or not allowed:', shareErr);
        }
      }

      if (!sharedViaNative) {
        const link = document.createElement('a');
        link.download = fileName;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        try {
          if (navigator.clipboard && window.ClipboardItem) {
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob }),
            ]);
          }
        } catch {
          // ignore clipboard errors
        }

        const caption = `👑🏆 *شهادة إنجاز وتكريم (بطل التحدي اليومي): ${name || 'بطل التحدي'}* 🏆👑\n\n⭐ *النتيجة:* ${badgeSubtitle}\n📚 *على:* ${customTitle}\n👨‍🏫 *المعلم المشرف:* ${teacherName}\n📅 *التاريخ:* ${customDate}\n\n✨ _تم حفظ صورة الشهادة الكلاسيكية الفاخرة بجهازك لمشاركتها فوراً!_`;
        shareToWhatsApp(caption);

        setShareFeedback('تم حفظ صورة الشهادة بجودة عالية وفتح واتساب لإرسالها! 📥📲');
        setTimeout(() => setShareFeedback(null), 4000);
      }
    } catch (err) {
      console.error('Error sharing daily champion certificate image:', err);
      const fallbackText = `👑🏆 *شهادة بطل التحدي اليومي للبطل: ${name}* 🏆👑\n⭐ النتيجة: 5/5 في تحدي الـ 20 ثانية!\n👨‍🏫 المعلم المشرف: ${teacherName}\n📅 التاريخ: ${customDate}`;
      shareToWhatsApp(fallbackText);
    } finally {
      setIsSharingImage(false);
    }
  };

  /**
   * Save / Download certificate as a PNG Image file
   */
  const handleDownloadImage = async () => {
    if (!certRef.current) return;
    setIsDownloading(true);
    try {
      const dataUrl = await exportCertificateElementToPng(certRef.current, activePalette.bgFallbackHex);
      const cleanName = (name || 'بطل_التحدي').trim().replace(/\s+/g, '_');
      const link = document.createElement('a');
      link.download = `شهادة_بطل_التحدي_اليومي_${cleanName}.png`;
      link.href = dataUrl;
      link.click();
      setShareFeedback('تم حفظ صورة الشهادة بجهازك بنجاح! 📥');
      setTimeout(() => setShareFeedback(null), 3000);
    } catch (err) {
      console.error('Error downloading certificate image:', err);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/92 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-hidden print:p-0 print:bg-white print:static print:z-auto">
      <div className="on-dark w-full max-w-5xl h-full sm:h-auto sm:max-h-[92svh] bg-[#18120d] sm:rounded-3xl border-0 sm:border border-amber-500/40 shadow-2xl overflow-hidden flex flex-col print:max-h-none print:h-auto print:shadow-none print:border-none print:bg-white print:w-full print:max-w-none">
        
        {/* Header Toolbar (Hidden in print) */}
        <div className="shrink-0 p-3 sm:p-4 border-b border-amber-500/30 flex items-center justify-between gap-3 bg-[#221912] print:hidden flex-wrap">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 via-amber-500 to-yellow-600 text-slate-950 flex items-center justify-center font-bold shadow-lg">
              <Icon name="Medal" size={24} />
            </span>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-amber-300 flex items-center gap-1.5">
                <span>شهادة إنجاز وتكريم بخط الرقعة · بطل التحدي اليومي</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 font-mono font-bold">5 / 5 ⭐</span>
              </h2>
              <p className="text-xs text-amber-200/70">التصميم الكلاسيكي الذهبي بخط الرقعة الأصيل للفائز بالعلامة الكاملة</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleShareImageToWhatsApp}
              disabled={isSharingImage}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display text-xs sm:text-sm font-bold shadow-lg cursor-pointer active:scale-95 transition-all disabled:opacity-50"
            >
              {isSharingImage ? (
                <Icon name="RefreshCw" size={16} className="animate-spin" />
              ) : (
                <Icon name="Share2" size={16} />
              )}
              <span>{isSharingImage ? 'جارٍ تجهيز الصورة...' : 'إرسال الشهادة كصورة للواتساب 📲'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadImage}
              disabled={isDownloading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/40 border border-amber-500/40 text-amber-200 hover:text-white hover:border-amber-400 font-display text-xs sm:text-sm font-bold transition-all cursor-pointer disabled:opacity-50"
            >
              {isDownloading ? (
                <Icon name="RefreshCw" size={15} className="animate-spin" />
              ) : (
                <Icon name="Download" size={15} />
              )}
              <span>حفظ كصورة</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-600 hover:from-amber-400 hover:to-yellow-500 text-slate-950 font-display text-xs sm:text-sm font-black shadow-lg cursor-pointer active:scale-95 transition-all"
            >
              <Icon name="Printer" size={16} />
              <span>طباعة / PDF</span>
            </button>

            {onRestart && (
              <button
                type="button"
                onClick={onRestart}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-display text-xs sm:text-sm font-bold transition-all cursor-pointer active:scale-95"
              >
                <Icon name="RotateCcw" size={15} />
                <span>تحدي طالب آخر 🔄</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-black/40 border border-amber-500/30 text-amber-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <Icon name="X" size={18} />
            </button>
          </div>
        </div>

        {/* Feedback Notification Toast */}
        {shareFeedback && (
          <div className="bg-emerald-600/20 text-emerald-300 border-b border-emerald-500/30 px-4 py-2 text-xs font-display font-bold text-center flex items-center justify-center gap-2 animate-fade">
            <Icon name="CheckCircle" size={15} className="text-emerald-400" />
            <span>{shareFeedback}</span>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain print:overflow-visible">
          {/* Quick Customization Controls (Hidden in print) */}
          <div className="p-3 bg-[#1e1610] border-b border-amber-500/20 text-xs flex flex-wrap items-center gap-3 print:hidden">
            <div className="flex items-center gap-1.5">
              <span className="text-amber-300 font-bold">اسم الطالب البطل:</span>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                className="bg-black/40 px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-100 font-bold text-base sm:text-sm outline-none focus:border-amber-400"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-amber-300 font-bold">اسم الوحدة / الدرس:</span>
              <input
                type="text"
                value={customTitle}
                onChange={e => setCustomTitle(e.target.value)}
                className="bg-black/40 px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-100 text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-amber-300 font-bold">السطر الذهبي تحت الاسم:</span>
              <input
                type="text"
                value={badgeSubtitle}
                onChange={e => setBadgeSubtitle(e.target.value)}
                className="bg-black/40 px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-200 text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-amber-300 font-bold">التوقيع:</span>
              <input
                type="text"
                value={teacherSignature}
                onChange={e => setTeacherSignature(e.target.value)}
                className="bg-black/40 px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-100 text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-amber-300 font-bold">المعلم:</span>
              <input
                type="text"
                value={teacherName}
                onChange={e => setTeacherName(e.target.value)}
                className="bg-black/40 px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-100 text-base sm:text-sm outline-none focus:border-amber-400 font-bold"
              />
            </div>
            <CertificatePalettePicker selected={paletteId} onSelect={setPaletteId} />
          </div>

          {/* Width-locked Scaled Certificate Preview */}
          <ScaledCertificatePreview>
            <VintageCertificateCanvas
              certRef={certRef}
              id="daily-champion-cert"
              students={parsedNames.length > 0 ? parsedNames : [name]}
              stampTop={defaults.stampTop}
              stampLine1={stampLine1}
              stampLine2={stampLine2}
              stampBottom={teacherName}
              arabicHeaderTitle="شهادة إنجاز وتكريم"
              introText="نمنحها بكل فخر واعتزاز لـ"
              badgeSubtitle={badgeSubtitle}
              reasonText={appreciationText}
              unitOrQuizTitle={customTitle}
              wishingText="مع تمنياتنا بدوام التميز والتفوق"
              teacherSignature={teacherSignature}
              teacherArabicName={teacherName}
              dateStr={customDate}
              postmarkTitle={defaults.postmarkTitle}
              paletteId={paletteId}
              gameEmblem={defaults.gameEmblem}
            />
          </ScaledCertificatePreview>
        </div>

      </div>
    </div>
  );
}
