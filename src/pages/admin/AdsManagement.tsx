import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2Icon,
  DownloadIcon,
  ExternalLinkIcon,
  LayersIcon,
  Link2Icon,
  PlusIcon,
  ShieldAlertIcon,
  SparklesIcon,
  Trash2Icon
} from 'lucide-react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { removeAd, saveAd, useAds } from '../../hooks/useAds';
import { setDownloadDirectLink, useDownloadDirectLink } from '../../utils/downloadLink';
import { extractSmartLinkUrl } from '../../utils/smartLink';
import type { Ad, AdType } from '../../types';

const PLACEHOLDER_SCRIPT = '<script>/* Ad script here */</script>';

const AD_TYPE_LABELS: Record<AdType, string> = {
  smart_link: 'Smart Link (Click Redirect)',
  social_bar: 'Social Bar / Popunder / Push Script',
  banner_468x60: 'Banner Ad (468x60 / 300x250 / 728x90 / Image)',
  in_feed: 'In-Feed / Native Banner'
};

function getPlacementForType(type: AdType): string {
  if (type === 'smart_link') return 'Global Click Redirect (Smart Link)';
  if (type === 'social_bar') return 'Video, Trending, History & Favorites';
  if (type === 'in_feed') return 'Public Feed & Video Page';
  return 'Public Feed & Video Page';
}

type SectionTab = 'all' | 'smart_link' | 'social_bar' | 'banner' | 'download';

