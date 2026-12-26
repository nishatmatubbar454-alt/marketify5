import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2Icon, CloudUploadIcon, FilmIcon, ImageIcon, UploadIcon, XIcon } from 'lucide-react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ensureFullCatalogLoaded, saveVideo, useVideos } from '../../hooks/useVideos';
import { extractEmbedSrc } from '../../utils/embed';
import { uploadThumbnail } from '../../utils/uploadImage';
import { enqueueR2UploadJob, formatBytes, readVideoDuration } from '../../utils/r2UploadQueue';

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
  const [queuedNotice, setQueuedNotice] = useState(false);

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
    setQueuedNotice(false);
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
    setQueuedNotice(false);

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
    setQueuedNotice(false);

    const embedUrl = extractEmbedSrc(embedInput);
    const cleanWebsite = websiteUrl.trim();

    if (!embedUrl && !cleanWebsite && !selectedVideo) {
      return setError('দয়া করে ইম্বেড লিংক, ওয়েবসাইট লিংক অথবা সরাসরি ভিডিও ফাইল দিন।');
    }

    const finalThumbnail =
      thumbnailUrl.trim() ||
      'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&auto=format&fit=crop&q=60';
    const finalTitle = title.trim() || 'Untitled post';

    // 3rd Option: Direct Cloudflare R2 Upload (instant 0ms clear -> background queue on /erfan/uploads)
    if (selectedVideo) {
      enqueueR2UploadJob({
        targetId: id ?? null,
        title: finalTitle,
        thumbnailUrl: finalThumbnail,
        websiteUrl: cleanWebsite,
        fallbackEmbedUrl: embedUrl,
        file: selectedVideo,
        duration: selectedDuration
      });

      if (!id) {
        setTitle('');
        setEmbedInput('');
        setWebsiteUrl('');
        setThumbnailUrl('');
        if (fileRef.current) fileRef.current.value = '';
      }
      clearSelectedVideo();

      setQueuedNotice(true);
      setSuccessMsg('✓ Uploads পেজে পাঠানো হয়েছে! পরের ভিডিও এখনই পোস্ট করতে পারেন।');
      window.setTimeout(() => {
        setSuccessMsg('');
        setQueuedNotice(false);
      }, 5000);
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
            <div>
              <span className="block text-[11px] font-semibold text-[#505050] dark:text-white/60 mb-1">
                1. Direct Video Upload (Cloudflare R2)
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
                      {' • সাবমিট করলে Uploads পেজে চলে যাবে'}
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

              <input
                ref={videoFileRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/ogg,.mp4,.webm,.mov,.m4v,.mkv"
                onChange={onPickVideoFile}
                className="hidden"
              />
            </div>

            <Field label="2. Website Link">
              <input
                type="url"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://..."
                className="h-9 w-full rounded-md bg-black/5 px-2.5 text-[13px] text-[#0f0f0f] placeholder:text-[#909090] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white dark:placeholder:text-white/30"
              />
            </Field>

            <Field label="3. Embed Link">
              <textarea
                value={embedInput}
                onChange={(e) => setEmbedInput(e.target.value)}
                rows={2}
                placeholder="Embed URL or iframe..."
                className="w-full rounded-md bg-black/5 px-2.5 py-1.5 text-[12px] text-[#0f0f0f] placeholder:text-[#909090] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white dark:placeholder:text-white/30 resize-none"
              />
            </Field>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-[12px] text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        {successMsg && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
            <span className="flex items-center gap-1.5">
              <CheckCircle2Icon size={14} className="shrink-0" />
              {successMsg}
            </span>
            {queuedNotice && (
              <Link to="/erfan/uploads" className="underline underline-offset-2">
                Uploads দেখুন
              </Link>
            )}
          </div>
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
