import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  RotateCcw,
  Save,
  Upload,
} from 'lucide-react';
import ZomatoBanner from './ZomatoBanner';
import {
  BannerMediaType,
  CustomBannerConfig,
  DEFAULT_BANNER_CONFIG,
  detectMediaTypeFromUrl,
  fetchCustomBanner,
  resetCustomBannerConfig,
  saveCustomBannerConfig,
  uploadBannerMediaFile,
} from '../services/customBannerService';

export const OwnerCustomBannerPanel: React.FC = () => {
  const [draft, setDraft] = useState<CustomBannerConfig>({ ...DEFAULT_BANNER_CONFIG });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [urlInput, setUrlInput] = useState<string>('');
  const [urlMediaType, setUrlMediaType] = useState<'image' | 'video'>('image');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    fetchCustomBanner()
      .then((loaded) => {
        if (!active) return;
        setDraft(loaded);
        if (loaded.mediaType !== 'default' && loaded.mediaUrl) {
          setUrlInput(loaded.mediaUrl.startsWith('/api/banner-media/') ? '' : loaded.mediaUrl);
          setUrlMediaType(loaded.mediaType === 'video' ? 'video' : 'image');
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setIsUploading(true);

    try {
      const uploadRes = await uploadBannerMediaFile(file);
      if (!uploadRes.success || !uploadRes.mediaUrl || !uploadRes.mediaType) {
        setErrorMessage(uploadRes.error || 'Media upload failed.');
        return;
      }

      const nextBanner: CustomBannerConfig = {
        ...draft,
        mediaType: uploadRes.mediaType,
        mediaUrl: uploadRes.mediaUrl,
        mediaFilename: uploadRes.mediaFilename || '',
        updatedAt: new Date().toISOString(),
      };

      const saveRes = await saveCustomBannerConfig(nextBanner);
      if (!saveRes.success || !saveRes.banner) {
        setDraft(nextBanner);
        setErrorMessage(saveRes.error || 'Uploaded file save nahi ho paya.');
        return;
      }

      setDraft(saveRes.banner);
      setUrlInput('');
      setStatusMessage(
        uploadRes.mediaType === 'video'
          ? 'Video upload aur publish ho gaya! Ab yeh main banner me live chal raha hai.'
          : 'Image upload aur publish ho gayi! Ab yeh main banner me live dikh rahi hai.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleApplyUrl = async () => {
    const cleanUrl = urlInput.trim();
    if (!cleanUrl) {
      setErrorMessage('Pehle Image ya Video ka direct URL enter karein.');
      return;
    }
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setErrorMessage('URL https:// ya http:// se start hona chahiye.');
      return;
    }

    const detected = detectMediaTypeFromUrl(cleanUrl) || urlMediaType;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSaving(true);
    try {
      const nextBanner: CustomBannerConfig = {
        ...draft,
        mediaType: detected,
        mediaUrl: cleanUrl,
        mediaFilename: '',
        updatedAt: new Date().toISOString(),
      };
      const res = await saveCustomBannerConfig(nextBanner);
      if (!res.success || !res.banner) {
        setErrorMessage(res.error || 'Media URL save nahi ho saka.');
        return;
      }
      setDraft(res.banner);
      setStatusMessage(
        `Custom ${detected === 'video' ? 'video' : 'image'} URL banner me save aur live ho gaya.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveDetails = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSaving(true);
    try {
      const res = await saveCustomBannerConfig(draft);
      if (!res.success || !res.banner) {
        setErrorMessage(res.error || 'Banner settings save nahi ho sakin.');
        return;
      }
      setDraft(res.banner);
      setStatusMessage('Banner settings MongoDB me save ho gayin aur homepage par live hain.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleOverlay = async () => {
    const nextValue = !draft.showTextOverlay;
    const nextBanner = { ...draft, showTextOverlay: nextValue };
    setDraft(nextBanner);
    setErrorMessage(null);
    setStatusMessage(null);
    const res = await saveCustomBannerConfig(nextBanner);
    if (res.success && res.banner) {
      setDraft(res.banner);
      setStatusMessage(
        nextValue
          ? 'Banner text overlay ON kar diya gaya hai.'
          : 'Banner text overlay OFF kar diya gaya hai (sirf uploaded image/video dikhega).'
      );
    }
  };

  const handleResetDefault = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setIsResetting(true);
    try {
      const res = await resetCustomBannerConfig();
      if (!res.success || !res.banner) {
        setErrorMessage(res.error || 'Default banner restore nahi ho saka.');
        return;
      }
      setDraft(res.banner);
      setUrlInput('');
      setConfirmReset(false);
      setStatusMessage('Original Friends 4 Ever Coffee Cafe banner wapas set ho gaya hai.');
    } finally {
      setIsResetting(false);
    }
  };

  const activeMediaBadgeLabel: Record<BannerMediaType, string> = {
    default: 'Default Cafe Photo',
    image: 'Custom Image Active',
    video: 'Custom Video Active',
  };

  return (
    <div className="space-y-5">
      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs font-medium text-rose-800">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs font-medium text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-emerald-700 hover:text-emerald-900 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live Preview Card */}
      <section className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-stone-900">Live Homepage Banner Preview</h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Jo image ya video aap yahan upload karenge woh customers ko sabse upar isi tarah dikhega
            </p>
          </div>
          <span className="text-xs font-semibold text-stone-600 tabular-nums">
            {activeMediaBadgeLabel[draft.mediaType]}
          </span>
        </div>

        {isLoading ? (
          <div className="h-44 rounded-2xl bg-stone-100 animate-pulse flex items-center justify-center text-xs text-stone-500">
            Loading current banner...
          </div>
        ) : (
          <div className="bg-stone-50 border border-stone-200/80 rounded-2xl p-2 sm:p-3">
            <ZomatoBanner previewConfig={draft} />
          </div>
        )}
      </section>

      {/* Media Upload & URL Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Upload Image / Video Box */}
        <section className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-stone-900">
                Upload Image or Video
              </h3>
              <p className="text-xs text-stone-500 mt-0.5">
                JPG, PNG, WebP, GIF photo ya MP4, WebM, MOV video (Max 45 MB)
              </p>
            </div>
            <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              {draft.mediaType === 'video' ? (
                <Film className="w-4 h-4" />
              ) : (
                <ImageIcon className="w-4 h-4" />
              )}
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,video/ogg"
            onChange={handleFileSelect}
            className="hidden"
          />

          <div className="border-2 border-dashed border-stone-200 hover:border-rose-300 rounded-2xl p-5 bg-stone-50/70 text-center space-y-3 transition-colors">
            <p className="text-xs font-medium text-stone-700">
              Gallery ya computer se apna banner photo ya promo video select karein
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>Choose Image or Video</span>
                  </>
                )}
              </button>

              {draft.mediaType !== 'default' && (
                confirmReset ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={handleResetDefault}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {isResetting ? 'Resetting...' : 'Yes, Reset Default'}
                    </button>
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-800 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Default</span>
                  </button>
                )
              )}
            </div>
          </div>

          {/* Direct URL Alternative */}
          <div className="pt-2 border-t border-stone-100 space-y-2.5">
            <label className="block text-xs font-bold text-stone-800">
              Ya Direct Image / Video Link Paste Karein
            </label>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Link2 className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setUrlInput(nextVal);
                    const detected = detectMediaTypeFromUrl(nextVal);
                    if (detected) setUrlMediaType(detected);
                  }}
                  placeholder="https://example.com/banner.mp4 or .jpg"
                  className="w-full min-h-[40px] pl-8 pr-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200 shrink-0">
                <button
                  type="button"
                  onClick={() => setUrlMediaType('image')}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    urlMediaType === 'image'
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Image
                </button>
                <button
                  type="button"
                  onClick={() => setUrlMediaType('video')}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    urlMediaType === 'video'
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Video
                </button>
              </div>

              <button
                type="button"
                disabled={isSaving}
                onClick={handleApplyUrl}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                Apply URL
              </button>
            </div>
          </div>
        </section>

        {/* Text & Overlay Customization Form */}
        <form
          onSubmit={handleSaveDetails}
          className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-stone-900">
                Banner Text &amp; Overlay
              </h3>
              <p className="text-xs text-stone-500 mt-0.5">
                Poster image ya video me pehle se text ho toh overlay OFF kar sakte hain
              </p>
            </div>

            <button
              type="button"
              onClick={handleToggleOverlay}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                draft.showTextOverlay
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  : 'bg-stone-100 border-stone-200 text-stone-700 hover:bg-stone-200'
              }`}
            >
              {draft.showTextOverlay ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Text Overlay ON</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Text Overlay OFF</span>
                </>
              )}
            </button>
          </div>

          <div className={`space-y-3 ${!draft.showTextOverlay && draft.mediaType !== 'default' ? 'opacity-50' : ''}`}>
            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Top Line (Location / Tagline)
              </label>
              <input
                type="text"
                maxLength={120}
                value={draft.kickerText}
                onChange={(e) => setDraft({ ...draft, kickerText: e.target.value })}
                placeholder="Chandpur · 100% Pure Veg · Dine-in & Takeaway"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Main Banner Heading
              </label>
              <input
                type="text"
                maxLength={120}
                value={draft.titleText}
                onChange={(e) => setDraft({ ...draft, titleText: e.target.value })}
                placeholder="Friends 4 Ever Coffee Cafe"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1">
                Description / Offer Message
              </label>
              <textarea
                rows={2}
                maxLength={240}
                value={draft.subtitleText}
                onChange={(e) => setDraft({ ...draft, subtitleText: e.target.value })}
                placeholder="Handcrafted coffee, stone-baked pizzas, crispy burgers..."
                className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 resize-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Timing Label
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.hoursLabel}
                  onChange={(e) => setDraft({ ...draft, hoursLabel: e.target.value })}
                  placeholder="Open Daily"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Timing Hours
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.hoursValue}
                  onChange={(e) => setDraft({ ...draft, hoursValue: e.target.value })}
                  placeholder="10 AM – 10 PM"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 focus:bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="submit"
              disabled={isSaving || isUploading}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save &amp; Publish Banner</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default OwnerCustomBannerPanel;
