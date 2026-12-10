# Web Absensi Live Kamera & Geofencing

Aplikasi web absensi harian berbasis **Mobile-First** (100% Bahasa Indonesia) dengan **Absen Masuk & Absen Pulang**, verifikasi **kamera depan live (*auto-capture* 3-2-1 + watermark)**, validasi **GPS geofencing di server**, waktu server (`NOW()`), serta **Dashboard Admin** lengkap.

## Fitur Utama

- **Aktivasi HP dan absensi:** HR mendaftarkan anggota, lalu memberikan kode sekali pakai yang berlaku 15 menit. HP yang sudah aktif tidak perlu kode lagi untuk absen rutin atau membaca riwayat. Menerbitkan kode pengganti mencabut HP dan kode sebelumnya. Jam masuk/pulang mengikuti kebijakan HR.
- **Rekap HR:** hari wajib hadir adalah Senin–Jumat, selain hari libur HR, sejak tanggal mulai yang diisi HR. Jika belum diisi, kewajiban hadir belum ditetapkan. Jadwal kirim Telegram bukan kalender kerja. Menit terlambat lama yang tidak tercatat tidak dihitung ulang memakai aturan hari ini.
- **Wajib GPS Otomatis + Format Derajat (DMS):** Koordinat lokasi hanya bisa diambil otomatis dari GPS perangkat (`navigator.geolocation`), dikonversi ke nama alamat & derajat DMS (`5°08'40.7"S, 119°26'20.5"E`), serta langsung tercatat di Dashboard Admin lengkap dengan tautan Google Maps. Tombol kirim terkunci jika lokasi belum tercatat.
- **Deteksi Anomali:** Menandai otomatis jika 1 perangkat dipakai lebih dari 1 nama di hari yang sama, perangkat saat pulang berbeda dari saat masuk, akurasi GPS buruk (`>100m`), atau terdeteksi kamera virtual.
- **Dashboard Admin Tersembunyi (HTTP 404):** Rute `/admin` dan `/admin/login` mengembalikan `404` untuk pengunjung tanpa sesi Admin. Login Admin diakses khusus lewat portal privat (`/hrgaho-panel-84k2`) yang dilindungi rate limiter. Ringkasan KPI harian, filter tanggal/nama/status, modal bukti Foto Masuk & Foto Pulang (Signed URL privat 5 menit), lokasi + derajat DMS + tautan Google Maps, serta ekspor rekap CSV siap Excel.

---

## Cara Deploy Praktis Pakai Vercel Aja

Aplikasi ini menggunakan **Next.js App Router** (hosting + HTTPS otomatis di **Vercel**) dan **Supabase** (Database PostgreSQL, Auth Admin, & Private Storage). Anda bisa memasang Supabase langsung dari ekosistem **Vercel Marketplace** sehingga seluruh *environment variables* terisi otomatis!

### Langkah 1 — Upload Kode ke GitHub
Push repositori ini ke GitHub Anda (misalnya `https://github.com/gryvnalvrdo/absensi`):

```bash
git init
git add .
git commit -m "feat: web absensi live masuk & pulang"
git branch -M main
git remote add origin https://github.com/gryvnalvrdo/absensi.git
git push -u origin main
```

