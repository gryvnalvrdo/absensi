# Blueprint Proyek: Web Absensi Live Kamera & Geofencing

**Repositori GitHub:** `https://github.com/gryvnalvrdo/absensi`

Dokumen ini adalah panduan arsitektur, perencanaan produk, keamanan anti-curang, penanganan error kamera/GPS, desain UI/UX, struktur kode bersih (*clean code*), serta instruksi eksekusi yang siap dimasukkan ke dalam repositori proyek dan dijalankan langsung oleh **Antigravity**.

## 1. Ringkasan Proyek & Kebutuhan Utama

Aplikasi web absensi modern berbasis **Mobile-First** untuk skala puluhan pengguna (20–100 orang) dengan antarmuka **100% Bahasa Indonesia**, ringan, dan langsung bisa dipakai dari browser HP (Chrome Android / Safari iOS) tanpa perlu instalasi aplikasi.

### Kebutuhan Fungsional Inti

* **Absen Masuk & Absen Pulang (1 Siklus per Hari):** Mendukung pencatatan kehadiran masuk dan kepulangan harian secara otomatis berdasarkan status hari ini:
  * Belum absen masuk hari ini → Lanjut ke pengecekan GPS & kamera live untuk **Absen Masuk**.
  * Sudah absen masuk, belum absen pulang → Menampilkan ringkasan jam masuk dan lanjut ke pengecekan GPS & kamera live untuk **Absen Pulang** (saat sudah memasuki jam pulang & melewati jeda minimal).
  * Sudah absen masuk & pulang (atau tercatat Izin/Sakit) → Menampilkan kartu bukti kehadiran lengkap beserta total durasi kerja (tidak bisa absen ganda).
* **Identitas Ringkas Tanpa Login Ribet (Sisi Karyawan/Anggota):** Pengguna cukup memilih/mencari **Nama** dari daftar anggota terdaftar (sehingga **Jabatan** tampil otomatis tanpa risiko typo), lalu langsung melakukan absensi.
* **Kamera Live + Auto-Capture (Bukan Upload Galeri):** Wajib menggunakan stream kamera depan langsung (`getUserMedia`). **Tidak ada fitur upload foto dari galeri atau file picker.** Saat GPS valid dan wajah berada di dalam frame, kamera melakukan hitung mundur singkat (`3... 2... 1...`) lalu otomatis mengambil gambar (*auto-capture*) dari frame live, mengompresinya, dan mengirimnya bersama token sesi sekali pakai.
* **Validasi Lokasi (GPS / Geofencing):** Pengguna wajib berada di dalam radius lokasi yang ditentukan Admin (misalnya radius 50–100 meter dari titik lokasi). Jarak dihitung di browser untuk pratinjau cepat dan **divalidasi ulang di server**.
* **Waktu Server (*Server Timestamp*):** Jam absen dicatat sepenuhnya oleh server/database (`NOW()`), **bukan** dari jam perangkat HP pengguna.
* **Dashboard Admin:** Akun khusus Admin (login aman) untuk memantau log absensi masuk & pulang harian, melihat bukti foto live masuk/pulang, mengelola daftar anggota (Nama, Jabatan, PIN opsional), mengatur titik lokasi, radius GPS, jadwal masuk & pulang, serta mengekspor laporan CSV.

## 2. Rekomendasi Tech Stack

Dipilih stack modern yang hemat biaya (cukup di *free tier* untuk puluhan pengguna), cepat dibangun, dan sangat ramah untuk pengembangan bersama AI coding agent.

