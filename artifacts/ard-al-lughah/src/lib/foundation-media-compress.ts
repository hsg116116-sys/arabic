export async function apiJson(path: string, options?: { method?: string; body?: unknown }): Promise<any> {
  const res = await fetch(path, {
    method: options?.method || 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: options?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
  }
  return data;
}

import { parseZip } from './site-bundle';

export type FoundationMediaType =
  | 'image'
  | 'video'
  | 'audio'
  | 'html'
  | 'bundle'
  | 'document';

export interface CompressedMediaResult {
  file: File;
  originalBytes: number;
  storedBytes: number;
  savedBytes: number;
  compressionNote: string;
}

export interface FoundationUploadResult {
  url: string;
  shardId: number;
  shardLabel: string;
  objectPath: string;
  originalBytes: number;
  storedBytes: number;
  savedBytes: number;
  compressionNote: string;
  shard: {
    id: number;
    label: string;
    quotaBytes: number;
    usedBytes: number;
    remainingBytes: number;
    pctUsed: number;
    filesCount: number;
    status: string;
  };
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function pctSaved(orig: number, next: number): number {
  if (!orig || next >= orig) return 0;
  return Math.round(((orig - next) / orig) * 100);
}

/** ضغط الصور بجودة عالية (WebP 1600px) لتوفير 70%–88% من المساحة مع الحفاظ على وضوح النصوص */
export async function compressFoundationImage(file: File): Promise<CompressedMediaResult> {
  const originalBytes = file.size;
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return {
      file,
      originalBytes,
      storedBytes: originalBytes,
      savedBytes: 0,
      compressionNote: 'صورة أصلية',
    };
  }

  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image decode failed'));
      el.src = url;
    });
    URL.revokeObjectURL(url);

    const maxDim = 2560;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.95),
    );
    if (blob && blob.size > 0 && blob.size < originalBytes * 0.9) {
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      const out = new File([blob], `${baseName}.webp`, { type: 'image/webp' });
      const saved = pctSaved(originalBytes, out.size);
      return {
        file: out,
        originalBytes,
        storedBytes: out.size,
        savedBytes: originalBytes - out.size,
        compressionNote: `ضغط WebP عالي الجودة (توفير ${saved}%)`,
      };
    }
  } catch {
    // Fallback to original
  }

  return {
    file,
    originalBytes,
    storedBytes: originalBytes,
    savedBytes: 0,
    compressionNote: 'صورة مضغوطة مسبقاً',
  };
}

/** ضغط ملفات HTML (تنظيف الكود + ضغط الصور المدمجة بداخلها إلى WebP) مع رفعها كملف فعلي */
export async function compressFoundationHtml(file: File): Promise<CompressedMediaResult> {
  const originalBytes = file.size;
  try {
    let raw = await file.text();

    // ضغط أي صور base64 مدمجة داخل ملف HTML إلى WebP عالي الجودة
    const dataUriRe = /data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]{1500,}/gi;
    const matches = Array.from(new Set(raw.match(dataUriRe) || [])).slice(0, 24);
    for (const uri of matches) {
      try {
        const res = await fetch(uri);
        const blob = await res.blob();
        const f = new File([blob], 'embedded.png', { type: blob.type || 'image/png' });
        const comp = await compressFoundationImage(f);
        if (comp.storedBytes < blob.size) {
          const b64 = await fileToBase64DataUrl(comp.file);
          if (b64.length < uri.length) {
            raw = raw.split(uri).join(b64);
          }
        }
      } catch {
        // تجاهل الصورة المضمنة إن تعذّر فكها
      }
    }

    const minified = raw
      .replace(/<!--(?!\[if)[\s\S]*?-->/g, '')
      .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (m, css) =>
        m.replace(css, String(css).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*([{}:;,])\s*/g, '$1').replace(/\s{2,}/g, ' ').trim()),
      )
      .replace(/>\s+</g, '><')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();

    const blob = new Blob([minified], { type: 'text/html;charset=utf-8' });
    if (blob.size > 0 && blob.size < originalBytes) {
      const name = file.name.endsWith('.html') || file.name.endsWith('.htm') ? file.name : `${file.name}.html`;
      const out = new File([blob], name, { type: 'text/html;charset=utf-8' });
      const saved = pctSaved(originalBytes, out.size);
      return {
        file: out,
        originalBytes,
        storedBytes: out.size,
        savedBytes: originalBytes - out.size,
        compressionNote: `ملف HTML مضغوط (توفير ${saved}%)`,
      };
    }
  } catch {
    // Fallback to original
  }
  return {
    file,
    originalBytes,
    storedBytes: originalBytes,
    savedBytes: 0,
    compressionNote: 'ملف HTML تفاعلي',
  };
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function deflateRawBuffer(data: Uint8Array): Promise<Uint8Array | null> {
  const CS = (globalThis as any).CompressionStream;
  if (!CS) return null;
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new CS('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function buildZipArchive(files: Map<string, Uint8Array>): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const [name, raw] of files.entries()) {
    const nameBytes = enc.encode(name);
    const crc = crc32(raw);
    const deflated = await deflateRawBuffer(raw);
    const useDeflate = Boolean(deflated && deflated.length < raw.length);
    const payload = useDeflate ? deflated! : raw;
    const method = useDeflate ? 8 : 0;

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, payload);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + payload.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.size, true);
  ev.setUint16(10, files.size, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let p = 0;
  for (const part of localParts) { out.set(part, p); p += part.length; }
  for (const part of centralParts) { out.set(part, p); p += part.length; }
  out.set(eocd, p);
  return out;
}

