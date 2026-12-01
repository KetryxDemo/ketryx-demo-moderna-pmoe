/**
 * Sequencing and bioinformatics result intake.
 *
 * Each result file is checked against the sha256 in the lab's manifest before
 * it is accepted. The order stays in AWAITING_RESULTS until both the tumor and
 * the normal result are accepted.
 *
 * Specified by specs/spec-sequencing-intake.md
 */

import { createHash } from 'node:crypto';

export type ResultKind = 'TUMOR' | 'NORMAL';
export type OrderStatus = 'AWAITING_RESULTS' | 'RESULTS_ACCEPTED';

export interface SequencingOrder {
  orderId: string;
  therapyId: string;
  status: OrderStatus;
  accepted: Partial<Record<ResultKind, { fileName: string; sha256: string; acceptedAt: string }>>;
  rejections: Array<{ fileName: string; reason: string; at: string }>;
}

export interface ResultFile {
  orderId: string;
  kind: ResultKind;
  fileName: string;
  content: string | Buffer;
}

/** fileName -> expected sha256 (hex), as delivered by the sequencing lab. */
export type Manifest = Readonly<Record<string, string>>;

export interface IntakeResult {
  accepted: boolean;
  reason?: string;
  order: SequencingOrder;
}

export interface SequencingStore {
  orders: Map<string, SequencingOrder>;
}

/**
 * In-memory sequencing store.
 * @nonRegulated: storage infrastructure only.
 */
export function createSequencingStore(): SequencingStore {
  return { orders: new Map() };
}

/**
 * Opens a sequencing order for a therapy ID. New orders start on hold.
 *
 * @itemId:code-open-sequencing-order
 * @itemTitle:"openSequencingOrder (TypeScript)"
 * @itemFulfills:{{FR-05}}
 * @itemHasParent:spec-sequencing-intake
 */
export function openSequencingOrder(store: SequencingStore, orderId: string, therapyId: string): SequencingOrder {
  if (store.orders.has(orderId)) throw new Error(`Order ${orderId} already exists.`);
  const order: SequencingOrder = { orderId, therapyId, status: 'AWAITING_RESULTS', accepted: {}, rejections: [] };
  store.orders.set(orderId, order);
  return order;
}

/**
 * True when the content's sha256 matches the expected checksum.
 *
 * @itemId:code-verify-checksum
 * @itemTitle:"verifyChecksum (TypeScript)"
 * @itemFulfills:{{FR-04}}
 * @itemHasParent:spec-sequencing-intake
 */
export function verifyChecksum(content: string | Buffer, expectedSha256: string | undefined): boolean {
  if (!expectedSha256) return false;
  const actual = createHash('sha256').update(content).digest('hex');
  return actual === expectedSha256.toLowerCase();
}

/**
 * Receives one result file. Files missing from the manifest or failing the
 * checksum are rejected and recorded; the order stays on hold. The order is
 * released from hold only when tumor and normal results are both accepted.
 *
 * @itemId:code-receive-result-file
 * @itemTitle:"receiveResultFile (TypeScript)"
 * @itemFulfills:{{FR-04}},{{FR-05}}
 * @itemHasParent:spec-sequencing-intake
 */
export function receiveResultFile(store: SequencingStore, file: ResultFile, manifest: Manifest, now: Date): IntakeResult {
  const order = store.orders.get(file.orderId);
  if (!order) throw new Error(`Unknown order ${file.orderId}.`);

  const expected = manifest[file.fileName];
  if (!verifyChecksum(file.content, expected)) {
    const reason = expected ? 'Checksum does not match manifest.' : 'File is not listed in the manifest.';
    order.rejections.push({ fileName: file.fileName, reason, at: now.toISOString() });
    return { accepted: false, reason, order };
  }

  order.accepted[file.kind] = { fileName: file.fileName, sha256: expected!.toLowerCase(), acceptedAt: now.toISOString() };
  order.status = order.accepted.TUMOR && order.accepted.NORMAL ? 'RESULTS_ACCEPTED' : 'AWAITING_RESULTS';
  return { accepted: true, order };
}
