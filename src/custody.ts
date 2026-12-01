/**
 * Chain of identity and chain of custody for patient samples.
 *
 * Every sample is bound to one therapy ID at registration. A custody handoff
 * only goes through when the scanned therapy ID matches the sample's bound
 * therapy ID; a mismatch is blocked and logged. Every event lands in an
 * append-only custody log stamped in UTC.
 *
 * Specified by specs/spec-custody.md
 */

export type SampleType = 'TUMOR' | 'NORMAL';
export type CustodyEventType = 'REGISTERED' | 'HANDOFF' | 'HANDOFF_BLOCKED';

export interface Sample {
  barcode: string;
  therapyId: string;
  type: SampleType;
}

export interface CustodyEvent {
  seq: number;
  type: CustodyEventType;
  sampleBarcode: string;
  therapyId: string;
  userId: string;
  location: string;
  /** UTC, ISO 8601 with Z suffix. */
  timestamp: string;
  detail?: string;
}

export interface CustodyStore {
  samples: Map<string, Sample>;
  log: CustodyEvent[];
}

export class ChainOfIdentityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChainOfIdentityError';
  }
}

/**
 * In-memory custody store.
 * @nonRegulated: storage infrastructure only.
 */
export function createCustodyStore(): CustodyStore {
  return { samples: new Map(), log: [] };
}

/**
 * Registers a sample against a therapy ID and logs the intake event.
 *
 * @itemId:code-register-sample
 * @itemTitle:"registerSample (TypeScript)"
 * @itemFulfills:{{FR-02}},{{FR-03}}
 * @itemHasParent:spec-custody
 */
export function registerSample(
  store: CustodyStore,
  sample: Sample,
  actor: { userId: string; location: string },
  now: Date,
): CustodyEvent {
  if (store.samples.has(sample.barcode)) {
    throw new ChainOfIdentityError(`Sample ${sample.barcode} is already registered.`);
  }
  store.samples.set(sample.barcode, Object.freeze({ ...sample }));
  return appendCustodyEvent(store, { type: 'REGISTERED', sampleBarcode: sample.barcode, therapyId: sample.therapyId, ...actor }, now);
}

/**
 * Performs a custody handoff. Requires the scanned therapy ID and sample
 * barcode to match the binding made at registration; otherwise the handoff is
 * blocked, the attempt is logged, and a ChainOfIdentityError is thrown.
 *
 * @itemId:code-record-handoff
 * @itemTitle:"recordHandoff (TypeScript)"
 * @itemFulfills:{{FR-02}}
 * @itemHasParent:spec-custody
 */
export function recordHandoff(
  store: CustodyStore,
  scan: { sampleBarcode: string; therapyId: string; userId: string; location: string },
  now: Date,
): CustodyEvent {
  const sample = store.samples.get(scan.sampleBarcode);
  if (!sample || sample.therapyId !== scan.therapyId) {
    appendCustodyEvent(store, {
      type: 'HANDOFF_BLOCKED',
      sampleBarcode: scan.sampleBarcode,
      therapyId: scan.therapyId,
      userId: scan.userId,
      location: scan.location,
      detail: sample ? `bound to ${sample.therapyId}` : 'unknown sample',
    }, now);
    throw new ChainOfIdentityError(
      `Chain of identity mismatch: sample ${scan.sampleBarcode} is not bound to therapy ID ${scan.therapyId}. Handoff blocked.`,
    );
  }
  return appendCustodyEvent(store, { type: 'HANDOFF', ...scan }, now);
}

/**
 * Appends one event to the custody log. Events are frozen on write and the
 * log is only ever appended to.
 *
 * @itemId:code-append-custody-event
 * @itemTitle:"appendCustodyEvent (TypeScript)"
 * @itemFulfills:{{FR-03}}
 * @itemHasParent:spec-custody
 */
export function appendCustodyEvent(
  store: CustodyStore,
  event: Omit<CustodyEvent, 'seq' | 'timestamp'>,
  now: Date,
): CustodyEvent {
  if (!event.userId || !event.location || !event.sampleBarcode) {
    throw new Error('Custody event needs user, location and sample ID.');
  }
  const entry: CustodyEvent = Object.freeze({ ...event, seq: store.log.length + 1, timestamp: now.toISOString() });
  store.log.push(entry);
  return entry;
}

/**
 * Read-only view of the custody log.
 *
 * @itemId:code-get-custody-log
 * @itemTitle:"getCustodyLog (TypeScript)"
 * @itemFulfills:{{FR-03}}
 * @itemHasParent:spec-custody
 */
export function getCustodyLog(store: CustodyStore, sampleBarcode?: string): readonly CustodyEvent[] {
  const entries = sampleBarcode ? store.log.filter((e) => e.sampleBarcode === sampleBarcode) : store.log.slice();
  return Object.freeze(entries);
}
