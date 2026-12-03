# Aturan 3: Kamera Live & Geolocation Mobile Web API

- Dilarang keras menyediakan `<input type="file">` atau fallback unggah gambar dari galeri.
- Elemen `<video>` wajib memiliki atribut `playsInline`, `autoPlay`, dan `muted` agar kompatibel dengan iOS Safari tanpa mode layar penuh otomatis.
- Pastikan `video.readyState === 4` dan `track.readyState === 'live'` sebelum auto-capture `3... 2... 1...`.
- Hook `useCameraStream` wajib mematikan seluruh `MediaStreamTrack` (`track.stop()`) segera setelah capture selesai maupun saat unmount komponen.
- Gunakan `navigator.geolocation` dengan `enableHighAccuracy: true`, `maximumAge: 0`. Terapkan **Blocking Gate** jika kamera atau GPS gagal/ditolak/di luar radius.
- Tempelkan watermark informasi (Jenis Absen Masuk/Pulang, Nama, Jabatan, Jam, Jarak GPS) pada `<canvas>` dan kompresi ke WebP/JPEG maksimal 720px sebelum dikirim.
