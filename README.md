# Aplikasi Absensi GMM

Aplikasi absensi karyawan berbasis foto swafoto dan validasi lokasi GPS untuk kantor perusahaan, dilengkapi dashboard HR/Admin, rekap bulanan, pengingat Web Push, dan notifikasi Bot Telegram.

## Alur Utama

### Karyawan
1. Buka halaman utama (`/`) di browser HP atau desktop dan izinkan akses kamera serta GPS.
2. Cari dan konfirmasi nama dari daftar karyawan aktif (karyawan baru yang jabatannya belum terisi akan diminta melengkapi nama lengkap dan jabatan sekali saat absen pertama).
3. Sistem memverifikasi apakah posisi saat ini berada di dalam radius kantor aktif (kecuali karyawan yang diberi izin **Bebas Lokasi Kantor** oleh HR).
4. Ambil foto swafoto dengan penanda waktu otomatis dan kirim.
5. Absen masuk/pulang otomatis mengikuti jadwal harian yang diatur HR.

### Admin HR
1. Masuk melalui portal admin rahasia (`ADMIN_PORTAL_PATH = '/hrgaho-panel-84k2'` pada [src/lib/constants.ts](src/lib/constants.ts) dan `src/app/hrgaho-panel-84k2/page.tsx`, tidak ditautkan di halaman karyawan).
2. Menu yang tersedia di bawah `/admin`:
   - `Rekap Harian` (`/admin`): Pantau kehadiran real-time per tanggal, lihat foto bukti, koreksi jam, input absen manual, reset pulang, dan ekspor CSV harian.
   - `Rekap Bulanan` (`/admin/bulanan`): Pantau persentase hadir terhadap hari wajib (Senin–Jumat dikurangi hari libur nasional/kantor), keterlambatan, lupa pulang, dan ekspor CSV bulanan.
   - `Data Anggota` (`/admin/anggota`): Tambah, ubah, nonaktifkan, hapus permanen, dan atur izin bebas lokasi kantor, penempatan cabang, serta tanggal mulai wajib absen per karyawan.
   - `Bot Telegram` (`/admin/telegram`): Kelola penerima chat Telegram, jadwal rekap pagi/sore, pratinjau pesan, dan pengiriman manual.
   - `Pengaturan` (`/admin/pengaturan`): Atur jam kerja, hari libur nasional & custom, lokasi/radius kantor, notifikasi Web Push, masa simpan foto, serta akun admin.

## Teknologi

- **Framework**: Next.js 16 (App Router, `proxy.ts`, `cacheComponents: true`)
- **UI**: React 19, TypeScript, Tailwind CSS v4, `@base-ui/react`, `lucide-react`
- **Database, Auth, Storage, Realtime**: Supabase (PostgreSQL, Row Level Security, Private Storage Bucket, Supabase Realtime)
- **Notifikasi**: Telegram Bot API + Web Push (`web-push` VAPID)

## Menjalankan di Localhost

### 1. Prasyarat
- Node.js 20+ (disarankan Node 22 LTS)
- Proyek Supabase aktif (atau emulator Supabase lokal untuk pengembangan terisolasi)

### 2. Salin Konfigurasi Environment
Salin `.env.example` menjadi `.env.local` dan lengkapi variabel yang dibutuhkan:

