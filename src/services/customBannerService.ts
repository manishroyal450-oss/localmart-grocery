export type BannerMediaType = 'default' | 'image' | 'video';

export interface CustomBannerConfig {
  mediaType: BannerMediaType;
  mediaUrl: string;
  mediaFilename?: string;
  showTextOverlay: boolean;
  kickerText: string;
  titleText: string;
  subtitleText: string;
  hoursLabel: string;
  hoursValue: string;
  updatedAt: string;
}

export const CUSTOM_BANNER_UPDATED_EVENT = 'custom-banner-updated';
const CUSTOM_BANNER_CACHE_KEY = 'friends4ever_custom_banner_v1';

export const DEFAULT_BANNER_CONFIG: CustomBannerConfig = {
  mediaType: 'default',
  mediaUrl: '',
  mediaFilename: '',
  showTextOverlay: true,
  kickerText: 'Chandpur · 100% Pure Veg · Dine-in & Takeaway',
  titleText: 'Friends 4 Ever Coffee Cafe',
  subtitleText:
    'Handcrafted coffee, stone-baked pizzas, crispy burgers, thick shakes & fresh cafe bites made to order.',
  hoursLabel: 'Open Daily',
  hoursValue: '10 AM – 10 PM',
  updatedAt: new Date(0).toISOString(),
};

function sanitizeBannerConfig(raw: any): CustomBannerConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BANNER_CONFIG };
  }
  const mediaType: BannerMediaType =
    raw.mediaType === 'image' || raw.mediaType === 'video' ? raw.mediaType : 'default';
  return {
    mediaType,
    mediaUrl: mediaType === 'default' ? '' : String(raw.mediaUrl || '').trim(),
    mediaFilename: raw.mediaFilename ? String(raw.mediaFilename).trim() : '',
    showTextOverlay:
      typeof raw.showTextOverlay === 'boolean' ? raw.showTextOverlay : true,
    kickerText:
      typeof raw.kickerText === 'string'
        ? raw.kickerText
        : DEFAULT_BANNER_CONFIG.kickerText,
    titleText:
      typeof raw.titleText === 'string'
        ? raw.titleText
        : DEFAULT_BANNER_CONFIG.titleText,
    subtitleText:
      typeof raw.subtitleText === 'string'
        ? raw.subtitleText
        : DEFAULT_BANNER_CONFIG.subtitleText,
    hoursLabel:
      typeof raw.hoursLabel === 'string'
        ? raw.hoursLabel
        : DEFAULT_BANNER_CONFIG.hoursLabel,
    hoursValue:
      typeof raw.hoursValue === 'string'
        ? raw.hoursValue
        : DEFAULT_BANNER_CONFIG.hoursValue,
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
  };
}

export function loadCachedCustomBanner(): CustomBannerConfig {
  try {
    const raw = localStorage.getItem(CUSTOM_BANNER_CACHE_KEY);
    if (!raw) return { ...DEFAULT_BANNER_CONFIG };
    return sanitizeBannerConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_BANNER_CONFIG };
  }
}

function saveCachedCustomBanner(banner: CustomBannerConfig): void {
  try {
    localStorage.setItem(CUSTOM_BANNER_CACHE_KEY, JSON.stringify(banner));
  } catch {
    // ignore storage quota issues
  }
}

export function emitCustomBannerUpdated(banner: CustomBannerConfig): void {
  saveCachedCustomBanner(banner);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CUSTOM_BANNER_UPDATED_EVENT, { detail: banner }));
  }
}

function resolveFileMimeType(file: File): string {
  const rawType = (file.type || '').toLowerCase().trim();
  if (rawType && rawType !== 'application/octet-stream') {
    return rawType === 'video/x-m4v' ? 'video/mp4' : rawType;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    ogv: 'video/ogg',
  };
  return map[ext] || '';
}

export function detectMediaTypeFromUrl(url: string): 'image' | 'video' | null {
  const clean = url.trim().toLowerCase().split('?')[0].split('#')[0];
  if (/\.(mp4|webm|mov|ogv|m4v)$/.test(clean)) return 'video';
  if (/\.(jpg|jpeg|png|webp|gif|avif)$/.test(clean)) return 'image';
  return null;
}

export async function fetchCustomBanner(): Promise<CustomBannerConfig> {
  try {
    const res = await fetch('/api/custom-banner', { cache: 'no-store' });
    if (!res.ok) return loadCachedCustomBanner();
    const data = await res.json();
    const banner = sanitizeBannerConfig(data?.banner);
    saveCachedCustomBanner(banner);
    return banner;
  } catch {
    return loadCachedCustomBanner();
  }
}

export async function uploadBannerMediaFile(file: File): Promise<{
  success: boolean;
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
  mediaFilename?: string;
  error?: string;
}> {
  const mime = resolveFileMimeType(file);
  if (!mime) {
    return {
      success: false,
      error: 'Sirf JPG, PNG, WebP, GIF image ya MP4, WebM, MOV video upload karein.',
    };
  }
  if (file.size > 45 * 1024 * 1024) {
    return {
      success: false,
      error: 'File size 45 MB se kam honi chahiye.',
    };
  }

  try {
    const res = await fetch('/api/custom-banner/upload', {
      method: 'POST',
      headers: {
        'Content-Type': mime,
        'X-File-Mime': mime,
      },
      body: file,
    });
    const payload = await res.json();
    if (!res.ok || !payload?.success) {
      return {
        success: false,
        error: payload?.error || 'Media upload failed. Please try again.',
      };
    }
    return {
      success: true,
      mediaType: payload.mediaType,
      mediaUrl: payload.mediaUrl,
      mediaFilename: payload.mediaFilename,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to upload banner media.',
    };
  }
}

export async function saveCustomBannerConfig(
  banner: Partial<CustomBannerConfig>
): Promise<{ success: boolean; banner?: CustomBannerConfig; error?: string }> {
  try {
    const res = await fetch('/api/custom-banner', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(banner),
    });
    const payload = await res.json();
    if (!res.ok || !payload?.success) {
      return {
        success: false,
        error: payload?.error || 'Failed to save custom banner.',
      };
    }
    const saved = sanitizeBannerConfig(payload.banner);
    emitCustomBannerUpdated(saved);
    return { success: true, banner: saved };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to save custom banner to MongoDB.',
    };
  }
}

export async function resetCustomBannerConfig(): Promise<{
  success: boolean;
  banner?: CustomBannerConfig;
  error?: string;
}> {
  try {
    const res = await fetch('/api/custom-banner', { method: 'DELETE' });
    const payload = await res.json();
    if (!res.ok || !payload?.success) {
      return {
        success: false,
        error: payload?.error || 'Failed to reset custom banner.',
      };
    }
    const reset = sanitizeBannerConfig(payload.banner);
    emitCustomBannerUpdated(reset);
    return { success: true, banner: reset };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reset banner.',
    };
  }
}
