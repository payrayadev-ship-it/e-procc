import React, { useEffect, useState } from 'react';
import { Lock, Save, ArrowRight } from 'lucide-react';
import { AppRoute } from '../../types/contractor';
import { useAuth } from '../../context/AuthContext';
import { requireSupabase } from '../../lib/supabase';
import { LEGAL_ENTITY_TYPES } from '../../lib/constants';
import { companyProfileSchema } from '../../lib/validation';

interface CompanyProfileFormProps {
  onNavigate: (route: AppRoute) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const CompanyProfileForm: React.FC<CompanyProfileFormProps> = ({
  onNavigate,
  onNotify,
}) => {
  const { company, categories, scopes, companyScopeIds, refreshProfile, user } = useAuth();
  const isLocked = Boolean(
    company &&
      (company.profile_locked ||
        !['DRAFT', 'REVISION_REQUIRED'].includes(company.status))
  );

  const [form, setForm] = useState({
    company_name: '',
    legal_entity_type: 'PT',
    category_id: '',
    nib: '',
    npwp: '',
    address: '',
    city: '',
    province: '',
    postal_code: '',
    website: '',
    established_date: '',
    director_name: '',
    pic_name: '',
    pic_position: '',
    pic_email: '',
    pic_phone: '',
    description: '',
  });
  const [selectedScopeIds, setSelectedScopeIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (company) {
      setForm({
        company_name: company.company_name ?? '',
        legal_entity_type: company.legal_entity_type ?? 'PT',
        category_id: company.category_id ?? '',
        nib: company.nib ?? '',
        npwp: company.npwp ?? '',
        address: company.address ?? '',
        city: company.city ?? '',
        province: company.province ?? '',
        postal_code: company.postal_code ?? '',
        website: company.website ?? '',
        established_date: company.established_date ?? '',
        director_name: company.director_name ?? '',
        pic_name: company.pic_name ?? '',
        pic_position: company.pic_position ?? '',
        pic_email: company.pic_email ?? user?.email ?? '',
        pic_phone: company.pic_phone ?? '',
        description: company.description ?? '',
      });
      setSelectedScopeIds(companyScopeIds);
    } else if (user) {
      setForm((prev) => ({
        ...prev,
        pic_email: user.email ?? '',
        pic_name: String(user.user_metadata?.full_name ?? ''),
        company_name: String(user.user_metadata?.company_name ?? ''),
        pic_phone: String(user.user_metadata?.phone ?? ''),
      }));
    }
  }, [company, companyScopeIds, user]);

