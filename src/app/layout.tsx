import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

const interSans = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap',
});

const resolvedMetadataOrigin =
  process.env.NEXT_PUBLIC_APP_URL?.trim() ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'http://localhost:3000');

export const metadata: Metadata = {
  metadataBase: new URL(resolvedMetadataOrigin),
  title: 'Absensi GMM — Kamera & Geofencing',
  description:
    'Aplikasi web absensi masuk dan absen pulang GMM dengan verifikasi kamera live dan lokasi GPS.',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icon.png', type: 'image/png', sizes: '192x192' },
      { url: '/icons/icon-512.png', type: 'image/png', sizes: '512x512' },
    ],
    apple: [{ url: '/apple-icon.png', type: 'image/png', sizes: '180x180' }],
    shortcut: ['/icon.png'],
  },
  openGraph: {
    title: 'Absensi GMM — Kamera & Geofencing',
    description:
      'Aplikasi web absensi masuk dan absen pulang GMM dengan verifikasi kamera live dan lokasi GPS.',
    type: 'website',
    locale: 'id_ID',
    images: [
      {
        url: '/brand-logo.png',
        width: 512,
        height: 512,
        alt: 'Logo GMM',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: 'Absensi GMM — Kamera & Geofencing',
    description:
      'Aplikasi web absensi masuk dan absen pulang GMM dengan verifikasi kamera live dan lokasi GPS.',
    images: ['/brand-logo.png'],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Absensi GMM',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#FFFFFF',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="id"
      className={`${interSans.variable} ${interSans.className} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
