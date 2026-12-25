import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSettings, useAudio } from '../store';
import { THEMES, FONT_SCALES, FONT_FAMILIES, REVEAL_SPEEDS, MEDIA, PRAISE_AUDIO_CORRECT } from '../appData';
import { Btn, Icon } from './ui';
import PWAInstallCard from './PWAInstallCard';
import DeferredNoticesBadge from './DeferredNoticesBadge';
import { ensureFontLoaded } from '../lib/fontLoader';
import { getLocalTableData, ensureTableHydratedFromIdb } from '../lib/db';

const OfflineMusicManager = lazy(() => import('./OfflineMusicManager'));
import {
  getCapturedErrors,
  clearCapturedErrors,
  subscribeCapturedErrors,
  recordManualBugReport,
  formatBugReportForRepair,
  type CapturedError,
} from '../lib/errorTracker';
import {
  BANK_TABLE,
  exportBankQuestionsJson,
  exportFullBackupJson,
  type BankQuestion,
} from '../lib/questionBank';

export default function SettingsModal() {
  const { settingsOpen } = useSettings();
  if (!settingsOpen) return null;
  return <SettingsModalInner />;
}

function SettingsModalInner() {
  const nav = useNavigate();
  const { settings, update, closeSettings } = useSettings();
  const {
    musicPlaying,
    toggleMusic,
    startMusic,
    stopMusic,
    shuffleMusic,
    playSfx,
    playPraise,
    stopPraise,
    praisePlaying,
    activePraiseIdx,
    cachedTrackIds,
  } = useAudio();

  const [showAllPraiseClips, setShowAllPraiseClips] = useState(false);
  const [activeTab, setActiveTab] = useState<'basic' | 'advanced'>('basic');
  const [diagOpen, setDiagOpen] = useState(false);
  const [capturedErrors, setCapturedErrors] = useState<CapturedError[]>(() => getCapturedErrors());
  const [bugArea, setBugArea] = useState('');
  const [bugDescription, setBugDescription] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState('');
  const [presetMsg, setPresetMsg] = useState('');
  const presetMsgTimerRef = useRef<number | null>(null);
  const lastSfxPreviewRef = useRef<number>(0);

  useEffect(() => {
    setCapturedErrors(getCapturedErrors());
    return subscribeCapturedErrors(() => {
      setCapturedErrors(getCapturedErrors());
    });
  }, []);

  const handleSaveManualReport = () => {
    const trimmed = bugDescription.trim();
    if (!trimmed) return;
    recordManualBugReport(trimmed, bugArea || undefined);
    setBugDescription('');
    setBugArea('');
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleCopyBugReport = async () => {
    const trimmed = bugDescription.trim();
    const areaVal = bugArea || undefined;
    if (trimmed) {
      recordManualBugReport(trimmed, areaVal);
      setBugDescription('');
      setBugArea('');
    }
    const report = formatBugReportForRepair();
    try {
      await navigator.clipboard.writeText(report);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = report;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedReport(true);
    window.setTimeout(() => setCopiedReport(false), 2500);
  };

  const handleHardUpdateAndClearCache = async () => {
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map(name => caches.delete(name)));
      }
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(reg => reg.unregister()));
      }
    } catch (e) {}
    window.location.reload();
  };

  const handleFullBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupMsg('');
    try {
      const res = await exportFullBackupJson();
      setBackupMsg(`تم حفظ النسخة: ${res.quizCount} اختبار · ${res.totalQuestionCount} سؤال`);
    } catch {
      setBackupMsg('تعذّر إنشاء النسخة الاحتياطية حالياً');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleBankOnlyExport = async () => {
    await ensureTableHydratedFromIdb(BANK_TABLE);
    const bankItems = getLocalTableData(BANK_TABLE) as BankQuestion[];
    if (bankItems.length === 0) {
      setBackupMsg('بنك الأسئلة فارغ حالياً');
      return;
    }
    const res = exportBankQuestionsJson(bankItems, { filtered: false });
    setBackupMsg(`تم تصدير البنك: ${res.count} سؤال (${res.fileName})`);
  };

  useEffect(() => {
    return () => {
      if (presetMsgTimerRef.current) window.clearTimeout(presetMsgTimerRef.current);
    };
  }, []);

  const applySessionPreset = (preset: 'quick' | 'competition' | 'monthly') => {
    const commonQuiet = {
      autoAdvance: false,
      questionRevealEffect: false,
      revealSfx: false,
      applauseEnabled: false,
      praiseVoiceClips: false,
    };
    if (preset === 'quick') {
      update({
        ...commonQuiet,
        quizTimer: 20,
        explicitZeroTimer: false,
        musicEnabled: false,
      });
      stopMusic(true);
      setPresetMsg('تم ضبط وضع المراجعة السريعة (20 ثانية · بلا موسيقى)');
    } else if (preset === 'competition') {
      update({
        ...commonQuiet,
        quizTimer: 45,
        explicitZeroTimer: false,
        musicEnabled: true,
      });
      startMusic();
      setPresetMsg('تم ضبط وضع المسابقة (45 ثانية · موسيقى هادئة)');
    } else {
      update({
        ...commonQuiet,
        quizTimer: 0,
        explicitZeroTimer: true,
        musicEnabled: false,
      });
      stopMusic(true);
      setPresetMsg('تم ضبط الوضع الشهري (بلا مؤقت · بلا موسيقى)');
    }
    if (presetMsgTimerRef.current) window.clearTimeout(presetMsgTimerRef.current);
    presetMsgTimerRef.current = window.setTimeout(() => setPresetMsg(''), 2800);
  };

  const activePreset =
    settings.quizTimer === 20 && !settings.explicitZeroTimer && !settings.musicEnabled
      ? 'quick'
      : settings.quizTimer === 45 && !settings.explicitZeroTimer && settings.musicEnabled
      ? 'competition'
      : settings.quizTimer === 0 && settings.explicitZeroTimer && !settings.musicEnabled
      ? 'monthly'
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/80 animate-fadein"
      onClick={closeSettings}
    >
      <div
        className="surface w-full max-w-2xl max-h-[90vh] rounded-3xl border-2 border-[rgb(var(--c-border))] shadow-2xl flex flex-col overflow-hidden animate-scaleup"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-4 md:p-5 border-b border-[rgb(var(--c-border))] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 border-b-2 border-black/25"
              style={{ background: 'rgb(var(--color-primary))' }}
            >
              <Icon name="Settings" size={22} strokeWidth={2.4} duotone />
            </div>
            <h2 className="font-display text-lg md:text-2xl font-black">إعدادات المنصة والسبورة</h2>
          </div>
          <button
            type="button"
            onClick={closeSettings}
            className="w-9 h-9 rounded-xl surface2 flex items-center justify-center hover:bg-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] transition-colors cursor-pointer"
          >
            <Icon name="X" size={20} />
          </button>
        </div>

        {/* 2-Tab Navigation Bar */}
        <div className="px-4 md:px-6 pt-3 pb-2 border-b border-[rgb(var(--c-border))] bg-[rgb(var(--c-surface2))]/60 shrink-0">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl surface border border-[rgb(var(--c-border))]">
            <button
              type="button"
              onClick={() => setActiveTab('basic')}
              className={`py-2 px-3 rounded-xl font-display text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                activeTab === 'basic'
                  ? 'bg-[rgb(var(--color-primary))] text-white shadow-sm'
                  : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
              }`}
            >
              <Icon name="SlidersHorizontal" size={16} />
              <span>أساسي للسبورة</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('advanced')}
              className={`py-2 px-3 rounded-xl font-display text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                activeTab === 'advanced'
                  ? 'bg-[rgb(var(--color-primary))] text-white shadow-sm'
                  : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
              }`}
            >
              <Icon name="Music" size={16} />
              <span>الصوتيات والمتقدم</span>
            </button>
          </div>
        </div>

        {/* Modal Content - Scrollable */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-5">
          {activeTab === 'basic' ? (
            <>
              {/* 0. One-Tap Session Presets */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-bold text-[rgb(var(--c-muted))] uppercase tracking-wider flex items-center gap-1.5">
                    <Icon name="Zap" size={16} /> أوضاع الحصة الجاهزة (بلمسة واحدة)
                  </label>
                  {presetMsg && (
                    <span className="text-[11px] font-display font-bold text-emerald-400">
                      {presetMsg}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'quick' as const, label: 'مراجعة سريعة', sub: '20ث · هادئ', icon: 'Zap' },
                    { id: 'competition' as const, label: 'مسابقة', sub: '45ث · موسيقى', icon: 'Trophy' },
                    { id: 'monthly' as const, label: 'شهري', sub: 'بلا مؤقت · هادئ', icon: 'FileCheck2' },
                  ].map(p => {
                    const isOn = activePreset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applySessionPreset(p.id)}
                        className={`p-2.5 sm:p-3 rounded-2xl border-2 text-center transition-all flex flex-col items-center justify-center gap-1 cursor-pointer active:scale-95 ${
                          isOn
                            ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/12 ring-2 ring-[rgb(var(--color-primary)/.25)] text-[rgb(var(--c-text))]'
                            : 'border-[rgb(var(--c-border))] surface2 hover:border-[rgb(var(--color-primary))]/50 text-[rgb(var(--c-text))]'
                        }`}
                      >
                        <Icon
                          name={p.icon}
                          size={18}
                          className={isOn ? 'text-[rgb(var(--color-primary))]' : 'text-[rgb(var(--c-muted))]'}
                        />
                        <div className="font-display text-xs sm:text-sm font-black leading-tight">
                          {p.label}
                        </div>
                        <div className="text-[10px] text-[rgb(var(--c-muted))] font-medium leading-tight">
                          {p.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 1. Theme Selection */}
              <div>
                <label className="text-xs font-bold text-[rgb(var(--c-muted))] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Icon name="Palette" size={16} /> سمة ومظهر الألوان
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {THEMES.map(t => {
                    const on = settings.theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => update({ theme: t.id })}
                        className={`p-3 rounded-2xl border-2 text-right transition-all flex items-center justify-between cursor-pointer ${
                          on
                            ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/10 ring-2 ring-[rgb(var(--color-primary)/.3)]'
                            : 'border-[rgb(var(--c-border))] surface2 hover:border-[rgb(var(--c-border))]/80'
                        }`}
                      >
                        <div className="font-display text-sm font-bold">{t.name}</div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-3.5 h-3.5 rounded-full shadow-xs border border-black/20" style={{ background: t.swatch || t.primary }} />
                          {on && <Icon name="Check" size={14} className="text-[rgb(var(--color-primary))]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Font Scale & Font Family */}
              <div className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-[rgb(var(--c-muted))] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Icon name="Type" size={16} /> حجم خط الأسئلة والخيارات (مع الحفاظ على تناسق السبورة)
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
                    {FONT_SCALES.map(fs => {
                      const on = settings.fontScale === fs.id;
                      const isMiddle = fs.id === 'micro';
                      return (
                        <button
                          key={fs.id}
                          type="button"
                          onClick={() => update({ fontScale: fs.id })}
                          title={fs.desc}
                          className={`py-2 px-1.5 sm:px-2 rounded-xl border-2 font-display text-xs font-bold text-center transition-all cursor-pointer ${
                            on
                              ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))] text-white shadow'
                              : isMiddle
                              ? 'border-[rgb(var(--color-primary))]/45 surface2 text-[rgb(var(--c-text))]'
                              : 'border-[rgb(var(--c-border))] surface2 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                          }`}
                        >
                          {fs.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-[rgb(var(--c-muted))] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Icon name="Sparkles" size={16} /> نوع الخط للنصوص والأسئلة
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                    {FONT_FAMILIES.map(ff => {
                      const on = (settings.fontFamily || 'modern') === ff.id;
                      return (
                        <button
                          key={ff.id}
                          type="button"
                          onPointerEnter={() => ensureFontLoaded(ff.id)}
                          onFocus={() => ensureFontLoaded(ff.id)}
                          onClick={() => {
                            ensureFontLoaded(ff.id);
                            update({ fontFamily: ff.id });
                          }}
                          style={{ fontFamily: ff.cssFamily }}
                          className={`py-2 px-2 rounded-xl border-2 text-center transition-colors cursor-pointer font-bold text-sm ${
                            on
                              ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/20 text-[rgb(var(--c-text))] shadow ring-2 ring-[rgb(var(--color-primary))]/40'
                              : 'border-[rgb(var(--c-border))] surface2 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                          }`}
                        >
                          {ff.shortName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 4. Quick Classroom Audio Toggles & Volumes */}
              <div className="surface2 p-4 rounded-2xl border border-[rgb(var(--c-border))] space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-bold flex items-center gap-2">
                    <Icon name="Volume2" size={18} className="text-[rgb(var(--color-primary))]" />
                    الصوت والمؤثرات الصوتية
                  </span>
                  {settings.voiceEnabled && (settings.praiseVoiceClips ?? false) && (
                    <button
                      type="button"
                      onClick={() => (praisePlaying ? stopPraise() : playPraise())}
                      className="text-xs font-display font-bold text-[rgb(var(--color-primary))] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Icon name={praisePlaying ? 'Square' : 'Play'} size={12} />
                      <span>{praisePlaying ? 'إيقاف التجربة' : 'تجربة التشجيع'}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {/* Music Toggle */}
                  <button
                    type="button"
                    onClick={toggleMusic}
                    className={`p-3 rounded-xl border-2 text-right transition-all flex items-center justify-between gap-2 cursor-pointer ${
                      musicPlaying
                        ? 'border-emerald-500 bg-emerald-500/15 text-[rgb(var(--c-text))] shadow-sm'
                        : 'border-[rgb(var(--c-border))] bg-[rgb(var(--c-surface))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          musicPlaying
                            ? 'bg-emerald-500 text-white'
                            : 'surface2 text-[rgb(var(--c-muted))] border border-[rgb(var(--c-border))]'
                        }`}
                      >
                        <Icon name="Music" size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display text-xs font-bold truncate text-[rgb(var(--c-text))]">الموسيقى</div>
                        <div className={`text-[10px] font-bold ${musicPlaying ? 'text-emerald-400' : 'text-[rgb(var(--c-muted))]'}`}>
                          {musicPlaying ? 'تعمل الآن' : 'متوقفة'}
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Applause Toggle */}
                  <button
                    type="button"
                    onClick={() => {
                      const nextVal = !(settings.applauseEnabled ?? false);
                      update({ applauseEnabled: nextVal });
                      if (nextVal) setTimeout(() => playSfx(MEDIA.applause), 60);
                    }}
                    className={`p-3 rounded-xl border-2 text-right transition-all flex items-center justify-between gap-2 cursor-pointer ${
                      (settings.applauseEnabled ?? false)
                        ? 'border-amber-500 bg-amber-500/15 text-[rgb(var(--c-text))] shadow-sm'
                        : 'border-[rgb(var(--c-border))] bg-[rgb(var(--c-surface))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          (settings.applauseEnabled ?? false)
                            ? 'bg-amber-500 text-white'
                            : 'surface2 text-[rgb(var(--c-muted))] border border-[rgb(var(--c-border))]'
                        }`}
                      >
                        <Icon name="Sparkles" size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display text-xs font-bold truncate text-[rgb(var(--c-text))]">التصفيق</div>
                        <div className={`text-[10px] font-bold ${(settings.applauseEnabled ?? false) ? 'text-amber-400' : 'text-[rgb(var(--c-muted))]'}`}>
                          {(settings.applauseEnabled ?? false) ? 'مفعّل' : 'متوقف'}
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Verbal Praise Toggle */}
                  <button
                    type="button"
                    onClick={() => {
                      const isCurrentlyActive = settings.voiceEnabled && (settings.praiseVoiceClips ?? false);
                      const nextVal = !isCurrentlyActive;
                      update({ voiceEnabled: nextVal, praiseVoiceClips: nextVal });
                      if (!nextVal) {
                        stopPraise();
                      }
                    }}
                    className={`p-3 rounded-xl border-2 text-right transition-all flex items-center justify-between gap-2 cursor-pointer ${
                      settings.voiceEnabled && (settings.praiseVoiceClips ?? false)
                        ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/15 text-[rgb(var(--c-text))] shadow-sm'
                        : 'border-[rgb(var(--c-border))] bg-[rgb(var(--c-surface))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          settings.voiceEnabled && (settings.praiseVoiceClips ?? false)
                            ? 'bg-[rgb(var(--color-primary))] text-white'
                            : 'surface2 text-[rgb(var(--c-muted))] border border-[rgb(var(--c-border))]'
                        }`}
                      >
                        <Icon name="Volume2" size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display text-xs font-bold truncate text-[rgb(var(--c-text))]">التشجيع الكلامي</div>
                        <div className={`text-[10px] font-bold ${settings.voiceEnabled && (settings.praiseVoiceClips ?? false) ? 'text-[rgb(var(--color-primary))]' : 'text-[rgb(var(--c-muted))]'}`}>
                          {settings.voiceEnabled && (settings.praiseVoiceClips ?? false) ? 'مفعّل' : 'متوقف'}
                        </div>
                      </div>
                    </div>
                  </button>
                </div>

                {/* Volumes */}
                <div className="grid sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <div className="flex justify-between text-xs font-bold text-[rgb(var(--c-muted))] mb-1">
                      <span>صوت المؤثرات (SFX):</span>
                      <span>{Math.round(settings.sfxVolume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={settings.sfxVolume}
                      onChange={e => {
                        update({ sfxVolume: Number(e.target.value) });
                        const now = Date.now();
                        if (now - lastSfxPreviewRef.current > 180) {
                          lastSfxPreviewRef.current = now;
                          playSfx(MEDIA.correct);
                        }
                      }}
                      className="w-full accent-[rgb(var(--color-primary))] cursor-pointer h-2"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold text-[rgb(var(--c-muted))] mb-1">
                      <span>صوت الموسيقى:</span>
                      <span>{Math.round(settings.musicVolume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={settings.musicVolume}
                      onChange={e => update({ musicVolume: Number(e.target.value) })}
                      className="w-full accent-[rgb(var(--color-primary))] cursor-pointer h-2"
                    />
                  </div>
                </div>
              </div>

              {/* 5. Question Pacing */}
              <div className="p-3.5 rounded-2xl surface2 border border-[rgb(var(--c-border))] space-y-2.5">
                <label className="font-display text-xs font-bold flex items-center gap-1.5">
                  <Icon name="HelpCircle" size={15} className="text-[rgb(var(--color-primary))]" />
                  طريقة الانتقال بين الأسئلة:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => update({ autoAdvance: false })}
                    className={`p-2.5 rounded-xl border-2 text-right transition-all cursor-pointer flex items-center justify-between ${
                      !settings.autoAdvance
                        ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/30'
                        : 'border-[rgb(var(--c-border))] surface hover:border-[rgb(var(--c-border))]/80'
                    }`}
                  >
                    <span className="font-display text-xs font-bold flex items-center gap-1.5 text-emerald-400">
                      <Icon name="MessageSquare" size={14} />
                      يدوي مع زر التالي
                    </span>
                    {!settings.autoAdvance && <Icon name="Check" size={15} className="text-emerald-400" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => update({ autoAdvance: true })}
                    className={`p-2.5 rounded-xl border-2 text-right transition-all cursor-pointer flex items-center justify-between ${
                      settings.autoAdvance
                        ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/10 ring-1 ring-[rgb(var(--color-primary)/.3)]'
                        : 'border-[rgb(var(--c-border))] surface hover:border-[rgb(var(--c-border))]/80'
                    }`}
                  >
                    <span className="font-display text-xs font-bold flex items-center gap-1.5 text-[rgb(var(--c-text))]">
                      <Icon name="FastForward" size={14} className="text-[rgb(var(--color-primary))]" />
                      انتقال تلقائي سريع
                    </span>
                    {settings.autoAdvance && <Icon name="Check" size={15} className="text-[rgb(var(--color-primary))]" />}
                  </button>
                </div>
              </div>

              {/* 6. Single Full Backup Action (Library + Question Bank) */}
              <div className="surface2 p-3.5 rounded-2xl border border-[rgb(var(--c-border))] flex items-center justify-between gap-3 flex-wrap">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={handleFullBackup}
                  className="px-4 py-2.5 rounded-xl bg-[rgb(var(--color-primary))] text-white font-display text-xs sm:text-sm font-black flex items-center gap-2 cursor-pointer hover:brightness-110 disabled:opacity-50 transition-all shadow-sm"
                >
                  <Icon name={backupBusy ? 'Loader' : 'Download'} size={16} className={backupBusy ? 'animate-spin' : ''} />
                  <span>نسخ احتياطي شامل (المكتبة + البنك)</span>
                </button>
                {backupMsg && (
                  <span className="font-display text-xs font-bold text-emerald-400 tabular-nums">
                    {backupMsg}
                  </span>
                )}
              </div>

              {/* 7. Direct One-Click PWA Install Card */}
              <PWAInstallCard />
            </>
          ) : (
            <>
              {/* ADVANCED TAB: Music Tracks, Offline Cache, Praise Browser, Reveal Timing, Board Boost, Accessibility & PWA Install */}
              <div className="surface2 p-4 rounded-2xl border border-[rgb(var(--c-border))] space-y-4">
                <Suspense fallback={null}>
                  <OfflineMusicManager />
                </Suspense>

                {/* Shuffle Mode */}
                <div className="bg-[rgb(var(--c-surface))] p-3 rounded-xl border border-[rgb(var(--c-border))] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      settings.musicShuffle !== false
                        ? 'bg-[rgb(var(--color-primary))]/20 text-[rgb(var(--color-primary))]'
                        : 'bg-white/5 text-[rgb(var(--c-muted))]'
                    }`}>
                      <Icon name="Shuffle" size={15} />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[rgb(var(--c-text))]">الانتقال العشوائي للموسيقى (Shuffle)</div>
                      <div className="text-[10px] text-[rgb(var(--c-muted))]">تشغيل نغمة عشوائية عند انتهاء المقطع</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                    <button
                      type="button"
                      onClick={() => shuffleMusic()}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] bg-[rgb(var(--c-surface))] flex items-center gap-1 cursor-pointer"
                    >
                      <Icon name="Shuffle" size={12} /> نغمة عشوائية
                    </button>
                    <button
                      type="button"
                      onClick={() => update({ musicShuffle: settings.musicShuffle === false })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        settings.musicShuffle !== false
                          ? 'bg-[rgb(var(--color-primary))] text-white'
                          : 'bg-black/30 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                      }`}
                    >
                      {settings.musicShuffle !== false ? 'مفعّل' : 'تكرار'}
                    </button>
                  </div>
                </div>

                {/* Music Track List */}
                <div>
                  <label className="text-[11px] font-bold text-[rgb(var(--c-muted))] flex items-center gap-1.5 mb-2">
                    <Icon name="Music" size={14} className="text-[rgb(var(--color-primary))]" />
                    اختر نغمة التحدي:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {MEDIA.music.map((m: any) => {
                      const isSelected = settings.musicId === m.id;
                      const isTension = m.category === 'tension';
                      const isCached = cachedTrackIds.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            update({ musicId: m.id });
                            startMusic(m.id);
                          }}
                          className={`p-2.5 rounded-xl border text-right transition-all flex items-center justify-between gap-2 cursor-pointer ${
                            isSelected
                              ? isTension
                                ? 'border-red-500 bg-red-500/15 font-bold text-[rgb(var(--c-text))] ring-1 ring-red-500/30'
                                : 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))]/15 font-bold text-[rgb(var(--c-text))] ring-1 ring-[rgb(var(--color-primary))]/30'
                              : isTension
                              ? 'border-red-500/30 bg-[rgb(var(--c-surface))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                              : 'border-[rgb(var(--c-border))] bg-[rgb(var(--c-surface))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                          }`}
                        >
                          <span className="font-display text-xs truncate flex items-center gap-1">
                            {isCached && <span className="text-emerald-400 text-[10px] font-bold" title="أوفلاين">●</span>}
                            {m.name}
                          </span>
                          {m.badge && (
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold shrink-0 ${
                                isTension ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                              }`}
                            >
                              {m.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Verbal Praise 20 Clips Browser */}
                {settings.voiceEnabled && (settings.praiseVoiceClips ?? false) && (
                  <div className="pt-2 border-t border-[rgb(var(--c-border))]/60">
                    <div className="space-y-2 surface border border-[rgb(var(--c-border))]/80 rounded-xl p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[rgb(var(--c-text))] flex items-center gap-1">
                          <Icon name="Volume2" size={13} className="text-[rgb(var(--color-primary))]" />
                          تسجيلات التشجيع الصوتي (20 تسجيلاً)
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAllPraiseClips(prev => !prev)}
                          className="text-[11px] text-[rgb(var(--color-primary))] hover:underline flex items-center gap-1 font-bold cursor-pointer"
                        >
                          {showAllPraiseClips ? 'إخفاء القائمة' : 'عرض الكل (20)'}
                          <Icon name={showAllPraiseClips ? 'ChevronUp' : 'ChevronDown'} size={12} />
                        </button>
                      </div>

                      {showAllPraiseClips && (
                        <div className="mt-2 max-h-48 overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 gap-1">
                          {PRAISE_AUDIO_CORRECT.map((_, idx) => {
                            const isThisPlaying = praisePlaying && activePraiseIdx === idx;
                            const isCached = cachedTrackIds.includes(`praise-audio-${idx + 1}`);
                            return (
                              <div
                                key={idx}
                                className={`flex items-center justify-between p-1.5 rounded-lg border text-[11px] ${
                                  isThisPlaying
                                    ? 'bg-[rgb(var(--color-primary))]/10 border-[rgb(var(--color-primary))] text-[rgb(var(--color-primary))]'
                                    : 'surface2 border-[rgb(var(--c-border))]/60 text-[rgb(var(--c-text))]'
                                }`}
                              >
                                <span className="font-bold truncate">تسجيل #{idx + 1} {isCached && '●'}</span>
                                <button
                                  type="button"
                                  onClick={() => (isThisPlaying ? stopPraise() : playPraise(idx))}
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                                    isThisPlaying ? 'bg-rose-500 text-white' : 'surface text-[rgb(var(--color-primary))] border border-[rgb(var(--c-border))]'
                                  }`}
                                >
                                  <Icon name={isThisPlaying ? 'Square' : 'Play'} size={10} />
                                  {isThisPlaying ? 'إيقاف' : 'تشغيل'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Progressive Question Reveal & Speed */}
              <div className="space-y-2">
                <label className="flex items-center justify-between p-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] cursor-pointer">
                  <span className="font-display text-xs font-bold block">تأثير الظهور التدريجي للسؤال والخيارات</span>
                  <input
                    type="checkbox"
                    checked={settings.questionRevealEffect ?? false}
                    onChange={e => update({ questionRevealEffect: e.target.checked })}
                    className="w-4 h-4 accent-[rgb(var(--color-primary))] cursor-pointer"
                  />
                </label>

                {(settings.questionRevealEffect ?? false) && (
                  <div className="p-3 rounded-2xl surface2 border border-[rgb(var(--c-border))]/80 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[rgb(var(--c-text))] flex items-center gap-1.5">
                        <Icon name="Timer" size={14} className="text-[rgb(var(--color-primary))]" /> سرعة ظهور السؤال:
                      </span>
                      <span className="text-[11px] text-[rgb(var(--color-primary))] font-bold">
                        {REVEAL_SPEEDS.find(s => s.id === (settings.revealSpeed || 'medium'))?.short}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {REVEAL_SPEEDS.map(spd => {
                        const on = (settings.revealSpeed || 'medium') === spd.id;
                        return (
                          <button
                            key={spd.id}
                            type="button"
                            onClick={() => update({ revealSpeed: spd.id })}
                            className={`py-2 px-2 rounded-xl text-center border font-display transition-all cursor-pointer ${
                              on
                                ? 'border-[rgb(var(--color-primary))] bg-[rgb(var(--color-primary))] text-white shadow font-bold'
                                : 'border-[rgb(var(--c-border))] surface2 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                            }`}
                          >
                            <span className="text-xs">{spd.short}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[rgb(var(--c-border))]/40">
                      <label className="flex items-center justify-between p-2 rounded-xl surface border border-[rgb(var(--c-border))]/60 cursor-pointer">
                        <span className="font-display text-[11px] font-bold">إضاءة الكلمات المقروءة</span>
                        <input
                          type="checkbox"
                          checked={settings.readingHighlight ?? true}
                          onChange={e => update({ readingHighlight: e.target.checked })}
                          className="w-3.5 h-3.5 accent-[rgb(var(--color-primary))] cursor-pointer"
                        />
                      </label>

                      <div className="flex items-center justify-between p-2 rounded-xl surface border border-[rgb(var(--c-border))]/60">
                        <label className="flex items-center gap-2 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={settings.revealSfx ?? false}
                            onChange={e => update({ revealSfx: e.target.checked })}
                            className="w-3.5 h-3.5 accent-[rgb(var(--color-primary))] cursor-pointer"
                          />
                          <span className="font-display text-[11px] font-bold">نغمة ظهور السؤال</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            playSfx('reveal-choice:0');
                            setTimeout(() => playSfx('reveal-choice:1'), 220);
                            setTimeout(() => playSfx('reveal-choice:2'), 440);
                          }}
                          className="px-2 py-0.5 text-[10px] rounded-lg surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--color-primary))] font-bold cursor-pointer flex items-center gap-1"
                        >
                          <Icon name="Volume2" size={11} /> تجربة
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Accessibility Options */}
              <div className="surface2 p-4 rounded-2xl border border-[rgb(var(--c-border))] space-y-3">
                <div className="grid sm:grid-cols-3 gap-2">
                  <label className="flex items-center justify-between p-3 rounded-xl surface border border-[rgb(var(--c-border))] cursor-pointer">
                    <span className="font-display text-xs font-bold">تباين فائق</span>
                    <input
                      type="checkbox"
                      checked={settings.highContrast}
                      onChange={e => update({ highContrast: e.target.checked })}
                      className="w-4 h-4 accent-[rgb(var(--color-primary))] cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between p-3 rounded-xl surface border border-[rgb(var(--c-border))] cursor-pointer">
                    <span className="font-display text-xs font-bold">تقليل الحركة</span>
                    <input
                      type="checkbox"
                      checked={settings.reduceMotion}
                      onChange={e => update({ reduceMotion: e.target.checked })}
                      className="w-4 h-4 accent-[rgb(var(--color-primary))] cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between p-3 rounded-xl surface border border-[rgb(var(--c-border))] cursor-pointer">
                    <span className="font-display text-xs font-bold">أزرار إجابة كبيرة</span>
                    <input
                      type="checkbox"
                      checked={settings.largeButtons}
                      onChange={e => update({ largeButtons: e.target.checked })}
                      className="w-4 h-4 accent-[rgb(var(--color-primary))] cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              {/* Question Bank Tools Shortcut (Advanced Tab Only) */}
              <div className="surface2 p-4 rounded-2xl border border-[rgb(var(--c-border))] space-y-2.5">
                <div className="text-xs font-display font-black text-[rgb(var(--c-muted))] flex items-center gap-1.5">
                  <Icon name="Database" size={15} className="text-[rgb(var(--color-primary))]" />
                  <span>أدوات بنك الأسئلة (الاستيراد الجماعي والتغطية والتصدير)</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      closeSettings();
                      nav('/bank');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[rgb(var(--color-primary))] text-white font-display text-xs font-black flex items-center gap-1.5 cursor-pointer hover:brightness-110 transition-colors"
                  >
                    <Icon name="Database" size={14} />
                    <span>فتح بنك الأسئلة وإدارته</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleBankOnlyExport}
                    className="px-3.5 py-2 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-[rgb(var(--color-primary))] font-display text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Icon name="Download" size={14} />
                    <span>تصدير البنك فقط (JSON)</span>
                  </button>
                  {backupMsg && (
                    <span className="font-display text-xs font-bold text-emerald-400 tabular-nums">
                      {backupMsg}
                    </span>
                  )}
                </div>
                <DeferredNoticesBadge compact className="pt-1" />
              </div>
            </>
          )}
        </div>

        {/* Collapsible Bottom Error Diagnostics & Bug Report Window */}
        {diagOpen && (
          <div className="px-4 py-3 bg-[rgb(var(--c-surface))] border-t border-[rgb(var(--c-border))] space-y-2.5 shrink-0 max-h-80 flex flex-col">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Icon name="AlertCircle" size={16} className="text-amber-400 shrink-0" />
                <span className="font-display text-xs sm:text-sm font-black text-[rgb(var(--c-text))]">
                  الإبلاغ عن خطأ وتفاصيل التشخيص ({capturedErrors.length})
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyBugReport}
                  className="px-3 py-1.5 rounded-xl bg-[rgb(var(--color-primary))] text-white font-display text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm hover:opacity-95"
                >
                  <Icon name={copiedReport ? 'Check' : 'Copy'} size={13} />
                  <span>{copiedReport ? 'تم النسخ!' : 'نسخ التقرير للإصلاح'}</span>
                </button>
                {capturedErrors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => clearCapturedErrors()}
                    title="مسح السجل"
                    className="px-2.5 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-rose-400 font-display text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Icon name="Trash2" size={13} />
                    <span>مسح</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDiagOpen(false)}
                  className="w-7 h-7 rounded-xl surface2 flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer"
                >
                  <Icon name="X" size={14} />
                </button>
              </div>
            </div>

            {/* User Bug Description Form */}
            <div className="p-2.5 rounded-xl surface2 border border-[rgb(var(--c-border))] space-y-2 shrink-0">
              <div className="flex items-center gap-2">
                <select
                  value={bugArea}
                  onChange={e => setBugArea(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg surface border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-text))] outline-none"
                >
                  <option value="">مكان المشكلة (الصفحة الحالية تلقائياً)</option>
                  <option value="توليد أو استخراج الأسئلة">توليد أو استخراج الأسئلة</option>
                  <option value="ساحة الأبطال">ساحة الأبطال</option>
                  <option value="الألعاب والمسابقات">الألعاب والمسابقات</option>
                  <option value="الاختبار الشهري">الاختبار الشهري</option>
                  <option value="الاختبارات المحفوظة والبنك">الاختبارات المحفوظة والبنك</option>
                  <option value="الصوت والمؤثرات">الصوت والمؤثرات</option>
                  <option value="التصميم أو العرض">التصميم أو العرض</option>
                </select>
                <button
                  type="button"
                  onClick={handleSaveManualReport}
                  disabled={!bugDescription.trim()}
                  className="px-3 py-1.5 rounded-lg surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-[rgb(var(--color-primary))] font-display text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:pointer-events-none shrink-0"
                >
                  <Icon name={savedNotice ? 'Check' : 'Plus'} size={13} />
                  <span>{savedNotice ? 'تم الحفظ' : 'حفظ البلاغ'}</span>
                </button>
              </div>
              <textarea
                rows={2}
                value={bugDescription}
                onChange={e => setBugDescription(e.target.value)}
                placeholder="صف الخطأ أو المشكلة هنا (مثال: عند الضغط على زر كذا يحدث كذا...) ثم اضغط «نسخ التقرير للإصلاح»..."
                className="w-full px-2.5 py-1.5 rounded-lg surface border border-[rgb(var(--c-border))] font-display text-xs text-[rgb(var(--c-text))] placeholder:text-[rgb(var(--c-muted))] resize-none outline-none focus:border-[rgb(var(--color-primary))]"
              />
            </div>

            <div className="overflow-y-auto space-y-1.5 pr-0.5 text-right flex-1 min-h-0">
              {capturedErrors.length === 0 ? (
                <div className="p-2.5 rounded-xl surface2 border border-[rgb(var(--c-border))] font-display text-xs font-bold text-[rgb(var(--c-muted))] text-center">
                  لا توجد أخطاء تقنية مسجلة تلقائياً. اكتب وصف مشكلتك بالأعلى واضغط «نسخ التقرير للإصلاح».
                </div>
              ) : (
                capturedErrors.map(err => (
                  <div
                    key={err.id}
                    className={`p-2.5 rounded-xl surface2 space-y-1 text-xs border ${
                      err.source === 'manual' ? 'border-amber-500/40' : 'border-rose-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-[rgb(var(--c-muted))]">
                      <span>
                        [{err.source === 'manual' ? 'بلاغ يدوي' : err.source}] · {err.route}
                        {err.count > 1 ? ` · تكرر ${err.count} مرات` : ''}
                      </span>
                      <span dir="ltr">{new Date(err.timestamp).toLocaleTimeString('en-GB')}</span>
                    </div>
                    <div
                      className={`text-[11px] break-words select-text ${
                        err.source === 'manual' ? 'font-display font-bold text-amber-200' : 'font-mono text-rose-300'
                      }`}
                      dir="auto"
                    >
                      {err.message}
                    </div>
                    {err.details && (
                      <div className="text-[10px] text-[rgb(var(--c-muted))] font-display font-bold">
                        {err.details}
                      </div>
                    )}
                    {err.stack && (
                      <pre className="text-[10px] text-[rgb(var(--c-muted))] whitespace-pre-wrap break-words font-mono opacity-80 select-text" dir="ltr">
                        {err.stack}
                      </pre>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div className="p-4 bg-[rgb(var(--c-surface2))] border-t border-[rgb(var(--c-border))] flex items-center justify-between gap-3 flex-wrap shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setDiagOpen(v => !v)}
              className="px-3 py-2 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] font-display text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Icon name="AlertCircle" size={14} />
              <span>الإبلاغ وتشخيص الأخطاء</span>
            </button>

            <button
              type="button"
              onClick={handleHardUpdateAndClearCache}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm transition-transform active:scale-95"
              title="تفريغ الكاش وتحديث التطبيق فوراً بدون انتظار"
            >
              <Icon name="RefreshCw" size={14} className="animate-spin" style={{ animationDuration: '4s' }} />
              <span>تحديث التطبيق وتفريغ الكاش</span>
            </button>
          </div>

          <Btn onClick={closeSettings} size="md" className="gap-2">
            <Icon name="Check" size={18} /> حفظ وإغلاق
          </Btn>
        </div>
      </div>
    </div>
  );
}