| Lapisan | Teknologi | Alasan Pemilihan |
| :--- | :--- | :--- |
| **Framework Full-Stack** | **Next.js (App Router) + TypeScript** | Mendukung UI cepat sekaligus backend API Routes yang aman dalam satu repositori. |
| **Styling & Komponen UI** | **Tailwind CSS + shadcn/ui + Lucide React** | Desain rapi, konsisten, *mobile-first*, aksesibel, dan mudah dikustomisasi. |
| **Database** | **Supabase (PostgreSQL)** | Relasional kuat, mendukung *Row Level Security (RLS)*, *unique constraint*, dan waktu server akurat. |
| **Storage Foto** | **Supabase Storage (Private Bucket)** | Terintegrasi langsung dengan DB; foto disimpan privat dan diakses via *Signed URL* sementara. |
| **Autentikasi Admin** | **Supabase Auth (`@supabase/ssr`)** | Autentikasi email & password aman dengan *HTTP-only cookies* untuk halaman `/admin`. |
| **Validasi Data** | **Zod** | Validasi payload form, koordinat GPS, token sesi, dan file gambar secara ketat di client & server. |
| **Hosting & HTTPS** | **Vercel** | Deploy instan dari GitHub dengan **HTTPS otomatis** (syarat mutlak akses Kamera & GPS di HP). |

## 3. Penanganan Error Kamera, GPS, & Browser HP (*Blocking Gate*)

Sistem wajib menerapkan **Pre-Flight Gate**: tombol absen **dikunci (`disabled`)** dan proses tidak dapat dilanjutkan jika kamera live atau GPS belum aktif & valid. Tidak ada jalur pintas (*fallback*) ke upload file.

| Kondisi Error | Perilaku Sistem | Pesan & Panduan ke Pengguna (Bahasa Indonesia) |
| :--- | :--- | :--- |
| **Izin Lokasi Ditolak (`PERMISSION_DENIED`)** | Kunci tombol absen; tampilkan kartu peringatan merah + tombol **"Cek Ulang Lokasi"**. | *"Akses lokasi ditolak. Absensi wajib menyalakan lokasi."* Tampilkan panduan ringkas: **Chrome Android** (Ketuk ikon setelan/gembok di bilah alamat → Izin → Lokasi → Izinkan) dan **Safari iOS** (Pengaturan HP → Privasi → Layanan Lokasi → Safari → Saat Menggunakan Aplikasi). |
| **GPS HP Mati / Sinyal Lemah (`POSITION_UNAVAILABLE` / `TIMEOUT`)** | Kunci tombol absen; tampilkan kartu peringatan kuning + tombol **"Coba Lagi"**. | *"Lokasi tidak dapat ditemukan. Pastikan GPS di HP Anda menyala dan coba pindah ke area yang lebih terbuka."* |
| **Akurasi GPS Terlalu Buruk (`accuracy > 100m`)** | Tampilkan peringatan kuning; izinkan refresh GPS atau tandai `anomaly_note` di server jika tetap dilanjutkan dalam batas toleransi. | *"Sinyal GPS masih kurang akurat (±150m). Tunggu beberapa detik atau geser sedikit agar lokasi lebih tepat."* |
| **Di Luar Radius Lokasi** | Kunci tombol absen; tampilkan jarak aktual secara real-time. | *"Anda berada di luar area absensi (jarak 240m dari batas 100m). Mohon mendekat ke lokasi terlebih dahulu."* |
| **Izin Kamera Ditolak (`NotAllowedError`)** | Kunci tombol absen; ganti area preview dengan kartu peringatan + tombol **"Aktifkan Ulang Kamera"**. | *"Akses kamera belum diizinkan. Absensi hanya bisa dilakukan dengan kamera live (tidak bisa upload dari galeri)."* Sertakan panduan singkat menyalakan izin kamera di Chrome Android & Safari iOS. |
| **Kamera Tidak Ditemukan / Dipakai Aplikasi Lain (`NotFoundError` / `NotReadableError`)** | Kunci tombol absen; tampilkan tombol **"Coba Ulang Kamera"**. | *"Kamera tidak dapat dibuka atau sedang digunakan aplikasi lain. Tutup aplikasi kamera lain lalu coba lagi."* |
| **Dibuka dari In-App Browser (WhatsApp / Instagram / LINE)** | Deteksi User-Agent *in-app browser*; tampilkan banner peringatan di bagian atas halaman. | *"Anda membuka halaman ini dari browser dalam aplikasi. Agar kamera & GPS berjalan lancar, ketuk menu titik tiga (⋮) lalu pilih 'Buka di Chrome / Safari'."* |
| **Koneksi Internet Putus Saat Kirim** | Jangan hapus status UI secara tiba-tiba; tampilkan pesan ramah + tombol kirim ulang yang aman dari duplikasi. | *"Koneksi internet terganggu saat menyimpan absensi. Periksa sinyal Anda lalu coba lagi."* |

