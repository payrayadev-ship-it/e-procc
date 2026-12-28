-- ============================================================================
-- FGI CONSTRUCTION E-PROCUREMENT: CONTRACTOR REGISTRATION & VERIFICATION
-- Migration 004: Reference Master Data Seed (Idempotent)
-- NOTE: Contains ONLY official FGI classification/scope master lists & scoring
-- weights. Does NOT insert fake contractor companies, NIB, or NPWP records.
-- ============================================================================

INSERT INTO public.contractor_categories (code, name, description, required_document_types, sort_order)
VALUES
  (
    'GENERAL',
    'General Contractor',
    'Pelaksana konstruksi umum untuk pembangunan gedung komersial, residensial, dan fasilitas industri secara menyeluruh.',
    ARRAY['AKTA_PENDIRIAN', 'NIB', 'NPWP', 'SBU', 'LAPORAN_KEUANGAN', 'PENGALAMAN_PROYEK'],
    1
  ),
  (
    'MEP',
    'MEP Contractor',
    'Kontraktor spesialis sistem mekanikal, elektrikal, tata udara (HVAC), proteksi kebakaran, dan perpipaan (plumbing).',
    ARRAY['AKTA_PENDIRIAN', 'NIB', 'NPWP', 'SBU', 'SKK_TENAGA_AHLI', 'LAPORAN_KEUANGAN', 'PENGALAMAN_PROYEK'],
    2
  ),
  (
    'CIVIL',
    'Civil Contractor',
    'Kontraktor pekerjaan sipil, struktur beton, jembatan, jalan, drainase, dan infrastruktur kawasan.',
    ARRAY['AKTA_PENDIRIAN', 'NIB', 'NPWP', 'SBU', 'DAFTAR_PERALATAN', 'LAPORAN_KEUANGAN', 'PENGALAMAN_PROYEK'],
    3
  ),
  (
    'SPECIALIST',
    'Specialist Contractor',
    'Kontraktor spesialis untuk pekerjaan interior, fasad, waterproofing, struktur baja, dan lansekap.',
    ARRAY['AKTA_PENDIRIAN', 'NIB', 'NPWP', 'SBU', 'PENGALAMAN_PROYEK'],
    4
  ),
  (
    'EQUIPMENT',
    'Equipment & Service Contractor',
    'Penyedia jasa penyewaan alat berat, scaffolding, logistik konstruksi, dan layanan teknis lapangan.',
    ARRAY['AKTA_PENDIRIAN', 'NIB', 'NPWP', 'DAFTAR_PERALATAN', 'LAPORAN_KEUANGAN'],
    5
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  required_document_types = EXCLUDED.required_document_types,
  sort_order = EXCLUDED.sort_order;

INSERT INTO public.contractor_scopes (code, name, description, sort_order)
VALUES
  ('GEDUNG', 'Gedung', 'Konstruksi gedung perkantoran, komersial, hunian bertingkat, dan fasilitas publik.', 1),
  ('SIPIL', 'Sipil', 'Pekerjaan struktur sipil, pondasi dalam, retaining wall, dan pekerjaan tanah.', 2),
  ('INFRASTRUKTUR', 'Jalan dan infrastruktur', 'Pembangunan jalan, jembatan, drainase kawasan, dan utilitas publik.', 3),
  ('MEP', 'Mechanical Electrical Plumbing', 'Instalasi listrik arus kuat/lemah, HVAC, fire fighting, dan plumbing.', 4),
  ('INTERIOR', 'Interior dan finishing', 'Fit-out ruang interior, partisi, plafon, lantai, dan pekerjaan arsitektural.', 5),
  ('FACADE', 'Facade dan aluminium', 'Curtain wall, cladding ACP, kusen aluminium, dan sistem kaca arsitektural.', 6),
  ('LANDSCAPE', 'Landscape', 'Penataan lansekap, softscape, hardscape, dan sistem irigasi kawasan.', 7),
  ('WATERPROOFING', 'Waterproofing', 'Sistem kedap air basement, atap beton, kolam, dan area basah.', 8),
  ('BAJA', 'Struktur baja', 'Fabrikasi dan ereksi rangka baja berat untuk gudang, pabrik, dan atap bentang lebar.', 9),
  ('ALAT_BERAT', 'Penyewaan alat berat', 'Tower crane, excavator, mobile crane, bulldozer, dan alat pendukung proyek.', 10)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  sort_order = EXCLUDED.sort_order;

INSERT INTO public.contractor_evaluation_settings (setting_key, setting_label, weight_percent, minimum_passing_score, validity_months)
VALUES
  ('TECHNICAL_EVALUATION', 'Evaluasi Teknis (Pengalaman, Personel, Peralatan)', 60.00, 70.00, 24),
  ('FINANCIAL_EVALUATION', 'Evaluasi Keuangan (Modal, Kemampuan Keuangan, Referensi Bank)', 40.00, 70.00, 24)
ON CONFLICT (setting_key) DO NOTHING;

-- ============================================================================
-- HOW TO ASSIGN THE FIRST INTERNAL FGI SUPER_ADMIN (RUN MANUALLY IN SQL EDITOR)
-- Never expose admin elevation to the public registration form.
-- ----------------------------------------------------------------------------
-- INSERT INTO public.contractor_admins (user_id, full_name, email, role, department)
-- VALUES (
--   'REPLACE-WITH-AUTH-USER-UUID',
--   'Nama Lengkap Admin FGI',
--   'admin@foresyndoglobal.co.id',
--   'SUPER_ADMIN',
--   'Corporate Procurement'
-- );
-- ============================================================================