export function AdsManagement() {
  const { ads } = useAds();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [activeTab, setActiveTab] = useState<SectionTab>('all');

  // Separate composer states for Smart Link vs Social Bar vs Banner/In-Feed
  const [smartName, setSmartName] = useState('');
  const [smartUrl, setSmartUrl] = useState('');
  const [creatingSmart, setCreatingSmart] = useState(false);

  const [socialName, setSocialName] = useState('');
  const [socialScript, setSocialScript] = useState('');
  const [creatingSocial, setCreatingSocial] = useState(false);

  const [bannerType, setBannerType] = useState<'banner_468x60' | 'in_feed'>('banner_468x60');
  const [bannerName, setBannerName] = useState('');
  const [bannerScript, setBannerScript] = useState('');
  const [creatingBanner, setCreatingBanner] = useState(false);

  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev };
      ads.forEach((ad) => {
        if (next[ad.id] === undefined) next[ad.id] = ad.script;
      });
      return next;
    });
  }, [ads]);

  const { downloadLink } = useDownloadDirectLink();
  const [downloadUrlInput, setDownloadUrlInput] = useState(downloadLink);
  const [downloadMsg, setDownloadMsg] = useState('');
  const [savingDownload, setSavingDownload] = useState(false);

  useEffect(() => {
    setDownloadUrlInput(downloadLink);
  }, [downloadLink]);

  const handleSaveDownloadLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDownload(true);
    setDownloadMsg('');
    try {
      await setDownloadDirectLink(downloadUrlInput);
      setDownloadMsg('✓ ডাউনলোড ডিরেক্ট লিংক সফলভাবে সংরক্ষিত হয়েছে!');
      window.setTimeout(() => setDownloadMsg(''), 3000);
    } catch {
      setDownloadMsg('❌ ডিরেক্ট লিংক সংরক্ষণ ব্যর্থ হয়েছে');
    } finally {
      setSavingDownload(false);
    }
  };

  const notify = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 3500);
  };

  const [localAdsState, setLocalAdsState] = useState<Ad[]>([]);

  useEffect(() => {
    setLocalAdsState(ads);
  }, [ads]);

  const smartLinkAds = useMemo(
    () => localAdsState.filter((a) => a.type === 'smart_link'),
    [localAdsState]
  );
  const socialBarAds = useMemo(
    () => localAdsState.filter((a) => a.type === 'social_bar'),
    [localAdsState]
  );
  const bannerAndFeedAds = useMemo(
    () => localAdsState.filter((a) => a.type === 'banner_468x60' || a.type === 'in_feed'),
    [localAdsState]
  );

  const persist = async (ad: Ad, patch: Partial<Ad>) => {
    const nextScript = patch.script !== undefined ? patch.script : ad.script;
    const isReplacingPlaceholder =
      ad.script.trim() === PLACEHOLDER_SCRIPT &&
      nextScript.trim().length > 0 &&
      nextScript.trim() !== PLACEHOLDER_SCRIPT;

    const resolvedType = patch.type ?? ad.type;
    const resolvedStatus =
      patch.status !== undefined
        ? patch.status
        : isReplacingPlaceholder && ad.status === 'off'
          ? 'on'
          : ad.status;

    const updated: Ad = {
      ...ad,
      ...patch,
      type: resolvedType,
      status: resolvedStatus,
      placement: patch.type ? getPlacementForType(resolvedType) : ad.placement,
      updatedAt: Date.now()
    };

    setLocalAdsState((prev) => prev.map((a) => (a.id === ad.id ? updated : a)));
    setSavingId(ad.id);
    try {
      await saveAd(updated);
      if (patch.status) {
        notify(`✓ "${updated.name}" ${updated.status === 'on' ? 'চালু (ON) করা হয়েছে' : 'বন্ধ (OFF) করা হয়েছে'}!`);
      } else if (isReplacingPlaceholder && updated.status === 'on') {
        notify(`✓ "${updated.name}" সেভ এবং সাথে সাথে চালু (ON) করা হয়েছে!`);
      } else {
        notify(`✓ "${updated.name}" সফলভাবে সেভ এবং সিঙ্ক হয়েছে!`);
      }
    } catch {
      notify('❌ অ্যাড সংরক্ষণ করতে সমস্যা হয়েছে।');
    } finally {
      setSavingId(null);
    }
  };

  const handleCreateSmartLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = smartUrl.trim();
    if (!cleanUrl) {
      notify('❌ স্মার্ট লিংক URL বসান (যেমন: https://...)।');
      return;
    }
    if (!extractSmartLinkUrl(cleanUrl)) {
      notify('❌ স্মার্ট লিংকে শুধু সরাসরি https://... লিংক দিন (<script> কোড Social Bar সেকশনে দিন)।');
      return;
    }

    const count = smartLinkAds.length + 1;
    const resolvedName = smartName.trim() || `Smart Link #${count}`;
    const id = `ad_smart_link_${Date.now()}`;
    const now = Date.now();

    const newAd: Ad = {
      id,
      name: resolvedName,
      type: 'smart_link',
      script: cleanUrl,
      status: 'on',
      placement: getPlacementForType('smart_link'),
      createdAt: now,
      updatedAt: now
    };

    setCreatingSmart(true);
    try {
      setDrafts((d) => ({ ...d, [id]: cleanUrl }));
      await saveAd(newAd);
      setSmartName('');
      setSmartUrl('');
      notify(`✓ স্মার্ট লিংক "${resolvedName}" যুক্ত এবং চালু (ON) করা হয়েছে!`);
    } catch {
      notify('❌ স্মার্ট লিংক যোগ করা যায়নি।');
    } finally {
      setCreatingSmart(false);
    }
  };

  const handleCreateSocialBar = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanScript = socialScript.trim();
    if (!cleanScript) {
      notify('❌ সোশ্যাল বার <script> কোড বসান।');
      return;
    }
    if (extractSmartLinkUrl(cleanScript)) {
      notify('❌ এটি ডাইরেক্ট স্মার্ট লিংক URL — এটি উপরের Smart Link সেকশনে যোগ করুন।');
      return;
    }

    const count = socialBarAds.length + 1;
    const resolvedName = socialName.trim() || `Social Bar Ad #${count}`;
    const id = `ad_social_bar_${Date.now()}`;
    const now = Date.now();

    const newAd: Ad = {
      id,
      name: resolvedName,
      type: 'social_bar',
      script: cleanScript,
      status: 'on',
      placement: getPlacementForType('social_bar'),
      createdAt: now,
      updatedAt: now
    };

    setCreatingSocial(true);
    try {
      setDrafts((d) => ({ ...d, [id]: cleanScript }));
      await saveAd(newAd);
      setSocialName('');
      setSocialScript('');
      notify(`✓ সোশ্যাল বার "${resolvedName}" যুক্ত এবং চালু (ON) করা হয়েছে!`);
    } catch {
      notify('❌ সোশ্যাল বার যোগ করা যায়নি।');
    } finally {
      setCreatingSocial(false);
    }
  };

  const handleCreateBannerAd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanScript = bannerScript.trim();
    if (!cleanScript) {
      notify('❌ অনুগ্রহ করে ব্যানার বা নেটিভ অ্যাডের কোড বসান।');
      return;
    }

    const prefix = bannerType === 'in_feed' ? 'Native / In-Feed Ad' : 'Banner Ad';
    const count = bannerAndFeedAds.filter((a) => a.type === bannerType).length + 1;
    const resolvedName = bannerName.trim() || `${prefix} #${count}`;
    const id = `ad_${bannerType}_${Date.now()}`;
    const now = Date.now();

    const newAd: Ad = {
      id,
      name: resolvedName,
      type: bannerType,
      script: cleanScript,
      status: 'on',
      placement: getPlacementForType(bannerType),
      createdAt: now,
      updatedAt: now
    };

    setCreatingBanner(true);
    try {
      setDrafts((d) => ({ ...d, [id]: cleanScript }));
      await saveAd(newAd);
      setBannerName('');
      setBannerScript('');
      notify(`✓ "${resolvedName}" যুক্ত এবং চালু (ON) করা হয়েছে!`);
    } catch {
      notify('❌ ব্যানার অ্যাড যোগ করা যায়নি।');
    } finally {
      setCreatingBanner(false);
    }
  };

  const onDelete = async (id: string, name: string) => {
    if (!window.confirm(`Delete ad unit "${name}"?`)) return;
    await removeAd(id);
    notify(`✓ "${name}" মুছে ফেলা হয়েছে।`);
  };

  const renderAdCard = (ad: Ad, badgeText: string, badgeClasses: string, isSmartLinkCard = false) => (
    <section
      key={ad.id}
      className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${badgeClasses}`}>
              {badgeText}
            </span>
            <h3 className="text-[15px] font-semibold text-[#0f0f0f] dark:text-white">
              {ad.name}
            </h3>
          </div>
          <p className="mt-1 text-[12px] text-[#909090] dark:text-white/50">
            {AD_TYPE_LABELS[ad.type] || ad.type} • {ad.placement}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Ad type"
            value={ad.type}
            onChange={(e) => persist(ad, { type: e.target.value as AdType })}
            disabled={savingId === ad.id}
            className="rounded-md bg-black/5 px-2.5 py-1.5 text-[12px] font-medium text-[#0f0f0f] dark:bg-white/10 dark:text-white"
          >
            <option value="smart_link" className="dark:bg-[#1a1a1a]">Smart Link (Click Redirect)</option>
            <option value="social_bar" className="dark:bg-[#1a1a1a]">Social Bar (Script / Popup)</option>
            <option value="banner_468x60" className="dark:bg-[#1a1a1a]">Banner Ad</option>
            <option value="in_feed" className="dark:bg-[#1a1a1a]">In-Feed / Native</option>
          </select>

          <button
            type="button"
            onClick={() => persist(ad, { status: ad.status === 'on' ? 'off' : 'on' })}
            disabled={savingId === ad.id}
            aria-pressed={ad.status === 'on'}
            className={`rounded-full px-4 py-2 text-[13px] font-bold uppercase tracking-wide transition-colors duration-150 ease-out disabled:opacity-60 ${
              ad.status === 'on'
                ? 'bg-green-600 text-white shadow-md shadow-green-600/20'
                : 'bg-neutral-200 text-neutral-700 dark:bg-white/10 dark:text-white/60'
            }`}
          >
            {ad.status === 'on' ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => onDelete(ad.id, ad.name)}
            aria-label="Delete ad"
            className="grid h-9 w-9 place-items-center rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
          >
            <Trash2Icon size={16} />
          </button>
        </div>
      </div>

      <label className="mt-4 block">
        <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
          {isSmartLinkCard ? 'Smart Link Direct URL (https://...)' : 'Ad Script / HTML Code'}
        </span>
        {isSmartLinkCard ? (
          <input
            type="text"
            value={drafts[ad.id] ?? ''}
            onChange={(e) => setDrafts((d) => ({ ...d, [ad.id]: e.target.value }))}
            spellCheck={false}
            placeholder="https://..."
            className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[12px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-amber-500 dark:bg-white/10 dark:text-white"
          />
        ) : (
          <textarea
            value={drafts[ad.id] ?? ''}
            onChange={(e) => setDrafts((d) => ({ ...d, [ad.id]: e.target.value }))}
            rows={4}
            spellCheck={false}
            className="mt-1.5 w-full rounded-md bg-black/5 p-3 font-mono text-[12px] leading-5 text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
          />
        )}
      </label>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => persist(ad, { script: drafts[ad.id] ?? ad.script })}
          disabled={savingId === ad.id}
          className="rounded-md bg-brand px-4 py-2 text-[13px] font-bold text-[#0f0f0f] transition-opacity duration-150 ease-out disabled:opacity-60"
        >
          {savingId === ad.id ? 'Saving...' : isSmartLinkCard ? 'Save Smart Link' : 'Save Script'}
        </button>
        {ad.status === 'off' && (
          <button
            type="button"
            onClick={() => persist(ad, { script: drafts[ad.id] ?? ad.script, status: 'on' })}
            disabled={savingId === ad.id}
            className="rounded-md bg-emerald-600 px-4 py-2 text-[13px] font-bold text-white transition-opacity duration-150 ease-out disabled:opacity-60"
          >
            Save & Turn ON
          </button>
        )}
        <button
          type="button"
          onClick={() => setDrafts((d) => ({ ...d, [ad.id]: ad.script }))}
          className="rounded-md bg-black/5 px-4 py-2 text-[13px] font-medium text-[#404040] dark:bg-white/10 dark:text-white/70"
        >
          Reset
        </button>
      </div>
    </section>
  );

  const activeSmartCount = smartLinkAds.filter((a) => a.status === 'on').length;
  const activeSocialCount = socialBarAds.filter((a) => a.status === 'on').length;
  const activeBannerCount = bannerAndFeedAds.filter((a) => a.status === 'on').length;

  return (
    <AdminLayout title="Ads Management & Toggle">
      {/* Zero Ads Guarantee Notice Box */}
      <div className="mb-5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 text-emerald-800 dark:text-emerald-300">
        <div className="flex items-start gap-3">
          <ShieldAlertIcon size={22} className="shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
          <div>
            <h2 className="text-[15px] font-bold">100% Admin Panel Ad Protection</h2>
            <p className="mt-1 text-[13px] opacity-90">
              Smart Link, Social Bar, Banner ও Download Link সম্পূর্ণ আলাদাভাবে কাজ করে। এডমিন প্যানেলে কোনো বিজ্ঞাপন বা রিডাইরেক্ট কাজ করবে না।
            </p>
          </div>
        </div>
      </div>

      {/* Live Feedback Banner */}
      {message && (
        <div className="mb-5 flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-[13px] font-semibold text-white shadow-md">
          <CheckCircle2Icon size={18} className="shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Clear Section Navigation Bar */}
      <div className="mb-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`rounded-lg px-3.5 py-2 text-[12px] font-bold transition-all ${
            activeTab === 'all'
              ? 'bg-brand text-[#0f0f0f] shadow-sm'
              : 'bg-white text-[#404040] ring-1 ring-black/10 dark:bg-panel dark:text-white/75 dark:ring-white/10'
          }`}
        >
          সবগুলো একসাথে ({localAdsState.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('smart_link')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] font-bold transition-all ${
            activeTab === 'smart_link'
              ? 'bg-amber-500 text-[#0f0f0f] shadow-sm'
              : 'bg-white text-[#404040] ring-1 ring-black/10 dark:bg-panel dark:text-white/75 dark:ring-white/10'
          }`}
        >
          <ExternalLinkIcon size={14} />
          Smart Links ({activeSmartCount}/{smartLinkAds.length} ON)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('social_bar')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] font-bold transition-all ${
            activeTab === 'social_bar'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-white text-[#404040] ring-1 ring-black/10 dark:bg-panel dark:text-white/75 dark:ring-white/10'
          }`}
        >
          <SparklesIcon size={14} />
          Social Bar Ads ({activeSocialCount}/{socialBarAds.length} ON)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('banner')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] font-bold transition-all ${
            activeTab === 'banner'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'bg-white text-[#404040] ring-1 ring-black/10 dark:bg-panel dark:text-white/75 dark:ring-white/10'
          }`}
        >
          <LayersIcon size={14} />
          Banner / Native ({activeBannerCount}/{bannerAndFeedAds.length} ON)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('download')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] font-bold transition-all ${
            activeTab === 'download'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-white text-[#404040] ring-1 ring-black/10 dark:bg-panel dark:text-white/75 dark:ring-white/10'
          }`}
        >
          <DownloadIcon size={14} />
          Download Link
        </button>
      </div>

      {/* SECTION 1: SMART LINK ADS (COMPLETELY SEPARATED FROM SOCIAL BAR) */}
      {(activeTab === 'all' || activeTab === 'smart_link') && (
        <div className="mb-8 rounded-2xl border border-amber-500/30 bg-amber-500/[0.04] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-amber-500/20">
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-lg bg-amber-500 text-[#0f0f0f]">
                <Link2Icon size={18} />
              </div>
              <div>
                <h2 className="text-[16px] font-bold text-[#0f0f0f] dark:text-white">
                  1. Smart Link Ads (স্মার্ট লিংক — আলাদা ফাংশন)
                </h2>
                <p className="text-[12px] text-[#606060] dark:text-white/60">
                  সব পাবলিক পেজে ক্লিক করলে ৩০ সেকেন্ড পরপর আলাদা নতুন ট্যাবে / Chrome ব্রাউজারে স্মার্টলিংক ওপেন হবে (ভিডিও প্লেয়ারে ৩০ সেকেন্ড পর শুধু ১ বার)। ওয়েবসাইট নিজের ট্যাবেই চালু থাকবে। Social Bar-এর সাথে কোনো সংযোগ নেই।
                </p>
              </div>
            </div>
            <span className="rounded-full bg-amber-500/15 px-3 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              {activeSmartCount} Active / {smartLinkAds.length} Total
            </span>
          </div>

          <form onSubmit={handleCreateSmartLink} className="mt-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5 space-y-3">
            <h3 className="text-[13px] font-bold text-[#0f0f0f] dark:text-white">
              নতুন Smart Link যোগ করুন
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={smartName}
                onChange={(e) => setSmartName(e.target.value)}
                placeholder="নাম (যেমন: Smart Link #3)"
                className="w-full rounded-md bg-black/5 px-3 py-2 text-[13px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-amber-500 dark:bg-white/10 dark:text-white"
              />
              <input
                type="text"
                value={smartUrl}
                onChange={(e) => setSmartUrl(e.target.value)}
                spellCheck={false}
                placeholder="https://arwf.org/4/..."
                className="w-full rounded-md bg-black/5 px-3 py-2 font-mono text-[12px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-amber-500 dark:bg-white/10 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={creatingSmart}
              className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-[13px] font-bold text-[#0f0f0f] transition-all active:scale-95 disabled:opacity-50"
            >
              <PlusIcon size={15} />
              {creatingSmart ? 'যুক্ত হচ্ছে...' : 'Smart Link যোগ ও চালু করুন'}
            </button>
          </form>

          <div className="mt-4 space-y-3">
            {smartLinkAds.length === 0 ? (
              <p className="rounded-xl bg-white/70 dark:bg-panel/60 p-4 text-[13px] text-[#606060] dark:text-white/50">
                এখনো কোনো Smart Link যোগ করা হয়নি।
              </p>
            ) : (
              smartLinkAds.map((ad) =>
                renderAdCard(
                  ad,
                  'Smart Link',
                  'bg-amber-500/20 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
                  true
                )
              )
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: SOCIAL BAR / POPUNDER ADS (COMPLETELY SEPARATED FROM SMART LINK) */}
      {(activeTab === 'all' || activeTab === 'social_bar') && (
        <div className="mb-8 rounded-2xl border border-indigo-500/30 bg-indigo-500/[0.04] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-indigo-500/20">
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-lg bg-indigo-600 text-white">
                <SparklesIcon size={18} />
              </div>
              <div>
                <h2 className="text-[16px] font-bold text-[#0f0f0f] dark:text-white">
                  2. Social Bar / Popunder Ads (সোশ্যাল বার — আলাদা ফাংশন)
                </h2>
                <p className="text-[12px] text-[#606060] dark:text-white/60">
                  ভিডিও পেজ, ট্রেন্ডিং, হিস্ট্রি ও ফেভারিট পেজে ভাসমান Social Bar / Popunder স্ক্রিপ্ট রান করে (হোমপেজ / ও এডমিনে বন্ধ)। Smart Link-এর সাথে কোনো সংযোগ নেই।
                </p>
              </div>
            </div>
            <span className="rounded-full bg-indigo-500/15 px-3 py-1 text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
              {activeSocialCount} Active / {socialBarAds.length} Total
            </span>
          </div>

          <form onSubmit={handleCreateSocialBar} className="mt-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5 space-y-3">
            <h3 className="text-[13px] font-bold text-[#0f0f0f] dark:text-white">
              নতুন Social Bar / Popunder Script যোগ করুন
            </h3>
            <input
              type="text"
              value={socialName}
              onChange={(e) => setSocialName(e.target.value)}
              placeholder="নাম (যেমন: Social Bar Ad #3)"
              className="w-full rounded-md bg-black/5 px-3 py-2 text-[13px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:bg-white/10 dark:text-white"
            />
            <textarea
              value={socialScript}
              onChange={(e) => setSocialScript(e.target.value)}
              rows={3}
              spellCheck={false}
              placeholder={'<script data-cfasync="false" src="https://..."></script>'}
              className="w-full rounded-md bg-black/5 p-3 font-mono text-[12px] leading-5 text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:bg-white/10 dark:text-white"
            />
            <button
              type="submit"
              disabled={creatingSocial}
              className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-[13px] font-bold text-white transition-all active:scale-95 disabled:opacity-50"
            >
              <PlusIcon size={15} />
              {creatingSocial ? 'যুক্ত হচ্ছে...' : 'Social Bar যোগ ও চালু করুন'}
            </button>
          </form>

          <div className="mt-4 space-y-3">
            {socialBarAds.length === 0 ? (
              <p className="rounded-xl bg-white/70 dark:bg-panel/60 p-4 text-[13px] text-[#606060] dark:text-white/50">
                এখনো কোনো Social Bar স্ক্রিপ্ট যোগ করা হয়নি।
              </p>
            ) : (
              socialBarAds.map((ad) =>
                renderAdCard(
                  ad,
                  'Social Bar',
                  'bg-indigo-500/20 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300',
                  false
                )
              )
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: BANNER & IN-FEED / NATIVE ADS */}
      {(activeTab === 'all' || activeTab === 'banner') && (
        <div className="mb-8 rounded-2xl border border-sky-500/30 bg-sky-500/[0.04] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-sky-500/20">
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-lg bg-sky-600 text-white">
                <LayersIcon size={18} />
              </div>
              <div>
                <h2 className="text-[16px] font-bold text-[#0f0f0f] dark:text-white">
                  3. Banner & In-Feed / Native Ads
                </h2>
                <p className="text-[12px] text-[#606060] dark:text-white/60">
                  হোম ফিড ও ভিডিও পেজের ভেতরে ব্যানার (468x60, 300x250, 728x90) এবং ইন-ফিড নেটিভ এড দেখায়।
                </p>
              </div>
            </div>
            <span className="rounded-full bg-sky-500/15 px-3 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300">
              {activeBannerCount} Active / {bannerAndFeedAds.length} Total
            </span>
          </div>

          <form onSubmit={handleCreateBannerAd} className="mt-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5 space-y-3">
            <h3 className="text-[13px] font-bold text-[#0f0f0f] dark:text-white">
              নতুন Banner বা Native / In-Feed Ad যোগ করুন
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={bannerType}
                onChange={(e) => setBannerType(e.target.value as 'banner_468x60' | 'in_feed')}
                className="w-full rounded-md bg-black/5 px-3 py-2 text-[13px] font-medium text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-sky-500 dark:bg-white/10 dark:text-white"
              >
                <option value="banner_468x60" className="dark:bg-[#1a1a1a]">
                  Banner Ad (468x60 / 300x250 / 728x90 / Image)
                </option>
                <option value="in_feed" className="dark:bg-[#1a1a1a]">
                  In-Feed / Native Banner
                </option>
              </select>
              <input
                type="text"
                value={bannerName}
                onChange={(e) => setBannerName(e.target.value)}
                placeholder="নাম (যেমন: 300x250 Banner)"
                className="w-full rounded-md bg-black/5 px-3 py-2 text-[13px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-sky-500 dark:bg-white/10 dark:text-white"
              />
            </div>
            <textarea
              value={bannerScript}
              onChange={(e) => setBannerScript(e.target.value)}
              rows={3}
              spellCheck={false}
              placeholder={'<script>...</script> অথবা <div id="container-..."></div>'}
              className="w-full rounded-md bg-black/5 p-3 font-mono text-[12px] leading-5 text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-sky-500 dark:bg-white/10 dark:text-white"
            />
            <button
              type="submit"
              disabled={creatingBanner}
              className="inline-flex items-center gap-2 rounded-md bg-sky-600 px-4 py-2 text-[13px] font-bold text-white transition-all active:scale-95 disabled:opacity-50"
            >
              <PlusIcon size={15} />
              {creatingBanner ? 'যুক্ত হচ্ছে...' : 'Banner / Native Ad যোগ ও চালু করুন'}
            </button>
          </form>

          <div className="mt-4 space-y-3">
            {bannerAndFeedAds.map((ad) =>
              renderAdCard(
                ad,
                ad.type === 'in_feed' ? 'In-Feed / Native' : 'Banner Ad',
                'bg-sky-500/20 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300',
                false
              )
            )}
          </div>
        </div>
      )}

      {/* SECTION 4: VIDEO DOWNLOAD DIRECT LINK MANAGEMENT */}
      {(activeTab === 'all' || activeTab === 'download') && (
        <section className="mb-6 rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5 border-l-4 border-emerald-500">
          <div className="flex items-center gap-2">
            <DownloadIcon className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white">
              4. ভিডিও ডাউনলোড ডিরেক্ট লিংক (Download Direct Link)
            </h2>
          </div>
          <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
            প্রতিটি ভিডিওর নিচের ৪ নম্বর বাটন 'Download'-এ ক্লিক করলে ইউজারকে এই ডিরেক্ট লিংকে নিয়ে যাওয়া হবে। এটি ফায়ারবেস থেকে রিয়েলটাইমে সব ভিডিওতে একসাথে আপডেট হয়।
          </p>
          <form onSubmit={handleSaveDownloadLink} className="mt-3 space-y-3">
            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                Direct Download / Monetization URL
              </span>
              <input
                type="text"
                value={downloadUrlInput}
                onChange={(e) => setDownloadUrlInput(e.target.value)}
                placeholder="https://ads-network.markafi189.workers.dev/"
                className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[13px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>
            {downloadMsg && <p className="text-[13px] font-medium text-emerald-600 dark:text-emerald-400">{downloadMsg}</p>}
            <button
              type="submit"
              disabled={savingDownload}
              className="rounded-md bg-emerald-600 px-4 py-2 text-[13px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition-all active:scale-95 shadow-sm"
            >
              {savingDownload ? 'সংরক্ষণ হচ্ছে...' : 'ডিরেক্ট লিংক সেভ করুন'}
            </button>
          </form>
        </section>
      )}
    </AdminLayout>
  );
}
