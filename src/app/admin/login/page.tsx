'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ADMIN_USERNAME_DOMAIN } from '@/lib/constants';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';

export default function AdminLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const trimmed = identifier.trim().toLowerCase();
    const loginEmail = trimmed.includes('@')
      ? trimmed
      : `${trimmed}@${ADMIN_USERNAME_DOMAIN}`;

    try {
      const supabase = createBrowserSupabaseClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password,
      });

      if (signInError) {
        setError('Username / email atau kata sandi Admin salah.');
        return;
      }

      // Verifikasi apakah akun ini terdaftar sebagai admin melalui API terproteksi
      const verifyRes = await fetch('/api/admin/settings', {
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        await supabase.auth.signOut();
        setError(
          'Akun ini belum terdaftar di tabel admin_users. Hubungi pengelola sistem.'
        );
        return;
      }

      router.push('/admin');
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal masuk. Periksa konfigurasi Supabase dan koneksi Anda.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-8">
      <Card className="w-full max-w-sm border-slate-200 shadow-sm">
        <CardHeader className="space-y-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <CardTitle className="text-lg font-bold text-slate-900">
            Login Dashboard Admin
          </CardTitle>
          <p className="text-xs text-slate-500">
            Masuk untuk memantau log absensi, anggota, dan pengaturan GPS.
          </p>
        </CardHeader>

        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-identifier">Username / Email Admin</Label>
              <Input
                id="admin-identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="hrgaho"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="admin-password">Kata Sandi</Label>
              <Input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900"
              >
                {error}
              </div>
            )}

            <Button
              type="submit"
              disabled={loading}
              className="min-h-11 w-full bg-indigo-600 text-white hover:bg-indigo-700"
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Memeriksa Sesi...
                </>
              ) : (
                <>
                  <LockKeyhole className="mr-2 h-4 w-4" />
                  Masuk ke Dashboard
                </>
              )}
            </Button>
          </form>

          <div className="mt-5 text-center">
            <Link
              href="/"
              className="text-xs font-medium text-indigo-700 hover:underline"
            >
              ← Kembali ke Halaman Absensi
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