## 4. Mekanisme Anti-Curang Kamera Live & Keamanan (*Security Hardening*)

Karena karyawan tidak memakai login akun pribadi dan absensi mengandalkan bukti foto live + GPS, sistem harus menutup celah kecurangan di sisi browser maupun server:

### A. Menjamin Foto Benar-Benar Live (Bukan Foto Duluan / Upload Galeri)
1. **Tanpa File Picker (`<input type="file">` Dilarang):** Gambar hanya boleh dihasilkan dari stream `MediaDevices.getUserMedia({ video: { facingMode: 'user' } })` yang aktif (`video.readyState === 4` dan `track.readyState === 'live'`), lalu langsung digambar ke elemen `<canvas>` di memori saat hitung mundur `3... 2... 1...` selesai.
2. **Token Sesi Sekali Pakai (*One-Time Challenge Token*):**
   * Saat kamera live menyala dan siap absen, frontend memanggil `POST /api/attendance/session` untuk mendapatkan `session_token` acak berumur singkat (**maksimal 60 detik**) yang disimpan di tabel `attendance_sessions` (atau ditandatangani HMAC dengan nonce sekali pakai).
   * Saat auto-capture selesai, frontend mengirim `session_token` + blob gambar + koordinat GPS ke `POST /api/attendance/submit`.
   * Server memvalidasi token masih aktif, belum kedaluwarsa, dan **belum pernah dipakai**, lalu langsung menandainya sudah terpakai (*anti-replay attack*, sehingga request lama tidak bisa disimpan lalu dikirim ulang).
3. **Deteksi Kamera Virtual (*Virtual Camera Audit*):**
   * Frontend membaca `videoTrack.label` dan mengirimkannya sebagai metadata. Jika label mengandung indikasi kamera virtual (misalnya `OBS`, `Virtual`, `ManyCam`, `Snap Camera`), server mencatat peringatan otomatis di kolom `anomaly_note` agar langsung terlihat oleh Admin.
4. **Watermark Otomatis di `<canvas>`:**
   * Sebelum dikirim, `<canvas>` menempelkan strip tipis semi-transparan di bagian bawah foto berisi **Nama, Tanggal, Jam, dan Jarak GPS** untuk memudahkan verifikasi visual Admin (jam resmi tetap dicatat dari `NOW()` server).

### B. Keamanan Database, Storage, & Server
1. **Zero Direct Client Write ke Database:** Browser karyawan **tidak boleh** menulis langsung ke `attendance_logs` atau mengunggah langsung ke Supabase Storage memakai `anon key`. Semua pengiriman absen wajib lewat `POST /api/attendance/submit` dengan `SUPABASE_SERVICE_ROLE_KEY` khusus di sisi server.
2. **Validasi Geofencing & Jam Kerja di Server:** Server mengambil koordinat lokasi & radius dari `app_settings`, menghitung jarak Haversine ulang, dan menolak (`403 Forbidden`) jika di luar radius.
3. **Anti Titip Absen (*Buddy Punching*):**
   * Foto live tampil besar di Dashboard Admin sebagai verifikasi visual langsung.
   * Sistem mencatat `device_hash` per perangkat: jika 1 HP digunakan untuk mengabsenkan lebih dari 1 nama di hari yang sama, muncul **badge peringatan anomali** di Dashboard Admin.
   * Tersedia sakelar opsional **PIN 4 Digit** per anggota di pengaturan Admin jika suatu saat ingin keamanan ekstra.
