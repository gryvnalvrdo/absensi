# Aturan 5: Verifikasi & Audit Keamanan

- Sebelum menyelesaikan setiap fase atau melakukan commit, jalankan `npx tsc --noEmit`, `npm run lint`, dan `npm run build` tanpa error.
- Jalankan unit test logika inti (Haversine, kalkulasi jam masuk/pulang & durasi, validator gambar & magic bytes, deteksi kamera virtual, hashing PIN, rate limiter, ekspor CSV).
- Pastikan tidak ada `any`, tidak ada `<input type="file">`, dan seluruh endpoint `/api/admin/*` mengembalikan `401` saat diakses tanpa sesi admin.