### Langkah 2 — Import Proyek ke Vercel
1. Buka [vercel.com](https://vercel.com) dan login (pakai akun GitHub).
2. Klik **Add New... → Project**, lalu pilih repo `absensi`.
3. Klik **Deploy** (build pertama akan sukses karena inisialisasi Supabase dibuat aman saat build-time).

### Langkah 3 — Tambahkan Supabase Langsung dari Vercel
1. Di halaman proyek Anda di **Vercel Dashboard**, buka tab **Storage** (atau **Integrations → Browse Marketplace**).
2. Pilih **Supabase** → klik **Create / Install**, pilih region terdekat (misal **Singapore (`ap-southeast-1`)**), lalu hubungkan ke proyek `absensi` ini.
3. Vercel otomatis menyuntikkan environment variables berikut ke proyek Anda:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`

*(Alternatif: jika Anda membuat proyek Supabase terpisah di [supabase.com](https://supabase.com), cukup salin 3 key tersebut ke **Vercel Project → Settings → Environment Variables**).*

### Langkah 4 — Jalankan Skema Database (1x Saja)
1. Buka **Supabase Dashboard** (bisa langsung diklik lewat tombol *Open in Supabase* dari tab Storage Vercel) → menu **SQL Editor**.
2. Pada instalasi baru, terapkan [skema awal](./supabase/migrations/001_initial_schema.sql). Untuk instalasi lama, cadangkan database dan Storage. Uji perubahan di staging sebelum beralih di produksi.
3. Terapkan migrasi yang belum pernah dijalankan secara berurutan: [kalender dan data historis](./supabase/migrations/003_hr_calendar.sql), [jurnal koreksi](./supabase/migrations/004_attendance_corrections.sql), lalu [pengiriman notifikasi](./supabase/migrations/005_notification_delivery.sql). Jangan menjalankan ulang skema awal setelah migrasi izin akses.
4. **Sebelum mengaktifkan pengirim baru**, hentikan proses lama yang mengubah langganan atau mengirim pesan. Ikuti petunjuk impor privat di awal migrasi notifikasi, cocokkan jumlah langganan, dan pertahankan pasangan kunci VAPID. Jangan perlakukan kegagalan membaca daftar lama sebagai daftar kosong. Jika berganti di tengah hari, pengiriman lama tidak memiliki riwayat per penerima; usahakan beralih pada pergantian tanggal.
5. Setelah deploy, HR mengisi tanggal mulai wajib hadir di **Data Anggota** dan mengaktifkan HP baru. Absensi lama tidak membuktikan tanggal mulai atau ambang keterlambatan historis. Untuk anggota yang cookie lamanya hilang, gunakan kode baru, bukan pencocokan hash.
6. Di Vercel, periksa eksekusi kedua tugas dalam [vercel.json](./vercel.json) dan konfigurasi `CRON_SECRET`. Simpan kebijakan masa simpan foto di pengaturan. Retensi dijalankan terpisah dari Telegram; tugas gagal bila kebijakan tidak dapat dibaca. Membuka rekap tidak menghapus foto. Pantau jumlah pengiriman berhasil, gagal, tanpa target, dan hasil tidak pasti; hasil tidak pasti perlu rekonsiliasi, bukan pengiriman ulang otomatis.

### Langkah 5 — Buat Akun Admin Pertama
1. Di **Supabase Dashboard** → **Authentication → Users → Add user → Create new user**, buat akun email & password untuk Admin.
2. Salin **User UID** yang muncul, lalu jalankan SQL berikut di **SQL Editor**:

```sql
INSERT INTO public.admin_users (user_id, full_name)
VALUES ('PASTE-USER-UID-ADMIN-DI-SINI', 'Admin Utama');
```

### Langkah 6 — Redeploy & Mulai Pakai
1. Di **Vercel Dashboard → Deployments**, klik menu titik tiga pada deployment terbaru lalu pilih **Redeploy** (agar env vars terbaru aktif).
2. Buka `https://nama-proyek-anda.vercel.app/hrgaho-panel-84k2`, login dengan akun Admin tadi (bisa memakai **username** seperti `hrgaho` atau email penuh):
   - Buka **Pengaturan** untuk mengatur nama instansi, zona waktu, dan standar jam laporan.
   - Buka **Data Anggota** → tambahkan anggota aktif, lalu pilih **Kode aktivasi** untuk HP yang belum terhubung. Gunakan **Reset HP** hanya untuk mengganti perangkat yang sudah terhubung.
   - Di **Rekap Bulanan**, pilih periode dan kantor, lalu **Unduh CSV Bulanan**. Tombol tersedia di HP dan desktop.
3. Bagikan tautan utama `https://nama-proyek-anda.vercel.app` ke anggota — langsung jalan di Chrome Android dan Safari iOS dengan HTTPS otomatis dari Vercel!

---

## Menjalankan Secara Lokal

```bash
npm install
cp .env.example .env.local
# Isi NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
npm run dev
```

Pengujian logika inti & pemeriksaan kualitas kode:

```bash
npx tsc --noEmit
npm run lint
npx tsx --test tests/*.test.ts
npm run build
```
