import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { AppRoute } from '../types/contractor';
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase';
import { registrationSchema } from '../lib/validation';
import { FgiLogo } from '../components/FgiLogo';
import { SupabaseConfigBanner } from '../components/SupabaseConfigBanner';

interface RegisterPageProps {
  onNavigate: (route: AppRoute) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const RegisterPage: React.FC<RegisterPageProps> = ({ onNavigate, onNotify }) => {
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    const parsed = registrationSchema.safeParse({
      fullName,
      companyName,
      email,
      phone,
      password,
      confirmPassword,
      acceptedTerms,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    if (!isSupabaseConfigured) {
      onNotify(
        'error',
        'Supabase belum dikonfigurasi',
        'Tambahkan VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY terlebih dahulu.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const client = requireSupabase();
      const { data, error } = await client.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          emailRedirectTo: `${window.location.origin}/`,
          data: {
            full_name: parsed.data.fullName,
            company_name: parsed.data.companyName,
            phone: parsed.data.phone,
          },
        },
      });

      if (error) {
        throw new Error(error.message);
      }

      // If email confirmation is disabled in Supabase Auth, session exists immediately:
      if (data.session) {
        const { error: rpcError } = await client.rpc('register_contractor', {
          p_company_name: parsed.data.companyName,
          p_legal_entity_type: 'PT',
          p_pic_name: parsed.data.fullName,
          p_pic_email: parsed.data.email,
          p_pic_phone: parsed.data.phone,
        });
        if (rpcError) {
          throw new Error(rpcError.message);
        }
        onNotify(
          'success',
          'Akun kontraktor berhasil dibuat',
          'Silakan lengkapi profil perusahaan dan unggah dokumen persyaratan.'
        );
        onNavigate('contractor-profile');
        return;
      }

      setVerificationSent(true);
      onNotify(
        'success',
        'Email verifikasi dikirim',
        `Silakan periksa kotak masuk ${parsed.data.email} untuk mengaktifkan akun Anda.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat akun kontraktor.';
      setErrors({ form: msg });
      onNotify('error', 'Registrasi gagal', msg);
    } finally {
      setSubmitting(false);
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

      <main className="flex-1 max-w-[1040px] w-full mx-auto px-6 py-12">
        <div className="mb-6">
          <SupabaseConfigBanner compact />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 pt-2">
            <p className="text-xs font-semibold text-[#936D21] tracking-wide mb-2">
              Portal Kontraktor Publik
            </p>
            <h1 className="font-display font-bold text-3xl text-[#0B1F3A] tracking-tight leading-tight">
              Pembuatan Akun Kontraktor
            </h1>
            <p className="text-sm text-slate-600 mt-3 leading-relaxed">
              Setiap perusahaan kontraktor mendaftarkan akun menggunakan Supabase Auth. Setelah
              email diverifikasi, Anda dapat mengisi profil legalitas, memilih bidang pekerjaan, dan
              mengunggah dokumen persyaratan ke penyimpanan privat.
            </p>
            <div className="mt-8 border-t border-[#DFE4EC] pt-6 space-y-3 text-xs text-slate-600">
              <p className="font-semibold text-[#0B1F3A]">Keamanan &amp; Tata Kelola Akun</p>
              <p>• Pendaftaran publik tidak pernah memberikan akses internal administrator FGI.</p>
              <p>• Password disimpan terenkripsi oleh Supabase Auth, tidak pernah oleh aplikasi.</p>
              <p>• Setiap perusahaan hanya dapat mengakses dokumen dan datanya sendiri.</p>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-[#DFE4EC] rounded-lg p-6 lg:p-8">
            {verificationSent ? (
              <div className="py-6 space-y-4">
                <CheckCircle2 className="w-10 h-10 text-emerald-700" />
                <h2 className="font-display font-bold text-xl text-[#0B1F3A]">
                  Periksa Email Verifikasi Anda
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Tautan aktivasi telah dikirim ke <strong className="text-[#0F172A]">{email}</strong>.
                  Klik tautan tersebut, lalu masuk melalui halaman Login untuk melengkapi profil{' '}
                  <strong className="text-[#0F172A]">{companyName}</strong>.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('login')}
                    className="px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md transition-colors"
                  >
                    Menuju Halaman Login
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <h2 className="font-display font-semibold text-lg text-[#0B1F3A] mb-2">
                  Formulir Registrasi Akun
                </h2>

                {errors.form && (
                  <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                    {errors.form}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-fullname" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Nama Lengkap PIC *
                    </label>
                    <input
                      id="reg-fullname"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nama sesuai identitas"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
                    />
                    {errors.fullName && <p className="text-xs text-red-700 mt-1">{errors.fullName}</p>}
                  </div>

                  <div>
                    <label htmlFor="reg-company" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Nama Perusahaan *
                    </label>
                    <input
                      id="reg-company"
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Contoh: PT Contoh Kontraktor"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
                    />
                    {errors.companyName && <p className="text-xs text-red-700 mt-1">{errors.companyName}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Email Resmi Perusahaan *
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="procurement@perusahaan.co.id"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
                    />
                    {errors.email && <p className="text-xs text-red-700 mt-1">{errors.email}</p>}
                  </div>

                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Nomor Telepon / WhatsApp *
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0812xxxxxxxx"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
                    />
                    {errors.phone && <p className="text-xs text-red-700 mt-1">{errors.phone}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Password *
                    </label>
                    <input
                      id="reg-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 8 karakter, kapital & angka"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
                    />
                    {errors.password && <p className="text-xs text-red-700 mt-1">{errors.password}</p>}
                  </div>

                  <div>
                    <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Konfirmasi Password *
                    </label>
                    <input
                      id="reg-confirm"
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi password"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DFE4EC] rounded-md focus:border-[#0B1F3A]"
                    />
                    {errors.confirmPassword && (
                      <p className="text-xs text-red-700 mt-1">{errors.confirmPassword}</p>
                    )}
                  </div>
                </div>

                <div className="pt-2">
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#0B1F3A]"
                    />
                    <span>
                      Saya menyetujui syarat dan ketentuan pendaftaran rekanan PT Foresyndo Global
                      Indonesia serta menyatakan bahwa email yang didaftarkan merupakan email resmi
                      perwakilan perusahaan.
                    </span>
                  </label>
                  {errors.acceptedTerms && (
                    <p className="text-xs text-red-700 mt-1">{errors.acceptedTerms}</p>
                  )}
                </div>

                <div className="pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <button
                    type="submit"
                    disabled={submitting || !isSupabaseConfigured}
                    className="px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md transition-colors disabled:opacity-50"
                  >
                    {submitting ? 'Mendaftarkan Akun...' : 'Buat Akun Kontraktor'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('login')}
                    className="text-xs font-medium text-[#0B1F3A] hover:underline"
                  >
                    Sudah memiliki akun? Masuk di sini
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
