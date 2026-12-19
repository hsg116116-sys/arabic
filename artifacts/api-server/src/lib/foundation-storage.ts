import { logger } from "./logger";
import { supabaseQuery } from "./supabase";

export const SHARD_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB per Supabase unit
export const FOUNDATION_BUCKET = "foundation-media";

export interface FoundationShardConfig {
  id: number;
  label: string;
  projectRef: string;
  url: string;
  publishableKey: string;
  secretKey: string;
  quotaBytes: number;
}

export type FoundationMediaType =
  | "image"
  | "video"
  | "audio"
  | "html"
  | "bundle"
  | "document";

export interface FoundationShardStatus {
  id: number;
  label: string;
  projectRef: string;
  url: string;
  bucket: string;
  quotaBytes: number;
  usedBytes: number;
  remainingBytes: number;
  pctUsed: number;
  filesCount: number;
  status: "active" | "near_full" | "full" | "error";
  error?: string;
}

export interface FoundationStoredFileRecord {
  id: string;
  shardId: number;
  shardLabel: string;
  objectPath: string;
  publicUrl: string;
  fileName: string;
  mediaType: FoundationMediaType;
  mimeType: string;
  originalBytes: number;
  storedBytes: number;
  savedBytes: number;
  compressionNote: string;
  createdAt: string;
}

function extractRef(url: string): string {
  const m = url.match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
  return m?.[1] || url;
}

const RAW_SHARDS: Array<{
  id: number;
  label: string;
  url: string;
  publishableKey: string;
  secretKey: string;
}> = [
  {
    id: 1,
    label: "الوحدة الأولى",
    url: process.env.FOUNDATION_SHARD_1_URL || "https://saymbavcanzopyrsxupj.supabase.co",
    publishableKey:
      process.env.FOUNDATION_SHARD_1_PUBLISHABLE_KEY ||
      "sb_publishable_kejIc95ktnh98H9L-_rIEw_g6xda6bt",
    secretKey: process.env.FOUNDATION_SHARD_1_SECRET_KEY || "",
  },
  {
    id: 2,
    label: "الوحدة الثانية",
    url: process.env.FOUNDATION_SHARD_2_URL || "https://mwojdtlxiseczqipfmrz.supabase.co",
    publishableKey:
      process.env.FOUNDATION_SHARD_2_PUBLISHABLE_KEY ||
      "sb_publishable_9xj33l8QhMl8SY_NZyqY-w_VojMjp7y",
    secretKey: process.env.FOUNDATION_SHARD_2_SECRET_KEY || "",
  },
  {
    id: 3,
    label: "الوحدة الثالثة",
    url: process.env.FOUNDATION_SHARD_3_URL || "https://uwykcmbanurfqmbufnfw.supabase.co",
    publishableKey:
      process.env.FOUNDATION_SHARD_3_PUBLISHABLE_KEY ||
      "sb_publishable_Ft1SgN5JowwaXfQbiJnzGA_VXLOVGY3",
    secretKey: process.env.FOUNDATION_SHARD_3_SECRET_KEY || "",
  },
  {
    id: 4,
    label: "الوحدة الرابعة",
    url: process.env.FOUNDATION_SHARD_4_URL || "https://nbdndkorbvrqzxtpktsd.supabase.co",
    publishableKey:
      process.env.FOUNDATION_SHARD_4_PUBLISHABLE_KEY ||
      "sb_publishable_5uu6-XELMiDND7IFcVWJFQ_EuL8kP7i",
    secretKey: process.env.FOUNDATION_SHARD_4_SECRET_KEY || "",
  },
  {
    id: 5,
    label: "الوحدة الخامسة",
    url: process.env.FOUNDATION_SHARD_5_URL || "https://lxowuddehesdvnjtzdjw.supabase.co",
    publishableKey:
      process.env.FOUNDATION_SHARD_5_PUBLISHABLE_KEY ||
      "sb_publishable_jAJUYzdmK6HITpUcFWjnyg_wdMq9ZBW",
    secretKey: process.env.FOUNDATION_SHARD_5_SECRET_KEY || "",
  },
];

export const FOUNDATION_STORAGE_SHARDS: FoundationShardConfig[] = RAW_SHARDS.map((s) => ({
  ...s,
  url: s.url.replace(/\/+$/, ""),
  projectRef: extractRef(s.url),
  quotaBytes: SHARD_QUOTA_BYTES,
}));

