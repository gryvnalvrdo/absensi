import { createHash, randomUUID } from 'node:crypto';
import { mapWithConcurrency } from '@/lib/concurrency';

export type DeliveryType = `${'telegram' | 'push'}_${'morning' | 'evening'}`;
export type ProviderOutcome = { state: 'sent' | 'unknown' } |
  { state: 'failed'; retryAfterSeconds?: number };
type Disposition = 'acquired' | 'in_progress' | ProviderOutcome['state'];
export interface DeliveryLedger {
  claim(date: string, type: DeliveryType, hash: string, token: string): Promise<Disposition>;
  finish(token: string, outcome: ProviderOutcome): Promise<void>;
}

interface DeliveryReport {
  status: 'not_due' | 'no_targets' | 'skipped_no_attendance' | 'error' | 'sent' | 'failed' | 'unknown' | 'in_progress' | 'mixed';
  totalTargets: number;
  sent: number;
  alreadySent: number;
  failed: number;
  unknown: number;
  inProgress: number;
  errors: number;
}

export function emptyReport(
  status: 'not_due' | 'no_targets' | 'skipped_no_attendance' | 'error'
): DeliveryReport {
  return {
    status, totalTargets: 0, sent: 0, alreadySent: 0, failed: 0, unknown: 0, inProgress: 0,
    errors: status === 'error' ? 1 : 0,
  };
}

export async function dispatchRecipients<T>(
  ledger: DeliveryLedger, date: string, type: DeliveryType, targets: readonly T[],
  recipientKey: (target: T) => string, send: (target: T) => Promise<ProviderOutcome>
) {
  const report = emptyReport('no_targets');
  report.totalTargets = targets.length;
  if (!targets.length) return report;

  await mapWithConcurrency(targets, 5, async target => {
    const token = randomUUID();
    const hash = createHash('sha256').update(recipientKey(target)).digest('hex');
    let disposition: Disposition;
    try {
      disposition = await ledger.claim(date, type, hash, token);
    } catch {
      // Never send without affirmative ownership of this attempt.
      report.errors++;
      return;
    }
    if (disposition !== 'acquired') {
      if (disposition === 'sent') report.alreadySent++;
      else if (disposition === 'in_progress') report.inProgress++;
      else report[disposition]++;
      return;
    }
    let outcome: ProviderOutcome;
    try {
      outcome = await send(target);
    } catch {
      outcome = { state: 'unknown' };
    }
    try {
      await ledger.finish(token, outcome);
      report[outcome.state]++;
    } catch {
      // A lost completion acknowledgement must not cause another provider call.
      report.unknown++;
      report.errors++;
    }
  });
  report.status = report.errors ? 'error'
    : report.sent + report.alreadySent === targets.length ? 'sent'
    : report.failed === targets.length ? 'failed'
    : report.unknown === targets.length ? 'unknown'
    : report.inProgress === targets.length ? 'in_progress' : 'mixed';
  return report;
}

export function isDefiniteRejection(status: number) {
  // Only explicit provider rejections. E.g. 408, nonstandard 499 or gateway
  // 5xx can mean the connection was lost AFTER the provider accepted a send.
  return [400, 401, 403, 404, 410, 413, 429].includes(status);
}
