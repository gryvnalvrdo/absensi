import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const interSans = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap',
});

const plusJakartaHeading = Plus_Jakarta_Sans({
  variable: '--font-jakarta',
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
});

const resolvedMetadataOrigin =
  process.env.NEXT_PUBLIC_APP_URL?.trim() ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'http://localhost:3000');

export const metadata: Metadata = {
  metadataBase: new URL(resolvedMetadataOrigin),
  title: 'Absensi Live — Kamera & Geofencing',
  description:
    'Aplikasi web absensi masuk dan absen pulang dengan verifikasi kamera live dan lokasi GPS.',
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
    title: 'Absensi Live — Kamera & Geofencing',
    description:
      'Aplikasi web absensi masuk dan absen pulang dengan verifikasi kamera live dan lokasi GPS.',
    type: 'website',
    locale: 'id_ID',
    images: [
      {
        url: '/brand-logo.png',
        width: 512,
        height: 512,
        alt: 'Logo Absensi Live',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: 'Absensi Live — Kamera & Geofencing',
    description:
      'Aplikasi web absensi masuk dan absen pulang dengan verifikasi kamera live dan lokasi GPS.',
    images: ['/brand-logo.png'],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Absensi Live',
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
      className={`${interSans.variable} ${plusJakartaHeading.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        {children}
      </body>
    </html>
  );
}
