'use client';

import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface SettingsDialogsProps {
  deleteAdminTarget: { userId: string; fullName: string } | null;
  deletingAdmin: boolean;
  onCancelDeleteAdmin: () => void;
  onConfirmDeleteAdmin: () => Promise<void>;

  pendingNavHref: string | null;
  saving: boolean;
  onCancelPendingNav: () => void;
  onDiscardPendingNav: () => void;
  onSaveAndContinueNav: () => Promise<void>;

  changePwOpen: boolean;
  changingPassword: boolean;
  onCloseChangePw: () => void;
  currentPassword: string;
  setCurrentPassword: (val: string) => void;
  newPassword: string;
  setNewPassword: (val: string) => void;
  confirmNewPassword: string;
  setConfirmNewPassword: (val: string) => void;
  changePwError: string | null;
  onSubmitChangePassword: (e: React.FormEvent) => Promise<void>;
}

export function SettingsDialogs({
  deleteAdminTarget,
  deletingAdmin,
  onCancelDeleteAdmin,
  onConfirmDeleteAdmin,
  pendingNavHref,
  saving,
  onCancelPendingNav,
  onDiscardPendingNav,
  onSaveAndContinueNav,
  changePwOpen,
  changingPassword,
  onCloseChangePw,
  currentPassword,
  setCurrentPassword,
  newPassword,
  setNewPassword,
  confirmNewPassword,
  setConfirmNewPassword,
  changePwError,
  onSubmitChangePassword,
}: SettingsDialogsProps) {
  return (
    <>
      <Dialog
        open={Boolean(deleteAdminTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingAdmin) onCancelDeleteAdmin();
        }}
      >
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-zinc-950">
              Hapus Akun Admin?
            </DialogTitle>
            <DialogDescription className="text-zinc-500">
              Akun <strong>{deleteAdminTarget?.fullName}</strong> tidak akan
              bisa login ke dashboard admin lagi.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deletingAdmin}
              onClick={onCancelDeleteAdmin}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletingAdmin}
              onClick={() => void onConfirmDeleteAdmin()}
            >
              {deletingAdmin ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Menghapus...
                </>
              ) : (
                'Ya, Hapus'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(pendingNavHref)}
        onOpenChange={(open) => {
          if (!open && !saving) onCancelPendingNav();
        }}
      >
        <DialogContent className="border-zinc-200 bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-zinc-950">
              Simpan Perubahan Pengaturan?
            </DialogTitle>
            <DialogDescription className="text-zinc-500">
              Anda memiliki perubahan yang belum disimpan. Apakah Anda ingin
              menyimpannya sebelum berpindah halaman?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onCancelPendingNav}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onDiscardPendingNav}
              className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
            >
              Jangan Simpan
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={() => void onSaveAndContinueNav()}
              className="bg-primary text-white hover:bg-zinc-800"
            >
              {saving ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <Save className="mr-1.5 h-4 w-4" />
                  Simpan &amp; Pindah
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={changePwOpen}
        onOpenChange={(open) => {
          if (!open && !changingPassword) onCloseChangePw();
        }}
      >
        <DialogContent className="border-zinc-200 bg-white sm:max-w-sm">
          <form onSubmit={(e) => void onSubmitChangePassword(e)}>
            <DialogHeader>
              <DialogTitle className="text-zinc-950">
                Ubah Kata Sandi Admin
              </DialogTitle>
              <DialogDescription className="text-zinc-500">
                Perbarui kata sandi akun Admin yang sedang Anda gunakan.
              </DialogDescription>
            </DialogHeader>
            <div className="my-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="pw-current" className="text-xs">
                  Kata Sandi Saat Ini
                </Label>
                <Input
                  id="pw-current"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pw-new" className="text-xs">
                  Kata Sandi Baru (min. 8 karakter, huruf &amp; angka)
                </Label>
                <Input
                  id="pw-new"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 8 karakter, kombinasi huruf & angka"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pw-confirm" className="text-xs">
                  Konfirmasi Kata Sandi Baru
                </Label>
                <Input
                  id="pw-confirm"
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                />
              </div>
              {changePwError && (
                <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">
                  {changePwError}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={changingPassword}
                onClick={onCloseChangePw}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={changingPassword}
                className="bg-primary text-white hover:bg-zinc-800"
              >
                {changingPassword ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  'Simpan Kata Sandi'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