function shardAuthHeaders(secretKey: string, contentType?: string): Record<string, string> {
  return {
    ...(contentType ? { "Content-Type": contentType } : {}),
    apikey: secretKey,
    ...(secretKey.startsWith("sb_") ? {} : { Authorization: `Bearer ${secretKey}` }),
  };
}

const bucketReady = new Set<number>();

export async function ensureShardBucket(shard: FoundationShardConfig): Promise<void> {
  if (bucketReady.has(shard.id)) return;
  try {
    const checkRes = await fetch(`${shard.url}/storage/v1/bucket/${FOUNDATION_BUCKET}`, {
      headers: shardAuthHeaders(shard.secretKey),
    });
    if (checkRes.ok) {
      bucketReady.add(shard.id);
      return;
    }
    const createRes = await fetch(`${shard.url}/storage/v1/bucket`, {
      method: "POST",
      headers: shardAuthHeaders(shard.secretKey, "application/json"),
      body: JSON.stringify({
        id: FOUNDATION_BUCKET,
        name: FOUNDATION_BUCKET,
        public: true,
        file_size_limit: 524288000, // 500 MB max single file
      }),
    });
    if (createRes.ok || createRes.status === 409) {
      bucketReady.add(shard.id);
    } else {
      const txt = await createRes.text().catch(() => "");
      logger.warn({ shardId: shard.id, status: createRes.status, txt }, "ensureShardBucket non-ok");
    }
  } catch (err) {
    logger.warn({ err, shardId: shard.id }, "ensureShardBucket error");
  }
}

async function listShardLiveUsage(shard: FoundationShardConfig): Promise<{ usedBytes: number; filesCount: number; ok: boolean; error?: string }> {
  try {
    await ensureShardBucket(shard);
    let totalBytes = 0;
    let totalFiles = 0;
    const folders = ["", "images", "videos", "audio", "html", "bundles", "documents"];

    for (const prefix of folders) {
      const res = await fetch(`${shard.url}/storage/v1/object/list/${FOUNDATION_BUCKET}`, {
        method: "POST",
        headers: shardAuthHeaders(shard.secretKey, "application/json"),
        body: JSON.stringify({ prefix, limit: 1000, offset: 0 }),
      });
      if (!res.ok) {
        if (prefix === "") {
          const txt = await res.text().catch(() => "");
          return { usedBytes: 0, filesCount: 0, ok: false, error: txt || `HTTP ${res.status}` };
        }
        continue;
      }
      const items = (await res.json()) as any[];
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (item && item.id && item.metadata && typeof item.metadata.size === "number") {
          totalBytes += item.metadata.size;
          totalFiles += 1;
        }
      }
    }
    return { usedBytes: totalBytes, filesCount: totalFiles, ok: true };
  } catch (err: any) {
    return { usedBytes: 0, filesCount: 0, ok: false, error: err?.message || "تعذر الاتصال" };
  }
}

function buildStatusObj(
  shard: FoundationShardConfig,
  usedBytes: number,
  filesCount: number,
  error?: string,
): FoundationShardStatus {
  const remainingBytes = Math.max(0, shard.quotaBytes - usedBytes);
  const pctUsed = Math.min(100, Math.round((usedBytes / shard.quotaBytes) * 1000) / 10);
  const status: FoundationShardStatus["status"] = error
    ? "error"
    : remainingBytes <= 1024 * 1024
      ? "full"
      : pctUsed >= 85
        ? "near_full"
        : "active";
  return {
    id: shard.id,
    label: shard.label,
    projectRef: shard.projectRef,
    url: shard.url,
    bucket: FOUNDATION_BUCKET,
    quotaBytes: shard.quotaBytes,
    usedBytes,
    remainingBytes,
    pctUsed,
    filesCount,
    status,
    ...(error ? { error } : {}),
  };
}

let cachedShards: { at: number; items: FoundationShardStatus[] } | null = null;

export function invalidateFoundationStorageCache(): void {
  cachedShards = null;
}