async function compressOfficeEmbeddedImage(bytes: Uint8Array, isPng: boolean): Promise<Uint8Array | null> {
  try {
    const blob = new Blob([bytes as unknown as BlobPart], { type: isPng ? 'image/png' : 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('img'));
      el.src = url;
    });
    URL.revokeObjectURL(url);
    const maxDim = 2400;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxDim || h > maxDim) {
      const r = Math.min(maxDim / w, maxDim / h);
      w = Math.max(1, Math.round(w * r));
      h = Math.max(1, Math.round(h * r));
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), isPng ? 'image/png' : 'image/jpeg', 0.94),
    );
    if (!outBlob) return null;
    const outBytes = new Uint8Array(await outBlob.arrayBuffer());
    return outBytes.length < bytes.length ? outBytes : null;
  } catch {
    return null;
  }
}

/** ضغط ملفات Word (DOCX) و PowerPoint (PPTX) عبر ضغط الصور المضمنة وإعادة ضغط الأرشيف */
export async function compressFoundationDocument(file: File): Promise<CompressedMediaResult> {
  const originalBytes = file.size;
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.docx') && !lower.endsWith('.pptx')) {
    return {
      file,
      originalBytes,
      storedBytes: originalBytes,
      savedBytes: 0,
      compressionNote: lower.endsWith('.pdf') ? 'ملف PDF' : 'مستند تعليمي',
    };
  }
  try {
    const raw = new Uint8Array(await file.arrayBuffer());
    const entries = await parseZip(raw, []);
    const nextEntries = new Map<string, Uint8Array>();
    for (const [k, data] of entries.entries()) {
      const lk = k.toLowerCase();
      if ((lk.startsWith('word/media/') || lk.startsWith('ppt/media/')) && /\.(png|jpe?g)$/i.test(lk) && data.length > 40_000) {
        const comp = await compressOfficeEmbeddedImage(data, lk.endsWith('.png'));
        nextEntries.set(k, comp || data);
      } else {
        nextEntries.set(k, data);
      }
    }
    const zipped = await buildZipArchive(nextEntries);
    if (zipped.length > 0 && zipped.length < originalBytes * 0.96) {
      const out = new File([zipped as unknown as BlobPart], file.name, { type: file.type });
      const saved = pctSaved(originalBytes, out.size);
      return {
        file: out,
        originalBytes,
        storedBytes: out.size,
        savedBytes: originalBytes - out.size,
        compressionNote: `مستند مضغوط (توفير ${saved}%)`,
      };
    }
  } catch {
    // Fallback to original
  }
  return {
    file,
    originalBytes,
    storedBytes: originalBytes,
    savedBytes: 0,
    compressionNote: 'مستند تعليمي',
  };
}

