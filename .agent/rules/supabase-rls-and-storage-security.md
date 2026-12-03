# Aturan 2: Keamanan Supabase, RLS & Private Storage

- Jangan pernah mengekspos `SUPABASE_SERVICE_ROLE_KEY` (atau `SUPABASE_SECRET_KEY`) ke client. Tandai `src/lib/supabase/admin.ts` dengan `import 'server-only'`.
- Inisialisasi client Supabase secara *lazy* di dalam fungsi agar `next build` tidak gagal bila environment variable belum diisi.
- Aktifkan RLS di semua tabel tanpa policy tulis untuk `anon`. Publik mengakses data hanya melalui API Route Next.js.
- Setiap handler di `/api/admin/**` wajib memanggil `requireAdmin()` di baris pertama, memverifikasi `supabase.auth.getUser()` (bukan `getSession()`) dan keanggotaan di `public.admin_users`.
- Bucket `attendance-photos` wajib **Private** dan hanya diakses melalui Signed URL berdurasi singkat (300 detik / 5 menit).
- Setiap sesi absen (baik `check_in` maupun `check_out`) wajib memakai one-time token (`attendance_sessions`) berumur maksimal 60 detik yang dikonsumsi secara atomik.