- **Wajib**:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (atau `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
  - `SUPABASE_SECRET_KEY` (atau `SUPABASE_SERVICE_ROLE_KEY`, khusus server-side)
- **Disarankan untuk Keamanan & Operasional**:
  - `ATTENDANCE_PROOF_SECRET`: Kunci acak khusus (`>= 32` karakter) untuk menandatangani token GPS/sesi karyawan agar terpisah dari kunci Supabase
  - `NEXT_PUBLIC_APP_URL`: URL publik aplikasi
  - `ADMIN_USERNAME_DOMAIN`: Domain email internal login admin berbasis username (default `absensi.id` di `src/lib/constants.ts`)
  - `DEFAULT_OFFICE_LOCATIONS_JSON`: Array JSON lokasi kantor default untuk pengaturan awal
  - `CRON_SECRET`: Token otorisasi endpoint cron (`/api/telegram/dispatch`, `/api/maintenance/photo-retention`)
  - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_HR_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`
  - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`

### 3. Jalankan Migrasi Database Supabase
Jalankan file SQL di folder `supabase/migrations/` secara berurutan di Supabase SQL Editor *(nomor `002` tidak digunakan — fitur terkait langsung tergabung di `003`)*:

1. `001_initial_schema.sql`: Skema utama (`employees`, `attendance_logs`, `app_settings`, `admin_users`, bucket foto absensi, RLS dasar, fungsi RPC).
2. `003_hr_calendar.sql`: Kolom kalender hari wajib karyawan (`required_start_date`) dan status/batas jam absen.
3. `004_attendance_corrections.sql`: Tabel jejak audit koreksi absensi dan fungsi transaksi `correct_attendance`.
4. `005_notification_delivery.sql`: Tabel pengiriman notifikasi anti-duplikasi dan penyimpanan langganan Web Push di skema `private`.
   **Langkah wajib setelah `005` pada instalasi baru** *(dijalankan sekali oleh pemilik DB di SQL Editor)*:
   ```sql
   SELECT private.import_notification_push_subscriptions('{"subscribers":[]}'::jsonb, 0);
   ```
   *(Tanpa langkah cutover tersebut, operasi baca/simpan langganan Web Push akan menolak dengan pesan `Owner push subscription import required`.)*
5. `006_audit_phase1_fixes.sql`: Penyelarasan bucket `app-config` (128 KB), pembaruan `correct_attendance`, indeks performa pencarian nama & laporan, pemisahan policy RLS `admin_users`, dan peningkatan kapasitas push ke 1.000 subscriber.
6. `007_wave2_employee_office.sql`: Kolom penempatan kantor tetap `employees.office_id`.
7. `008_wave3_app_config_table.sql`: Tabel ACID `public.app_config_documents` + RPC `save_app_config_document` untuk konfigurasi jadwal & Telegram (bucket `app-config` hanya menjadi cermin cadangan).
8. `009_audit_phase1_to_3.sql`: Kolom eksplisit `is_check_out_only`, RPC hemat-query `get_latest_employee_office_coords`, pembaruan `check_out_status` pada `correct_attendance`, pembersihan FK langganan push, dan pemangkasan 2 indeks lama yang tidak terpakai.

### 4. Buat Akun Admin & Seed Dummy Lokal
Setelah migrasi selesai:
1. Buat user di Supabase Dashboard -> **Authentication** -> **Users** dengan email & kata sandi.
2. Daftarkan `user_id` tersebut ke tabel `public.admin_users`:
   ```sql
   INSERT INTO public.admin_users (user_id, full_name)
   VALUES ('<UUID_USER_AUTH>', 'Admin HR');
   ```
3. *(Opsional untuk lingkungan lokal/staging)* Tambahkan contoh anggota dummy jika dibutuhkan:
   ```sql
   INSERT INTO public.employees (full_name, position, is_active)
   VALUES ('Contoh Anggota', 'Staf Operasional', true);
   ```
   Atau login langsung ke portal admin (`/hrgaho-panel-84k2`) dan kelola anggota dari menu **Data Anggota**.

### 5. Install Dependensi & Jalankan Server
```bash
npm install
npm run dev
```
Buka `http://localhost:3000` untuk halaman karyawan, dan akses `/hrgaho-panel-84k2` (atau nilai `ADMIN_PORTAL_PATH` Anda) untuk login Admin HR.

## Perintah Pemeriksaan Kode & Tes
- `npm run typecheck`: Pemeriksaan tipe TypeScript (`tsc --noEmit`)
- `npm run lint`: Pemeriksaan ESLint
- `npm test`: Menjalankan seluruh unit test di `tests/*.test.ts`
- `npm run build`: Build produksi Next.js

## Struktur Proyek Utama
- `src/app/`: Halaman App Router (`page.tsx`, `admin/*`, portal login admin) dan API route handlers (`api/*`)
- `src/features/attendance/`: Komponen alur absensi karyawan
- `src/features/admin/`: Komponen dashboard, rekap bulanan, anggota, Telegram, dan pengaturan
- `src/lib/`: Utilitas inti (kebijakan absensi, geofence, keamanan, Supabase client, Telegram, Web Push)
- `supabase/migrations/`: File migrasi skema PostgreSQL dan RLS
- `tests/`: Unit test alur inti dan retensi foto