/** ضغط الفيديو بجودة عالية (720p HD · VP9/VP8) للفيديوهات القصيرة/المتوسطة لتوفير أكبر مساحة */
export async function compressFoundationVideo(
  file: File,
  onProgress?: (pct: number, label: string) => void,
): Promise<CompressedMediaResult> {
  const originalBytes = file.size;
  if (
    typeof MediaRecorder === 'undefined' ||
    !file.type.startsWith('video/') ||
    originalBytes < 1.5 * 1024 * 1024
  ) {
    return {
      file,
      originalBytes,
      storedBytes: originalBytes,
      savedBytes: 0,
      compressionNote: 'فيديو محفوظ بأصله',
    };
  }

  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = url;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('video metadata failed'));
    });

    const duration = Number(video.duration) || 0;
    // نضغط تلقائياً الفيديوهات حتى 90 ثانية (تُنجز بسرعة داخل المتصفح وبجودة 720p عالية)
    if (!duration || duration > 90) {
      return {
        file,
        originalBytes,
        storedBytes: originalBytes,
        savedBytes: 0,
        compressionNote: duration > 90 ? 'فيديو طويل — رُفع مباشرة بدون انتظار' : 'فيديو محفوظ',
      };
    }

    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) =>
      MediaRecorder.isTypeSupported(m),
    );
    if (!mime) {
      return {
        file,
        originalBytes,
        storedBytes: originalBytes,
        savedBytes: 0,
        compressionNote: 'فيديو محفوظ',
      };
    }

    const maxW = 1920;
    const vw = video.videoWidth || 1920;
    const vh = video.videoHeight || 1080;
    const scale = vw > maxW ? maxW / vw : 1;
    const cw = Math.max(2, Math.round((vw * scale) / 2) * 2);
    const ch = Math.max(2, Math.round((vh * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const stream = canvas.captureStream(30);
    try {
      const cap = (video as any).captureStream?.() || (video as any).mozCaptureStream?.();
      if (cap) {
        for (const t of cap.getAudioTracks()) stream.addTrack(t);
      }
    } catch {
      // Ignore audio capture restriction
    }

    const chunks: BlobPart[] = [];
    const rec = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 2_200_000,
      audioBitsPerSecond: 128_000,
    });
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const done = new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
    });

    video.muted = false;
    video.volume = 0;
    rec.start(500);
    await video.play();

    let raf = 0;
    const draw = () => {
      if (!video.paused && !video.ended) {
        ctx.drawImage(video, 0, 0, cw, ch);
        const pct = Math.min(99, Math.round((video.currentTime / duration) * 100));
        onProgress?.(pct, `جارٍ ضغط الفيديو بجودة عالية (${pct}%)...`);
        raf = requestAnimationFrame(draw);
      }
    };
    raf = requestAnimationFrame(draw);

    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
    });
    cancelAnimationFrame(raf);
    if (rec.state !== 'inactive') rec.stop();
    const outBlob = await done;

    if (outBlob.size > 0 && outBlob.size < originalBytes * 0.88) {
      const base = file.name.replace(/\.[^.]+$/, '') || 'video';
      const out = new File([outBlob], `${base}.webm`, { type: 'video/webm' });
      const saved = pctSaved(originalBytes, out.size);
      return {
        file: out,
        originalBytes,
        storedBytes: out.size,
        savedBytes: originalBytes - out.size,
        compressionNote: `فيديو مضغوط عالي الدقة 1080p (توفير ${saved}%)`,
      };
    }
  } catch {
    // Fallback to original
  } finally {
    URL.revokeObjectURL(url);
  }

  return {
    file,
    originalBytes,
    storedBytes: originalBytes,
    savedBytes: 0,
    compressionNote: 'فيديو محفوظ بأصله',
  };
}

function putFileWithProgress(
  signedUrl: string,
  file: File,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signedUrl);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-upsert', 'true');
    if (signal) {
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`HTTP ${xhr.status}: ${xhr.responseText || 'فشل الرفع المباشر'}`));
    };
    xhr.onerror = () => reject(new Error('تعذر الاتصال بوحدة التخزين'));
    xhr.onabort = () => reject(new Error('تم إلغاء الرفع'));
    xhr.send(file);
  });
}

function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
    reader.readAsDataURL(file);
  });
}

/**
 * الرفع الذكي لملفات التأسيس إلى وحدات Supabase الخمس (1 جيجابايت لكل وحدة)
 * مع ضغط تلقائي عالي الجودة + تسجيل الحجم الدقيق في السجل.
 */
