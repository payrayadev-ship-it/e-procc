import { z } from 'zod';

export const registrationSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(120),
    companyName: z.string().trim().min(2, 'Nama perusahaan minimal 2 karakter').max(160),
    email: z.string().trim().email('Format email tidak valid').max(160),
    phone: z
      .string()
      .trim()
      .min(8, 'Nomor telepon minimal 8 digit')
      .max(25)
      .regex(/^[0-9+\-\s()]+$/, 'Nomor telepon mengandung karakter tidak valid'),
    password: z
      .string()
      .min(8, 'Password minimal 8 karakter')
      .regex(/[A-Z]/, 'Password harus mengandung minimal 1 huruf kapital')
      .regex(/[0-9]/, 'Password harus mengandung minimal 1 angka'),
    confirmPassword: z.string(),
    acceptedTerms: z.literal(true, {
      error: 'Anda wajib menyetujui syarat dan ketentuan pendaftaran.',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Konfirmasi password tidak sesuai.',
    path: ['confirmPassword'],
  });

export const companyProfileSchema = z.object({
  company_name: z.string().trim().min(2, 'Nama perusahaan wajib diisi').max(160),
  legal_entity_type: z.string().min(2, 'Bentuk badan usaha wajib dipilih'),
  category_id: z.string().uuid('Pilih kategori kontraktor terlebih dahulu'),
  nib: z
    .string()
    .trim()
    .regex(/^[0-9]{13}$/, 'NIB wajib terdiri dari tepat 13 digit angka'),
  npwp: z.string().trim().min(15, 'NPWP wajib diisi lengkap (minimal 15 karakter)').max(25),
  address: z.string().trim().min(8, 'Alamat kantor lengkap wajib diisi').max(300),
  city: z.string().trim().min(2, 'Kota wajib diisi').max(100),
  province: z.string().trim().min(2, 'Provinsi wajib diisi').max(100),
  postal_code: z
    .string()
    .trim()
    .regex(/^[0-9]{5}$/, 'Kode pos terdiri dari 5 digit angka')
    .or(z.literal('')),
  website: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^https?:\/\//i.test(v),
      'Website harus dimulai dengan http:// atau https://'
    ),
  established_date: z.string().optional(),
  director_name: z.string().trim().min(2, 'Nama direktur wajib diisi').max(120),
  pic_name: z.string().trim().min(2, 'Nama PIC wajib diisi').max(120),
  pic_position: z.string().trim().max(100).optional(),
  pic_email: z.string().trim().email('Email PIC tidak valid'),
  pic_phone: z.string().trim().min(8, 'Nomor telepon PIC wajib diisi').max(25),
  description: z.string().trim().max(1000).optional(),
});

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
