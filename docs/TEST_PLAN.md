# Rencana Pengujian Penerimaan (Acceptance Test Plan)

**Catatan Penting:** Pengujian live database, Supabase Auth, Storage, Edge Functions, dan RLS **BELUM DIJALANKAN** karena environment ini belum terhubung ke project Supabase (`VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` belum diisi). Jangan menganggap aplikasi *production-ready* sebelum ke-20 pengujian di bawah benar-benar lulus.

| No | Skenario Pengujian | Cara Verifikasi | Status Aktual |
| :-: | :--- | :--- | :--- |
| 1 | Registrasi kontraktor baru | Daftar lewat halaman Register, cek user di `auth.users` & email verifikasi | Belum dijalankan (butuh Supabase) |
| 2 | Login kontraktor | Masuk lewat halaman Login dan pastikan diarahkan ke Contractor Dashboard | Belum dijalankan (butuh Supabase) |
| 3 | Pembuatan profil perusahaan | Isi profil lengkap + NIB 13 digit + kategori + multi-scope, simpan lewat RPC | Belum dijalankan (butuh Supabase) |
| 4 | Upload dokumen | Unggah PDF/JPG/PNG < 10 MB; tolak file > 10 MB atau format `.exe`/`.zip` | Belum dijalankan (butuh Supabase) |
| 5 | Pemeriksaan file di Storage | Pastikan objek tersimpan di `fgi-contractor-documents/{company_id}/{type}/{file}` dan bucket private | Belum dijalankan (butuh Supabase) |
| 6 | Pengajuan registrasi | Submit dengan checklist lengkap & centang pernyataan kebenaran data; cek nomor `FGI-APP-YYYY-00001` | Belum dijalankan (butuh Supabase) |
| 7 | Pemeriksaan administrasi | Login sebagai `PROCUREMENT`, verifikasi dokumen non-keuangan & luluskan administrasi | Belum dijalankan (butuh Supabase) |
| 8 | Permintaan revisi | `PROCUREMENT` meminta revisi dokumen; pastikan status menjadi `REVISION_REQUIRED` & profil terbuka kembali | Belum dijalankan (butuh Supabase) |
| 9 | Upload ulang dokumen | Kontraktor mengganti dokumen revisi; pastikan `version_number` naik & versi lama terarsip | Belum dijalankan (butuh Supabase) |
| 10 | Evaluasi teknis | Login sebagai `TECHNICAL_REVIEWER`, submit skor teknis 0–100 | Belum dijalankan (butuh Supabase) |
| 11 | Evaluasi keuangan | Login sebagai `FINANCE_REVIEWER`, lihat `contractor_financial_profiles`, submit skor & risk level | Belum dijalankan (butuh Supabase) |
| 12 | Approval akhir | Login sebagai `APPROVER` berbeda dari reviewer; pastikan Segregation of Duties berjalan | Belum dijalankan (butuh Supabase) |
| 13 | Penerbitan nomor registrasi | Pastikan nomor `FGI-CTR-YYYY-00001` unik dan terbit atomik dari backend | Belum dijalankan (butuh Supabase) |
| 14 | Akses lintas dua perusahaan | Akun Kontraktor A mencoba SELECT/UPDATE/signed URL dokumen milik Kontraktor B → wajib ditolak RLS | Belum dijalankan (butuh Supabase) |
| 15 | Akses kontraktor ke dashboard internal | Kontraktor mencoba RPC `get_admin_dashboard_metrics()` atau `approve_contractor()` → wajib ditolak | Belum dijalankan (butuh Supabase) |
| 16 | Akses Procurement ke data keuangan | Akun `PROCUREMENT` mencoba SELECT `contractor_financial_profiles` & `LAPORAN_KEUANGAN` → wajib kosong/ditolak | Belum dijalankan (butuh Supabase) |
| 17 | Dokumen kedaluwarsa | Set `expiry_date` lampau; pastikan alert muncul di dashboard kontraktor & metrik admin | Belum dijalankan (butuh Supabase) |
| 18 | Status suspended | `APPROVER` memanggil `suspend_contractor()`; pastikan hilang dari `v_approved_contractors_for_tender` | Belum dijalankan (butuh Supabase) |
| 19 | Audit log | Pastikan setiap aksi tercatat di `contractor_status_history` dan kontraktor tidak melihat entri `is_internal_only = true` | Belum dijalankan (butuh Supabase) |
| 20 | Pengujian seluruh RLS multi-role | Uji query langsung via Supabase client menggunakan JWT masing-masing role | Belum dijalankan (butuh Supabase) |
