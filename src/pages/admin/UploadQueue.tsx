import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  CloudUploadIcon,
  FilmIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon
} from 'lucide-react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import {
  formatBytes,
  removeR2UploadJob,
  retryAllFailedR2Jobs,
  retryR2UploadJob,
  useR2UploadQueue
} from '../../utils/r2UploadQueue';

export function UploadQueue() {
  const { jobs, completedCount, lastCompletedTitle } = useR2UploadQueue();

  const uploadingCount = jobs.filter((j) => j.status === 'uploading' || j.status === 'saving').length;
  const queuedCount = jobs.filter((j) => j.status === 'queued').length;
  const errorCount = jobs.filter((j) => j.status === 'error').length;

  return (
    <AdminLayout title="Uploads Queue">
      <div className="max-w-3xl space-y-4">
        {/* Top Action & Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="rounded-md bg-brand/15 px-2.5 py-1 font-semibold text-[#0f0f0f] dark:text-brand">
              আপলোড হচ্ছে: {uploadingCount}
            </span>
            <span className="rounded-md bg-black/5 px-2.5 py-1 font-medium text-[#505050] dark:bg-white/10 dark:text-white/75">
              অপেক্ষমান: {queuedCount}
            </span>
            {errorCount > 0 && (
              <span className="rounded-md bg-red-500/15 px-2.5 py-1 font-semibold text-red-600 dark:text-red-400">
                এরর: {errorCount}
              </span>
            )}
            <span className="rounded-md bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-600 dark:text-emerald-400">
              পাবলিশ সম্পন্ন: {completedCount}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {errorCount > 0 && (
              <button
                type="button"
                onClick={retryAllFailedR2Jobs}
                className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-[12px] font-semibold text-[#0f0f0f] hover:bg-amber-400"
              >
                <RefreshCwIcon size={13} />
                সবগুলো আবার চেষ্টা করুন
              </button>
            )}
            <Link
              to="/erfan/add"
              className="flex items-center gap-1.5 rounded-md bg-[#0f0f0f] px-3 py-1.5 text-[12px] font-semibold text-white dark:bg-white dark:text-[#0f0f0f]"
            >
              <PlusIcon size={14} />
              নতুন পোস্ট
            </Link>
          </div>
        </div>

        {/* Last Auto-Published Notice */}
        {lastCompletedTitle && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-[12px] text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-400">
            <span className="flex items-center gap-1.5 font-medium truncate">
              <CheckCircle2Icon size={15} className="shrink-0" />
              <span className="truncate">
                "{lastCompletedTitle}" আপলোড শেষ হয়ে অটো পাবলিক পেজে চলে গেছে!
              </span>
            </span>
            <Link
              to="/erfan/dashboard"
              className="shrink-0 font-bold underline underline-offset-2"
            >
              Post History দেখুন
            </Link>
          </div>
        )}

        {/* Active / Queued / Failed Jobs */}
        {jobs.length === 0 ? (
          <div className="rounded-xl bg-white px-5 py-12 text-center shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5">
            <CloudUploadIcon size={34} className="mx-auto text-[#909090]" />
            <p className="mt-3 text-[14px] font-semibold text-[#0f0f0f] dark:text-white">
              এখন কোনো ভিডিও আপলোড বাকি নেই
            </p>
            <p className="mt-1 text-[12px] text-[#606060] dark:text-white/55">
              পোস্ট পেজ থেকে ভিডিও সাবমিট করলে এখানে লাইভ কত পার্সেন্ট আপলোড হয়েছে দেখা যাবে। আপলোড শেষ হলে এখান থেকে অটো সরে গিয়ে পাবলিক পেজ ও Post History তে চলে যাবে।
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Link
                to="/erfan/add"
                className="rounded-md bg-brand px-4 py-2 text-[13px] font-bold text-[#0f0f0f]"
              >
                নতুন ভিডিও আপলোড করুন
              </Link>
              <Link
                to="/erfan/dashboard"
                className="rounded-md bg-black/5 px-4 py-2 text-[13px] font-semibold text-[#303030] dark:bg-white/10 dark:text-white"
              >
                Post History দেখুন
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {jobs.map((job) => (
              <div
                key={job.jobId}
                className="rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5"
              >
                <div className="flex items-start gap-3">
                  <div className="grid h-14 w-24 shrink-0 place-items-center overflow-hidden rounded-md bg-black/10 dark:bg-white/10">
                    {job.thumbnailUrl ? (
                      <img src={job.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <FilmIcon size={20} className="text-[#909090]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-[#0f0f0f] dark:text-white">
                          {job.title}
                        </p>
                        <p className="truncate text-[11px] text-[#707070] dark:text-white/50">
                          {job.fileName} • {formatBytes(job.fileSize)}
                          {job.duration ? ` • ${job.duration}` : ''}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {job.status === 'error' && (
                          <button
                            type="button"
                            onClick={() => retryR2UploadJob(job.jobId)}
                            className="flex items-center gap-1 rounded-md bg-brand px-2.5 py-1 text-[11px] font-bold text-[#0f0f0f]"
                          >
                            <RefreshCwIcon size={12} />
                            রিট্রাই
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeR2UploadJob(job.jobId)}
                          aria-label="Remove upload"
                          title="বাতিল/মুছে ফেলুন"
                          className="rounded-md bg-black/5 p-1.5 text-[#606060] hover:bg-red-500/15 hover:text-red-600 dark:bg-white/10 dark:text-white/60 dark:hover:text-red-400"
                        >
                          <Trash2Icon size={13} />
                        </button>
                      </div>
                    </div>

                    {job.status === 'queued' && (
                      <p className="mt-2 text-[11px] font-medium text-[#606060] dark:text-white/60">
                        অপেক্ষমান — আগের আপলোড শেষ হলেই অটো শুরু হবে...
                      </p>
                    )}

                    {(job.status === 'uploading' || job.status === 'saving') && (
                      <div className="mt-2">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                          <div
                            className="h-full rounded-full bg-brand transition-[width] duration-200"
                            style={{ width: `${Math.max(4, job.progress)}%` }}
                          />
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[#606060] dark:text-white/60">
                          <span>
                            {job.status === 'saving'
                              ? 'আপলোড শেষ! পাবলিক পেজে পাবলিশ হচ্ছে...'
                              : `Cloudflare R2 তে আপলোড হচ্ছে (${formatBytes(job.loadedBytes)} / ${formatBytes(job.fileSize)})`}
                          </span>
                          <span className="font-bold text-[#0f0f0f] dark:text-white">
                            {job.progress}%
                          </span>
                        </div>
                      </div>
                    )}

                    {job.status === 'error' && (
                      <p className="mt-2 flex items-start gap-1.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                        <AlertCircleIcon size={14} className="mt-0.5 shrink-0" />
                        <span>{job.error || 'আপলোড ব্যর্থ হয়েছে। রিট্রাই বাটনে ক্লিক করে আবার চেষ্টা করুন।'}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
