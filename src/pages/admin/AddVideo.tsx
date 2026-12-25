import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  CloudUploadIcon,
  FilmIcon,
  ImageIcon,
  RefreshCwIcon,
  UploadIcon,
  XIcon
} from 'lucide-react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ensureFullCatalogLoaded, saveVideo, useVideos } from '../../hooks/useVideos';
import { extractEmbedSrc } from '../../utils/embed';
import { uploadThumbnail } from '../../utils/uploadImage';

interface R2UploadJob {
  jobId: string;
  targetId: string | null;
  title: string;
  thumbnailUrl: string;
  websiteUrl: string;
  fallbackEmbedUrl: string;
  file: File;
  fileName: string;
  fileSize: number;
  duration: string;
  progress: number;
  loadedBytes: number;
  status: 'uploading' | 'saving' | 'done' | 'error';
  publicUrl?: string;
  error?: string;
}

const JOB_EVENT = 'mk-r2-upload-jobs-updated';
let sharedUploadJobs: R2UploadJob[] = [];

function emitJobsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(JOB_EVENT));
  }
}

function updateJob(jobId: string, patch: Partial<R2UploadJob>) {
  sharedUploadJobs = sharedUploadJobs.map((j) => (j.jobId === jobId ? { ...j, ...patch } : j));
  emitJobsUpdated();
}

