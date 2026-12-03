# Aturan 1: Next.js App Router & Clean Code

- Gunakan **Next.js App Router** dengan **TypeScript Strict Mode** (`any` dilarang keras).
- Gunakan **Server Components** secara default; tambahkan `'use client'` hanya pada komponen interaktif (kamera, GPS, form, modal).
- Seluruh mutasi sensitif dan validasi geofencing/waktu berjalan di Route Handlers (`src/app/api/**`) menggunakan runtime Node.js default (JANGAN gunakan `export const runtime = 'edge'`).
- Validasi seluruh input API dengan **Zod** dan kembalikan format JSON seragam `{ success: boolean, data?: T, error?: string }` dalam Bahasa Indonesia.
- Hindari *magic numbers*: pusatkan konstanta di `src/lib/constants.ts`.