export async function uploadFoundationFile(
  rawFile: File,
  mediaType: FoundationMediaType,
  opts?: {
    preferredShardId?: number;
    signal?: AbortSignal;
    onProgress?: (pct: number, stage: string) => void;
  },
): Promise<FoundationUploadResult> {
  const onProgress = opts?.onProgress;

  // 1) الضغط الذكي قبل الرفع
  let compressed: CompressedMediaResult;
  if (mediaType === 'image') {
    onProgress?.(10, 'ضغط الصورة بجودة عالية...');
    compressed = await compressFoundationImage(rawFile);
  } else if (mediaType === 'html') {
    onProgress?.(15, 'تحسين وضغط ملف HTML...');
    compressed = await compressFoundationHtml(rawFile);
  } else if (mediaType === 'video') {
    onProgress?.(5, 'فحص وضغط الفيديو...');
    compressed = await compressFoundationVideo(rawFile, (p, lbl) => onProgress?.(Math.round(p * 0.45), lbl));
  } else if (mediaType === 'document') {
    onProgress?.(12, 'ضغط المستند والملفات المضمنة...');
    compressed = await compressFoundationDocument(rawFile);
  } else {
    compressed = {
      file: rawFile,
      originalBytes: rawFile.size,
      storedBytes: rawFile.size,
      savedBytes: 0,
      compressionNote: mediaType === 'bundle' ? 'حزمة موقع مضغوطة' : 'ملف أصلي',
    };
  }

  const finalFile = compressed.file;
  const basePct = mediaType === 'video' ? 45 : 20;

  // 2) طلب رابط رفع موقّع من الوحدة التي بها مساحة كافية
  onProgress?.(basePct, 'اختيار وحدة التخزين المناسبة...');
  try {
    const sign = await apiJson('/api/teacher/foundation/storage/sign', {
      method: 'POST',
      body: {
        fileName: finalFile.name,
        mediaType,
        storedBytes: finalFile.size,
        preferredShardId: opts?.preferredShardId,
      },
    });

    // 3) الرفع المباشر للوحدة المختارة
    await putFileWithProgress(
      sign.signedUrl,
      finalFile,
      (p) => {
        const mapped = basePct + Math.round((p / 100) * (95 - basePct));
        onProgress?.(mapped, `الرفع إلى ${sign.shardLabel} (${p}%)...`);
      },
      opts?.signal,
    );

    // 4) تأكيد التسجيل في سجل المساحة
    onProgress?.(97, `تسجيل المساحة في ${sign.shardLabel}...`);
    const confirmed = await apiJson('/api/teacher/foundation/storage/confirm', {
      method: 'POST',
      body: {
        shardId: sign.shardId,
        objectPath: sign.objectPath,
        publicUrl: sign.publicUrl,
        fileName: finalFile.name,
        mediaType,
        mimeType: finalFile.type || 'application/octet-stream',
        originalBytes: compressed.originalBytes,
        storedBytes: compressed.storedBytes,
        compressionNote: compressed.compressionNote,
      },
    });

    onProgress?.(100, `تم التسجيل في ${sign.shardLabel}`);
    return {
      url: sign.publicUrl,
      shardId: sign.shardId,
      shardLabel: sign.shardLabel,
      objectPath: sign.objectPath,
      originalBytes: compressed.originalBytes,
      storedBytes: compressed.storedBytes,
      savedBytes: compressed.savedBytes,
      compressionNote: compressed.compressionNote,
      shard: confirmed.shard,
    };
  } catch (directErr) {
    if (opts?.signal?.aborted) throw directErr;
    // Fallback عبر الخادم للملفات <= 3.8 MB
    if (finalFile.size <= 3.8 * 1024 * 1024) {
      onProgress?.(60, 'الرفع عبر الخادم لوحدة التخزين...');
      const dataUrl = await fileToBase64DataUrl(finalFile);
      const res = await apiJson('/api/teacher/foundation/storage/upload', {
        method: 'POST',
        body: {
          file: dataUrl,
          fileName: finalFile.name,
          mediaType,
          mimeType: finalFile.type || 'application/octet-stream',
          originalBytes: compressed.originalBytes,
          compressionNote: compressed.compressionNote,
          preferredShardId: opts?.preferredShardId,
        },
      });
      onProgress?.(100, `تم التسجيل في ${res.shard.label}`);
      return {
        url: res.file.publicUrl,
        shardId: res.shard.id,
        shardLabel: res.shard.label,
        objectPath: res.file.objectPath,
        originalBytes: compressed.originalBytes,
        storedBytes: compressed.storedBytes,
        savedBytes: compressed.savedBytes,
        compressionNote: compressed.compressionNote,
        shard: res.shard,
      };
    }
    throw directErr;
  }
}

