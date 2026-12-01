/**
 * QA disposition, shipment block and dose timing.
 *
 * QA dispositions each batch (Released, Rejected, On hold) with a reason and a
 * Part 11 e-signature. Dispositions are appended to an audit trail and never
 * overwritten. A shipment can only be created for a batch whose latest
 * disposition is Released and whose signature still matches the record.
 * Shipments outside the patient's dose window raise a site alert.
 *
 * Specified by specs/spec-qa-release.md
 */

import { applyESignature, ESignature, SignatureMeaning, SignerDirectory, verifySignatureLink } from './esignature';

export type Disposition = 'RELEASED' | 'REJECTED' | 'ON_HOLD';

export interface DispositionRecord {
  seq: number;
  batchId: string;
  disposition: Disposition;
  reason: string;
  recordedAt: string;
  signature: ESignature;
}

export interface Shipment {
  shipmentId: string;
  batchId: string;
  siteId: string;
  createdAt: string;
  expectedDeliveryAt: string;
}

export interface SiteAlert {
  siteId: string;
  shipmentId: string;
  message: string;
}

export interface ReleaseStore {
  dispositions: DispositionRecord[];
  shipments: Shipment[];
  nextShipment: number;
}

export const QA_REVIEWER_ROLE = 'QA_REVIEWER';

const MEANING: Record<Disposition, SignatureMeaning> = {
  RELEASED: 'Released',
  REJECTED: 'Rejected',
  ON_HOLD: 'Placed on hold',
};

export class ShipmentBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShipmentBlockedError';
  }
}

/**
 * In-memory release store.
 * @nonRegulated: storage infrastructure only.
 */
export function createReleaseStore(): ReleaseStore {
  return { dispositions: [], shipments: [], nextShipment: 1 };
}

/**
 * Records a QA disposition with reason and the reviewer's e-signature.
 *
 * @itemId:code-record-disposition
 * @itemTitle:"recordDisposition (TypeScript)"
 * @itemFulfills:{{FR-14}}
 * @itemHasParent:spec-qa-release
 */
export function recordDisposition(
  store: ReleaseStore,
  directory: SignerDirectory,
  input: { batchId: string; disposition: Disposition; reason: string },
  signer: { userId: string; credential: string },
  now: Date,
): DispositionRecord {
  if (!input.batchId) throw new Error('Batch ID is required.');
  if (!input.reason || !input.reason.trim()) throw new Error('A disposition reason is required.');
  const content = { batchId: input.batchId, disposition: input.disposition, reason: input.reason.trim() };
  const recordId = `${input.batchId}#${store.dispositions.length + 1}`;
  const signature = applyESignature(directory, {
    ...signer,
    role: QA_REVIEWER_ROLE,
    meaning: MEANING[input.disposition],
    recordId,
    recordContent: content,
  }, now);
  const record: DispositionRecord = Object.freeze({
    seq: store.dispositions.length + 1,
    ...content,
    recordedAt: now.toISOString(),
    signature,
  });
  store.dispositions.push(record);
  return record;
}

/**
 * Latest disposition for a batch, or undefined if QA has not dispositioned it.
 *
 * @itemId:code-current-disposition
 * @itemTitle:"currentDisposition (TypeScript)"
 * @itemFulfills:{{FR-13}},{{FR-14}}
 * @itemHasParent:spec-qa-release
 */
export function currentDisposition(store: ReleaseStore, batchId: string): DispositionRecord | undefined {
  for (let i = store.dispositions.length - 1; i >= 0; i--) {
    if (store.dispositions[i].batchId === batchId) return store.dispositions[i];
  }
  return undefined;
}

/**
 * Creates a shipment. Blocked unless the batch's latest QA disposition is
 * RELEASED and its e-signature still matches the disposition record.
 *
 * @itemId:code-create-shipment
 * @itemTitle:"createShipment (TypeScript)"
 * @itemFulfills:{{FR-13}}
 * @itemHasParent:spec-qa-release
 */
export function createShipment(
  store: ReleaseStore,
  input: { batchId: string; siteId: string; expectedDeliveryAt: string },
  now: Date,
): Shipment {
  const latest = currentDisposition(store, input.batchId);
  if (!latest) throw new ShipmentBlockedError(`Shipment blocked: batch ${input.batchId} has no QA disposition.`);
  if (latest.disposition !== 'RELEASED') {
    throw new ShipmentBlockedError(`Shipment blocked: batch ${input.batchId} is ${latest.disposition}, not RELEASED.`);
  }
  const content = { batchId: latest.batchId, disposition: latest.disposition, reason: latest.reason };
  if (!verifySignatureLink(latest.signature, `${latest.batchId}#${latest.seq}`, content)) {
    throw new ShipmentBlockedError(`Shipment blocked: QA release signature for ${input.batchId} does not match the record.`);
  }
  const shipment: Shipment = Object.freeze({
    shipmentId: `SH-${String(store.nextShipment++).padStart(5, '0')}`,
    batchId: input.batchId,
    siteId: input.siteId,
    createdAt: now.toISOString(),
    expectedDeliveryAt: input.expectedDeliveryAt,
  });
  store.shipments.push(shipment);
  return shipment;
}

/**
 * Checks expected delivery against the dose window and returns a site alert
 * when it falls outside.
 *
 * @itemId:code-check-dose-timing
 * @itemTitle:"checkDoseTiming (TypeScript)"
 * @itemFulfills:{{FR-15}}
 * @itemHasParent:spec-qa-release
 */
export function checkDoseTiming(shipment: Shipment, doseWindow: { start: string; end: string }): SiteAlert | null {
  const eta = Date.parse(shipment.expectedDeliveryAt);
  if (eta >= Date.parse(doseWindow.start) && eta <= Date.parse(doseWindow.end)) return null;
  const when = eta < Date.parse(doseWindow.start) ? 'before' : 'after';
  return {
    siteId: shipment.siteId,
    shipmentId: shipment.shipmentId,
    message: `Expected delivery ${shipment.expectedDeliveryAt} is ${when} the dose window (${doseWindow.start} to ${doseWindow.end}).`,
  };
}
