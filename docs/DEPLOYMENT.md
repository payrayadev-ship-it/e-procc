# Panduan Deployment & Checklist Keamanan — FGI Contractor Portal

## Environment Variables yang Diperlukan

### Frontend (Vite / Vercel / Cloud Run)
| Variabel | Keterangan |
| :--- | :--- |
| `VITE_SUPABASE_URL` | URL project Supabase (`https://<ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Public anon key Supabase (aman untuk browser karena dilindungi RLS) |

### Supabase Edge Functions Secrets (Server-Side Only)
| Variabel | Keterangan |
| :--- | :--- |
| `SUPABASE_SERVICE_ROLE_KEY` | Otomatis tersedia di runtime Edge Functions. **Jangan** taruh di frontend. |
| `RESEND_API_KEY` | API Key provider email (opsional — jika belum diisi, email otomatis dilewati dan notifikasi tetap tampil di dashboard). |
| `NOTIFICATION_FROM_EMAIL` | Alamat pengirim notifikasi resmi FGI. |
| `ALLOWED_ORIGIN` | Origin domain aplikasi produksi untuk pembatasan CORS. |

## Langkah Deploy ke Vercel

1. Hubungkan repository ke Vercel.
2. Build Command: `npm run build`
3. Output Directory: `dist`
4. Tambahkan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` pada **Project Settings → Environment Variables**.
5. Pastikan Redirect URL Vercel telah didaftarkan di **Supabase Auth → URL Configuration**.
6. Jalankan seluruh pengujian keamanan di `docs/TEST_PLAN.md` sebelum membuka akses publik.

## Checklist Pra-Produksi (Wajib Sebelum Go-Live)

- [ ] Seluruh 4 migrasi SQL telah dijalankan pada database produksi.
- [ ] Bucket `fgi-contractor-documents` berstatus **Private** (`public = false`).
- [ ] Rate limiting aktif pada Supabase Auth dan API gateway / WAF.
- [ ] Edge Functions `create-signed-url` dan `send-notification` telah di-deploy dengan `ALLOWED_ORIGIN` spesifik (bukan `*`).
- [ ] Backup otomatis PostgreSQL harian aktif.
- [ ] Seluruh 20 skenario pada `docs/TEST_PLAN.md` lulus pengujian menggunakan akun uji terpisah per role.
