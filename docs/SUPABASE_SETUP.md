# Panduan Instalasi Supabase — FGI Contractor Registration & Verification

## 1. Buat Project Supabase

1. Buat project baru pada [Supabase Dashboard](https://supabase.com/dashboard).
2. Catat nilai berikut dari **Project Settings → API**:
   - `Project URL` → gunakan sebagai `VITE_SUPABASE_URL`
   - `anon public key` → gunakan sebagai `VITE_SUPABASE_ANON_KEY`
3. **JANGAN** pernah menaruh `service_role` key ke dalam frontend atau file `.env` berawalan `VITE_`.

## 2. Jalankan SQL Migrations (Idempotent)

Jalankan kesebelas file berikut **secara berurutan** di **Supabase SQL Editor** (atau menggunakan `supabase db push`):

1. `supabase/migrations/001_schema.sql`
   - Membuat 14 tabel inti kontraktor + tabel isolasi finansial `contractor_financial_profiles` + view E-Procurement `v_approved_contractors_for_tender`.
   - Aman dijalankan berulang dan tidak menghapus tabel aplikasi FGI lain.
2. `supabase/migrations/002_rls_and_storage.sql`
   - Mengaktifkan Row Level Security (RLS) pada seluruh tabel sensitif tanpa policy `USING(true)`.
   - Mengonfigurasi bucket privat `fgi-contractor-documents` (PDF/JPG/PNG, maksimum 10 MB).
   - Memisahkan akses dokumen keuangan (`LAPORAN_KEUANGAN`, `REFERENSI_BANK`) dan data finansial dari `PROCUREMENT` dan `TECHNICAL_REVIEWER`.
3. `supabase/migrations/003_workflows_and_rpc.sql`
   - Membuat seluruh 14 fungsi backend workflow transaksional + generator nomor atomik `FGI-CTR-YYYY-00001` & `FGI-APP-YYYY-00001`.
   - Menerapkan *segregation of duties* (Approver tidak dapat menyetujui evaluasi yang dilakukannya sendiri).
4. `supabase/migrations/004_seed_reference_data.sql`
   - Mengisi data master resmi: 5 kategori kontraktor, 10 bidang pekerjaan, dan konfigurasi bobot evaluasi.
   - Tidak menyisipkan perusahaan palsu, NIB, atau NPWP fiktif.
5. `supabase/migrations/005_tenders_and_rfq.sql`
   - Membuat tabel `procurement_tenders` dan `procurement_bids` untuk modul Tender & RFQ beserta counter `FGI-TND-YYYY-00001`.
   - Menerapkan RLS ketat agar hanya kontraktor berstatus Disetujui (aktif) dengan klasifikasi sesuai yang dapat melihat/menawar, serta menjaga kerahasiaan harga antar vendor.
6. `supabase/migrations/006_certificate_verification.sql`
   - Membuat tabel `contractor_certificates` dengan token QR acak kriptografis, kode verifikasi singkat (`FGI-XXXX-XXXX`), dan sidik jari SHA-256.
   - Menambahkan RPC `issue_or_get_contractor_certificate`, `revoke_contractor_certificate`, dan RPC publik `verify_contractor_certificate` (tanpa membuka NPWP/kontak PIC/data keuangan).
7. `supabase/migrations/007_expiry_reminders.sql`
   - Menambahkan RPC `get_expiring_documents_report` untuk memantau dokumen kedaluwarsa atau hampir kedaluwarsa (≤ 30 hari) dengan tetap menyembunyikan dokumen keuangan dari peran non-keuangan.
   - Menambahkan RPC `send_document_expiry_reminder` untuk mengirim pengingat resmi langsung ke notifikasi kontraktor beserta pencatatan audit.
8. `supabase/migrations/008_public_read_directory.sql`
   - Membuka akses baca publik (tanpa login) secara **aman** melalui RPC `get_public_approved_contractors`, `get_public_open_tenders`, dan `get_public_portal_stats` tanpa membuka tabel sensitif (NPWP, NIB, kontak PIC, dokumen privat, nilai penawaran, maupun data keuangan tetap terlindungi RLS).
9. `supabase/migrations/009_update_procurement_tender.sql`
   - Menambahkan RPC `update_procurement_tender` agar tim `PROCUREMENT`, `APPROVER`, dan `SUPER_ADMIN` dapat mengedit paket tender/RFQ berstatus `DRAFT`, `PUBLISHED`, atau `CLOSED` secara aman tanpa mengubah paket yang sudah `AWARDED` atau `CANCELLED`.
10. `supabase/migrations/010_tender_bid_documents.sql`
    - Membuat bucket privat `fgi-tender-documents` (PDF/Excel/Word/JPG/PNG, maks. 20 MB), tabel `procurement_bid_documents`, serta RPC `attach_bid_document` dan `delete_bid_document` dengan isolasi kerahasiaan antar vendor.
    - Memperbarui `submit_tender_bid` agar wajib memeriksa kelengkapan dokumen `RAB`, `AHSP`, `TIME_SCHEDULE`, dan `METODE_KERJA` sebelum menerima penawaran kontraktor.
11. `supabase/migrations/011_tender_packages_and_admin_mgmt.sql`
    - Menambahkan tipe notifikasi `TENDER_PUBLISHED` dan otomatis mengirim notifikasi ke seluruh kontraktor Disetujui aktif yang sesuai kategori saat tender/RFQ diterbitkan.
    - Membuat bucket privat `fgi-tender-packages` (maks. 25 MB), tabel `procurement_tender_documents`, serta RPC untuk lampiran `RKS`, `BOQ_KOSONG`, dan `GAMBAR_KERJA` dari admin.
    - Menambahkan RPC `update_contractor_admin` agar Super Admin dapat mengubah peran, departemen, dan status aktif petugas internal dengan perlindungan anti-lockout.

## 3. Konfigurasi Supabase Auth

Di **Authentication → URL Configuration**:
- Tambahkan URL produksi dan URL development Anda ke **Site URL** dan **Redirect URLs**.
- Aktifkan **Email confirmation** di **Authentication → Providers → Email**.

## 4. Daftarkan Petugas Internal FGI (SUPER_ADMIN Pertama)

Pendaftaran publik **tidak** memberikan hak admin. Buat akun terlebih dahulu di **Authentication → Users**, salin `UUID` user tersebut, lalu jalankan di **SQL Editor**:

```sql
INSERT INTO public.contractor_admins (user_id, full_name, email, role, department)
VALUES (
  'UUID-PENGGUNA-DARI-AUTH-USERS',
  'Nama Lengkap Super Admin',
  'admin@foresyndoglobal.co.id',
  'SUPER_ADMIN',
  'Corporate Procurement'
);
```

Ganti `role` sesuai kebutuhan untuk petugas lain:
- `PROCUREMENT`
- `TECHNICAL_REVIEWER`
- `FINANCE_REVIEWER`
- `APPROVER`
- `SUPER_ADMIN`

## 5. Deploy Supabase Edge Functions

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF

# Secret untuk Edge Functions (server-side only)
supabase secrets set RESEND_API_KEY="re_xxxx"
supabase secrets set NOTIFICATION_FROM_EMAIL="eprocurement@foresyndoglobal.co.id"
supabase secrets set ALLOWED_ORIGIN="https://eproc.foresyndoglobal.co.id"

# Deploy fungsi
supabase functions deploy create-signed-url
supabase functions deploy send-notification
```

## 6. Environment Variables Frontend

Isi pada `.env` (lokal) atau pengaturan environment di AI Studio / Vercel:

```env
VITE_SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
VITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"
```

Setelah environment variables tersedia, restart server development agar frontend terhubung ke Supabase secara penuh.
