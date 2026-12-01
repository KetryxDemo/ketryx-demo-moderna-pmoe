/**
 * Manufacturing execution system (MES) handoff.
 *
 * Confirmed batches are sent to MES exactly once. Every send uses an
 * idempotency key derived from the batch and its booking, so a retry after a
 * lost acknowledgement reaches MES as the same order, not a new one. Batch
 * status is reconciled from MES events and any batch silent for more than 24
 * hours is flagged.
 *
 * Specified by specs/spec-mes-handoff.md
 */

export type MesBatchStatus = 'SENT' | 'IN_PROGRESS' | 'COMPLETE' | 'FAILED';

export interface BatchHandoff {
  batchId: string;
  bookingId: string;
  therapyId: string;
  slotId: string;
}

export interface MesSubmission extends BatchHandoff {
  idempotencyKey: string;
}

export interface MesClient {
  /** Creates (or returns the existing) MES order for the idempotency key. */
  submitBatch(msg: MesSubmission): { mesOrderId: string };
}

export interface MesStatusEvent {
  batchId: string;
  status: Exclude<MesBatchStatus, 'SENT'>;
  /** UTC, ISO 8601. */
  at: string;
}

export interface HandoffStore {
  sent: Map<string, { mesOrderId: string; idempotencyKey: string; sentAt: string; attempts: number }>;
  status: Map<string, { status: MesBatchStatus; lastUpdateAt: string }>;
}

export interface SendResult {
  outcome: 'SENT' | 'ALREADY_SENT' | 'FAILED';
  mesOrderId?: string;
  attempts: number;
  error?: string;
}

export const STALE_AFTER_HOURS = 24;

/**
 * In-memory handoff store.
 * @nonRegulated: storage infrastructure only.
 */
export function createHandoffStore(): HandoffStore {
  return { sent: new Map(), status: new Map() };
}

/**
 * The idempotency key for a batch handoff. Stable across retries and restarts.
 *
 * @itemId:code-mes-idempotency-key
 * @itemTitle:"mesIdempotencyKey (TypeScript)"
 * @itemFulfills:{{FR-11}}
 * @itemHasParent:spec-mes-handoff
 */
export function mesIdempotencyKey(batch: BatchHandoff): string {
  return `pmoe:${batch.batchId}:${batch.bookingId}`;
}

/**
 * Sends a confirmed batch to MES exactly once, retrying transient failures
 * with the same idempotency key.
 *
 * @itemId:code-send-batch-to-mes
 * @itemTitle:"sendBatchToMes (TypeScript)"
 * @itemFulfills:{{FR-11}}
 * @itemHasParent:spec-mes-handoff
 */
export function sendBatchToMes(
  store: HandoffStore,
  mes: MesClient,
  batch: BatchHandoff,
  now: Date,
  opts: { maxAttempts?: number } = {},
): SendResult {
  const already = store.sent.get(batch.batchId);
  if (already) return { outcome: 'ALREADY_SENT', mesOrderId: already.mesOrderId, attempts: 0 };

  const idempotencyKey = mesIdempotencyKey(batch);
  const maxAttempts = opts.maxAttempts ?? 3;
  let lastError = '';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const { mesOrderId } = mes.submitBatch({ ...batch, idempotencyKey });
      store.sent.set(batch.batchId, { mesOrderId, idempotencyKey, sentAt: now.toISOString(), attempts: attempt });
      store.status.set(batch.batchId, { status: 'SENT', lastUpdateAt: now.toISOString() });
      return { outcome: 'SENT', mesOrderId, attempts: attempt };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  return { outcome: 'FAILED', attempts: maxAttempts, error: lastError };
}

/**
 * Applies MES status events (newest wins, out-of-order events ignored) and
 * flags batches with no status update for more than 24 hours.
 *
 * @itemId:code-reconcile-mes-status
 * @itemTitle:"reconcileMesStatus (TypeScript)"
 * @itemFulfills:{{FR-12}}
 * @itemHasParent:spec-mes-handoff
 */
export function reconcileMesStatus(
  store: HandoffStore,
  events: readonly MesStatusEvent[],
  now: Date,
): { applied: number; unmatched: string[]; stale: string[] } {
  let applied = 0;
  const unmatched: string[] = [];
  for (const e of [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const current = store.status.get(e.batchId);
    if (!current) { unmatched.push(e.batchId); continue; }
    if (Date.parse(e.at) < Date.parse(current.lastUpdateAt)) continue;
    store.status.set(e.batchId, { status: e.status, lastUpdateAt: e.at });
    applied++;
  }
  const staleBefore = now.getTime() - STALE_AFTER_HOURS * 3600_000;
  const stale = [...store.status.entries()]
    .filter(([, s]) => s.status !== 'COMPLETE' && s.status !== 'FAILED' && Date.parse(s.lastUpdateAt) < staleBefore)
    .map(([batchId]) => batchId);
  return { applied, unmatched, stale };
}

/**
 * In-memory MES used for tests and demos. Honors idempotency keys like the
 * real MES API, and can simulate a send that never reaches MES or an
 * acknowledgement that is lost after MES created the order.
 * @nonRegulated: test double for the MES interface.
 */
export function createInMemoryMes(faults: { failBeforeReceive?: number; dropAckAfterReceive?: number } = {}) {
  const orders = new Map<string, MesSubmission & { mesOrderId: string }>();
  let failBeforeReceive = faults.failBeforeReceive ?? 0;
  let dropAck = faults.dropAckAfterReceive ?? 0;
  let next = 1;
  const client: MesClient = {
    submitBatch(msg) {
      if (failBeforeReceive > 0) { failBeforeReceive--; throw new Error('MES unreachable'); }
      let order = orders.get(msg.idempotencyKey);
      if (!order) {
        order = { ...msg, mesOrderId: `MES-${String(next++).padStart(6, '0')}` };
        orders.set(msg.idempotencyKey, order);
      }
      if (dropAck > 0) { dropAck--; throw new Error('MES acknowledgement lost'); }
      return { mesOrderId: order.mesOrderId };
    },
  };
  return { client, orders: () => [...orders.values()] };
}
