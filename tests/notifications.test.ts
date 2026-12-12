import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchRecipients, emptyReport, type DeliveryLedger, type ProviderOutcome } from '../src/lib/notifications/delivery';
import { isMissingConfigObject } from '../src/lib/notifications/storageObject';
import { deliverPush } from '../src/lib/push/deliverPush';
import { loadOrCreateVapid } from '../src/lib/push/vapidStore';
import { sendTelegramChunks } from '../src/lib/telegram/sendMessage';

test('no targets: no claims, provider calls, or completion markers', async () => {
  const unexpected = () => { throw new Error('unexpected operation'); };
  const report = await dispatchRecipients({ claim: unexpected, finish: unexpected },
    '2026-12-07', 'push_morning', [], unexpected, unexpected);
  assert.equal(report.status, 'no_targets');
  assert.equal(report.sent, 0);
  assert.equal(report.errors, 0);
});

test('overlapping jobs do not send a recipient twice; only explicit failures can be retried', async () => {
  type State = ProviderOutcome['state'] | 'in_progress';
  const states = new Map<string, State>();
  const tokens = new Map<string, string>();
  const ledger: DeliveryLedger = {
    async claim(date, type, hash, token) {
      const key = `${date}/${type}/${hash}`;
      const prior = states.get(key);
      if (prior && prior !== 'failed') return prior;
      tokens.set(token, key);
      states.set(key, 'in_progress');
      return 'acquired';
    },
    async finish(token, outcome) {
      states.set(tokens.get(token)!, outcome.state);
    },
  };
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let ready!: () => void;
  const started = new Promise<void>(resolve => { ready = resolve; });
  const calls: string[] = [];
  const run = () => dispatchRecipients(ledger, '2026-12-07', 'telegram_morning',
    ['accepted', 'rejected', 'response lost'], id => id, async id => {
      calls.push(id);
      if (calls.length === 3) ready();
      await gate;
      if (id === 'response lost') throw new Error('connection lost');
      return { state: id === 'rejected' && calls.length === 3 ? 'failed' : 'sent' };
    });
  const first = run();
  await started;
  assert.equal((await run()).inProgress, 3);
  release();
  const initial = await first;
  assert.deepEqual([initial.sent, initial.failed, initial.unknown], [1, 1, 1]);
  const retry = await run();
  assert.deepEqual([retry.sent, retry.alreadySent, retry.unknown], [1, 1, 1]);
  assert.deepEqual(calls, ['accepted', 'rejected', 'response lost', 'rejected']);
});

test('uncertain claim or finish acknowledgement fails closed, not reported as sent', async () => {
  const keys: string[] = [];
  const report = await dispatchRecipients({
    async claim() {
      if (!keys.length) {
        keys.push('lost claim');
        throw new Error('DB timeout');
      }
      return 'acquired';
    },
    async finish() { throw new Error('DB timeout'); },
  }, '2026-12-07', 'push_evening', ['one', 'two'], id => id, async id => {
    keys.push(id);
    return { state: 'sent' };
  });
  assert.deepEqual(keys, ['lost claim', 'two']);
  assert.deepEqual([report.status, report.sent, report.unknown, report.errors], ['error', 0, 1, 2]);
});

test('Telegram retries a definite first rejection, not a lost ack, upstream error, or partial multipart send', async () => {
  const accepted = () => Response.json({ ok: true, result: { message_id: 1 } });
  const reject = () => Response.json({ ok: false, error_code: 429, parameters: { retry_after: 300 } }, { status: 429 });
  const send = (chunks: string[], request: typeof fetch) => sendTelegramChunks('mock', '123', chunks, undefined, request);
  assert.deepEqual(await send(['a'], async () => accepted()), { ok: true, state: 'sent' });
  assert.deepEqual(await send(['a'], async () => reject()), {
    ok: false, state: 'failed', error: 'Telegram HTTP 429', retryAfterSeconds: 300,
  });
  for (const response of [new Response(null, { status: 502 }), Response.json({}), new Response('not json')]) {
    assert.equal((await send(['a'], async () => response)).state, 'unknown');
  }
  assert.equal((await send(['a'], async () => { throw new Error('timeout'); })).state, 'unknown');
  const responses = [accepted(), reject()];
  assert.equal((await send(['a', 'b'], async () => responses.shift()!)).state, 'unknown');
});

test('unreadable VAPID store never generates/replaces a key; competing creators return persisted winner', async () => {
  const winner = { publicKey: 'existing', privateKey: 'key', subject: 'mailto:admin@example.invalid' };
  const noWrite = () => { assert.fail('must not generate or insert'); };
  await assert.rejects(loadOrCreateVapid(async () => { throw new Error('unreadable'); }, noWrite, noWrite), /unreadable/);
  assert.equal(await loadOrCreateVapid(async () => winner, noWrite, noWrite), winner);
  let reads = 0;
  const stored = await loadOrCreateVapid(async () => reads++ ? winner : null,
    () => ({ ...winner, publicKey: 'loser' }), async () => false);
  assert.equal(stored, winner);
  assert.equal(isMissingConfigObject({ name: 'StorageApiError', code: 'NoSuchKey' }), true);
  assert.equal(isMissingConfigObject({ name: 'StorageApiError', statusCode: '404', message: 'Object not found' }), true);
  for (const err of [null, new Error('not found'), { statusCode: '404' },
    { name: 'StorageApiError', statusCode: '404', message: 'Proxy error' },
    { name: 'StorageApiError', statusCode: '403', message: 'Object not found' }]) {
    assert.equal(isMissingConfigObject(err), false);
  }
});

test('push rejection only prunes expired subscriptions by revision, never on a timeout or 5xx', async () => {
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/test', revision: 'original' };
  const removals: string[][] = [];
  const expire = async (...key: [string, string]) => { removals.push(key); return { removed: 0 }; };
  const reject = (statusCode: number) => async () => { throw Object.assign(new Error(), { statusCode }); };
  assert.deepEqual(await deliverPush(sub, reject(410), expire), { state: 'failed', removed: 0 });
  assert.equal((await deliverPush(sub, reject(429), expire)).state, 'failed');
  for (const code of [0, 408, 499, 503]) {
    assert.equal((await deliverPush(sub, reject(code), expire)).state, 'unknown');
  }
  assert.deepEqual(removals, [[sub.endpoint, sub.revision]]);
});

test('emptyReport skipped_no_attendance leaves errors, failed, and unknown at zero', () => {
  const report = emptyReport('skipped_no_attendance');
  assert.equal(report.status, 'skipped_no_attendance');
  assert.equal(report.errors, 0);
  assert.equal(report.failed, 0);
  assert.equal(report.unknown, 0);
  assert.equal(report.sent, 0);
});
