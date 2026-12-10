export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** read() may return null ONLY for confirmed absence. insert() must never overwrite. */
export async function loadOrCreateVapid(
  read: () => Promise<VapidKeys | null>, generate: () => VapidKeys,
  insert: (keys: VapidKeys) => Promise<boolean>
): Promise<VapidKeys> {
  const stored = await read();
  if (stored) return stored;
  const candidate = generate();
  if (await insert(candidate)) return candidate;
  // A concurrent creator may have won, or the upload acknowledgement was lost.
  const winner = await read();
  if (!winner) throw new Error('VAPID key creation not confirmed');
  return winner;
}
