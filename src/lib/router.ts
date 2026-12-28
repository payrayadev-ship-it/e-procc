import { AppRoute } from '../types/contractor';

export interface ParsedRoute {
  route: AppRoute;
  contractorId?: string;
  queryRef?: string;
  queryToken?: string;
}

const STATIC_ROUTE_TO_PATH: Record<Exclude<AppRoute, 'admin-detail'>, string> = {
  landing: '/',
  register: '/daftar',
  login: '/masuk',
  status: '/status',
  verify: '/verifikasi',
  'contractor-dashboard': '/kontraktor',
  'contractor-profile': '/kontraktor/profil',
  'contractor-documents': '/kontraktor/dokumen',
  'contractor-experience': '/kontraktor/pengalaman',
  'contractor-resources': '/kontraktor/sumber-daya',
  'contractor-financial': '/kontraktor/keuangan',
  'contractor-submit': '/kontraktor/pengajuan',
  'contractor-tenders': '/kontraktor/tender',
  'contractor-notifications': '/kontraktor/notifikasi',
  'admin-dashboard': '/admin',
  'admin-contractors': '/admin/kontraktor',
  'admin-tenders': '/admin/tender',
  'admin-settings': '/admin/pengaturan',
};

const PATH_TO_STATIC_ROUTE: Record<string, AppRoute> = Object.fromEntries(
  Object.entries(STATIC_ROUTE_TO_PATH).map(([r, p]) => [p, r as AppRoute])
);

export function buildPath(
  route: AppRoute,
  contractorId?: string | null,
  queryParam?: string
): string {
  if (route === 'admin-detail' && contractorId) {
    return `/admin/kontraktor/${encodeURIComponent(contractorId)}`;
  }
  const base =
    route === 'admin-detail'
      ? '/admin/kontraktor'
      : STATIC_ROUTE_TO_PATH[route] ?? '/';
  if (route === 'status' && queryParam) {
    return `${base}?ref=${encodeURIComponent(queryParam)}`;
  }
  if (route === 'verify' && queryParam) {
    return `${base}?token=${encodeURIComponent(queryParam)}`;
  }
  return base;
}

export function parseLocation(): ParsedRoute {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const queryRef = params.get('ref')?.trim() || undefined;
  const queryToken = params.get('token')?.trim() || params.get('code')?.trim() || undefined;

  if (pathname.startsWith('/admin/kontraktor/')) {
    const id = decodeURIComponent(pathname.slice('/admin/kontraktor/'.length));
    if (id) {
      return { route: 'admin-detail', contractorId: id };
    }
  }

  const matched = PATH_TO_STATIC_ROUTE[pathname];
  if (matched) {
    return { route: matched, queryRef, queryToken };
  }

  return { route: 'landing', queryRef, queryToken };
}

export function pushRoute(
  route: AppRoute,
  contractorId?: string | null,
  replace = false,
  queryParam?: string
): void {
  const nextPath = buildPath(route, contractorId, queryParam);
  if (window.location.pathname + window.location.search === nextPath) return;
  if (replace) {
    window.history.replaceState({ route, contractorId }, '', nextPath);
  } else {
    window.history.pushState({ route, contractorId }, '', nextPath);
  }
}
