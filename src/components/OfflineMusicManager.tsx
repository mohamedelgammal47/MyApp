import { useState } from 'react';
import { useAudio } from '../store';
import { APP_AUDIO_FILES, clearAllCachedAudio, formatAudioBytes } from '../lib/offlineAudio';
import { Icon, Spinner } from './ui';

export default function OfflineMusicManager() {
  const {
    cachedTrackIds,
    refreshCachedAudio,
    cachedAudioTotalSize,
    downloadingAllAudio,
    audioDownloadProgress,
    audioDownloadStatusMsg,
    downloadAllOfflineAudio,
    isAllAudioCached,
    cachedAudioCount,
    totalAudioCount,
  } = useAudio();
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const musicTracks = APP_AUDIO_FILES.filter((a) => a.category === 'music');
  const sfxTracks = APP_AUDIO_FILES.filter((a) => a.category === 'sfx');
  const praiseTracks = APP_AUDIO_FILES.filter((a) => a.category === 'praise');

  const cachedMusic = musicTracks.filter((a) => cachedTrackIds.includes(a.id)).length;
  const cachedSfx = sfxTracks.filter((a) => cachedTrackIds.includes(a.id)).length;
  const cachedPraise = praiseTracks.filter((a) => cachedTrackIds.includes(a.id)).length;

  const handleClearAll = async () => {
    await clearAllCachedAudio();
    await refreshCachedAudio();
    setConfirmClear(false);
    setLocalMsg('تم تفريغ الذاكرة المحلية لجميع الملفات الصوتية بنجاح.');
    setTimeout(() => setLocalMsg(null), 3000);
  };

  const percent =
    totalAudioCount > 0 && audioDownloadProgress
      ? Math.round((audioDownloadProgress.current / audioDownloadProgress.total) * 100)
      : totalAudioCount > 0
      ? Math.round((cachedAudioCount / totalAudioCount) * 100)
      : 0;

  const statusText = localMsg || audioDownloadStatusMsg;

  return (
    <div className="surface2 p-3.5 rounded-2xl border border-[rgb(var(--c-border))] space-y-3">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[rgb(var(--color-primary))]/15 text-[rgb(var(--color-primary))]">
              <Icon name="HardDrive" size={16} />
            </span>
            <span className="font-display text-xs sm:text-sm font-bold truncate">
              تحميل الصوتيات محلياً (أوفلاين بلا استهلاك بيانات)
            </span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                isAllAudioCached
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                  : cachedAudioCount > 0
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  : 'bg-blue-500/15 border-blue-500/30 text-blue-400'
              }`}
            >
              {isAllAudioCached
                ? 'أوفلاين 100%'
                : cachedAudioCount > 0
                ? 'جزئي'
                : 'توليد رقمي (0 بيانات)'}
            </span>
          </div>
        </div>

        {/* Action Button & Clear */}
        <div className="flex items-center gap-2 shrink-0">
          {confirmClear ? (
            <div className="flex items-center gap-1.5 bg-red-500/10 p-1 rounded-xl border border-red-500/30">
              <span className="text-[11px] text-red-400 font-bold px-1">حذف الصوتيات المحفوظة؟</span>
              <button
                type="button"
                onClick={handleClearAll}
                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
              >
                نعم
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-1 text-[11px] font-bold rounded-lg surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={downloadAllOfflineAudio}
                disabled={downloadingAllAudio || isAllAudioCached}
                className={`px-3.5 py-2 text-xs font-display font-bold rounded-xl border flex items-center gap-1.5 transition-all cursor-pointer shadow-sm ${
                  isAllAudioCached
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400 cursor-default'
                    : downloadingAllAudio
                    ? 'bg-[rgb(var(--color-primary))]/20 border-[rgb(var(--color-primary))]/40 text-[rgb(var(--c-text))] cursor-wait'
                    : 'bg-[rgb(var(--color-primary))] hover:brightness-110 text-white border-transparent active:scale-95'
                }`}
              >
                {downloadingAllAudio ? (
                  <>
                    <Spinner size="sm" />
                    <span>جارٍ الحفظ محلياً...</span>
                  </>
                ) : isAllAudioCached ? (
                  <>
                    <Icon name="CheckCircle" size={15} />
                    <span>محفوظة أوفلاين بالكامل ({formatAudioBytes(cachedAudioTotalSize)})</span>
                  </>
                ) : (
                  <>
                    <Icon name="Download" size={15} />
                    <span>
                      {cachedAudioCount > 0
                        ? `استكمال التنزيل (${cachedAudioCount}/${totalAudioCount})`
                        : `تنزيل كل صوتيات التطبيق (${totalAudioCount} ملفاً)`}
                    </span>
                  </>
                )}
              </button>

              {cachedAudioCount > 0 && !downloadingAllAudio && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="p-2 text-xs rounded-xl border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-red-400 hover:border-red-500/30 hover:bg-red-500/10 transition-all cursor-pointer"
                  title="حذف الصوتيات المحفوظة لتفريغ مساحة الذاكرة"
                >
                  <Icon name="Trash2" size={15} />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Category Breakdown Badges */}
      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[rgb(var(--c-border))]/50 text-[10.5px]">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg surface border border-[rgb(var(--c-border))]">
          <span>🎵 الموسيقى:</span>
          <span className={`font-bold ${cachedMusic === musicTracks.length ? 'text-emerald-400' : 'text-amber-400'}`}>
            {cachedMusic}/{musicTracks.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg surface border border-[rgb(var(--c-border))]">
          <span>🔔 المؤثرات الصوتية:</span>
          <span className={`font-bold ${cachedSfx === sfxTracks.length ? 'text-emerald-400' : 'text-amber-400'}`}>
            {cachedSfx}/{sfxTracks.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg surface border border-[rgb(var(--c-border))]">
          <span>🎙️ التعليقات التشجيعية:</span>
          <span className={`font-bold ${cachedPraise === praiseTracks.length ? 'text-emerald-400' : 'text-amber-400'}`}>
            {cachedPraise}/{praiseTracks.length}
          </span>
        </div>

        {cachedAudioTotalSize > 0 && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] mr-auto">
            <span>💾 الذاكرة:</span>
            <span className="font-bold text-[rgb(var(--c-text))]">{formatAudioBytes(cachedAudioTotalSize)}</span>
          </div>
        )}
      </div>

      {/* Real-time downloading progress bar */}
      {downloadingAllAudio && audioDownloadProgress && (
        <div className="space-y-1.5 p-2.5 rounded-xl bg-[rgb(var(--color-primary))]/10 border border-[rgb(var(--color-primary))]/20 animate-fadein">
          <div className="flex items-center justify-between text-[11px] text-[rgb(var(--color-primary))] font-bold">
            <span className="truncate flex items-center gap-1.5">
              <Spinner size="sm" />
              <span>جارٍ حفظ: {audioDownloadProgress.name}</span>
            </span>
            <span className="shrink-0 font-mono">
              {audioDownloadProgress.current} / {audioDownloadProgress.total} ({percent}%)
            </span>
          </div>
          <div className="w-full bg-[rgb(var(--c-border))] rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-[rgb(var(--color-primary))] h-full rounded-full transition-all duration-300"
              style={{ width: `${(audioDownloadProgress.current / audioDownloadProgress.total) * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* Completion status notification */}
      {statusText && !downloadingAllAudio && (
        <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-400 font-bold flex items-center gap-2 animate-fadein">
          <Icon name="CheckCircle" size={14} className="shrink-0" />
          <span className="truncate">{statusText}</span>
        </div>
      )}
    </div>
  );
}
