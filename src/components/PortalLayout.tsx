import React, { useState } from 'react';
import {
  LayoutDashboard,
  Building2,
  FileUp,
  Briefcase,
  Wrench,
  Landmark,
  Send,
  Bell,
  Users,
  Settings,
  LogOut,
  Menu,
  X,
  Home,
  Gavel,
} from 'lucide-react';
import { AppRoute } from '../types/contractor';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../lib/constants';
import { FgiLogo } from './FgiLogo';
import { NotificationBell } from './NotificationBell';

interface NavItem {
  route: AppRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  badge?: number;
}

interface PortalLayoutProps {
  mode: 'contractor' | 'admin';
  currentRoute: AppRoute;
  breadcrumb: string;
  onNavigate: (route: AppRoute) => void;
  children: React.ReactNode;
}

export const PortalLayout: React.FC<PortalLayoutProps> = ({
  mode,
  currentRoute,
  breadcrumb,
  onNavigate,
  children,
}) => {
  const { user, adminProfile, company, unreadNotifications, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const contractorNav: NavItem[] = [
    { route: 'contractor-dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { route: 'contractor-profile', label: 'Profil & Klasifikasi', icon: Building2 },
    { route: 'contractor-documents', label: 'Dokumen Perusahaan', icon: FileUp },
    { route: 'contractor-experience', label: 'Pengalaman Proyek', icon: Briefcase },
    { route: 'contractor-resources', label: 'Peralatan & Personel', icon: Wrench },
    { route: 'contractor-financial', label: 'Informasi Keuangan', icon: Landmark },
    { route: 'contractor-submit', label: 'Pengajuan Registrasi', icon: Send },
    { route: 'contractor-tenders', label: 'Tender & RFQ', icon: Gavel },
    {
      route: 'contractor-notifications',
      label: 'Notifikasi',
      icon: Bell,
      badge: unreadNotifications > 0 ? unreadNotifications : undefined,
    },
  ];

  const adminNav: NavItem[] = [
    { route: 'admin-dashboard', label: 'Ringkasan', icon: LayoutDashboard },
    { route: 'admin-contractors', label: 'Database Kontraktor', icon: Users },
    { route: 'admin-tenders', label: 'Tender & RFQ', icon: Gavel },
    ...(adminProfile?.role === 'SUPER_ADMIN'
      ? [{ route: 'admin-settings' as AppRoute, label: 'Pengaturan Sistem', icon: Settings }]
      : []),
  ];

  const navItems = mode === 'admin' ? adminNav : contractorNav;

  const handleSignOut = async () => {
    await signOut();
    onNavigate('landing');
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-[#071528] text-slate-200">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
        <button type="button" onClick={() => onNavigate('landing')} className="shrink-0">
          <FgiLogo variant="light" size="sm" />
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden text-slate-400 hover:text-white p-1"
          aria-label="Tutup menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-5 py-4 border-b border-white/10">
        <p className="text-[11px] font-medium text-[#E6C981] tracking-wide">
          {mode === 'admin' ? 'Portal Internal FGI' : 'Portal Kontraktor'}
        </p>
        <p className="text-xs font-semibold text-white mt-1 truncate">
          {mode === 'admin'
            ? adminProfile?.full_name ?? user?.email ?? 'Internal FGI'
            : company?.company_name ?? user?.email ?? 'Kontraktor'}
        </p>
        {mode === 'admin' && adminProfile?.role && (
          <p className="text-[11px] text-slate-400 mt-0.5 truncate">
            {ROLE_LABELS[adminProfile.role]}
          </p>
        )}
        {mode === 'contractor' && company?.registration_number && (
          <p className="text-[11px] font-mono text-slate-300 mt-0.5 tabular-nums">
            {company.registration_number}
          </p>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu portal">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            currentRoute === item.route ||
            (item.route === 'admin-contractors' && currentRoute === 'admin-detail');
          return (
            <button
              key={item.route}
              type="button"
              onClick={() => {
                onNavigate(item.route);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-md text-sm transition-colors text-left ${
                active
                  ? 'bg-[#153156] text-white font-semibold'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate whitespace-nowrap">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && (
                <span className="text-xs font-mono font-semibold text-[#E6C981] tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10 space-y-1">
        <button
          type="button"
          onClick={() => {
            onNavigate('landing');
            setSidebarOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
        >
          <Home className="w-4 h-4 shrink-0" />
          <span>Halaman Utama Publik</span>
        </button>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium text-slate-300 hover:bg-red-500/15 hover:text-red-200 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[82vw] h-full shadow-2xl">{sidebarContent}</div>
          <div
            className="flex-1 bg-[#071528]/50"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#DFE4EC] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-[#0B1F3A]"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-xs text-slate-500 truncate">
                {mode === 'admin' ? 'Internal FGI' : 'Portal Kontraktor'} /{' '}
                <span className="text-[#0B1F3A] font-semibold">{breadcrumb}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <NotificationBell mode={mode} onNavigate={onNavigate} />
            <span className="hidden sm:inline text-xs text-slate-600 truncate max-w-[200px]">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="text-xs font-semibold text-[#0B1F3A] hover:text-[#936D21] whitespace-nowrap shrink-0"
            >
              Keluar
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