function removeJob(jobId: string) {
  sharedUploadJobs = sharedUploadJobs.filter((j) => j.jobId !== jobId);
  emitJobsUpdated();
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function readVideoDuration(file: File): Promise<string> {
  return new Promise((resolve) => {
    try {
      const objectUrl = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      const done = (value: string) => {
        URL.revokeObjectURL(objectUrl);
        resolve(value);
      };
      const timer = window.setTimeout(() => done(''), 2500);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const sec = Math.floor(video.duration || 0);
        if (!Number.isFinite(sec) || sec <= 0) return done('');
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        if (h > 0) {
          done(`${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
        } else {
          done(`${m}:${String(s).padStart(2, '0')}`);
        }
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        done('');
      };
      video.src = objectUrl;
    } catch {
      resolve('');
    }
  });
}

function getAdminAuthHeaders(): Record<string, string> {
  try {
    const token = localStorage.getItem('mk-session-token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function runR2UploadJob(
  jobId: string,
  preSigned?: { uploadUrl: string; publicUrl: string; contentType: string }
) {
  const job = sharedUploadJobs.find((j) => j.jobId === jobId);
  if (!job) return;

  updateJob(jobId, { status: 'uploading', progress: 0, loadedBytes: 0, error: '' });

  try {
    let uploadUrl = preSigned?.uploadUrl || '';
    let publicUrl = preSigned?.publicUrl || '';
    let contentType = preSigned?.contentType || '';

    if (!uploadUrl || !publicUrl) {
      const presignRes = await fetch('/api/r2/presign', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders()
        },
        body: JSON.stringify({
          filename: job.file.name,
          contentType: job.file.type || 'video/mp4',
          size: job.file.size
        })
      });

      const ct = presignRes.headers.get('content-type') || '';
      const presignData = ct.includes('application/json')
        ? await presignRes.json().catch(() => null)
        : null;
      if (!presignRes.ok || !presignData?.success || !presignData?.uploadUrl || !presignData?.publicUrl) {
        throw new Error(
          presignData?.error ||
          'Cloudflare R2 আপলোড সার্ভিস পাওয়া যায়নি। দয়া করে অ্যাডমিন প্যানেল থেকে একবার লগআউট করে আবার লগইন করুন এবং Settings এ R2 Key চেক করুন।'
        );
      }

      uploadUrl = presignData.uploadUrl;
      publicUrl = presignData.publicUrl;
      contentType = presignData.contentType || 'video/mp4';
    }

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', contentType || 'video/mp4');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
          updateJob(jobId, { progress: pct, loadedBytes: ev.loaded });
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`R2 আপলোড ব্যর্থ হয়েছে (Status ${xhr.status})।`));
        }
      };

      xhr.onerror = () => {
        reject(new Error('নেটওয়ার্ক সমস্যার কারণে R2 আপলোড সম্পন্ন হয়নি।'));
      };

      xhr.onabort = () => {
        reject(new Error('ভিডিও আপলোড বাতিল করা হয়েছে।'));
      };

      xhr.send(job.file);
    });

    updateJob(jobId, { status: 'saving', progress: 100, loadedBytes: job.file.size, publicUrl });

    const finalDuration = job.duration || (await readVideoDuration(job.file));

    await saveVideo(job.targetId, {
      thumbnailUrl: job.thumbnailUrl,
      embedUrl: publicUrl,
      websiteUrl: job.websiteUrl,
      title: job.title,
      sourceName: 'Marketify',
      duration: finalDuration,
      status: 'active'
    });

    updateJob(jobId, {
      status: 'done',
      progress: 100,
      loadedBytes: job.file.size,
      publicUrl,
      duration: finalDuration
    });
  } catch (err) {
    updateJob(jobId, {
      status: 'error',
      error: err instanceof Error ? err.message : 'ভিডিও আপলোড ব্যর্থ হয়েছে।'
    });
  }
}

export function AddVideo() {
  const { id } = useParams<{ id: string }>();
  const { videos } = useVideos();
  const fileRef = useRef<HTMLInputElement>(null);
  const videoFileRef = useRef<HTMLInputElement>(null);

  const editing = useMemo(() => videos.find((v) => v.id === id), [videos, id]);

  useEffect(() => {
    if (id && !editing) {
      void ensureFullCatalogLoaded();
    }
  }, [id, editing]);

  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [title, setTitle] = useState('');
  const [embedInput, setEmbedInput] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [selectedVideo, setSelectedVideo] = useState<File | null>(null);
  const [selectedDuration, setSelectedDuration] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [r2Status, setR2Status] = useState<{ checked: boolean; configured: boolean; missing: string[] }>({
    checked: false,
    configured: true,
    missing: []
  });
  const [jobs, setJobs] = useState<R2UploadJob[]>(() => [...sharedUploadJobs]);

  useEffect(() => {
    const syncJobs = () => setJobs([...sharedUploadJobs]);
    window.addEventListener(JOB_EVENT, syncJobs);
    return () => window.removeEventListener(JOB_EVENT, syncJobs);
  }, []);

  useEffect(() => {
    const hasActive = jobs.some((j) => j.status === 'uploading' || j.status === 'saving');
    if (!hasActive) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [jobs]);

  useEffect(() => {
    let active = true;
    fetch('/api/r2/status', { headers: getAdminAuthHeaders() })
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (!active || !data?.success) return;
        setR2Status({
          checked: true,
          configured: Boolean(data.configured),
          missing: Array.isArray(data.missing) ? data.missing : []
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!editing) return;
    setThumbnailUrl(editing.thumbnailUrl);
    setTitle(editing.title);
    setEmbedInput(editing.embedUrl);
    setWebsiteUrl(editing.websiteUrl || '');
  }, [editing]);

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccessMsg('');
    setUploading(true);
    try {
      const url = await uploadThumbnail(file);
      setThumbnailUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ফটো আপলোড ব্যর্থ হয়েছে।');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onPickVideoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccessMsg('');

    const MAX_BYTES = 2 * 1024 * 1024 * 1024;
    if (file.size > MAX_BYTES) {
      setError('ভিডিও ফাইল সর্বোচ্চ ২ GB হতে পারবে।');
      if (videoFileRef.current) videoFileRef.current.value = '';
      return;
    }

    setSelectedVideo(file);
    setSelectedDuration('');
    void readVideoDuration(file).then((dur) => {
      if (dur) setSelectedDuration(dur);
    });
    if (videoFileRef.current) videoFileRef.current.value = '';
  };

  const clearSelectedVideo = () => {
    setSelectedVideo(null);
    setSelectedDuration('');
    if (videoFileRef.current) videoFileRef.current.value = '';
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const embedUrl = extractEmbedSrc(embedInput);
    const cleanWebsite = websiteUrl.trim();

    if (!embedUrl && !cleanWebsite && !selectedVideo) {
      return setError('দয়া করে ইম্বেড লিংক, ওয়েবসাইট লিংক অথবা সরাসরি ভিডিও ফাইল দিন।');
    }

    const finalThumbnail =
      thumbnailUrl.trim() ||
      'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&auto=format&fit=crop&q=60';
    const finalTitle = title.trim() || 'Untitled post';

    // 3rd Option: Direct Cloudflare R2 Upload (instant 0ms form clear + full background upload & auto-publish)
    if (selectedVideo) {
      const jobId = `r2_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const newJob: R2UploadJob = {
        jobId,
        targetId: id ?? null,
        title: finalTitle,
        thumbnailUrl: finalThumbnail,
        websiteUrl: cleanWebsite,
        fallbackEmbedUrl: embedUrl,
        file: selectedVideo,
        fileName: selectedVideo.name,
        fileSize: selectedVideo.size,
        duration: selectedDuration,
        progress: 0,
        loadedBytes: 0,
        status: 'uploading'
      };

      sharedUploadJobs = [newJob, ...sharedUploadJobs].slice(0, 8);
      emitJobsUpdated();

      // Clear form immediately (0ms) so admin can post the next video right away
      if (!id) {
        setTitle('');
        setEmbedInput('');
        setWebsiteUrl('');
        setThumbnailUrl('');
        if (fileRef.current) fileRef.current.value = '';
      }
      clearSelectedVideo();

      setSuccessMsg('✓ সাবমিট হয়েছে! ব্যাকগ্রাউন্ডে আপলোড হচ্ছে—শেষ হলেই অটো ইউজার প্যানেলে চলে যাবে।');
      window.setTimeout(() => setSuccessMsg(''), 4000);
      window.scrollTo({ top: 0, behavior: 'smooth' });

      void runR2UploadJob(jobId);
      return;
    }

    // Existing 2 Options: Embed Link or Website Link (unchanged instant save)
    setSaving(true);
    try {
      const targetId = id ?? null;
      await saveVideo(targetId, {
        thumbnailUrl: finalThumbnail,
        embedUrl,
        websiteUrl: cleanWebsite,
        title: finalTitle,
        sourceName: 'Marketify',
        duration: '',
        status: 'active'
      });

      setSaving(false);
      setSuccessMsg(id ? '✓ ভিডিও সফলভাবে আপডেট হয়েছে!' : '✓ ভিডিও সফলভাবে পাবলিশ হয়েছে!');
      window.setTimeout(() => setSuccessMsg(''), 3000);

      if (!id) {
        setTitle('');
        setEmbedInput('');
        setWebsiteUrl('');
        setThumbnailUrl('');
        if (fileRef.current) fileRef.current.value = '';
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  return (
    <AdminLayout title={id ? 'Edit Video' : 'Add New Video'}>
      <form
        onSubmit={onSubmit}
        className="max-w-md space-y-3 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5"
      >
        <div>
          <span className="block text-[11px] font-semibold text-[#505050] dark:text-white/60 mb-1">
            Thumbnail
          </span>
          <div className="flex items-center gap-2.5">
            <div className="grid h-12 w-20 shrink-0 place-items-center overflow-hidden rounded-md bg-black/5 dark:bg-white/10">
              {thumbnailUrl ? (
                <img src={thumbnailUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <ImageIcon size={18} className="text-[#909090]" />
              )}
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="flex items-center gap-1.5 rounded-md bg-[#0f0f0f] px-3 py-1.5 text-[12px] font-medium text-white transition-opacity duration-150 ease-out dark:bg-white dark:text-[#0f0f0f] disabled:opacity-50"
            >
              <UploadIcon size={13} />
              {uploading ? 'Uploading...' : thumbnailUrl ? 'Change Image' : 'Upload Image'}
            </button>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={onPickFile}
            className="hidden"
          />
        </div>

        <Field label="Title">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
            className="h-9 w-full rounded-md bg-black/5 px-2.5 text-[13px] text-[#0f0f0f] placeholder:text-[#909090] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white dark:placeholder:text-white/30"
          />
        </Field>

        <div className="pt-0.5">
          <p className="text-[10px] font-medium text-[#707070] dark:text-white/45 mb-2">
            নিচের ৩টির যেকোনো ১টি পূরণ করলেই হবে:
          </p>

          <div className="space-y-3">
            <Field label="1. Embed Link">
              <textarea
                value={embedInput}
                onChange={(e) => setEmbedInput(e.target.value)}
                rows={2}
                placeholder="Embed URL or iframe..."
                className="w-full rounded-md bg-black/5 px-2.5 py-1.5 text-[12px] text-[#0f0f0f] placeholder:text-[#909090] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white dark:placeholder:text-white/30 resize-none"
              />
            </Field>

            <Field label="2. Website Link">
              <input
                type="url"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://..."
                className="h-9 w-full rounded-md bg-black/5 px-2.5 text-[13px] text-[#0f0f0f] placeholder:text-[#909090] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white dark:placeholder:text-white/30"
              />
            </Field>

            <div>
              <span className="block text-[11px] font-semibold text-[#505050] dark:text-white/60 mb-1">
                3. Direct Video Upload (Cloudflare R2)
              </span>

              {selectedVideo ? (
                <div className="flex items-center gap-2 rounded-md bg-emerald-500/10 px-2.5 py-2 ring-1 ring-emerald-500/25">
                  <FilmIcon size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium text-[#0f0f0f] dark:text-white">
                      {selectedVideo.name}
                    </p>
                    <p className="text-[10px] text-[#606060] dark:text-white/55">
                      {formatBytes(selectedVideo.size)}
                      {selectedDuration ? ` • ${selectedDuration}` : ''}
                      {' • সাবমিট করলে R2 তে অটো আপলোড হবে'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearSelectedVideo}
                    aria-label="Remove video"
                    className="rounded p-1 text-[#606060] hover:bg-black/10 hover:text-[#0f0f0f] dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <XIcon size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => videoFileRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-black/20 bg-black/[0.03] px-3 py-2.5 text-[12px] font-medium text-[#303030] transition-colors hover:border-brand hover:bg-brand/5 dark:border-white/20 dark:bg-white/5 dark:text-white/80 dark:hover:border-brand"
                >
                  <CloudUploadIcon size={15} />
                  ভিডিও সিলেক্ট করুন (MP4 / WebM / MOV)
                </button>
              )}

              {r2Status.checked && !r2Status.configured && (
                <p className="mt-1 text-[10px] text-amber-700 dark:text-amber-400">
                  নোট: Cloudflare R2 সেটআপ বাকি আছে ({r2Status.missing.join(', ')})।
                </p>
              )}

              <input
                ref={videoFileRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/ogg,.mp4,.webm,.mov,.m4v,.mkv"
                onChange={onPickVideoFile}
                className="hidden"
              />
            </div>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-[12px] text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        {successMsg && (
          <p className="flex items-center gap-1.5 text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2Icon size={14} className="shrink-0" />
            <span>{successMsg}</span>
          </p>
        )}

        <button
          type="submit"
          disabled={saving || uploading}
          className="h-9 w-full rounded-md bg-brand text-[13px] font-semibold text-[#0f0f0f] transition-opacity duration-150 ease-out disabled:opacity-70"
        >
          {uploading
            ? 'ছবি তৈরি হচ্ছে...'
            : saving
              ? 'Saving...'
              : selectedVideo
                ? id
                  ? 'Upload & Update Video'
                  : 'Submit & Upload to R2'
                : id
                  ? 'Update Video'
                  : 'Publish'}
        </button>
      </form>

      {jobs.length > 0 && (
        <div className="mt-3 max-w-md space-y-2">
          <p className="text-[11px] font-semibold text-[#505050] dark:text-white/60">
            Cloudflare R2 ব্যাকগ্রাউন্ড আপলোড
          </p>
          {jobs.map((job) => (
            <div
              key={job.jobId}
              className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5"
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] font-semibold text-[#0f0f0f] dark:text-white">
                    {job.title}
                  </p>
                  <p className="truncate text-[10px] text-[#707070] dark:text-white/50">
                    {job.fileName} • {formatBytes(job.fileSize)}
                  </p>
                </div>

                {job.status === 'error' && (
                  <button
                    type="button"
                    onClick={() => void runR2UploadJob(job.jobId)}
                    className="flex shrink-0 items-center gap-1 rounded bg-black/5 px-2 py-1 text-[10px] font-semibold text-[#0f0f0f] hover:bg-black/10 dark:bg-white/10 dark:text-white"
                  >
                    <RefreshCwIcon size={11} />
                    আবার
                  </button>
                )}

                {(job.status === 'done' || job.status === 'error') && (
                  <button
                    type="button"
                    onClick={() => removeJob(job.jobId)}
                    aria-label="Dismiss"
                    className="shrink-0 rounded p-0.5 text-[#808080] hover:bg-black/5 hover:text-[#0f0f0f] dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    <XIcon size={13} />
                  </button>
                )}
              </div>

              {(job.status === 'uploading' || job.status === 'saving') && (
                <div className="mt-2">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-brand transition-[width] duration-200"
                      style={{ width: `${Math.max(4, job.progress)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[10px] text-[#606060] dark:text-white/55">
                    {job.status === 'saving'
                      ? 'আপলোড শেষ! লিংক অটো যুক্ত করে পাবলিশ করা হচ্ছে...'
                      : `আপলোড হচ্ছে: ${job.progress}% (${formatBytes(job.loadedBytes)} / ${formatBytes(job.fileSize)})`}
                  </p>
                </div>
              )}

              {job.status === 'done' && (
                <div className="mt-1.5 space-y-0.5">
                  <p className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2Icon size={13} className="shrink-0" />
                    R2 আপলোড সম্পন্ন ও ওয়েবসাইটে পাবলিশ হয়েছে!
                  </p>
                  {job.publicUrl && (
                    <p className="truncate text-[10px] text-[#707070] dark:text-white/45">
                      {job.publicUrl}
                    </p>
                  )}
                </div>
              )}

              {job.status === 'error' && (
                <p className="mt-1.5 flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
                  <AlertCircleIcon size={13} className="shrink-0" />
                  <span>{job.error}</span>
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-semibold text-[#505050] dark:text-white/60 mb-1">
        {label}
      </span>
      <div>{children}</div>
    </label>
  );
}