4. **Private Storage + Signed URLs:** Bucket `attendance-photos` wajib **Private**. Foto di Dashboard Admin ditampilkan melalui *Signed URL* berdurasi singkat (**5 menit**) agar tautan foto tidak bisa disebarkan ke publik.
5. **Row Level Security (RLS) Aktif di Semua Tabel:** Publik tidak punya izin `INSERT/UPDATE/DELETE` langsung ke tabel mana pun. Akses penuh dashboard hanya untuk akun Supabase Auth yang UID-nya terdaftar di tabel `admin_users`.
6. **Kompresi & Validasi File Gambar:** Kompresi di `<canvas>` ke lebar maks `720px`, format `image/webp` (fallback `image/jpeg`), kualitas `0.75` (~80–150 KB/foto). Server memeriksa MIME type, *magic bytes*, dan batas maks **500 KB**.
7. **Rate Limiting & HTTP Security Headers:** Batasi `/api/attendance/submit` (maks **10 request/menit per IP**) dan pasang header `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, serta `Permissions-Policy: camera=(self), geolocation=(self), microphone=()`.

## 5. Skema Database (Supabase PostgreSQL)

Rancangan skema yang bersih, terindeks, mendukung **Absen Masuk & Absen Pulang** (1 baris per anggota per hari) dan dilengkapi token sesi live:

```sql
-- 1. Daftar Admin yang berhak mengakses Dashboard
CREATE TABLE public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Data Master Anggota / Karyawan
CREATE TABLE public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  position TEXT NOT NULL, -- Jabatan
  pin_hash TEXT,          -- Opsional (scrypt/bcrypt), aktif jika require_pin = true
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Pengaturan Aplikasi (Single Row Configuration)
CREATE TABLE public.app_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  office_name TEXT NOT NULL DEFAULT 'Lokasi Utama',
  office_lat DOUBLE PRECISION NOT NULL,
  office_lng DOUBLE PRECISION NOT NULL,
  radius_meters INTEGER NOT NULL DEFAULT 100 CHECK (radius_meters > 0),
  open_time TIME NOT NULL DEFAULT '06:00:00',       -- Jam mulai absen dibuka
  work_start_time TIME NOT NULL DEFAULT '08:00:00', -- Batas jam masuk tepat waktu
  late_tolerance_minutes INTEGER NOT NULL DEFAULT 15,
  close_time TIME NOT NULL DEFAULT '17:00:00',      -- Jam tutup absen harian
  timezone TEXT NOT NULL DEFAULT 'Asia/Makassar',
  require_pin BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Token Sesi Kamera Live Sekali Pakai (Anti-Replay)
CREATE TABLE public.attendance_sessions (
  token UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Log Absensi Masuk Harian (1x per Anggota per Hari)
CREATE TABLE public.attendance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  attendance_date DATE NOT NULL, -- Dihitung oleh server sesuai timezone di app_settings
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  photo_path TEXT,               -- Wajib terisi untuk absen live; boleh NULL jika input manual/izin oleh Admin
  status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'late', 'excused', 'sick', 'manual_admin')),
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  gps_accuracy DOUBLE PRECISION,
  distance_meters DOUBLE PRECISION,
  device_hash TEXT,
  camera_label TEXT,
  user_agent TEXT,
  anomaly_note TEXT,             -- Contoh: "Perangkat sama dipakai >1 nama hari ini" atau "Kamera virtual terdeteksi"
  admin_note TEXT,               -- Catatan opsional untuk status izin/sakit/input manual
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_daily_attendance UNIQUE (employee_id, attendance_date)
);

