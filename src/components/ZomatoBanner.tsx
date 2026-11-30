import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import userCafeBannerBg from '../assets/images/user_cafe_banner_original.jpg';
import {
  CUSTOM_BANNER_UPDATED_EVENT,
  CustomBannerConfig,
  fetchCustomBanner,
  loadCachedCustomBanner,
} from '../services/customBannerService';

interface ZomatoBannerProps {
  onExploreClick?: () => void;
  previewConfig?: CustomBannerConfig;
}

export const ZomatoBanner: React.FC<ZomatoBannerProps> = ({ previewConfig }) => {
  const [banner, setBanner] = useState<CustomBannerConfig>(() =>
    previewConfig || loadCachedCustomBanner()
  );
  const [mediaError, setMediaError] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(true);

  useEffect(() => {
    if (previewConfig) {
      setBanner(previewConfig);
      setMediaError(false);
      return;
    }

    let active = true;
    fetchCustomBanner().then((loaded) => {
      if (active) {
        setBanner(loaded);
        setMediaError(false);
      }
    });

    const handleUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<CustomBannerConfig>;
      if (customEvent?.detail) {
        setBanner(customEvent.detail);
        setMediaError(false);
      } else {
        fetchCustomBanner().then((loaded) => {
          if (active) {
            setBanner(loaded);
            setMediaError(false);
          }
        });
      }
    };

    const handleStorage = () => {
      setBanner(loadCachedCustomBanner());
      setMediaError(false);
    };

    window.addEventListener(CUSTOM_BANNER_UPDATED_EVENT, handleUpdated);
    window.addEventListener('storage', handleStorage);
    return () => {
      active = false;
      window.removeEventListener(CUSTOM_BANNER_UPDATED_EVENT, handleUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, [previewConfig]);

  const effectiveMediaType =
    !mediaError && banner.mediaUrl && (banner.mediaType === 'image' || banner.mediaType === 'video')
      ? banner.mediaType
      : 'default';

  const showOverlay = effectiveMediaType === 'default' || banner.showTextOverlay;

  return (
    <section className="w-full pt-3 pb-1 max-w-full overflow-hidden">
      <div className="relative overflow-hidden rounded-2xl bg-stone-900 text-white min-h-[168px] sm:min-h-[220px] flex items-end p-5 sm:p-7 border border-stone-200/40 shadow-sm">
        {/* Background Image or Video Layer */}
        <div className="absolute inset-0 z-0">
          {effectiveMediaType === 'video' ? (
            <video
              key={banner.mediaUrl}
              src={banner.mediaUrl}
              autoPlay
              muted={isMuted}
              loop
              playsInline
              preload="metadata"
              onError={() => setMediaError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <img
              src={effectiveMediaType === 'image' ? banner.mediaUrl : userCafeBannerBg}
              alt={banner.titleText || 'Friends 4 Ever Coffee Cafe'}
              referrerPolicy="no-referrer"
              onError={() => {
                if (effectiveMediaType === 'image') setMediaError(true);
              }}
              className={`w-full h-full object-cover ${
                effectiveMediaType === 'default' ? 'object-[center_55%]' : 'object-center'
              }`}
            />
          )}

          {showOverlay && (
            <>
              <div className="absolute inset-0 bg-gradient-to-r from-stone-950/90 via-stone-950/60 to-stone-950/25 pointer-events-none" />
              <div className="absolute inset-0 bg-gradient-to-t from-stone-950/80 via-transparent to-transparent pointer-events-none" />
            </>
          )}
        </div>

        {/* Video Audio Toggle (shown only when a custom video is playing) */}
        {effectiveMediaType === 'video' && (
          <button
            type="button"
            onClick={() => setIsMuted((prev) => !prev)}
            className="absolute top-3 right-3 z-20 min-h-[36px] min-w-[36px] px-2.5 py-1.5 rounded-xl bg-stone-950/70 hover:bg-stone-950/90 text-white border border-white/20 backdrop-blur-sm flex items-center gap-1.5 text-[11px] font-semibold transition-colors cursor-pointer"
            aria-label={isMuted ? 'Unmute banner video' : 'Mute banner video'}
            title={isMuted ? 'Unmute audio' : 'Mute audio'}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isMuted ? 'Muted' : 'Sound On'}</span>
          </button>
        )}

        {/* Banner Editorial Content */}
        {showOverlay && (
          <div className="relative z-10 w-full flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="max-w-xl">
              {banner.kickerText.trim() && (
                <p className="text-[11px] font-semibold tracking-wider uppercase text-amber-300/95 mb-1">
                  {banner.kickerText}
                </p>
              )}
              {banner.titleText.trim() && (
                <h2 className="text-2xl sm:text-3xl font-bold font-display tracking-tight text-white leading-tight [text-wrap:balance]">
                  {banner.titleText}
                </h2>
              )}
              {banner.subtitleText.trim() && (
                <p className="text-xs sm:text-sm text-stone-200/95 font-normal max-w-lg mt-1.5 leading-relaxed">
                  {banner.subtitleText}
                </p>
              )}
            </div>

            {(banner.hoursLabel.trim() || banner.hoursValue.trim()) && (
              <div className="hidden sm:flex items-center gap-3 text-xs font-medium text-stone-200 bg-stone-950/60 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/15 shrink-0">
                {banner.hoursLabel.trim() && <span>{banner.hoursLabel}</span>}
                {banner.hoursLabel.trim() && banner.hoursValue.trim() && (
                  <span aria-hidden="true" className="text-stone-500">·</span>
                )}
                {banner.hoursValue.trim() && (
                  <span className="tabular-nums font-semibold text-white">
                    {banner.hoursValue}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export default ZomatoBanner;
