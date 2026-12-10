import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { runPhotoRetention } from '../src/lib/attendance/photoRetention';
import { acceptsDeviceActivation, newDeviceActivation } from '../src/lib/security/deviceActivation';

test('kode HR hanya berlaku untuk anggota, kode terbitan, dan masa berlaku yang tepat', () => {
  const now = Date.UTC(2026, 11, 10);
  const first = newDeviceActivation('employee-1', now);
  const replacement = newDeviceActivation('employee-1', now + 1);
  assert.ok(acceptsDeviceActivation('employee-1', first.marker, first.code, now));
  assert.equal(acceptsDeviceActivation('employee-2', first.marker, first.code, now), false);
  assert.equal(acceptsDeviceActivation('employee-1', replacement.marker, first.code, now + 2), false);
  assert.equal(acceptsDeviceActivation('employee-1', first.marker, first.code, Date.parse(first.expiresAt)), false);
});

test('retensi menyimpan referensi yang gagal dan hanya mengosongkan path yang terkonfirmasi', async () => {
  const cleared: Array<{ filter: string | null; update: unknown }> = [];
  const db = createClient('https://fixture.invalid', 'dummy-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.pathname === '/rest/v1/attendance_logs' && init?.method === 'GET') {
          return Response.json([{ id: 'one', check_in_photo_path: 'one/in', check_out_photo_path: 'one/out' }]);
        }
        if (url.pathname === '/storage/v1/object/attendance-photos' && init?.method === 'DELETE') {
          const { prefixes } = JSON.parse(String(init.body)) as { prefixes: string[] };
          return prefixes.includes('one/in')
            ? Response.json({ message: 'Not available' }, { status: 503 })
            : Response.json([{ name: 'one/out' }]);
        }
        if (url.pathname === '/rest/v1/attendance_logs' && init?.method === 'PATCH') {
          assert.equal(url.searchParams.get('id'), 'eq.one');
          cleared.push({ filter: url.searchParams.get('check_out_photo_path'), update: JSON.parse(String(init.body)) });
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected fixture request: ${init?.method} ${url.pathname}`);
      },
    },
  });
  const result = await runPhotoRetention(db, 90, Date.UTC(2026, 11, 10));
  assert.deepEqual(result, { scannedLogs: 1, removedFiles: 1, alreadyAbsent: 0, failed: 1 });
  assert.deepEqual(cleared, [{ filter: 'eq.one/out', update: { check_out_photo_path: null } }]);
});