-- Index untuk performa query Dashboard Admin
CREATE INDEX idx_attendance_date ON public.attendance_logs (attendance_date DESC);
CREATE INDEX idx_attendance_employee_date ON public.attendance_logs (employee_id, attendance_date DESC);
CREATE INDEX idx_attendance_device_date ON public.attendance_logs (device_hash, attendance_date);
CREATE INDEX idx_sessions_expires ON public.attendance_sessions (expires_at);
```

### Aturan RLS (Row Level Security)
* Aktifkan `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` pada kelima tabel.
* Buat helper SQL `is_admin()` yang memeriksa `EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())`.
* Berikan policy `SELECT/INSERT/UPDATE/DELETE` untuk `is_admin()` pada seluruh tabel.
* Jangan berikan policy `INSERT/UPDATE/DELETE` untuk role `anon`. Akses publik hanya melalui Next.js API Route.

## 6. Fitur Tambahan yang Bernilai Tinggi

| Prioritas | Fitur | Manfaat |
| :--- | :--- | :--- |
| **Wajib (Fase 1)** | **Kartu Statistik Harian** | Admin langsung melihat angka: Total Anggota, Hadir Tepat Waktu, Terlambat, Izin/Sakit, dan Belum Absen hari ini. |
| **Wajib (Fase 1)** | **Deteksi Anomali Perangkat & Kamera** | Menandai otomatis jika 1 HP dipakai absen >1 nama di hari yang sama atau memakai kamera virtual. |
| **Wajib (Fase 1)** | **Batas Jam Operasional Absen** | Admin bisa mengatur jam buka & jam tutup absen harian (misal `06:00–12:00`) agar tidak ada absen di luar jam kegiatan. |
| **Sangat Bagus (Fase 2)** | **Input Manual / Izin / Sakit oleh Admin** | Solusi darurat jika HP anggota rusak/GPS bermasalah, atau saat anggota izin/sakit agar rekap harian tetap utuh. |
| **Sangat Bagus (Fase 2)** | **Ekspor Rekap ke CSV / Excel** | Rekap kehadiran per rentang tanggal siap unduh untuk laporan mingguan/bulanan. |
| **Sangat Bagus (Fase 2)** | **PWA (Tambahkan ke Layar Utama)** | Menyediakan `manifest.json` & ikon aplikasi agar pengguna cukup 1 ketukan dari layar beranda HP. |
| **Opsional (Fase 3)** | **Pembersihan Otomatis Foto Lama** | Menghapus file foto berusia >90 hari (log teks tetap aman) agar kuota storage gratis tetap lega. |

## 7. Panduan Desain UI/UX (100% Bahasa Indonesia & Mobile-First)

### Prinsip Desain
* **Ramah Jempol (*Thumb-Friendly*):** Seluruh tombol aksi utama memiliki tinggi minimal `48px` (`min-h-12`), posisi ergonomis di bagian bawah layar HP.
* **Satu Layar, Satu Fokus:** Alur cepat selesai dalam 10–15 detik tanpa formulir berbelit.
* **Bahasa Indonesia yang Ramah & Jelas:** Hindari pesan error teknis berbahasa Inggris; selalu berikan instruksi solusi jika izin kamera/GPS ditolak.
* **Tema Visual:** Bersih (*clean light mode*), warna primer biru tua/indigo profesional, hijau zamrud untuk berhasil/dalam radius, kuning amber untuk peringatan/terlambat, dan merah lembut untuk di luar radius/error.

### Alur Layar Halaman Absensi (`/`)
1. **Header Ringkas:** Nama instansi/tim, jam digital live (WITA/WIB sesuai pengaturan), dan tanggal hari ini.
2. **Langkah 1 — Pilih Identitas:**
   * Kolom pencarian cepat (*searchable combobox*): *"Cari nama Anda..."*
   * Setelah nama dipilih, tampil kartu identitas: **Nama Lengkap**, **Jabatan**, dan status absensi hari ini.
   * Jika sudah absen hari ini, langsung tampil kartu status *"Anda sudah absen hari ini pada pukul HH:MM"* tanpa membuka kamera lagi.
3. **Langkah 2 — Pengecekan Lokasi & Kamera Live:**
   * Banner status GPS real-time (hijau jika dalam radius, merah jika di luar radius/error, lengkap dengan panduan & tombol *"Cek Ulang Lokasi"*).
   * Pratinjau kamera depan rasio `3:4` dengan panduan oval wajah tipis di tengah (atau kartu panduan izin kamera jika ditolak).
   * Tombol utama **"Mulai Absen Sekarang"** (hanya aktif jika GPS valid + kamera live aktif + berada dalam jam operasional absen).
   * Saat ditekan → sistem meminta `session_token` dari server → hitung mundur besar `3... 2... 1...` → **auto-capture** dari stream live → tempel watermark & kompresi → kirim otomatis ke server.
4. **Langkah 3 — Konfirmasi Berhasil:**
   * Kartu bukti absen: foto hasil tangkapan, Nama, Jabatan, Status (**Tepat Waktu** / **Terlambat**), dan **Jam Server resmi**.

### Alur Layar Dashboard Admin (`/admin`)
* **`/admin/login`:** Halaman login minimalis (Email & Kata Sandi).
* **`/admin` (Ringkasan & Log Harian):**
  * Kartu KPI (Total Anggota, Hadir, Terlambat, Izin/Sakit, Belum Absen).
  * Filter: Tanggal, Cari Nama/Jabatan, Status (Semua / Tepat Waktu / Terlambat / Izin-Sakit / Anomali).
  * Tabel responsif (tampilan kartu di HP, tabel di desktop): Nama, Jabatan, Jam Masuk, Jarak GPS, Status, Badge Anomali, dan tombol **"Lihat Foto"** (membuka modal foto via Signed URL + metadata lokasi & perangkat).
  * Tombol **"Catat Manual / Izin"** dan **"Unduh Rekap CSV"**.
* **`/admin/anggota`:** Kelola daftar anggota (Tambah, Edit Nama/Jabatan, Nonaktifkan/Aktifkan).
* **`/admin/pengaturan`:** Atur Nama Lokasi, Titik Koordinat (dengan tombol *"Gunakan Lokasi Saya Saat Ini"*), Radius (meter), Jam Buka & Tutup Absen, Batas Jam Masuk, Toleransi Terlambat, Zona Waktu, dan sakelar opsional PIN 4 Digit.

## 8. Struktur Folder & Aturan Clean Code

Struktur folder modular berbasis fitur (*feature-oriented*) agar mudah dibaca, dirawat, dan dikembangkan lebih lanjut:

```text
src/
├── app/
│   ├── layout.tsx                      # Root layout, font, metadata PWA, lang="id"
│   ├── page.tsx                        # Halaman Absensi Karyawan (Mobile-First)
│   ├── admin/
│   │   ├── login/page.tsx              # Login Admin
│   │   ├── layout.tsx                  # Guard session Admin + Sidebar/Navbar
│   │   ├── page.tsx                    # Dashboard Ringkasan & Log Absensi Harian
│   │   ├── anggota/page.tsx            # Manajemen Data Anggota (Nama & Jabatan)
│   │   └── pengaturan/page.tsx         # Pengaturan Lokasi GPS & Jam Absen
│   └── api/
│       ├── employees/public/route.ts   # GET daftar anggota aktif (id, nama, jabatan saja)
│       ├── attendance/
│       │   ├── status/route.ts         # GET status absen hari ini untuk 1 anggota
│       │   ├── session/route.ts        # POST buat one-time live session token (60 detik)
│       │   └── submit/route.ts         # POST absen live (validasi token, GPS, foto, simpan DB)
│       └── admin/
│           ├── logs/route.ts           # GET log absensi + Signed URL foto, POST input manual/izin
│           ├── export/route.ts         # GET ekspor CSV
│           ├── employees/route.ts      # CRUD anggota
│           └── settings/route.ts       # GET/PUT pengaturan geofencing & jam kerja
├── components/
│   ├── ui/                             # Komponen dasar shadcn/ui
│   └── shared/                         # LiveClock, StatusBadge, InAppBrowserBanner, LoadingSpinner
├── features/
│   ├── attendance/
│   │   ├── components/                 # EmployeeSelector, GpsStatusBanner, PermissionGuideCard, CameraAutoCapture, AttendanceSuccessCard
│   │   ├── hooks/                      # useGeolocation.ts, useCameraStream.ts, useDeviceHash.ts
│   │   └── utils/                      # captureAndCompress.ts (termasuk burn-in watermark)
│   └── admin/
│       ├── components/                 # StatsCards, AttendanceTable, PhotoPreviewModal, ManualAttendanceModal, EmployeeFormModal, SettingsForm
│       └── utils/                      # csvExporter.ts
├── lib/
│   ├── constants.ts                    # Konstanta terpusat (maks ukuran foto, durasi token, dll.)
│   ├── supabase/
│   │   ├── client.ts                   # Browser client (khusus Auth Admin)
│   │   ├── server.ts                   # Server client (@supabase/ssr)
│   │   └── admin.ts                    # Service-role client (KHUSUS server-side)
│   ├── geo/haversine.ts                # Fungsi murni hitung jarak koordinat (meter)
│   ├── security/
│   │   ├── rateLimit.ts                # Pembatas request per IP
│   │   ├── imageValidator.ts           # Validasi MIME, ukuran, & magic bytes
│   │   └── authGuard.ts                # Verifikasi session Admin di API Route
│   └── date/timeHelper.ts              # Format tanggal, jam, & cek jam operasional sesuai timezone
└── types/
    └── attendance.ts                   # Tipe TypeScript terpusat
