# Web Absensi Live Kamera & Geofencing

Aplikasi web absensi harian berbasis **Mobile-First** (100% Bahasa Indonesia) dengan **Absen Masuk & Absen Pulang**, verifikasi **kamera depan live (*auto-capture* 3-2-1 + watermark)**, validasi **GPS geofencing di server**, waktu server (`NOW()`), serta **Dashboard Admin** lengkap.

## Fitur Utama

- **Absen Masuk & Absen Pulang Otomatis:** Sistem mendeteksi status kehadiran anggota hari ini (`Belum Absen Masuk` → `Sudah Masuk / Siap Absen Pulang` → `Selesai` beserta total durasi kerja).
- **Kamera Live Anti-Curang:** Tanpa upload galeri (`<input type="file">` dilarang). Memakai one-time session token (60 detik), hitung mundur `3... 2... 1...`, watermark otomatis pada `<canvas>`, kompresi WebP/JPEG maksimal 500 KB, dan deteksi kamera virtual.
- **Geofencing & Blocking Gate:** Validasi radius lokasi di browser untuk pratinjau cepat dan dihitung ulang di server via rumus Haversine.
- **Deteksi Anomali:** Menandai otomatis jika 1 perangkat dipakai lebih dari 1 nama di hari yang sama, perangkat saat pulang berbeda dari saat masuk, akurasi GPS buruk (`>100m`), atau terdeteksi kamera virtual.
- **Dashboard Admin (`/admin`):** Ringkasan KPI harian, filter tanggal/nama/status, modal bukti Foto Masuk & Foto Pulang (Signed URL privat 5 menit), input manual/izin/sakit, manajemen anggota (+ PIN 4 digit opsional), pengaturan lokasi GPS & jadwal kerja, serta ekspor rekap CSV siap Excel.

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
2. Salin seluruh isi file `supabase/migrations/001_initial_schema.sql`, tempel ke SQL Editor, lalu klik **Run**.
   - Script ini otomatis membuat 5 tabel, seluruh index & trigger, RLS policies, 1 baris pengaturan default, dan bucket privat `attendance-photos`.

### Langkah 5 — Buat Akun Admin Pertama
1. Di **Supabase Dashboard** → **Authentication → Users → Add user → Create new user**, buat akun email & password untuk Admin.
2. Salin **User UID** yang muncul, lalu jalankan SQL berikut di **SQL Editor**:

```sql
INSERT INTO public.admin_users (user_id, full_name)
VALUES ('PASTE-USER-UID-ADMIN-DI-SINI', 'Admin Utama');
```

### Langkah 6 — Redeploy & Mulai Pakai
1. Di **Vercel Dashboard → Deployments**, klik menu titik tiga pada deployment terbaru lalu pilih **Redeploy** (agar env vars terbaru aktif).
2. Buka `https://nama-proyek-anda.vercel.app/admin/login`, login dengan akun Admin tadi (bisa memakai **username** seperti `hrgaho` atau email penuh):
   - Buka **Pengaturan** → klik **"Gunakan Lokasi Saya Saat Ini"** di lokasi kantor/sekolah/kegiatan, atur radius & jam masuk/pulang, lalu simpan.
   - Buka **Data Anggota** → tambahkan daftar nama & jabatan anggota.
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
npx tsx --test tests/core.test.ts
npm run build
```
