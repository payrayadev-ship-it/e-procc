import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { AppRoute, ContractorNotification } from '../types/contractor';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase';
import { formatDateID } from '../lib/constants';

interface NotificationBellProps {
  mode: 'contractor' | 'admin';
  onNavigate: (route: AppRoute) => void;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({ mode, onNavigate }) => {
  const { user, unreadNotifications, refreshNotificationsCount } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ContractorNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    if (!user?.id || !isSupabaseConfigured) return;
    setLoading(true);
    try {
      const client = requireSupabase();
      const { data } = await client
        .from('contractor_notifications')
        .select('*')
        .eq('recipient_user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(8);
      setItems((data as ContractorNotification[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (open) {
      loadNotifications();
    }
  }, [open, loadNotifications]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    if (open) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleKey);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const markAsRead = async (id: string) => {
    const client = requireSupabase();
    await client
      .from('contractor_notifications')
      .update({ is_read: true })
      .eq('id', id);
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    await refreshNotificationsCount();
  };

  const markAllRead = async () => {
    if (!user?.id) return;
    const client = requireSupabase();
    await client
      .from('contractor_notifications')
      .update({ is_read: true })
      .eq('recipient_user_id', user.id)
      .eq('is_read', false);
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    await refreshNotificationsCount();
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative p-2 rounded-md text-slate-600 hover:text-[#0B1F3A] hover:bg-[#F4F6F9] transition-colors"
        aria-label={`Notifikasi (${unreadNotifications} belum dibaca)`}
        aria-expanded={open}
      >
        <Bell className="w-4 h-4" />
        {unreadNotifications > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#B88A2E] text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center leading-none">
            {unreadNotifications > 99 ? '99+' : unreadNotifications}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-[#DFE4EC] rounded-lg shadow-xl z-40 overflow-hidden"
          role="region"
          aria-label="Daftar Notifikasi"
        >
          <div className="px-4 py-3 border-b border-[#DFE4EC] flex items-center justify-between gap-2 bg-[#F4F6F9]">
            <p className="text-xs font-bold text-[#0B1F3A]">
              Notifikasi{' '}
              {unreadNotifications > 0 && (
                <span className="text-[#936D21] font-mono tabular-nums">
                  ({unreadNotifications})
                </span>
              )}
            </p>
            {unreadNotifications > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B1F3A] hover:text-[#936D21]"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Tandai Dibaca</span>
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#DFE4EC]">
            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-8 px-4">
                Belum ada notifikasi baru.
              </p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (!n.is_read) {
                      markAsRead(n.id);
                    }
                  }}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    n.is_read ? 'bg-white hover:bg-slate-50' : 'bg-[#FCF9F0]/70 hover:bg-[#FCF9F0]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-xs leading-snug ${
                        n.is_read ? 'font-medium text-slate-700' : 'font-bold text-[#0B1F3A]'
                      }`}
                    >
                      {!n.is_read && (
                        <span
                          aria-hidden="true"
                          className="inline-block w-1.5 h-1.5 rounded-full bg-[#B88A2E] mr-1.5 align-middle"
                        />
                      )}
                      {n.title}
                    </p>
                    <span className="text-[10px] text-slate-500 tabular-nums shrink-0 mt-0.5">
                      {formatDateID(n.created_at)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                    {n.message}
                  </p>
                </button>
              ))
            )}
          </div>

          {mode === 'contractor' && (
            <div className="px-4 py-2.5 border-t border-[#DFE4EC] bg-[#F4F6F9] text-center">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigate('contractor-notifications');
                }}
                className="text-xs font-semibold text-[#0B1F3A] hover:underline"
              >
                Lihat Semua Notifikasi
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
