import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  FileCode2,
  FileText,
  Film,
  HardDrive,
  Image as ImageIcon,
  Package,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  apiJson,
  formatStorageBytes,
  migrateExistingFoundationLessons,
  type MigrationReport,
} from '@/lib/foundation-media-compress';

interface ShardInfo {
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
  status: 'active' | 'near_full' | 'full' | 'error';
  error?: string;
}

interface StoredFileInfo {
  id: string;
  shardId: number;
  shardLabel: string;
  objectPath: string;
  publicUrl: string;
  fileName: string;
  mediaType: string;
  originalBytes: number;
  storedBytes: number;
  savedBytes: number;
  compressionNote: string;
  createdAt: string;
}

interface StorageStatusResponse {
  totalQuotaBytes: number;
  totalUsedBytes: number;
  totalRemainingBytes: number;
  totalSavedBytes: number;
  totalFiles: number;
  shards: ShardInfo[];
  files: StoredFileInfo[];
}

const TYPE_META: Record<string, { label: string; Icon: any; cls: string }> = {
  image: { label: 'صورة مضغوطة', Icon: ImageIcon, cls: 'bg-emerald-500/15 text-emerald-700' },
  video: { label: 'فيديو', Icon: Film, cls: 'bg-blue-500/15 text-blue-700' },
  html: { label: 'ملف HTML', Icon: FileCode2, cls: 'bg-purple-500/15 text-purple-700' },
  bundle: { label: 'موقع مضغوط', Icon: Package, cls: 'bg-amber-500/15 text-amber-800' },
  document: { label: 'مستند / PDF', Icon: FileText, cls: 'bg-rose-500/15 text-rose-700' },
};

