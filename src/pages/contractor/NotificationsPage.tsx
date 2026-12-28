import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { ContractorNotification } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { formatDateID } from '../../lib/constants';

interface NotificationsPageProps {
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const NotificationsPage: React.FC<NotificationsPageProps> = ({ onNotify }) => {
  const { user, refreshNotificationsCount } = useAuth();
  const [items, setItems] = useState<ContractorNotification[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const client = requireSupabase();
    const { data, error } = await client
      .from('contractor_notifications')
      .select('*')
      .eq('recipient_user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      onNotify('error', 'Gagal memuat notifikasi', error.message);
    } else {
      setItems((data as ContractorNotification[]) ?? []);
    }
    setLoading(false);
  }, [user?.id, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const markRead = async (id: string) => {
    const client = requireSupabase();
    await client.from('contractor_notifications').update({ is_read: true }).eq('id', id);
    await load();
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
    await load();
    await refreshNotificationsCount();
    onNotify('success', 'Semua notifikasi ditandai dibaca');
  };

  const unreadCount = items.filter((i) => !i.is_read).length;

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Pusat Notifikasi
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Pembaruan status pendaftaran, permintaan revisi, dan pengingat masa berlaku dokumen.
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-slate-50"
          >
            <CheckCheck className="w-4 h-4" />
            <span>Tandai Semua Dibaca ({unreadCount})</span>
          </button>
        )}
      </div>

      <div className="bg-white border border-[#DFE4EC] rounded-lg divide-y divide-[#DFE4EC]">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 text-center">
            <Bell className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm text-slate-500">Belum ada notifikasi saat ini.</p>
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className={`p-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 ${
                item.is_read ? 'bg-white' : 'bg-[#FCF9F0]/60'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[#0B1F3A]">{item.title}</p>
                  {!item.is_read && (
                    <span className="text-[11px] font-semibold text-[#936D21]">· Baru</span>
                  )}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{item.message}</p>
                <p className="text-[11px] text-slate-500 tabular-nums pt-0.5">
                  {formatDateID(item.created_at)}
                </p>
              </div>
              {!item.is_read && (
                <button
                  type="button"
                  onClick={() => markRead(item.id)}
                  className="text-xs font-semibold text-[#0B1F3A] hover:underline shrink-0 whitespace-nowrap"
                >
                  Tandai Dibaca
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
