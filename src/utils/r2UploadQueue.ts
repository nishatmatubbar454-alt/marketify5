import { useEffect, useState } from 'react';
import { saveVideo } from '../hooks/useVideos';

export interface R2UploadJob {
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
  status: 'queued' | 'uploading' | 'saving' | 'error';
  publicUrl?: string;
  error?: string;
  createdAt: number;
}

export interface R2QueueSnapshot {
  jobs: R2UploadJob[];
  completedCount: number;
  lastCompletedTitle: string;
  lastCompletedAt: number;
}

const MAX_CONCURRENT = 2;
const QUEUE_EVENT = 'mk-r2-global-queue-updated';

let jobs: R2UploadJob[] = [];
let completedCount = 0;
let lastCompletedTitle = '';
let lastCompletedAt = 0;
const activeXhrs = new Map<string, XMLHttpRequest>();
let unloadBound = false;

function getSnapshot(): R2QueueSnapshot {
  return {
    jobs: [...jobs],
    completedCount,
    lastCompletedTitle,
    lastCompletedAt
  };
}

function emitQueue() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(QUEUE_EVENT));
  }
}

function ensureBeforeUnloadGuard() {
  if (unloadBound || typeof window === 'undefined') return;
  unloadBound = true;
  window.addEventListener('beforeunload', (e: BeforeUnloadEvent) => {
    const hasPending = jobs.some(
      (j) => j.status === 'queued' || j.status === 'uploading' || j.status === 'saving'
    );
    if (!hasPending) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

function updateJob(jobId: string, patch: Partial<R2UploadJob>) {
  jobs = jobs.map((j) => (j.jobId === jobId ? { ...j, ...patch } : j));
  emitQueue();
}

function getAdminAuthHeaders(): Record<string, string> {
  try {
    const token = localStorage.getItem('mk-session-token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function readVideoDuration(file: File): Promise<string> {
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

async function processJob(jobId: string) {
  const job = jobs.find((j) => j.jobId === jobId);
  if (!job) return;

  updateJob(jobId, { status: 'uploading', progress: 0, loadedBytes: 0, error: '' });

  try {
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
        'Cloudflare R2 আপলোড সার্ভিস পাওয়া যায়নি। অ্যাডমিন প্যানেল থেকে একবার লগআউট করে আবার লগইন করুন এবং Settings এ R2 Key চেক করুন।'
      );
    }

    const { uploadUrl, publicUrl, contentType } = presignData as {
      uploadUrl: string;
      publicUrl: string;
      contentType: string;
    };

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      activeXhrs.set(jobId, xhr);
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', contentType || 'video/mp4');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
          updateJob(jobId, { progress: pct, loadedBytes: ev.loaded });
        }
      };

      xhr.onload = () => {
        activeXhrs.delete(jobId);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`R2 আপলোড ব্যর্থ হয়েছে (Status ${xhr.status})।`));
        }
      };

      xhr.onerror = () => {
        activeXhrs.delete(jobId);
        reject(new Error('R2 আপলোড ব্যর্থ হয়েছে। ইন্টারনেট সংযোগ অথবা Settings এ গিয়ে "সংযোগ টেস্ট করুন" চেক করুন।'));
      };

      xhr.onabort = () => {
        activeXhrs.delete(jobId);
        reject(new Error('আপলোড বাতিল করা হয়েছে।'));
      };

      xhr.send(job.file);
    });

    // If job was removed while uploading, stop here
    if (!jobs.some((j) => j.jobId === jobId)) {
      pumpQueue();
      return;
    }

    updateJob(jobId, { status: 'saving', progress: 100, loadedBytes: job.file.size, publicUrl });

    await saveVideo(job.targetId, {
      thumbnailUrl: job.thumbnailUrl,
      embedUrl: publicUrl,
      websiteUrl: job.websiteUrl,
      title: job.title,
      sourceName: 'Marketify',
      duration: '',
      status: 'active'
    });

    // Auto-remove from Uploads Queue once successfully published to Public Page / Post History
    jobs = jobs.filter((j) => j.jobId !== jobId);
    completedCount += 1;
    lastCompletedTitle = job.title;
    lastCompletedAt = Date.now();
    emitQueue();
  } catch (err) {
    activeXhrs.delete(jobId);
    // Keep failed job in queue so admin can inspect error and retry with 1 click
    if (jobs.some((j) => j.jobId === jobId)) {
      updateJob(jobId, {
        status: 'error',
        error: err instanceof Error ? err.message : 'ভিডিও আপলোড ব্যর্থ হয়েছে।'
      });
    }
  } finally {
    pumpQueue();
  }
}

function pumpQueue() {
  const runningCount = jobs.filter((j) => j.status === 'uploading' || j.status === 'saving').length;
  const slots = Math.max(0, MAX_CONCURRENT - runningCount);
  if (slots === 0) return;

  const nextBatch = jobs.filter((j) => j.status === 'queued').slice(0, slots);
  for (const job of nextBatch) {
    void processJob(job.jobId);
  }
}

export function enqueueR2UploadJob(input: {
  targetId: string | null;
  title: string;
  thumbnailUrl: string;
  websiteUrl: string;
  fallbackEmbedUrl: string;
  file: File;
  duration: string;
}): string {
  ensureBeforeUnloadGuard();
  const jobId = `r2_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const newJob: R2UploadJob = {
    jobId,
    targetId: input.targetId,
    title: input.title,
    thumbnailUrl: input.thumbnailUrl,
    websiteUrl: input.websiteUrl,
    fallbackEmbedUrl: input.fallbackEmbedUrl,
    file: input.file,
    fileName: input.file.name,
    fileSize: input.file.size,
    duration: input.duration,
    progress: 0,
    loadedBytes: 0,
    status: 'queued',
    createdAt: Date.now()
  };

  jobs = [...jobs, newJob];
  emitQueue();
  pumpQueue();
  return jobId;
}

export function retryR2UploadJob(jobId: string) {
  const target = jobs.find((j) => j.jobId === jobId);
  if (!target || target.status !== 'error') return;
  updateJob(jobId, { status: 'queued', progress: 0, loadedBytes: 0, error: '' });
  pumpQueue();
}

export function retryAllFailedR2Jobs() {
  let changed = false;
  jobs = jobs.map((j) => {
    if (j.status === 'error') {
      changed = true;
      return { ...j, status: 'queued', progress: 0, loadedBytes: 0, error: '' };
    }
    return j;
  });
  if (changed) {
    emitQueue();
    pumpQueue();
  }
}

export function removeR2UploadJob(jobId: string) {
  const xhr = activeXhrs.get(jobId);
  if (xhr) {
    try {
      xhr.abort();
    } catch {}
    activeXhrs.delete(jobId);
  }
  jobs = jobs.filter((j) => j.jobId !== jobId);
  emitQueue();
  pumpQueue();
}

export function useR2UploadQueue(): R2QueueSnapshot {
  const [snap, setSnap] = useState<R2QueueSnapshot>(() => getSnapshot());

  useEffect(() => {
    const sync = () => setSnap(getSnapshot());
    window.addEventListener(QUEUE_EVENT, sync);
    sync();
    return () => window.removeEventListener(QUEUE_EVENT, sync);
  }, []);

  return snap;
}