```

### Aturan *Clean Code* Wajib
* **TypeScript Strict Mode:** Dilarang menggunakan `any`. Semua request/response API divalidasi dengan `Zod` dan bertipe jelas.
* **Single Responsibility:** Pisahkan logika bisnis (Haversine, kompresi + watermark canvas, validasi gambar, deteksi kamera virtual) dari komponen UI React.
* **Konstanta Terpusat:** Hindari *magic numbers*; simpan di `src/lib/constants.ts`.
* **Error Handling Konsisten:** Seluruh API Route mengembalikan format JSON seragam `{ success: boolean, data?: T, error?: string }` dengan pesan Bahasa Indonesia yang jelas.
* **Pembersihan Resource:** Hook `useCameraStream` wajib mematikan seluruh `MediaStreamTrack` (`track.stop()`) segera setelah capture selesai atau saat unmount agar indikator kamera HP langsung mati.

## 9. Daftar Skill & Aturan Agen untuk Antigravity

Simpan 5 skill/aturan berikut di folder `.agent/rules/` atau `AGENTS.md` pada root repositori agar Antigravity menjaga kualitas kode di setiap tahap:

### Skill 1: `nextjs-app-router-clean-code`
* **Fokus:** Arsitektur Next.js App Router, TypeScript strict, pemisahan Server vs Client Components.
* **Aturan Inti:** Gunakan Server Components secara default; tambahkan `'use client'` hanya pada komponen interaktif (kamera, GPS, form). Semua mutasi sensitif berjalan di Route Handlers dengan validasi Zod.

### Skill 2: `supabase-rls-and-storage-security`
* **Fokus:** Keamanan database PostgreSQL, RLS, Auth Admin, Private Storage, dan One-Time Session Token.
* **Aturan Inti:** Jangan pernah mengekspos `SUPABASE_SERVICE_ROLE_KEY` ke client. Setiap endpoint `/api/admin/*` wajib memanggil `requireAdmin()` di baris pertama. Bucket foto wajib privat dan diakses lewat Signed URL berdurasi 5 menit.

### Skill 3: `mobile-camera-geolocation-web-api`
* **Fokus:** Integrasi `getUserMedia`, `<canvas>` auto-capture + watermark + kompresi, dan `navigator.geolocation` di iOS Safari & Android Chrome.
* **Aturan Inti:** Gunakan `playsInline`, `autoPlay`, dan `muted` pada `<video>` agar kamera tidak fullscreen otomatis di iOS Safari. Dilarang menambahkan `<input type="file">`. Tangani seluruh error izin kamera & GPS sebagai *blocking gate* dengan panduan Bahasa Indonesia dan tombol coba lagi.

### Skill 4: `indonesian-ux-mobile-first`
* **Fokus:** Antarmuka ramah pengguna 100% Bahasa Indonesia.
* **Aturan Inti:** Semua label, placeholder, toast, status badge, panduan izin, dan format tanggal/jam menggunakan Bahasa Indonesia. Ukuran tombol minimum `48px`, responsif mulai lebar `360px`, dan sertakan deteksi *in-app browser* (WA/IG).

### Skill 5: `verification-and-security-audit`
* **Fokus:** Pengujian otomatis sebelum deklarasi selesai.
* **Aturan Inti:** Sebelum menyelesaikan tiap fase, jalankan `npm run lint`, `npx tsc --noEmit`, dan `npm run build`. Uji skenario: absen dalam radius, absen luar radius (`403`), absen ulang di hari sama (`409`), token sesi kedaluwarsa/dipakai ulang (`403`), dan akses `/api/admin/*` tanpa login (`401`).

## 10. Rencana Eksekusi Bertahap (Roadmap untuk Antigravity)

### Fase 1 — Pemeriksaan Repo, Inisialisasi Proyek & Database
1. Periksa isi repositori `https://github.com/gryvnalvrdo/absensi` terlebih dahulu agar tidak menimpa file yang sudah ada.
2. Inisialisasi proyek Next.js (App Router, TypeScript, Tailwind CSS) dan pasang dependensi (`@supabase/supabase-js`, `@supabase/ssr`, `zod`, `lucide-react`, komponen `shadcn/ui`).
3. Buat `.env.example` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
4. Buat migrasi SQL `supabase/migrations/001_initial_schema.sql` berisi seluruh tabel, index, constraint unik harian, RLS, dan 1 baris seed `app_settings`.

### Fase 2 — Utilitas Inti & Keamanan Server
1. Bangun `src/lib/constants.ts`, `src/lib/geo/haversine.ts`, `src/lib/date/timeHelper.ts`, `src/lib/security/imageValidator.ts`, `src/lib/security/rateLimit.ts`, dan `src/lib/security/authGuard.ts`.
2. Bangun klien Supabase (`client.ts`, `server.ts`, `admin.ts`).

### Fase 3 — Halaman Absensi Live Mobile-First & API Publik
1. Bangun endpoint `GET /api/employees/public`, `GET /api/attendance/status`, `POST /api/attendance/session`, dan `POST /api/attendance/submit` (validasi one-time token, jam operasional, geofencing server, deteksi terlambat, deteksi anomali perangkat & kamera virtual, upload ke Private Bucket).
2. Bangun UI halaman `/` lengkap dengan `InAppBrowserBanner`, `EmployeeSelector`, `GpsStatusBanner`, `PermissionGuideCard` (penanganan error GPS/kamera), `CameraAutoCapture` (hitung mundur 3-2-1 + watermark + kompresi), dan `AttendanceSuccessCard`.

### Fase 4 — Dashboard Admin & Manajemen Data
1. Bangun halaman `/admin/login` dan layout terproteksi `/admin/layout.tsx`.
2. Bangun `/admin` (KPI harian, filter, tabel log, modal preview foto via Signed URL, modal input manual/izin, ekspor CSV).
3. Bangun `/admin/anggota` (CRUD Nama & Jabatan) dan `/admin/pengaturan` (titik GPS, radius, jam buka/tutup, jam masuk, toleransi terlambat, toggle PIN).

### Fase 5 — PWA, Audit Keamanan & Verifikasi Akhir
1. Tambahkan `manifest.json` dan security headers di `next.config.ts`.
2. Jalankan `npx tsc --noEmit`, `npm run lint`, dan `npm run build` hingga bebas error.
3. Buat `README.md` panduan setup Supabase (jalankan SQL, buat bucket `attendance-photos` privat, buat akun Admin pertama) dan deploy ke Vercel.

## 11. Prompt Siap Pakai untuk Antigravity

Salin dan tempel prompt berikut ke Antigravity setelah Anda meletakkan file ini di root proyek `https://github.com/gryvnalvrdo/absensi`:

```text
Periksa isi repositori proyek ini terlebih dahulu, lalu baca file BLUEPRINT_ABSENSI_LIVE.md secara menyeluruh.
Ikuti seluruh arsitektur, tech stack (Next.js App Router + TypeScript + Tailwind + shadcn/ui + Supabase), aturan absensi (Absen Masuk 1x per hari tanpa absen pulang), mekanisme anti-curang kamera live (tanpa file upload, one-time session token 60 detik, auto-capture 3-2-1, watermark canvas, deteksi kamera virtual & perangkat ganda), penanganan error blocking untuk GPS/kamera ditolak + deteksi in-app browser, keamanan server (server-side geofencing, RLS, private storage dengan Signed URL, server timestamp), panduan UI 100% Bahasa Indonesia (mobile-first), struktur folder clean code, serta 5 skill/aturan kerja di dalamnya.

Kerjakan proyek ini secara bertahap mulai dari Fase 1 hingga Fase 5.
Setelah menyelesaikan setiap fase, verifikasi dengan `npx tsc --noEmit` dan `npm run lint`, lalu laporkan ringkasan file yang dibuat sebelum lanjut ke fase berikutnya. Pastikan kode bersih, modular, tanpa `any`, dan siap di-deploy ke Vercel.
```