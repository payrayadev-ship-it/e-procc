import React, { useCallback, useEffect, useState } from 'react';
import { AppRoute } from './types/contractor';
import { AuthProvider, useAuth } from './context/AuthContext';
import { parseLocation, pushRoute } from './lib/router';
import { ToastContainer, ToastMessage } from './components/Toast';
import { PortalLayout } from './components/PortalLayout';
import { LandingPage } from './pages/LandingPage';
import { RegisterPage } from './pages/RegisterPage';
import { LoginPage } from './pages/LoginPage';
import { StatusCheckPage } from './pages/StatusCheckPage';
import { CertificateVerifyPage } from './pages/CertificateVerifyPage';
import { ContractorDashboard } from './pages/contractor/ContractorDashboard';
import { CompanyProfileForm } from './pages/contractor/CompanyProfileForm';
import { DocumentCenter } from './pages/contractor/DocumentCenter';
import { ExperiencePage } from './pages/contractor/ExperiencePage';
import { ResourcesPage } from './pages/contractor/ResourcesPage';
import { FinancialPage } from './pages/contractor/FinancialPage';
import { SubmissionPage } from './pages/contractor/SubmissionPage';
import { ContractorTendersPage } from './pages/contractor/ContractorTendersPage';
import { NotificationsPage } from './pages/contractor/NotificationsPage';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminContractorsTable } from './pages/admin/AdminContractorsTable';
import { AdminContractorDetail } from './pages/admin/AdminContractorDetail';
import { AdminTendersPage } from './pages/admin/AdminTendersPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';

