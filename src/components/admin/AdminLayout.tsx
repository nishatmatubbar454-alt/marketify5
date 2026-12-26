import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  ActivityIcon,
  ArrowLeftIcon,
  CloudUploadIcon,
  HistoryIcon,
  LogOutIcon,
  MegaphoneIcon,
  MenuIcon,
  PlusSquareIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SmartphoneIcon,
  Trash2Icon,
  XIcon
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useR2UploadQueue } from '../../utils/r2UploadQueue';
import { FALLBACK_SITE_LOGO, useSiteLogo } from '../../utils/siteLogo';

interface AdminLayoutProps {
  title: string;
  children: React.ReactNode;
}

export function AdminLayout({ title, children }: AdminLayoutProps) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { logoUrl } = useSiteLogo();
  const { jobs } = useR2UploadQueue();
  const [menuOpen, setMenuOpen] = useState(false);

  const pendingUploads = jobs.length;
  const hasUploadError = jobs.some((j) => j.status === 'error');

  const links = [
    { to: '/erfan/add', label: 'Post Add', icon: PlusSquareIcon },
    {
      to: '/erfan/uploads',
      label: 'Uploads',
      icon: CloudUploadIcon,
      badge: pendingUploads,
      badgeError: hasUploadError
    },
    { to: '/erfan/dashboard', label: 'Post History', icon: HistoryIcon },
    { to: '/erfan/trash', label: 'রিসাইকেল বিন (Trash)', icon: Trash2Icon },
    { to: '/erfan/visitors', label: 'Visitors', icon: ActivityIcon },
    { to: '/erfan/analytics', label: 'App Installs', icon: SmartphoneIcon },
    { to: '/erfan/ads', label: 'Ads Management', icon: MegaphoneIcon },
    { to: '/erfan/settings', label: 'Settings', icon: SettingsIcon }
  ];

  const handleLogout = () => {
    setMenuOpen(false);
    logout();
    navigate('/erfan');
  };

  return (
    <div className="min-h-screen w-full bg-[#f4f4f4] dark:bg-[#101010]">
      <header className="sticky top-0 z-40 bg-[#0f0f0f] border-b border-white/10">
        <div className="mx-auto flex h-14 w-full max-w-[1100px] items-center gap-2.5 px-3">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open admin menu"
            aria-expanded={menuOpen}
            className="relative grid h-9 w-9 shrink-0 place-items-center rounded-md bg-white/10 text-white transition-colors hover:bg-white/20 active:scale-95"
          >
            <MenuIcon size={20} />
            {pendingUploads > 0 && (
              <span
                className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9.5px] font-bold ${
                  hasUploadError ? 'bg-red-500 text-white' : 'bg-brand text-[#0f0f0f]'
                }`}
              >
                {pendingUploads}
              </span>
            )}
          </button>

          <img
            src={logoUrl}
            alt="Marketify"
            onError={(e) => {
              const img = e.currentTarget as HTMLImageElement;
              if (img.src !== FALLBACK_SITE_LOGO) {
                img.src = FALLBACK_SITE_LOGO;
              }
            }}
            className="h-9 w-auto object-contain"
          />

          <div className="hidden sm:flex items-center gap-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs px-2.5 py-1 rounded-full font-medium">
            <ShieldCheckIcon size={14} />
            Ads Disabled Here
          </div>

          <div className="flex-1" />

          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label="Back to site"
            className="flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1.5 text-[12.5px] font-medium text-white transition-colors hover:bg-white/20"
          >
            <ArrowLeftIcon size={15} />
            <span className="hidden sm:inline">Back to Site</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Logout"
            className="flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1.5 text-[12.5px] text-white transition-colors hover:bg-white/20"
          >
            <LogOutIcon size={14} />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      {/* Admin Slide-Out Menu Drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-[70] flex">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-[1px]"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="relative flex w-[275px] max-w-[82vw] flex-col bg-[#121212] text-white shadow-2xl border-r border-white/10">
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={logoUrl}
                  alt="Marketify"
                  onError={(e) => {
                    const img = e.currentTarget as HTMLImageElement;
                    if (img.src !== FALLBACK_SITE_LOGO) {
                      img.src = FALLBACK_SITE_LOGO;
                    }
                  }}
                  className="h-9 w-auto max-w-[165px] object-contain"
                />
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close admin menu"
                className="grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
              >
                <XIcon size={18} />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1" aria-label="Admin navigation">
              {links.map((link) => {
                const Icon = link.icon;
                return (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    onClick={() => setMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between gap-2.5 rounded-lg px-3.5 py-2.5 text-[14px] font-medium transition-colors ${
                        isActive
                          ? 'bg-brand text-[#0f0f0f] font-bold shadow-sm'
                          : 'text-white/85 hover:bg-white/10 hover:text-white'
                      }`
                    }
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon size={18} className="shrink-0" />
                      <span className="truncate">{link.label}</span>
                    </span>
                    {typeof link.badge === 'number' && link.badge > 0 && (
                      <span
                        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10.5px] font-bold ${
                          link.badgeError
                            ? 'bg-red-500 text-white'
                            : 'bg-white text-[#0f0f0f]'
                        }`}
                      >
                        {link.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            <div className="border-t border-white/10 p-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  navigate('/');
                }}
                className="flex w-full items-center gap-2.5 rounded-lg bg-white/10 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-white/15"
              >
                <ArrowLeftIcon size={16} />
                Back to Site
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-2.5 rounded-lg bg-red-500/15 px-3.5 py-2 text-[13px] font-semibold text-red-400 hover:bg-red-500/25"
              >
                <LogOutIcon size={16} />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="mx-auto w-full max-w-[1100px] px-3 py-4">
        <h1 className="mb-3 text-[20px] font-bold text-[#0f0f0f] dark:text-white">{title}</h1>
        {children}
      </div>
    </div>
  );
}