  const toggleScope = (id: string) => {
    if (isLocked) return;
    setSelectedScopeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSave = async (e: React.FormEvent, goNext = false) => {
    e.preventDefault();
    setErrors({});

    if (!company) {
      setSaving(true);
      try {
        const client = requireSupabase();
        const { error } = await client.rpc('register_contractor', {
          p_company_name: form.company_name.trim() || 'PT Contoh Kontraktor',
          p_legal_entity_type: form.legal_entity_type,
          p_pic_name: form.pic_name.trim() || 'PIC Perusahaan',
          p_pic_email: form.pic_email.trim() || user?.email,
          p_pic_phone: form.pic_phone.trim() || '-',
          p_category_id: form.category_id || null,
        });
        if (error) throw new Error(error.message);
        await refreshProfile();
        onNotify('success', 'Draf profil perusahaan dibuat', 'Silakan lengkapi detail legalitas Anda.');
      } catch (err) {
        onNotify('error', 'Gagal membuat profil', err instanceof Error ? err.message : undefined);
      } finally {
        setSaving(false);
      }
      return;
    }

    if (goNext) {
      const parsed = companyProfileSchema.safeParse(form);
      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const k = String(issue.path[0] ?? 'form');
          if (!nextErrors[k]) nextErrors[k] = issue.message;
        }
        setErrors(nextErrors);
        onNotify('error', 'Periksa kembali data profil', 'Terdapat field wajib yang belum valid.');
        return;
      }
      if (selectedScopeIds.length === 0) {
        setErrors({ scopes: 'Pilih minimal satu bidang pekerjaan.' });
        onNotify('error', 'Bidang pekerjaan wajib dipilih', 'Pilih minimal 1 bidang pekerjaan.');
        return;
      }
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      const { error } = await client.rpc('update_company_profile', {
        p_company_id: company.id,
        p_payload: {
          ...form,
          scope_ids: selectedScopeIds,
        },
      });
      if (error) throw new Error(error.message);
      await refreshProfile();
      onNotify('success', 'Profil perusahaan tersimpan', 'Perubahan berhasil disimpan ke Supabase.');
      if (goNext) onNavigate('contractor-documents');
    } catch (err) {
      onNotify('error', 'Gagal menyimpan profil', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => handleSave(e, false)} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-[#0B1F3A] tracking-tight">
            Profil Perusahaan &amp; Klasifikasi
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Lengkapi identitas badan usaha sesuai akta pendirian, NIB, dan NPWP asli. Jangan mengisi
            informasi legalitas fiktif.
          </p>
        </div>
        {isLocked && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#936D21]">
            <Lock className="w-4 h-4" />
            <span>Data Terkunci ({company?.status})</span>
          </span>
        )}
      </div>

      {/* Company Identity */}
      <section className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-5">
        <h2 className="font-display font-semibold text-base text-[#0B1F3A] border-b border-[#DFE4EC] pb-3">
          Identitas Legalitas Badan Usaha
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="pf-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nama Perusahaan *
            </label>
            <input
              id="pf-name"
              type="text"
              disabled={isLocked}
              value={form.company_name}
              onChange={(e) => setForm({ ...form, company_name: e.target.value })}
              placeholder="PT Contoh Kontraktor"
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50 disabled:text-slate-500"
            />
            {errors.company_name && <p className="text-xs text-red-700 mt-1">{errors.company_name}</p>}
          </div>

          <div>
            <label htmlFor="pf-entity" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Bentuk Badan Usaha *
            </label>
            <select
              id="pf-entity"
              disabled={isLocked}
              value={form.legal_entity_type}
              onChange={(e) => setForm({ ...form, legal_entity_type: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white disabled:bg-slate-50"
            >
              {LEGAL_ENTITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="pf-nib" className="block text-xs font-semibold text-slate-700 mb-1.5">
              NIB (13 Digit Angka) *
            </label>
            <input
              id="pf-nib"
              type="text"
              inputMode="numeric"
              maxLength={13}
              disabled={isLocked}
              value={form.nib}
              onChange={(e) => setForm({ ...form, nib: e.target.value.replace(/\D/g, '') })}
              placeholder="Diisi pengguna (13 digit)"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
            {errors.nib && <p className="text-xs text-red-700 mt-1">{errors.nib}</p>}
          </div>

          <div>
            <label htmlFor="pf-npwp" className="block text-xs font-semibold text-slate-700 mb-1.5">
              NPWP Perusahaan *
            </label>
            <input
              id="pf-npwp"
              type="text"
              disabled={isLocked}
              value={form.npwp}
              onChange={(e) => setForm({ ...form, npwp: e.target.value })}
              placeholder="Diisi pengguna"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
            {errors.npwp && <p className="text-xs text-red-700 mt-1">{errors.npwp}</p>}
          </div>

          <div>
            <label htmlFor="pf-est" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tanggal Pendirian
            </label>
            <input
              id="pf-est"
              type="date"
              disabled={isLocked}
              value={form.established_date}
              onChange={(e) => setForm({ ...form, established_date: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="pf-addr" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Alamat Kantor Lengkap *
            </label>
            <textarea
              id="pf-addr"
              rows={2}
              disabled={isLocked}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Jalan, nomor gedung, kelurahan, kecamatan"
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
            {errors.address && <p className="text-xs text-red-700 mt-1">{errors.address}</p>}
          </div>

          <div>
            <label htmlFor="pf-city" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Kota / Kabupaten *
            </label>
            <input
              id="pf-city"
              type="text"
              disabled={isLocked}
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder="Jakarta Selatan"
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
            {errors.city && <p className="text-xs text-red-700 mt-1">{errors.city}</p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="pf-prov" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Provinsi *
              </label>
              <input
                id="pf-prov"
                type="text"
                disabled={isLocked}
                value={form.province}
                onChange={(e) => setForm({ ...form, province: e.target.value })}
                placeholder="DKI Jakarta"
                className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
              {errors.province && <p className="text-xs text-red-700 mt-1">{errors.province}</p>}
            </div>
            <div>
              <label htmlFor="pf-zip" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kode Pos
              </label>
              <input
                id="pf-zip"
                type="text"
                maxLength={5}
                disabled={isLocked}
                value={form.postal_code}
                onChange={(e) => setForm({ ...form, postal_code: e.target.value.replace(/\D/g, '') })}
                placeholder="12190"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
              />
              {errors.postal_code && <p className="text-xs text-red-700 mt-1">{errors.postal_code}</p>}
            </div>
          </div>

          <div>
            <label htmlFor="pf-director" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nama Direktur Utama *
            </label>
            <input
              id="pf-director"
              type="text"
              disabled={isLocked}
              value={form.director_name}
              onChange={(e) => setForm({ ...form, director_name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
            {errors.director_name && <p className="text-xs text-red-700 mt-1">{errors.director_name}</p>}
          </div>

          <div>
            <label htmlFor="pf-web" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Website Perusahaan
            </label>
            <input
              id="pf-web"
              type="url"
              disabled={isLocked}
              value={form.website}
              onChange={(e) => setForm({ ...form, website: e.target.value })}
              placeholder="https://perusahaan.co.id"
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
            {errors.website && <p className="text-xs text-red-700 mt-1">{errors.website}</p>}
          </div>
        </div>

        {/* PIC Section */}
        <div className="pt-4 border-t border-[#DFE4EC] grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="pf-pic-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nama PIC *
            </label>
            <input
              id="pf-pic-name"
              type="text"
              disabled={isLocked}
              value={form.pic_name}
              onChange={(e) => setForm({ ...form, pic_name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
          </div>
          <div>
            <label htmlFor="pf-pic-pos" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Jabatan PIC
            </label>
            <input
              id="pf-pic-pos"
              type="text"
              disabled={isLocked}
              value={form.pic_position}
              onChange={(e) => setForm({ ...form, pic_position: e.target.value })}
              placeholder="Manajer Tender"
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
          </div>
          <div>
            <label htmlFor="pf-pic-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Email PIC *
            </label>
            <input
              id="pf-pic-email"
              type="email"
              disabled={isLocked}
              value={form.pic_email}
              onChange={(e) => setForm({ ...form, pic_email: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
          </div>
          <div>
            <label htmlFor="pf-pic-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Telepon PIC *
            </label>
            <input
              id="pf-pic-phone"
              type="tel"
              disabled={isLocked}
              value={form.pic_phone}
              onChange={(e) => setForm({ ...form, pic_phone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
            />
          </div>
        </div>

        <div>
          <label htmlFor="pf-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Deskripsi Perusahaan
          </label>
          <textarea
            id="pf-desc"
            rows={3}
            disabled={isLocked}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Ringkasan kompetensi inti, area layanan, dan spesialisasi perusahaan."
            className="w-full px-3 py-2 text-sm border border-[#DFE4EC] rounded-md disabled:bg-slate-50"
          />
        </div>
      </section>

      {/* Classification & Scopes */}
      <section className="bg-white border border-[#DFE4EC] rounded-lg p-6 space-y-5">
        <h2 className="font-display font-semibold text-base text-[#0B1F3A] border-b border-[#DFE4EC] pb-3">
          Klasifikasi Kontraktor &amp; Bidang Pekerjaan
        </h2>

        <div>
          <label htmlFor="pf-category" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Kategori Utama Kontraktor *
          </label>
          <select
            id="pf-category"
            disabled={isLocked}
            value={form.category_id}
            onChange={(e) => setForm({ ...form, category_id: e.target.value })}
            className="w-full max-w-md px-3 py-2 text-sm border border-[#DFE4EC] rounded-md bg-white disabled:bg-slate-50"
          >
            <option value="">— Pilih Kategori Kontraktor —</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
          {errors.category_id && <p className="text-xs text-red-700 mt-1">{errors.category_id}</p>}
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-700 mb-2">
            Bidang Pekerjaan (Pilih satu atau lebih) *
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {scopes.map((scope) => {
              const checked = selectedScopeIds.includes(scope.id);
              return (
                <label
                  key={scope.id}
                  className={`flex items-start gap-2.5 p-3 rounded-md border text-xs transition-colors ${
                    checked
                      ? 'border-[#0B1F3A] bg-[#F4F6F9]'
                      : 'border-[#DFE4EC] bg-white hover:bg-slate-50'
                  } ${isLocked ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  <input
                    type="checkbox"
                    disabled={isLocked}
                    checked={checked}
                    onChange={() => toggleScope(scope.id)}
                    className="mt-0.5 rounded border-slate-300 text-[#0B1F3A]"
                  />
                  <span>
                    <span className="font-semibold text-[#0B1F3A] block">{scope.name}</span>
                    {scope.description && (
                      <span className="text-slate-500 mt-0.5 block leading-snug">
                        {scope.description}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
          {errors.scopes && <p className="text-xs text-red-700 mt-2">{errors.scopes}</p>}
        </div>
      </section>

      {!isLocked && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-white border border-[#DFE4EC] text-[#0B1F3A] rounded-md hover:bg-slate-50 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Draf'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={(e) => handleSave(e, true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md disabled:opacity-50"
          >
            <span>Simpan &amp; Lanjut ke Dokumen</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </form>
  );
};
