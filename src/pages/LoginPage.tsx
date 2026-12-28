import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AppRoute } from '../types/contractor';
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase';
import { FgiLogo } from '../components/FgiLogo';
import { SupabaseConfigBanner } from '../components/SupabaseConfigBanner';

interface LoginPageProps {
  onNavigate: (route: AppRoute) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
  onLoginSuccess: () => Promise<void>;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onNavigate,
  onNotify,
  onLoginSuccess,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Email dan password wajib diisi.');
      return;
    }
    if (!isSupabaseConfigured) {
      setError('Konfigurasi Supabase belum tersedia. Tambahkan environment variables terlebih dahulu.');
      return;
    }

    setLoading(true);
    try {
      const client = requireSupabase();
      const { data, error: authErr } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authErr || !data.user) {
        throw new Error(authErr?.message ?? 'Email atau password tidak sesuai.');
      }

      // If contractor verified email and doesn't yet have a company record, initialize from metadata
      const { data: adminRow } = await client
        .from('contractor_admins')
        .select('id, role')
        .eq('user_id', data.user.id)
        .eq('is_active', true)
        .maybeSingle();

      if (!adminRow) {
        const { data: membership } = await client
          .from('contractor_company_members')
          .select('id')
          .eq('user_id', data.user.id)
          .eq('is_active', true)
          .maybeSingle();

        if (!membership && data.user.user_metadata?.company_name) {
          await client.rpc('register_contractor', {
            p_company_name: String(data.user.user_metadata.company_name),
            p_legal_entity_type: 'PT',
            p_pic_name: String(data.user.user_metadata.full_name ?? 'PIC Perusahaan'),
            p_pic_email: data.user.email ?? email.trim(),
            p_pic_phone: String(data.user.user_metadata.phone ?? '-'),
          });
        }
      }

      await onLoginSuccess();
      onNotify('success', 'Berhasil masuk', `Selamat datang kembali, ${data.user.email}`);
      onNavigate(adminRow ? 'admin-dashboard' : 'contractor-dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk ke sistem.';
      setError(msg);
      onNotify('error', 'Login gagal', msg);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!email.trim()) {
      setError('Masukkan alamat email terlebih dahulu untuk mengirim tautan reset password.');
      return;
    }
    if (!isSupabaseConfigured) {
      setError('Konfigurasi Supabase belum tersedia.');
      return;
    }
    try {
      const client = requireSupabase();
      const { error: resetErr } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/`,
      });
      if (resetErr) throw new Error(resetErr.message);
      setResetSent(true);
      onNotify('info', 'Email reset password dikirim', `Periksa kotak masuk ${email.trim()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim email reset password.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col">
      <header className="bg-white border-b border-[#DFE4EC]">
        <div className="max-w-[1160px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <button type="button" onClick={() => onNavigate('landing')}>
            <FgiLogo variant="dark" size="sm" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1F3A]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Beranda</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-12">
        <div className="w-full max-w-md space-y-5">
          <SupabaseConfigBanner compact />

          <div className="bg-white border border-[#DFE4EC] rounded-lg p-7 lg:p-8">
            <p className="text-xs font-semibold text-[#936D21] tracking-wide mb-1.5">
              Akses E-Procurement FGI
            </p>
            <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
              Masuk ke Portal
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Gunakan akun kontraktor terdaftar atau akun petugas internal PT Foresyndo Global
              Indonesia. Hak akses ditentukan secara otomatis oleh server.
            </p>

            <form onSubmit={handleLogin} className="mt-6 space-y-4">
              {error && (
                <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                  {error}
                </div>
              )}
              {resetSent && (
                <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  Tautan reset password telah dikirim ke email Anda.
                </div>
              )}

              <div>
                <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Alamat Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@perusahaan.co.id"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={handlePasswordReset}
                    className="text-xs font-medium text-[#0B1F3A] hover:underline"
                  >
                    Lupa password?
                  </button>
                </div>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
                />
              </div>

              <button
                type="submit"
                disabled={loading || !isSupabaseConfigured}
                className="w-full py-2.5 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md transition-colors disabled:opacity-50"
              >
                {loading ? 'Memverifikasi...' : 'Masuk'}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-[#DFE4EC] flex items-center justify-between text-xs text-slate-600">
              <span>Belum memiliki akun?</span>
              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="font-semibold text-[#0B1F3A] hover:underline"
              >
                Daftar Kontraktor
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
