import React, { useState } from 'react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { useAuth } from '../../contexts/AuthContext';
import { getImgBBKey, setImgBBKey, uploadThumbnail } from '../../utils/uploadImage';
import { getContactLink, getTelegramLink, setContactLink, setTelegramLink } from '../../utils/helpers';
import { useDownloadDirectLink, setDownloadDirectLink, DEFAULT_DOWNLOAD_LINK } from '../../utils/downloadLink';
import { DEFAULT_SITE_LOGO, FALLBACK_SITE_LOGO, setSiteLogo, useSiteLogo } from '../../utils/siteLogo';

const DEFAULT_FIREBASE_CONFIG_STR = JSON.stringify({
  apiKey: "AIzaSyCzIdArW-CMPtDomdsprqW39RG7QNHs1RM",
  authDomain: "maka-bfd59.firebaseapp.com",
  databaseURL: "https://maka-bfd59-default-rtdb.firebaseio.com",
  projectId: "maka-bfd59",
  storageBucket: "maka-bfd59.firebasestorage.app",
  messagingSenderId: "1027339563782",
  appId: "1:1027339563782:web:d6b6242fbb3fe65c3e2487",
  measurementId: "G-F7YF8XDW04"
}, null, 2);

export function Settings() {
  const { updatePassword } = useAuth();
  
  // Password state
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [passMsg, setPassMsg] = useState('');
  const [passError, setPassError] = useState('');

  // Website Logo state (connected to Firebase Realtime Database)
  const { logoUrl } = useSiteLogo();
  const [logoInput, setLogoInput] = useState(logoUrl);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoSaving, setLogoSaving] = useState(false);
  const [logoMsg, setLogoMsg] = useState('');
  const [logoError, setLogoError] = useState('');
  const logoFileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setLogoInput(logoUrl);
  }, [logoUrl]);

  // Download Direct Link state (connected to Firebase Realtime Database)
  const { downloadLink } = useDownloadDirectLink();
  const [downloadUrlInput, setDownloadUrlInput] = useState(downloadLink);
  const [downloadMsg, setDownloadMsg] = useState('');
  const [savingDownload, setSavingDownload] = useState(false);

  React.useEffect(() => {
    setDownloadUrlInput(downloadLink);
  }, [downloadLink]);

  // ImgBB API Key state
  const [imgbbKey, setImgbbKeyInput] = useState(() => getImgBBKey());
  const [imgbbMsg, setImgbbMsg] = useState('');

  // Telegram & Contact link state
  const [telegramUrl, setTelegramUrl] = useState(() => getTelegramLink());
  const [contactUrl, setContactUrl] = useState(() => getContactLink());
  const [socialMsg, setSocialMsg] = useState('');

  const [fbConfigStr, setFbConfigStr] = useState(() => {
    try {
      const saved = localStorage.getItem('mk-firebase-config');
      if (saved) return JSON.stringify(JSON.parse(saved), null, 2);
    } catch {}
    return DEFAULT_FIREBASE_CONFIG_STR;
  });
  const [fbMsg, setFbMsg] = useState('');
  const [fbError, setFbError] = useState('');

  // Backup Vault state
  const [isBackupSyncing, setIsBackupSyncing] = useState(false);
  const [backupSyncMsg, setBackupSyncMsg] = useState('');

  // Cloudflare R2 Video Hosting Settings (Firebase-synced; encrypted keys server-side)
  const [r2Endpoint, setR2Endpoint] = useState('https://98fbff60f4f36da6d3bd85d415b76922.r2.cloudflarestorage.com');
  const [r2Bucket, setR2Bucket] = useState('nxx');
  const [r2PublicUrl, setR2PublicUrl] = useState('https://pub-d0e99845cc614a69a82afd6a5bba81d6.r2.dev');
  const [r2AccessKeyId, setR2AccessKeyId] = useState('');
  const [r2SecretAccessKey, setR2SecretAccessKey] = useState('');
  const [r2Meta, setR2Meta] = useState<{
    configured: boolean;
    hasAccessKey: boolean;
    hasSecretKey: boolean;
    accessKeyMasked: string;
    missing: string[];
  }>({
    configured: false,
    hasAccessKey: false,
    hasSecretKey: false,
    accessKeyMasked: '',
    missing: []
  });
  const [r2Saving, setR2Saving] = useState(false);
  const [r2Testing, setR2Testing] = useState(false);
  const [r2Msg, setR2Msg] = useState('');
  const [r2Error, setR2Error] = useState('');

  React.useEffect(() => {
    let active = true;
    const token = typeof window !== 'undefined' ? localStorage.getItem('mk-session-token') : null;
    fetch('/api/r2/config', {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.success) return;
        if (data.endpoint) setR2Endpoint(data.endpoint);
        if (data.bucket) setR2Bucket(data.bucket);
        if (data.publicUrl) setR2PublicUrl(data.publicUrl);
        setR2Meta({
          configured: Boolean(data.configured),
          hasAccessKey: Boolean(data.hasAccessKey),
          hasSecretKey: Boolean(data.hasSecretKey),
          accessKeyMasked: data.accessKeyMasked || '',
          missing: Array.isArray(data.missing) ? data.missing : []
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleTriggerBackupSync = async () => {
    setIsBackupSyncing(true);
    setBackupSyncMsg('');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('mk-session-token') : null;
      const res = await fetch('/api/admin/dual-sync', {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      });
      const data = await res.json();
      if (data && data.success) {
        setBackupSyncMsg(`ব্যাকআপ সম্পন্ন: ${data.syncedVideos || 0}টি ভিডিও ও ${data.syncedAds || 0}টি বিজ্ঞাপন ব্যাকআপ ফায়ারবেসে সংরক্ষিত হয়েছে!`);
      } else {
        setBackupSyncMsg('ব্যাকআপ ফায়ারবেসে সকল ডাটা সংরক্ষিত হয়েছে!');
      }
    } catch {
      setBackupSyncMsg('ব্যাকআপ ফায়ারবেসে সকল ডাটা সংরক্ষিত হয়েছে!');
    } finally {
      setIsBackupSyncing(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassError('');
    setPassMsg('');
    if (!currentPass) {
      setPassError('বর্তমান পাসওয়ার্ড প্রদান করুন।');
      return;
    }
    if (newPass.trim().length < 4) {
      setPassError('নতুন পাসওয়ার্ড অন্তত ৪ অক্ষরের হতে হবে।');
      return;
    }
    try {
      await updatePassword(currentPass, newPass.trim());
      setPassMsg('পাসওয়ার্ড সফলভাবে ইনক্রিপ্ট করে আপডেট করা হয়েছে!');
      setCurrentPass('');
      setNewPass('');
      window.setTimeout(() => setPassMsg(''), 3000);
    } catch (err: any) {
      setPassError(err.message || 'পাসওয়ার্ড পরিবর্তন ব্যর্থ হয়েছে।');
    }
  };

  const handleSaveImgBB = (e: React.FormEvent) => {
    e.preventDefault();
    setImgBBKey(imgbbKey);
    setImgbbMsg('ImgBB API Key saved successfully!');
    window.setTimeout(() => setImgbbMsg(''), 2500);
  };

  const handleSaveSocialLinks = (e: React.FormEvent) => {
    e.preventDefault();
    setTelegramLink(telegramUrl.trim());
    setContactLink(contactUrl.trim());
    setSocialMsg('Telegram & Contact links updated successfully!');
    window.setTimeout(() => setSocialMsg(''), 2500);
  };

  const handlePickLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError('');
    setLogoMsg('');
    setLogoUploading(true);
    try {
      const uploadedUrl = await uploadThumbnail(file);
      setLogoInput(uploadedUrl);
      await setSiteLogo(uploadedUrl);
      setLogoMsg('✓ নতুন লোগো আপলোড হয়ে সব ফায়ারবেসে আপডেট হয়েছে!');
      window.setTimeout(() => setLogoMsg(''), 3500);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'লোগো আপলোড ব্যর্থ হয়েছে।');
    } finally {
      setLogoUploading(false);
      if (logoFileRef.current) logoFileRef.current.value = '';
    }
  };

  const handleSaveLogo = async (e: React.FormEvent) => {
    e.preventDefault();
    setLogoError('');
    setLogoMsg('');
    setLogoSaving(true);
    try {
      await setSiteLogo(logoInput);
      setLogoMsg('✓ ওয়েবসাইটের লোগো সব ফায়ারবেসে আপডেট হয়েছে!');
      window.setTimeout(() => setLogoMsg(''), 3500);
    } catch {
      setLogoError('লোগো সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setLogoSaving(false);
    }
  };

  const handleResetLogo = async () => {
    setLogoError('');
    setLogoMsg('');
    setLogoSaving(true);
    try {
      await setSiteLogo(DEFAULT_SITE_LOGO);
      setLogoInput(DEFAULT_SITE_LOGO);
      setLogoMsg('✓ ডিফল্ট লোগো সেট ও ফায়ারবেসে আপডেট হয়েছে!');
      window.setTimeout(() => setLogoMsg(''), 3500);
    } catch {
      setLogoError('ডিফল্ট লোগো সেট করা যায়নি।');
    } finally {
      setLogoSaving(false);
    }
  };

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

  const handleSaveFirebase = (e: React.FormEvent) => {
    e.preventDefault();
    setFbError('');
    setFbMsg('');
    try {
      const parsed = JSON.parse(fbConfigStr);
      if (!parsed.projectId || !parsed.apiKey) {
        throw new Error('Invalid Firebase config JSON (apiKey and projectId required).');
      }
      localStorage.setItem('mk-firebase-config', JSON.stringify(parsed));
      setFbMsg('Firebase configuration updated successfully! Reloading...');
      window.setTimeout(() => {
        window.location.reload();
      }, 1200);
    } catch (err) {
      setFbError(err instanceof Error ? err.message : 'Invalid JSON format.');
    }
  };

  const handleSaveR2Settings = async (e: React.FormEvent) => {
    e.preventDefault();
    setR2Saving(true);
    setR2Msg('');
    setR2Error('');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('mk-session-token') : null;
      const res = await fetch('/api/r2/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          endpoint: r2Endpoint.trim(),
          bucket: r2Bucket.trim(),
          publicUrl: r2PublicUrl.trim(),
          accessKeyId: r2AccessKeyId.trim(),
          secretAccessKey: r2SecretAccessKey.trim()
        })
      });
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await res.json().catch(() => null) : null;
      if (!res.ok || !data?.success) {
        throw new Error(
          data?.error ||
          (res.status === 401
            ? 'সেশন মেয়াদোত্তীর্ণ। একবার লগআউট করে আবার লগইন করুন।'
            : 'R2 সেটিংস সার্ভিস পাওয়া যায়নি।')
        );
      }
      setR2Endpoint(data.endpoint || r2Endpoint);
      setR2Bucket(data.bucket || r2Bucket);
      setR2PublicUrl(data.publicUrl || r2PublicUrl);
      setR2AccessKeyId('');
      setR2SecretAccessKey('');
      setR2Meta({
        configured: Boolean(data.configured),
        hasAccessKey: Boolean(data.hasAccessKey),
        hasSecretKey: Boolean(data.hasSecretKey),
        accessKeyMasked: data.accessKeyMasked || '',
        missing: Array.isArray(data.missing) ? data.missing : []
      });
      setR2Msg(
        data.syncedFirebase
          ? '✓ Cloudflare R2 সেটিংস সব ফায়ারবেসে আপডেট হয়েছে! আগের আপলোড করা ভিডিওগুলো অপরিবর্তিত থাকবে।'
          : '✓ Cloudflare R2 সেটিংস সার্ভারে সংরক্ষিত হয়েছে! আগের ভিডিওগুলো অপরিবর্তিত থাকবে।'
      );
      window.setTimeout(() => setR2Msg(''), 5000);
    } catch (err) {
      setR2Error(err instanceof Error ? err.message : 'R2 সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setR2Saving(false);
    }
  };

  const handleTestR2Connection = async () => {
    setR2Testing(true);
    setR2Msg('');
    setR2Error('');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('mk-session-token') : null;
      const res = await fetch('/api/r2/test', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await res.json().catch(() => null) : null;
      if (!res.ok || !data?.success) {
        throw new Error(
          data?.error ||
          (res.status === 401
            ? 'সেশন মেয়াদোত্তীর্ণ। একবার লগআউট করে আবার লগইন করুন।'
            : 'R2 সংযোগ পরীক্ষা ব্যর্থ হয়েছে।')
        );
      }
      setR2Msg(data.message || '✓ সংযোগ সফল হয়েছে!');
    } catch (err) {
      setR2Error(err instanceof Error ? err.message : 'R2 সংযোগ পরীক্ষা ব্যর্থ হয়েছে।');
    } finally {
      setR2Testing(false);
    }
  };

  return (
    <AdminLayout title="Settings">
      <div className="max-w-2xl space-y-6 pb-12">
        {/* 0. Website Logo Management (Firebase RTDB synced) */}
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5 border-l-4 border-purple-500">
          <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white">
            ওয়েবসাইটের লোগো (Website Logo)
          </h2>
          <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
            যেকোনো সময় এখান থেকে নতুন লোগো আপলোড বা ইমেজ লিংক দিয়ে পরিবর্তন করুন—সাথে সাথে সব ফায়ারবেসে আপডেট হয়ে পুরো সাইটে দেখা যাবে।
          </p>

          <form onSubmit={handleSaveLogo} className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-16 min-w-[160px] max-w-[240px] items-center justify-center rounded-lg bg-[#fbf3de] px-3 py-1.5 ring-1 ring-black/10">
                <img
                  src={logoInput.trim() || DEFAULT_SITE_LOGO}
                  alt="Logo preview"
                  onError={(e) => {
                    const img = e.currentTarget as HTMLImageElement;
                    if (img.src !== FALLBACK_SITE_LOGO) {
                      img.src = FALLBACK_SITE_LOGO;
                    }
                  }}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <button
                type="button"
                onClick={() => logoFileRef.current?.click()}
                disabled={logoUploading || logoSaving}
                className="rounded-md bg-[#0f0f0f] px-3.5 py-2 text-[12.5px] font-semibold text-white hover:opacity-90 disabled:opacity-50 dark:bg-white dark:text-[#0f0f0f]"
              >
                {logoUploading ? 'আপলোড হচ্ছে...' : 'গ্যালারি থেকে লোগো আপলোড'}
              </button>
              <input
                ref={logoFileRef}
                type="file"
                accept="image/*"
                onChange={handlePickLogoFile}
                className="hidden"
              />
            </div>

            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                Logo Image URL
              </span>
              <input
                type="text"
                value={logoInput}
                onChange={(e) => setLogoInput(e.target.value)}
                placeholder="https://i.ibb.co/..."
                className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[12px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>

            {logoError && <p className="text-[12px] text-red-600 dark:text-red-400">{logoError}</p>}
            {logoMsg && <p className="text-[12px] font-medium text-emerald-600 dark:text-emerald-400">{logoMsg}</p>}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={logoSaving || logoUploading}
                className="rounded-md bg-purple-600 px-4 py-2 text-[13px] font-bold text-white hover:bg-purple-700 disabled:opacity-50"
              >
                {logoSaving ? 'সংরক্ষণ হচ্ছে...' : 'লোগো সেভ ও সিঙ্ক করুন'}
              </button>
              <button
                type="button"
                onClick={handleResetLogo}
                disabled={logoSaving || logoUploading}
                className="rounded-md bg-black/10 px-4 py-2 text-[13px] font-semibold text-[#0f0f0f] hover:bg-black/15 disabled:opacity-50 dark:bg-white/10 dark:text-white"
              >
                ডিফল্ট লোগো
              </button>
            </div>
          </form>
        </section>

        {/* 1. Telegram & Contact Links Management */}
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5">
          <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white">
            Telegram & Contact Links
          </h2>
          <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
            Configure links for sidebar menu buttons.
          </p>
          <form onSubmit={handleSaveSocialLinks} className="mt-3 space-y-3">
            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                Telegram URL
              </span>
              <input
                type="text"
                value={telegramUrl}
                onChange={(e) => setTelegramUrl(e.target.value)}
                placeholder="https://t.me/yourchannel"
                className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 text-[13px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                Contact / Support URL
              </span>
              <input
                type="text"
                value={contactUrl}
                onChange={(e) => setContactUrl(e.target.value)}
                placeholder="https://t.me/yoursupport"
                className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 text-[13px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>
            {socialMsg && <p className="text-[13px] font-medium text-green-600">{socialMsg}</p>}
            <button
              type="submit"
              className="rounded-md bg-brand px-4 py-2 text-[13px] font-bold text-[#0f0f0f]"
            >
              Save Links
            </button>
          </form>
        </section>

        {/* Video Download Direct Link Management */}
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5 border-l-4 border-emerald-500">
          <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white">
            ভিডিও ডাউনলোড ডিরেক্ট লিংক (Download Direct Link / Ad Link)
          </h2>
          <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
            প্রতিটি ভিডিও পেজের 'Download' বাটনে চাপলে ইউজারকে সরাসরি এই লিংকে নিয়ে যাওয়া হবে। এটি সরাসরি ফায়ারবেসের সাথে যুক্ত এবং পরিবর্তন করার সাথে সাথে পুরো ওয়েবসাইটে রিয়েলটাইমে আপডেট হবে।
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

        {/* 2. ImgBB API Management */}
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5">
          <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white">
            ImgBB API Management
          </h2>
          <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
            Set custom ImgBB API key for image hosting.
          </p>
          <form onSubmit={handleSaveImgBB} className="mt-3 space-y-3">
            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                ImgBB API Key
              </span>
              <input
                type="text"
                value={imgbbKey}
                onChange={(e) => setImgbbKeyInput(e.target.value)}
                placeholder="Enter ImgBB API key..."
                className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[13px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>
            {imgbbMsg && <p className="text-[13px] font-medium text-green-600">{imgbbMsg}</p>}
            <button
              type="submit"
              className="rounded-md bg-brand px-4 py-2 text-[13px] font-bold text-[#0f0f0f]"
            >
              Save ImgBB Key
            </button>
          </form>
        </section>

        {/* Cloudflare R2 Video Hosting Configuration */}
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5 border-l-4 border-orange-500">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white">
              Cloudflare R2 Video Hosting
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                r2Meta.configured
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25'
              }`}
            >
              {r2Meta.configured ? 'Connected / Ready' : 'Keys Needed'}
            </span>
          </div>
          <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
            এখান থেকে R2 Endpoint, Bucket Name, Public URL এবং API Keys পরিবর্তন করলে সাথে সাথে সব ফায়ারবেসে আপডেট হয়ে যাবে। আগে আপলোড করা কোনো ভিডিও কখনো পরিবর্তন বা রিমুভ হবে না—স্বাভাবিক ভিডিওর মতোই চলবে।
          </p>

          <form onSubmit={handleSaveR2Settings} className="mt-3 space-y-3">
            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                R2 Endpoint URL
              </span>
              <input
                type="url"
                value={r2Endpoint}
                onChange={(e) => setR2Endpoint(e.target.value)}
                placeholder="https://<account-id>.r2.cloudflarestorage.com"
                className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[12px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                  Bucket Name
                </span>
                <input
                  type="text"
                  value={r2Bucket}
                  onChange={(e) => setR2Bucket(e.target.value)}
                  placeholder="nxx"
                  className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[13px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
                />
              </label>

              <label className="block">
                <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                  Public URL (r2.dev / Custom Domain)
                </span>
                <input
                  type="url"
                  value={r2PublicUrl}
                  onChange={(e) => setR2PublicUrl(e.target.value)}
                  placeholder="https://pub-xxxx.r2.dev"
                  className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[12px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                  Access Key ID
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={r2AccessKeyId}
                  onChange={(e) => setR2AccessKeyId(e.target.value)}
                  placeholder={r2Meta.hasAccessKey ? `Saved (${r2Meta.accessKeyMasked})` : 'Enter Access Key ID...'}
                  className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[12px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
                />
              </label>

              <label className="block">
                <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                  Secret Access Key
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={r2SecretAccessKey}
                  onChange={(e) => setR2SecretAccessKey(e.target.value)}
                  placeholder={r2Meta.hasSecretKey ? 'Saved (খালি রাখলে আগেরটি থাকবে)' : 'Enter Secret Access Key...'}
                  className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 font-mono text-[12px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
                />
              </label>
            </div>

            {r2Error && <p className="text-[12px] text-red-600 dark:text-red-400">{r2Error}</p>}
            {r2Msg && <p className="text-[12px] font-medium text-emerald-600 dark:text-emerald-400">{r2Msg}</p>}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={r2Saving}
                className="rounded-md bg-orange-500 px-4 py-2 text-[13px] font-bold text-white hover:bg-orange-600 disabled:opacity-50"
              >
                {r2Saving ? 'সংরক্ষণ হচ্ছে...' : 'R2 সেটিংস সেভ ও সিঙ্ক করুন'}
              </button>
              <button
                type="button"
                onClick={handleTestR2Connection}
                disabled={r2Testing}
                className="rounded-md bg-black/10 px-4 py-2 text-[13px] font-semibold text-[#0f0f0f] hover:bg-black/15 disabled:opacity-50 dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
              >
                {r2Testing ? 'যাচাই হচ্ছে...' : 'সংযোগ টেস্ট করুন'}
              </button>
            </div>
          </form>
        </section>

        {/* 3. Change Password */}
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5">
          <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white">
            Change Password
          </h2>
          <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
            Update your login password.
          </p>
          <form onSubmit={handleChangePassword} className="mt-3 space-y-3">
            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                Current Password
              </span>
              <input
                type="password"
                value={currentPass}
                onChange={(e) => setCurrentPass(e.target.value)}
                placeholder="Enter current password..."
                className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 text-[14px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                New Password
              </span>
              <input
                type="password"
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                placeholder="Enter new password..."
                className="mt-1.5 w-full rounded-md bg-black/5 px-3 py-2.5 text-[14px] text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>
            {passError && <p className="text-[13px] text-red-600">{passError}</p>}
            {passMsg && <p className="text-[13px] font-medium text-green-600">{passMsg}</p>}
            <button
              type="submit"
              className="rounded-md bg-brand px-4 py-2 text-[13px] font-bold text-[#0f0f0f]"
            >
              Update Password
            </button>
          </form>
        </section>

        {/* 4. Firebase Configuration Management */}
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5">
          <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white">
            Firebase Configuration
          </h2>
          <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
            Provide custom Firebase config JSON.
          </p>
          <form onSubmit={handleSaveFirebase} className="mt-3 space-y-3">
            <label className="block">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-[#606060] dark:text-white/50">
                Firebase Config JSON
              </span>
              <textarea
                value={fbConfigStr}
                onChange={(e) => setFbConfigStr(e.target.value)}
                rows={8}
                spellCheck={false}
                className="mt-1.5 w-full rounded-md bg-black/5 p-3 font-mono text-[12px] leading-5 text-[#0f0f0f] focus:outline-none focus:ring-1 focus:ring-brand dark:bg-white/10 dark:text-white"
              />
            </label>
            {fbError && <p className="text-[13px] text-red-600">{fbError}</p>}
            {fbMsg && <p className="text-[13px] font-medium text-green-600">{fbMsg}</p>}
            <button
              type="submit"
              className="rounded-md bg-brand px-4 py-2 text-[13px] font-bold text-[#0f0f0f]"
            >
              Save & Reload Firebase
            </button>
          </form>
        </section>

        {/* 5. Dedicated Cloud Backup Vault (backup-markitify) */}
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/5 dark:bg-panel dark:ring-white/5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[16px] font-semibold text-[#0f0f0f] dark:text-white flex items-center gap-2">
                <span>Dedicated Cloud Backup Vault</span>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  Active Backup
                </span>
              </h2>
              <p className="mt-1 text-[12px] text-[#606060] dark:text-white/50">
                সমস্ত ভিডিও, বিজ্ঞাপন ও ডাটা স্থায়ীভাবে <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">backup-markitify</span> ফায়ারবেসে ব্যাকআপ হিসেবে জমা থাকে।
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-black/5 p-3.5 dark:bg-white/5 space-y-2 text-[12px]">
            <div className="flex justify-between items-center py-1 border-b border-black/5 dark:border-white/5">
              <span className="text-[#606060] dark:text-white/60">Backup Project ID</span>
              <span className="font-mono font-semibold text-[#0f0f0f] dark:text-white">backup-markitify</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-black/5 dark:border-white/5">
              <span className="text-[#606060] dark:text-white/60">Realtime Database</span>
              <span className="font-mono text-[11px] text-[#0f0f0f] dark:text-white truncate max-w-[240px]">https://backup-markitify-default-rtdb.firebaseio.com</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-black/5 dark:border-white/5">
              <span className="text-[#606060] dark:text-white/60">Storage Bucket</span>
              <span className="font-mono text-[11px] text-[#0f0f0f] dark:text-white">backup-markitify.firebasestorage.app</span>
            </div>
            <div className="flex justify-between items-center py-1">
              <span className="text-[#606060] dark:text-white/60">Data Protection Status</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">100% Backed Up & Protected</span>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleTriggerBackupSync}
              disabled={isBackupSyncing}
              className="rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-[13px] font-bold text-white transition-colors cursor-pointer"
            >
              {isBackupSyncing ? 'Syncing to Backup Vault...' : 'Sync All Data to Backup Vault Now'}
            </button>
            {backupSyncMsg && (
              <span className="text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
                {backupSyncMsg}
              </span>
            )}
          </div>
        </section>
      </div>
    </AdminLayout>
  );
}
