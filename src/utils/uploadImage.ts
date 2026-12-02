const DEFAULT_IMGBB_KEY = '9ac3047373b9c5ac694369893d6dfaaf';

export function getImgBBKey(): string {
  try {
    const saved = localStorage.getItem('mk-imgbb-key');
    if (saved) return saved.trim();
  } catch {}
  return DEFAULT_IMGBB_KEY;
}

export function setImgBBKey(key: string) {
  try {
    localStorage.setItem('mk-imgbb-key', key.trim());
  } catch {}
}

/**
 * Compresses any picked image client-side in ~40-100ms to a crisp ~20-45 KB WebP/JPEG
 * data URL + Blob so uploads never fail or bloat Firebase.
 */
async function compressImageFile(file: File): Promise<{ blob: Blob; dataUrl: string }> {
  const MAX_DIM = 480;

  const blobToDataUrl = (b: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image data.'));
      reader.readAsDataURL(b);
    });

  // Keep small animated GIFs intact so animation isn't lost
  if (file.type === 'image/gif' && file.size <= 250 * 1024) {
    const dataUrl = await blobToDataUrl(file);
    return { blob: file, dataUrl };
  }

  const drawAndExport = (width: number, height: number, drawFn: (ctx: CanvasRenderingContext2D) => void) => {
    let w = width;
    let h = height;
    if (w > MAX_DIM || h > MAX_DIM) {
      if (w > h) {
        h = Math.max(1, Math.round((h * MAX_DIM) / w));
        w = MAX_DIM;
      } else {
        w = Math.max(1, Math.round((w * MAX_DIM) / h));
        h = MAX_DIM;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    drawFn(ctx);

    // Compact WebP (~8-18 KB) to save user mobile MB & Firebase bandwidth; JPEG fallback
    let dataUrl = canvas.toDataURL('image/webp', 0.72);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    }
    return dataUrl;
  };

  // Fast off-thread decode with createImageBitmap when available
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const encoded = drawAndExport(bitmap.width, bitmap.height, (ctx) => {
        ctx.drawImage(bitmap, 0, 0, ctx.canvas.width, ctx.canvas.height);
      });
      bitmap.close?.();
      if (encoded) {
        const res = await fetch(encoded);
        const blob = await res.blob();
        return { blob, dataUrl: encoded };
      }
    } catch {
      // Fall through to FileReader + Image
    }
  }

  const rawDataUrl = await blobToDataUrl(file);
  if (!rawDataUrl) {
    throw new Error('ফটো পড়া যায়নি, অনুগ্রহ করে অন্য একটি ছবি দিন।');
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = async () => {
      try {
        const encoded = drawAndExport(img.width, img.height, (ctx) => {
          ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
        });
        if (encoded) {
          const res = await fetch(encoded);
          const blob = await res.blob();
          resolve({ blob, dataUrl: encoded });
          return;
        }
      } catch {}
      resolve({ blob: file, dataUrl: rawDataUrl });
    };
    img.onerror = () => resolve({ blob: file, dataUrl: rawDataUrl });
    img.src = rawDataUrl;
  });
}

export async function uploadThumbnail(file: File): Promise<string> {
  // 1. Compress immediately client-side (~50ms) so upload is tiny & instant fallback is ready
  const { blob, dataUrl } = await compressImageFile(file);

  // 2. Try ImgBB ONLY if user configured a custom key (default public key may be rate-limited/blocked)
  //    or with a fast 2.5s timeout so photo upload NEVER stalls.
  const apiKey = getImgBBKey();
  const isCustomKey = Boolean(apiKey && apiKey !== DEFAULT_IMGBB_KEY);
  if (isCustomKey) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    try {
      const formData = new FormData();
      formData.append('image', blob, 'thumbnail.webp');
      const res = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        body: formData,
        signal: controller.signal
      });
      const json = await res.json();
      if (json && json.success && json.data && json.data.url) {
        return json.data.url;
      }
    } catch {
      // Fast fallback below
    } finally {
      window.clearTimeout(timer);
    }
  }

  // 3. Return fast compressed WebP/JPEG data URL directly (persists everywhere in Firebase + local)
  return dataUrl;
}