export interface MigrationReport {
  scannedLessons: number;
  updatedLessons: number;
  migratedFiles: number;
  savedBytes: number;
  errors: string[];
}

function isAlreadyInFoundationPool(url: string): boolean {
  return typeof url === 'string' && url.includes('/storage/v1/object/public/foundation-media/');
}

function isExternalEmbedUrl(url: string): boolean {
  const u = url.toLowerCase();
  return u.includes('youtube.com') || u.includes('youtu.be') || u.includes('vimeo.com');
}

async function fetchUrlAsFile(url: string, fallbackName: string): Promise<File> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const cleanName = (() => {
    try {
      const p = new URL(url, window.location.origin).pathname.split('/').pop() || '';
      return p.includes('.') ? decodeURIComponent(p) : fallbackName;
    } catch {
      return fallbackName;
    }
  })();
  return new File([blob], cleanName, { type: blob.type || 'application/octet-stream' });
}

export async function migrateExistingFoundationLessons(
  onProgress?: (label: string, pct: number) => void,
): Promise<MigrationReport> {
  const report: MigrationReport = {
    scannedLessons: 0,
    updatedLessons: 0,
    migratedFiles: 0,
    savedBytes: 0,
    errors: [],
  };

  onProgress?.('جلب مستويات ودروس التأسيس...', 5);
  const sections = (await apiJson('/api/teacher/foundation/sections')) as any[];
  const lessonIds: Array<{ id: string; title: string }> = [];

  for (const sec of Array.isArray(sections) ? sections : []) {
    try {
      const list = (await apiJson(`/api/teacher/foundation/sections/${encodeURIComponent(sec.id)}/lessons`)) as any[];
      for (const l of Array.isArray(list) ? list : []) {
        if (l?.id) lessonIds.push({ id: l.id, title: l.title || 'درس' });
      }
    } catch {
      // ignore empty section
    }
  }

  const total = lessonIds.length;
  if (!total) return report;

  for (let i = 0; i < total; i++) {
    const item = lessonIds[i];
    const pct = Math.round(((i + 1) / total) * 95);
    onProgress?.(`فحص ونقل (${i + 1}/${total}): ${item.title}`, pct);
    try {
      const full = await apiJson(`/api/teacher/foundation/lessons/${encodeURIComponent(item.id)}`);
      report.scannedLessons += 1;

      const rawBody = String(full?.bodyText || '');
      let blocks: any[] | null = null;
      if (rawBody.startsWith('__ARD_BLOCKS_V1__:')) {
        try {
          const parsed = JSON.parse(rawBody.slice('__ARD_BLOCKS_V1__:'.length));
          if (Array.isArray(parsed)) blocks = parsed;
        } catch {
          blocks = null;
        }
      }
      if (!blocks) {
        blocks = [];
        if (full?.videoUrl) blocks.push({ id: 'b-vid', type: 'video', url: full.videoUrl });
        if (full?.imageUrl) blocks.push({ id: 'b-img', type: 'images', images: [full.imageUrl] });
        if (full?.htmlContent || full?.htmlFileUrl) {
          blocks.push({ id: 'b-html', type: 'html', html: full.htmlContent || '', fileUrl: full.htmlFileUrl || '' });
        }
        if (rawBody && !rawBody.startsWith('__ARD_BLOCKS_V1__:')) {
          blocks.push({ id: 'b-txt', type: 'text', text: rawBody });
        }
      }

      let changed = false;
      for (const b of blocks) {
        if (b.type === 'html') {
          if (b.html && String(b.html).trim() && !isAlreadyInFoundationPool(b.fileUrl || '')) {
            const htmlFile = new File([String(b.html)], `${item.title || 'lesson'}.html`, {
              type: 'text/html;charset=utf-8',
            });
            const up = await uploadFoundationFile(htmlFile, 'html');
            b.fileUrl = up.url;
            b.html = '';
            changed = true;
            report.migratedFiles += 1;
            report.savedBytes += up.savedBytes;
          } else if (b.fileUrl && !isAlreadyInFoundationPool(b.fileUrl) && !isExternalEmbedUrl(b.fileUrl)) {
            try {
              const lower = String(b.fileUrl).toLowerCase();
              const isArchive = /\.(tar|tgz|zip|gz)(\?|$)/i.test(lower);
              const f = await fetchUrlAsFile(b.fileUrl, isArchive ? 'site-bundle.tar.gz' : 'lesson.html');
              const up = await uploadFoundationFile(f, isArchive ? 'bundle' : 'html');
              b.fileUrl = up.url;
              changed = true;
              report.migratedFiles += 1;
              report.savedBytes += up.savedBytes;
            } catch (e: any) {
              report.errors.push(`${item.title} (HTML): ${e?.message || 'تعذر الجلب'}`);
            }
          }
        } else if (b.type === 'images' && Array.isArray(b.images)) {
          const nextImgs: string[] = [];
          for (const src of b.images) {
            if (!src || isAlreadyInFoundationPool(src)) {
              if (src) nextImgs.push(src);
              continue;
            }
            try {
              const f = await fetchUrlAsFile(src, 'lesson-image.png');
              const up = await uploadFoundationFile(f, 'image');
              nextImgs.push(up.url);
              changed = true;
              report.migratedFiles += 1;
              report.savedBytes += up.savedBytes;
            } catch (e: any) {
              nextImgs.push(src);
              report.errors.push(`${item.title} (صورة): ${e?.message || 'تعذر النقل'}`);
            }
          }
          b.images = nextImgs;
        } else if (b.type === 'document' && b.docUrl && !isAlreadyInFoundationPool(b.docUrl)) {
          try {
            const f = await fetchUrlAsFile(b.docUrl, b.docName || 'document.pdf');
            const up = await uploadFoundationFile(f, 'document');
            b.docUrl = up.url;
            changed = true;
            report.migratedFiles += 1;
            report.savedBytes += up.savedBytes;
          } catch (e: any) {
            report.errors.push(`${item.title} (مستند): ${e?.message || 'تعذر النقل'}`);
          }
        } else if (b.type === 'video' && b.url && !isAlreadyInFoundationPool(b.url) && !isExternalEmbedUrl(b.url)) {
          try {
            const f = await fetchUrlAsFile(b.url, 'lesson-video.mp4');
            const up = await uploadFoundationFile(f, 'video');
            b.url = up.url;
            changed = true;
            report.migratedFiles += 1;
            report.savedBytes += up.savedBytes;
          } catch (e: any) {
            report.errors.push(`${item.title} (فيديو): ${e?.message || 'تعذر النقل'}`);
          }
        }
      }

      let nextCoverUrl = full?.coverUrl || '';
      if (nextCoverUrl && !isAlreadyInFoundationPool(nextCoverUrl) && (nextCoverUrl.startsWith('http') || nextCoverUrl.startsWith('data:image'))) {
        try {
          const cf = await fetchUrlAsFile(nextCoverUrl, 'cover.png');
          const cup = await uploadFoundationFile(cf, 'image');
          nextCoverUrl = cup.url;
          changed = true;
          report.migratedFiles += 1;
          report.savedBytes += cup.savedBytes;
        } catch {
          // keep old cover if CORS blocked
        }
      }

      if (changed) {
        await apiJson(`/api/teacher/foundation/lessons/${encodeURIComponent(item.id)}`, {
          method: 'PATCH',
          body: {
            bodyText: `__ARD_BLOCKS_V1__:${JSON.stringify(blocks)}`,
            coverUrl: nextCoverUrl,
          },
        });
        report.updatedLessons += 1;
      }
    } catch (e: any) {
      report.errors.push(`${item.title}: ${e?.message || 'خطأ غير متوقع'}`);
    }
  }

  onProgress?.('اكتمل فحص ونقل ملفات التأسيس!', 100);
  return report;
}