function AppShell() {
  const { user, adminProfile, loading, refreshProfile } = useAuth();
  const initialParsed = parseLocation();
  const [route, setRoute] = useState<AppRoute>(initialParsed.route);
  const [selectedContractorId, setSelectedContractorId] = useState<string | null>(
    initialParsed.contractorId ?? null
  );
  const [statusQueryRef, setStatusQueryRef] = useState<string | undefined>(
    initialParsed.queryRef
  );
  const [verifyToken, setVerifyToken] = useState<string | undefined>(
    initialParsed.queryToken
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (type: 'success' | 'error' | 'info', title: string, description?: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, title, description }]);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const navigate = useCallback((next: AppRoute, contractorId?: string | null) => {
    setRoute(next);
    if (contractorId !== undefined) {
      setSelectedContractorId(contractorId);
    }
    if (next !== 'status') {
      setStatusQueryRef(undefined);
    }
    if (next !== 'verify') {
      setVerifyToken(undefined);
    }
    pushRoute(next, contractorId ?? selectedContractorId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [selectedContractorId]);

  const handleOpenVerify = useCallback((token: string) => {
    setVerifyToken(token);
    setRoute('verify');
    pushRoute('verify', null, false, token);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Listen for browser back/forward buttons
  useEffect(() => {
    const onPopState = () => {
      const parsed = parseLocation();
      setRoute(parsed.route);
      setSelectedContractorId(parsed.contractorId ?? null);
      setStatusQueryRef(parsed.queryRef);
      setVerifyToken(parsed.queryToken);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Route protection guards (client UX convenience; true authorization is enforced by Supabase RLS & RPC)
  useEffect(() => {
    if (loading) return;
    const isContractorRoute = route.startsWith('contractor-');
    const isAdminRoute = route.startsWith('admin-');

    if ((isContractorRoute || isAdminRoute) && !user) {
      setRoute('login');
      pushRoute('login', null, true);
      return;
    }
    if (isAdminRoute && !adminProfile) {
      notify('error', 'Akses ditolak', 'Akun ini tidak memiliki hak akses internal FGI.');
      setRoute('contractor-dashboard');
      pushRoute('contractor-dashboard', null, true);
      return;
    }
    if (route === 'admin-settings' && adminProfile?.role !== 'SUPER_ADMIN') {
      setRoute('admin-dashboard');
      pushRoute('admin-dashboard', null, true);
    }
  }, [loading, route, user, adminProfile, notify]);

  const handleOpenContractor = useCallback((companyId: string) => {
    setSelectedContractorId(companyId);
    setRoute('admin-detail');
    pushRoute('admin-detail', companyId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-[#0B1F3A] border-t-[#B88A2E] rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-slate-600">Memuat portal FGI...</p>
        </div>
      </div>
    );
  }

  let content: React.ReactNode;

  switch (route) {
    case 'register':
      content = <RegisterPage onNavigate={navigate} onNotify={notify} />;
      break;
    case 'login':
      content = (
        <LoginPage
          onNavigate={navigate}
          onNotify={notify}
          onLoginSuccess={refreshProfile}
        />
      );
      break;
    case 'status':
      content = <StatusCheckPage onNavigate={navigate} initialRef={statusQueryRef} />;
      break;
    case 'verify':
      content = <CertificateVerifyPage onNavigate={navigate} initialToken={verifyToken} />;
      break;

    // Contractor Portal
    case 'contractor-dashboard':
      content = (
        <PortalLayout mode="contractor" currentRoute={route} breadcrumb="Dashboard" onNavigate={navigate}>
          <ContractorDashboard
            onNavigate={navigate}
            onNotify={notify}
            onVerifyCertificate={handleOpenVerify}
          />
        </PortalLayout>
      );
      break;
    case 'contractor-profile':
      content = (
        <PortalLayout
          mode="contractor"
          currentRoute={route}
          breadcrumb="Profil & Klasifikasi"
          onNavigate={navigate}
        >
          <CompanyProfileForm onNavigate={navigate} onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'contractor-documents':
      content = (
        <PortalLayout
          mode="contractor"
          currentRoute={route}
          breadcrumb="Dokumen Perusahaan"
          onNavigate={navigate}
        >
          <DocumentCenter onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'contractor-experience':
      content = (
        <PortalLayout
          mode="contractor"
          currentRoute={route}
          breadcrumb="Pengalaman Proyek"
          onNavigate={navigate}
        >
          <ExperiencePage onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'contractor-resources':
      content = (
        <PortalLayout
          mode="contractor"
          currentRoute={route}
          breadcrumb="Peralatan & Personel"
          onNavigate={navigate}
        >
          <ResourcesPage onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'contractor-financial':
      content = (
        <PortalLayout
          mode="contractor"
          currentRoute={route}
          breadcrumb="Informasi Keuangan"
          onNavigate={navigate}
        >
          <FinancialPage onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'contractor-submit':
      content = (
        <PortalLayout
          mode="contractor"
          currentRoute={route}
          breadcrumb="Pengajuan Registrasi"
          onNavigate={navigate}
        >
          <SubmissionPage onNavigate={navigate} onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'contractor-tenders':
      content = (
        <PortalLayout
          mode="contractor"
          currentRoute={route}
          breadcrumb="Tender & RFQ"
          onNavigate={navigate}
        >
          <ContractorTendersPage onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'contractor-notifications':
      content = (
        <PortalLayout
          mode="contractor"
          currentRoute={route}
          breadcrumb="Notifikasi"
          onNavigate={navigate}
        >
          <NotificationsPage onNotify={notify} />
        </PortalLayout>
      );
      break;

    // FGI Administration Portal
    case 'admin-dashboard':
      content = (
        <PortalLayout mode="admin" currentRoute={route} breadcrumb="Ringkasan" onNavigate={navigate}>
          <AdminDashboard
            onNavigate={navigate}
            onOpenContractor={handleOpenContractor}
            onNotify={notify}
          />
        </PortalLayout>
      );
      break;
    case 'admin-contractors':
      content = (
        <PortalLayout
          mode="admin"
          currentRoute={route}
          breadcrumb="Database Kontraktor"
          onNavigate={navigate}
        >
          <AdminContractorsTable onOpenContractor={handleOpenContractor} onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'admin-detail':
      content = (
        <PortalLayout
          mode="admin"
          currentRoute={route}
          breadcrumb="Detail & Verifikasi"
          onNavigate={navigate}
        >
          {selectedContractorId ? (
            <AdminContractorDetail
              companyId={selectedContractorId}
              onBack={() => navigate('admin-contractors')}
              onNotify={notify}
              onVerifyCertificate={handleOpenVerify}
            />
          ) : (
            <AdminContractorsTable onOpenContractor={handleOpenContractor} onNotify={notify} />
          )}
        </PortalLayout>
      );
      break;
    case 'admin-tenders':
      content = (
        <PortalLayout
          mode="admin"
          currentRoute={route}
          breadcrumb="Tender & RFQ"
          onNavigate={navigate}
        >
          <AdminTendersPage onNotify={notify} />
        </PortalLayout>
      );
      break;
    case 'admin-settings':
      content = (
        <PortalLayout
          mode="admin"
          currentRoute={route}
          breadcrumb="Pengaturan Sistem"
          onNavigate={navigate}
        >
          <AdminSettingsPage onNotify={notify} />
        </PortalLayout>
      );
      break;

    case 'landing':
    default:
      content = (
        <LandingPage
          onNavigate={navigate}
          isAuthenticated={Boolean(user)}
          isAdmin={Boolean(adminProfile)}
        />
      );
      break;
  }

  return (
    <>
      {content}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