export async function getFoundationShardsStatus(forceLive = false): Promise<FoundationShardStatus[]> {
  if (!forceLive && cachedShards && Date.now() - cachedShards.at < 15_000) {
    return cachedShards.items;
  }

  // Try main DB tracking table first (fast)
  if (!forceLive) {
    const { data, error } = await supabaseQuery<any[]>(
      "foundation_storage_shards?select=*&order=id.asc&limit=10",
    );
    if (!error && Array.isArray(data) && data.length >= FOUNDATION_STORAGE_SHARDS.length) {
      const byId = new Map<number, any>(data.map((r) => [Number(r.id), r]));
      const items = FOUNDATION_STORAGE_SHARDS.map((s) => {
        const row = byId.get(s.id);
        return buildStatusObj(s, Number(row?.used_bytes || 0), Number(row?.files_count || 0));
      });
      cachedShards = { at: Date.now(), items };
      return items;
    }
  }

  // Live query across all 5 shards
  const results = await Promise.all(
    FOUNDATION_STORAGE_SHARDS.map(async (shard) => {
      const live = await listShardLiveUsage(shard);
      // Sync back to main DB silently if table exists
      void supabaseQuery(`foundation_storage_shards?id=eq.${shard.id}`, {
        method: "PATCH",
        body: {
          used_bytes: live.usedBytes,
          files_count: live.filesCount,
          updated_at: new Date().toISOString(),
        },
      }).catch(() => {});
      return buildStatusObj(shard, live.usedBytes, live.filesCount, live.ok ? undefined : live.error);
    }),
  );

  cachedShards = { at: Date.now(), items: results };
  return results;
}

export async function getRecentFoundationFiles(limit = 50): Promise<FoundationStoredFileRecord[]> {
  const { data, error } = await supabaseQuery<any[]>(
    `foundation_storage_files?select=*&order=created_at.desc&limit=${Math.min(200, Math.max(1, limit))}`,
  );
  if (error || !Array.isArray(data)) return [];
  const labelById = new Map(FOUNDATION_STORAGE_SHARDS.map((s) => [s.id, s.label]));
  return data.map((r) => ({
    id: String(r.id),
    shardId: Number(r.shard_id),
    shardLabel: labelById.get(Number(r.shard_id)) || `الوحدة ${r.shard_id}`,
    objectPath: String(r.object_path || ""),
    publicUrl: String(r.public_url || ""),
    fileName: String(r.file_name || ""),
    mediaType: (r.media_type || "document") as FoundationMediaType,
    mimeType: String(r.mime_type || ""),
    originalBytes: Number(r.original_bytes || 0),
    storedBytes: Number(r.stored_bytes || 0),
    savedBytes: Number(r.saved_bytes || 0),
    compressionNote: String(r.compression_note || ""),
    createdAt: String(r.created_at || ""),
  }));
}

function sanitizeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot).toLowerCase().replace(/[^.a-z0-9]/g, "") : "";
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "file";
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${base}${ext}`;
}

function mediaFolder(mediaType: FoundationMediaType): string {
  switch (mediaType) {
    case "image":
      return "images";
    case "video":
      return "videos";
    case "audio":
      return "audio";
    case "html":
      return "html";
    case "bundle":
      return "bundles";
    default:
      return "documents";
  }
}

export async function pickShardForBytes(neededBytes: number, preferredShardId?: number): Promise<FoundationShardConfig[]> {
  const statuses = await getFoundationShardsStatus();
  const byId = new Map(FOUNDATION_STORAGE_SHARDS.map((s) => [s.id, s]));

  if (preferredShardId) {
    const prefStatus = statuses.find((s) => s.id === preferredShardId);
    const prefCfg = byId.get(preferredShardId);
    if (prefCfg && prefStatus && prefStatus.remainingBytes >= neededBytes) {
      const rest = statuses
        .filter((s) => s.id !== preferredShardId && s.remainingBytes >= neededBytes)
        .map((s) => byId.get(s.id)!)
        .filter(Boolean);
      return [prefCfg, ...rest];
    }
  }

  // Prefer shards in order 1..5 that have enough remaining space
  const candidates = statuses
    .filter((s) => s.status !== "error" && s.remainingBytes >= neededBytes)
    .sort((a, b) => a.id - b.id)
    .map((s) => byId.get(s.id)!)
    .filter(Boolean);

  if (candidates.length > 0) return candidates;

  // Fallback: sort by most remaining bytes
  return statuses
    .slice()
    .sort((a, b) => b.remainingBytes - a.remainingBytes)
    .map((s) => byId.get(s.id)!)
    .filter(Boolean);
}

export async function recordFoundationFileUpload(args: {
  shardId: number;
  objectPath: string;
  publicUrl: string;
  fileName: string;
  mediaType: FoundationMediaType;
  mimeType: string;
  originalBytes: number;
  storedBytes: number;
  compressionNote?: string;
}): Promise<{ file: FoundationStoredFileRecord; shard: FoundationShardStatus }> {
  const savedBytes = Math.max(0, args.originalBytes - args.storedBytes);
  const shard = FOUNDATION_STORAGE_SHARDS.find((s) => s.id === args.shardId) || FOUNDATION_STORAGE_SHARDS[0];

  // Insert file log
  const { data: inserted } = await supabaseQuery<any[]>("foundation_storage_files", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: [
      {
        shard_id: args.shardId,
        object_path: args.objectPath,
        public_url: args.publicUrl,
        file_name: args.fileName.slice(0, 240),
        media_type: args.mediaType,
        mime_type: args.mimeType.slice(0, 120),
        original_bytes: args.originalBytes,
        stored_bytes: args.storedBytes,
        saved_bytes: savedBytes,
        compression_note: (args.compressionNote || "").slice(0, 240),
      },
    ],
  });

  // Update shard counters in main DB
  const { data: shardRow } = await supabaseQuery<any[]>(
    `foundation_storage_shards?id=eq.${args.shardId}&select=used_bytes,files_count&limit=1`,
  );
  const prevUsed = Number(shardRow?.[0]?.used_bytes || 0);
  const prevCount = Number(shardRow?.[0]?.files_count || 0);
  const nextUsed = prevUsed + args.storedBytes;
  const nextCount = prevCount + 1;

  if (shardRow && shardRow.length > 0) {
    await supabaseQuery(`foundation_storage_shards?id=eq.${args.shardId}`, {
      method: "PATCH",
      body: {
        used_bytes: nextUsed,
        files_count: nextCount,
        updated_at: new Date().toISOString(),
      },
    }).catch(() => {});
  } else {
    await supabaseQuery("foundation_storage_shards", {
      method: "POST",
      body: [
        {
          id: shard.id,
          label: shard.label,
          supabase_url: shard.url,
          bucket: FOUNDATION_BUCKET,
          quota_bytes: shard.quotaBytes,
          used_bytes: nextUsed,
          files_count: nextCount,
          updated_at: new Date().toISOString(),
        },
      ],
    }).catch(() => {});
  }

  invalidateFoundationStorageCache();
  const updatedStatuses = await getFoundationShardsStatus();
  const updatedShard =
    updatedStatuses.find((s) => s.id === args.shardId) ||
    buildStatusObj(shard, nextUsed, nextCount);

  return {
    file: {
      id: String(inserted?.[0]?.id || `f-${Date.now()}`),
      shardId: shard.id,
      shardLabel: shard.label,
      objectPath: args.objectPath,
      publicUrl: args.publicUrl,
      fileName: args.fileName,
      mediaType: args.mediaType,
      mimeType: args.mimeType,
      originalBytes: args.originalBytes,
      storedBytes: args.storedBytes,
      savedBytes,
      compressionNote: args.compressionNote || "",
      createdAt: String(inserted?.[0]?.created_at || new Date().toISOString()),
    },
    shard: updatedShard,
  };
}

export async function createFoundationSignedUpload(args: {
  fileName: string;
  mediaType: FoundationMediaType;
  storedBytes: number;
  preferredShardId?: number;
}): Promise<{
  shardId: number;
  shardLabel: string;
  objectPath: string;
  signedUrl: string;
  token: string;
  publicUrl: string;
}> {
  const candidates = await pickShardForBytes(args.storedBytes, args.preferredShardId);
  const objectPath = `${mediaFolder(args.mediaType)}/${sanitizeFileName(args.fileName)}`;

  let lastErr = "تعذر تجهيز رابط الرفع";
  for (const shard of candidates) {
    try {
      await ensureShardBucket(shard);
      const res = await fetch(
        `${shard.url}/storage/v1/object/upload/sign/${FOUNDATION_BUCKET}/${objectPath}`,
        {
          method: "POST",
          headers: shardAuthHeaders(shard.secretKey, "application/json"),
          body: JSON.stringify({}),
        },
      );
      if (!res.ok) {
        lastErr = await res.text().catch(() => `HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as any;
      const rawUrl = String(data?.url || "");
      const signedUrl = rawUrl.startsWith("http")
        ? rawUrl
        : `${shard.url}/storage/v1${rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`}`;
      const publicUrl = `${shard.url}/storage/v1/object/public/${FOUNDATION_BUCKET}/${objectPath}`;
      return {
        shardId: shard.id,
        shardLabel: shard.label,
        objectPath,
        signedUrl,
        token: String(data?.token || ""),
        publicUrl,
      };
    } catch (err: any) {
      lastErr = err?.message || lastErr;
    }
  }
  throw new Error(lastErr);
}

export async function uploadFoundationBufferToShard(args: {
  buffer: Buffer;
  fileName: string;
  mediaType: FoundationMediaType;
  mimeType: string;
  originalBytes: number;
  compressionNote?: string;
  preferredShardId?: number;
}): Promise<{ file: FoundationStoredFileRecord; shard: FoundationShardStatus }> {
  const candidates = await pickShardForBytes(args.buffer.length, args.preferredShardId);
  const objectPath = `${mediaFolder(args.mediaType)}/${sanitizeFileName(args.fileName)}`;

  let lastErr = "تعذر رفع الملف إلى وحدة التخزين";
  for (const shard of candidates) {
    try {
      await ensureShardBucket(shard);
      const res = await fetch(
        `${shard.url}/storage/v1/object/${FOUNDATION_BUCKET}/${objectPath}`,
        {
          method: "POST",
          headers: {
            ...shardAuthHeaders(shard.secretKey, args.mimeType || "application/octet-stream"),
            "x-upsert": "true",
          },
          body: new Uint8Array(args.buffer),
        },
      );
      if (!res.ok) {
        lastErr = await res.text().catch(() => `HTTP ${res.status}`);
        continue;
      }
      const publicUrl = `${shard.url}/storage/v1/object/public/${FOUNDATION_BUCKET}/${objectPath}`;
      return await recordFoundationFileUpload({
        shardId: shard.id,
        objectPath,
        publicUrl,
        fileName: args.fileName,
        mediaType: args.mediaType,
        mimeType: args.mimeType,
        originalBytes: args.originalBytes,
        storedBytes: args.buffer.length,
        compressionNote: args.compressionNote,
      });
    } catch (err: any) {
      lastErr = err?.message || lastErr;
    }
  }
  throw new Error(lastErr);
}

export async function deleteFoundationStoredFile(args: {
  id?: string;
  publicUrl?: string;
}): Promise<void> {
  let targetShardId = 0;
  let targetPath = "";
  let targetBytes = 0;
  let targetRowId = args.id || "";

  if (args.id) {
    const { data } = await supabaseQuery<any[]>(
      `foundation_storage_files?id=eq.${encodeURIComponent(args.id)}&limit=1`,
    );
    if (data?.[0]) {
      targetShardId = Number(data[0].shard_id);
      targetPath = String(data[0].object_path || "");
      targetBytes = Number(data[0].stored_bytes || 0);
    }
  } else if (args.publicUrl) {
    const { data } = await supabaseQuery<any[]>(
      `foundation_storage_files?public_url=eq.${encodeURIComponent(args.publicUrl)}&limit=1`,
    );
    if (data?.[0]) {
      targetRowId = String(data[0].id);
      targetShardId = Number(data[0].shard_id);
      targetPath = String(data[0].object_path || "");
      targetBytes = Number(data[0].stored_bytes || 0);
    } else {
      // Parse URL directly
      const matched = FOUNDATION_STORAGE_SHARDS.find((s) =>
        args.publicUrl!.startsWith(s.url),
      );
      if (matched) {
        const marker = `/storage/v1/object/public/${FOUNDATION_BUCKET}/`;
        const idx = args.publicUrl.indexOf(marker);
        if (idx >= 0) {
          targetShardId = matched.id;
          targetPath = args.publicUrl.slice(idx + marker.length);
        }
      }
    }
  }

  const shard = FOUNDATION_STORAGE_SHARDS.find((s) => s.id === targetShardId);
  if (shard && targetPath) {
    await fetch(`${shard.url}/storage/v1/object/${FOUNDATION_BUCKET}/${targetPath}`, {
      method: "DELETE",
      headers: shardAuthHeaders(shard.secretKey),
    }).catch(() => {});
  }

  if (targetRowId) {
    await supabaseQuery(`foundation_storage_files?id=eq.${encodeURIComponent(targetRowId)}`, {
      method: "DELETE",
    }).catch(() => {});
  }

  if (shard && targetBytes > 0) {
    const { data: shardRow } = await supabaseQuery<any[]>(
      `foundation_storage_shards?id=eq.${shard.id}&select=used_bytes,files_count&limit=1`,
    );
    if (shardRow?.[0]) {
      await supabaseQuery(`foundation_storage_shards?id=eq.${shard.id}`, {
        method: "PATCH",
        body: {
          used_bytes: Math.max(0, Number(shardRow[0].used_bytes || 0) - targetBytes),
          files_count: Math.max(0, Number(shardRow[0].files_count || 0) - 1),
          updated_at: new Date().toISOString(),
        },
      }).catch(() => {});
    }
  }

  invalidateFoundationStorageCache();
}