export function FoundationStorageDashboard() {
  const [data, setData] = useState<StorageStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [migrating, setMigrating] = useState(false);
  const [migStage, setMigStage] = useState('');
  const [migPct, setMigPct] = useState(0);
  const [migReport, setMigReport] = useState<MigrationReport | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async (live = false) => {
    if (live) setSyncing(true);
    else setLoading(true);
    setErr('');
    try {
      const res = await apiJson(`/api/teacher/foundation/storage/status${live ? '?live=1' : ''}`);
      setData(res);
    } catch (e: any) {
      setErr(e?.message || 'تعذر تحميل حالة وحدات تخزين التأسيس');
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const handleDelete = async (f: StoredFileInfo) => {
    if (!window.confirm(`حذف الملف "${f.fileName}" من ${f.shardLabel} وتحرير ${formatStorageBytes(f.storedBytes)}؟`)) {
      return;
    }
    setDeletingId(f.id);
    try {
      await apiJson(`/api/teacher/foundation/storage/file?id=${encodeURIComponent(f.id)}`, {
        method: 'DELETE',
      });
      await load(false);
    } catch (e: any) {
      setErr(e?.message || 'تعذر حذف الملف');
    } finally {
      setDeletingId('');
    }
  };

  const handleCopy = (f: StoredFileInfo) => {
    void navigator.clipboard?.writeText(f.publicUrl);
    setCopiedId(f.id);
    window.setTimeout(() => setCopiedId(''), 1800);
  };

  const handleMigrate = async () => {
    if (migrating) return;
    setMigrating(true);
    setMigReport(null);
    setMigStage('بدء فحص دروس التأسيس...');
    setMigPct(2);
    setErr('');
    try {
      const rep = await migrateExistingFoundationLessons((lbl, p) => {
        setMigStage(lbl);
        setMigPct(p);
      });
      setMigReport(rep);
      await load(false);
    } catch (e: any) {
      setErr(e?.message || 'تعذر إكمال نقل الملفات القديمة');
    } finally {
      setMigrating(false);
    }
  };

  const totalPct =
    data && data.totalQuotaBytes > 0
      ? Math.min(100, Math.round((data.totalUsedBytes / data.totalQuotaBytes) * 1000) / 10)
      : 0;

  return (
    <section
      className="mt-8 rounded-3xl border border-amber-400/35 bg-card p-6 shadow-sm sm:p-8"
      data-testid="card-foundation-storage-pool"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#071538] to-[#17398f] text-amber-300 shadow-md">
            <Database size={22} />
          </span>
          <div>
            <h3 className="font-display text-lg font-extrabold text-primary sm:text-xl">
              وحدات تخزين التأسيس السحابية (5 × 1 جيجابايت)
            </h3>
            <p className="text-xs font-semibold text-muted-foreground">
              تخزين مستقل مخصص لصور وفيديوهات وملفات HTML ومستندات التأسيس مع ضغط تلقائي عالي الجودة.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleMigrate()}
            disabled={migrating || loading}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-l from-[#071538] to-[#17398f] px-4 text-xs font-extrabold text-amber-300 shadow-sm transition-all hover:brightness-110 disabled:opacity-60"
            data-testid="button-migrate-foundation-files"
          >
            <UploadCloud size={15} />
            {migrating ? `جارٍ النقل (${migPct}%)...` : 'نقل وضغط ملفات التأسيس القديمة'}
          </button>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={syncing || loading}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-border bg-secondary px-4 text-xs font-extrabold text-primary transition-colors hover:bg-secondary/80 disabled:opacity-60"
          >
            <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'جارٍ الفحص الفعلي...' : 'تحديث المساحة الفعلي'}
          </button>
        </div>
      </div>

      {migrating ? (
        <div className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-50/70 p-4">
          <div className="mb-1.5 flex items-center justify-between text-xs font-extrabold text-[#071538]">
            <span>{migStage}</span>
            <span className="tabular-nums">{migPct}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-amber-200/60">
            <div className="h-full rounded-full bg-gradient-to-l from-[#071538] to-[#d9a521] transition-[width] duration-300" style={{ width: `${migPct}%` }} />
          </div>
        </div>
      ) : null}

      {migReport ? (
        <div className="mt-4 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900">
          ✓ اكتمل الفحص: تم فحص {migReport.scannedLessons} درساً، وتحديث {migReport.updatedLessons} درساً، ونقل وضغط{' '}
          {migReport.migratedFiles} ملفاً (توفير {formatStorageBytes(migReport.savedBytes)}).
          {migReport.errors.length > 0 ? (
            <span className="mt-1 block text-amber-800">
              ملاحظات ({migReport.errors.length}): {migReport.errors.slice(0, 3).join(' · ')}
            </span>
          ) : null}
        </div>
      ) : null}

      {err ? (
        <div className="mt-4 rounded-2xl bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
          {err}
        </div>
      ) : null}

      {loading && !data ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-2xl bg-secondary/70" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* ملخص المساحة الإجمالية */}
          <div className="mt-6 grid gap-3 rounded-2xl bg-gradient-to-l from-[#050c24] via-[#0a1f5c] to-[#17398f] p-5 text-white sm:grid-cols-4">
            <div>
              <span className="text-[11px] font-bold text-amber-200/85">إجمالي السعة (5 وحدات)</span>
              <p className="mt-1 font-display text-xl font-black text-white" dir="ltr">
                {formatStorageBytes(data.totalQuotaBytes)}
              </p>
              <span className="text-[11px] text-slate-300">{data.totalFiles} ملف مسجّل</span>
            </div>
            <div>
              <span className="text-[11px] font-bold text-amber-200/85">المستخدم فعلياً</span>
              <p className="mt-1 font-display text-xl font-black text-amber-300" dir="ltr">
                {formatStorageBytes(data.totalUsedBytes)}
              </p>
              <span className="text-[11px] text-slate-300">{totalPct}% من السعة الكلية</span>
            </div>
            <div>
              <span className="text-[11px] font-bold text-amber-200/85">المتبقي ليمتلئ بالكامل</span>
              <p className="mt-1 font-display text-xl font-black text-emerald-300" dir="ltr">
                {formatStorageBytes(data.totalRemainingBytes)}
              </p>
              <span className="text-[11px] text-slate-300">جاهز لاستقبال الملفات</span>
            </div>
            <div>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-200/85">
                <Sparkles size={12} /> وفّرناه بالضغط الذكي
              </span>
              <p className="mt-1 font-display text-xl font-black text-sky-300" dir="ltr">
                {formatStorageBytes(data.totalSavedBytes)}
              </p>
              <span className="text-[11px] text-slate-300">مساحة محفوظة بجودة عالية</span>
            </div>
          </div>

          {/* بطاقات الوحدات الخمس */}
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {data.shards.map((s) => {
              const barColor =
                s.status === 'full' || s.pctUsed >= 95
                  ? 'bg-red-500'
                  : s.status === 'near_full' || s.pctUsed >= 80
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
              const badgeCls =
                s.status === 'error'
                  ? 'bg-red-100 text-red-700'
                  : s.status === 'full'
                    ? 'bg-red-100 text-red-700'
                    : s.status === 'near_full'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800';
              const badgeText =
                s.status === 'error'
                  ? 'تحتاج فحص'
                  : s.status === 'full'
                    ? 'ممتلئة 100%'
                    : s.status === 'near_full'
                      ? 'قاربت على الامتلاء'
                      : 'نشطة ومتاحة';

              return (
                <div
                  key={s.id}
                  className="flex flex-col justify-between rounded-2xl border border-border bg-background/70 p-4 transition-all hover:border-amber-400/60 hover:shadow-md"
                  data-testid={`shard-card-${s.id}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-black text-primary">
                        <HardDrive size={15} className="text-amber-600" />
                        {s.label}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${badgeCls}`}>
                        {badgeText}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground" dir="ltr">
                      {s.projectRef}
                    </p>

                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                        <span className="text-muted-foreground">الاستهلاك</span>
                        <span className="tabular-nums text-primary" dir="ltr">
                          {s.pctUsed}%
                        </span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-secondary">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                          style={{ width: `${Math.max(2, s.pctUsed)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1 border-t border-border pt-2.5 text-[11px] font-bold">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">المستخدم:</span>
                      <span className="tabular-nums text-primary" dir="ltr">
                        {formatStorageBytes(s.usedBytes)} / 1 GB
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">المتبقي ليمتلئ:</span>
                      <span className="tabular-nums font-extrabold text-emerald-700" dir="ltr">
                        {formatStorageBytes(s.remainingBytes)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">عدد الملفات:</span>
                      <span className="tabular-nums text-primary">{s.filesCount} ملف</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* سجل الملفات المرفوعة حديثاً */}
          <div className="mt-6">
            <div className="mb-3 flex items-center justify-between">
              <h4 className="font-display text-sm font-extrabold text-primary">
                سجل ملفات التأسيس المسجّلة ({data.files.length})
              </h4>
              <span className="text-[11px] font-semibold text-muted-foreground">
                يُظهر حجم الملف قبل الضغط وبعده والوحدة المسجّل بها
              </span>
            </div>
            {data.files.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-xs font-bold text-muted-foreground">
                لم تُرفع ملفات عبر نظام التخزين الموزع بعد — بمجرد رفع أول صورة أو فيديو أو ملف HTML في التأسيس سيظهر هنا فوراً.
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {data.files.slice(0, 20).map((f) => {
                  const tm = TYPE_META[f.mediaType] || TYPE_META.document;
                  const Icon = tm.Icon;
                  return (
                    <div
                      key={f.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex min-w-[200px] flex-1 items-center gap-2.5">
                        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tm.cls}`}>
                          <Icon size={16} />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-extrabold text-primary" dir="ltr">
                            {f.fileName}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-muted-foreground">
                            <span className="rounded-md bg-secondary px-1.5 py-0.5 text-primary">
                              {f.shardLabel}
                            </span>
                            <span dir="ltr">{formatStorageBytes(f.storedBytes)}</span>
                            {f.savedBytes > 0 ? (
                              <span className="text-emerald-700" dir="ltr">
                                (وفّر {formatStorageBytes(f.savedBytes)} من {formatStorageBytes(f.originalBytes)})
                              </span>
                            ) : null}
                            {f.compressionNote ? <span>· {f.compressionNote}</span> : null}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopy(f)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-[11px] font-bold text-primary hover:bg-secondary"
                          title="نسخ الرابط"
                        >
                          {copiedId === f.id ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                          {copiedId === f.id ? 'نُسخ' : 'نسخ'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === f.id}
                          onClick={() => void handleDelete(f)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50"
                          title="حذف الملف وتحرير المساحة"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
