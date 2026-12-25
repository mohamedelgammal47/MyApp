import { useState } from 'react';
import { Icon } from './ui';
import { usePWAInstall } from '../lib/usePWAInstall';

export default function PWAInstallCard() {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [installing, setInstalling] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [showFallbackSteps, setShowFallbackSteps] = useState(false);

  const handleInstallClick = async () => {
    setStatusNote(null);

    if (isInstallable) {
      setInstalling(true);
      const outcome = await install();
      setInstalling(false);
      if (outcome === 'accepted') {
        setStatusNote('تم تثبيت التطبيق بنجاح! ستجد أيقونة مساعد مستر محمد الجمال على الشاشة الرئيسية.');
      } else if (outcome === 'dismissed') {
        setStatusNote('تم إلغاء نافذة التثبيت، يمكنك الضغط مرة أخرى للتثبيت في أي وقت.');
      } else {
        setShowFallbackSteps(true);
      }
      return;
    }

    // If native prompt isn't available yet (iOS Safari, iframe preview, or already dismissed), show direct guidance
    setShowFallbackSteps((prev) => !prev);
  };

  if (isInstalled) {
    return (
      <div className="p-3.5 rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Icon name="CheckCircle" size={18} />
          </div>
          <div className="min-w-0">
            <div className="font-display text-xs sm:text-sm font-black text-[rgb(var(--c-text))]">
              التطبيق مثبّت ويعمل كتطبيق مستقل
            </div>
            <div className="text-[11px] font-bold text-emerald-400">
              يعمل بملء الشاشة وبأعلى سرعة على هذا الجهاز
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3.5 rounded-2xl surface2 border-2 border-[rgb(var(--c-border))] space-y-2.5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/35 flex items-center justify-center shrink-0">
            <Icon name="Download" size={18} />
          </div>
          <div className="min-w-0">
            <div className="font-display text-xs sm:text-sm font-black text-[rgb(var(--c-text))]">
              تثبيت التطبيق على الهاتف أو السبورة
            </div>
            <div className="text-[11px] text-[rgb(var(--c-muted))] font-medium">
              {isInstallable
                ? 'جاهز للتثبيت الفوري بضغطة واحدة بدون أشرطة المتصفح'
                : isIOS
                ? 'متاح للتثبيت المباشر على الشاشة الرئيسية لآيفون وآيباد'
                : 'تشغيل المنصة كبرنامج مستقل سريع على الهاتف أو السبورة'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleInstallClick}
          disabled={installing}
          className={`px-4 py-2 rounded-xl font-display text-xs sm:text-sm font-black flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap shadow-sm ${
            isInstallable
              ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-b-2 border-emerald-800'
              : 'bg-[rgb(var(--color-primary))] hover:brightness-110 text-white border-b-2 border-black/25'
          }`}
        >
          <Icon name="Download" size={15} />
          <span>
            {installing
              ? 'جارٍ التثبيت...'
              : isInstallable
              ? 'تثبيت الآن'
              : isIOS
              ? 'طريقة التثبيت (iOS)'
              : 'تثبيت التطبيق'}
          </span>
        </button>
      </div>

      {statusNote && (
        <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-display font-bold text-emerald-300">
          {statusNote}
        </div>
      )}

      {showFallbackSteps && (
        <div className="p-3 rounded-xl surface border border-[rgb(var(--c-border))] text-xs font-display text-[rgb(var(--c-muted))] space-y-1.5 leading-relaxed">
          {isInIframe ? (
            <p className="text-amber-400 font-bold">
              ملاحظة: التثبيت المباشر لا يعمل داخل نافذة المعاينة؛ افتح رابط التطبيق المنشور في متصفح Chrome على الهاتف أو السبورة ثم اضغط «تثبيت الآن» وسيُثبّت فوراً.
            </p>
          ) : isIOS ? (
            <div className="space-y-1">
              <p className="font-bold text-[rgb(var(--c-text))]">خطوات التثبيت على آيفون / آيباد (Safari):</p>
              <p>1. اضغط على زر <strong>المشاركة (Share)</strong> أسفل شريط Safari.</p>
              <p>2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> ثم اضغط <strong>إضافة</strong>.</p>
            </div>
          ) : (
            <div className="space-y-1">
              <p className="font-bold text-[rgb(var(--c-text))]">
                إذا لم تظهر نافذة التثبيت التلقائية من المتصفح:
              </p>
              <p>
                افتح قائمة المتصفح <strong>(⋮)</strong> أعلى الشاشة (في Chrome أو Edge على الهاتف أو السبورة) واختر <strong>«تثبيت التطبيق»</strong> أو <strong>«إضافة إلى الشاشة الرئيسية»</strong>.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
