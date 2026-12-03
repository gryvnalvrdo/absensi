'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ApiResponse } from '@/types/attendance';

export default function PrivateAdminLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });

      const json = (await res.json()) as ApiResponse<{ adminName: string }>;
      if (!res.ok || !json.success) {
        setError(json.error ?? 'Gagal masuk ke dashboard.');
        return;
      }

      router.push('/admin');
      router.refresh();
    } catch {
      setError('Gagal terhubung ke server. Periksa koneksi internet Anda.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F5F3EE] px-4 py-8">
      <Card className="w-full max-w-sm border-[#E5E0D5] bg-white shadow-xs">
        <CardHeader className="space-y-2 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#181715] font-mono text-xs font-bold tracking-wider text-stone-100">
            HR
          </div>
          <CardTitle className="text-lg font-bold text-stone-900">
            Login Administrator
          </CardTitle>
          <p className="text-xs text-stone-500">
            Masuk untuk mengelola rekap absensi dan lokasi tercatat.
          </p>
        </CardHeader>

        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-identifier">Username / Email</Label>
              <Input
                id="admin-identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Username"
                className="h-11 border-[#DCD6CA] bg-[#FAF8F4]"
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
                className="h-11 border-[#DCD6CA] bg-[#FAF8F4]"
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
              className="min-h-11 w-full bg-[#181715] text-stone-50 hover:bg-stone-800"
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Memeriksa Akses...
                </>
              ) : (
                <>
                  <LockKeyhole className="mr-2 h-4 w-4" />
                  Masuk
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
