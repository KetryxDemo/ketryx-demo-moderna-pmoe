/**
 * AI-assisted batch scheduling.
 *
 * The scheduler model proposes a manufacturing slot for each patient batch
 * from a capacity snapshot and the patient's target dose window. The proposal
 * is only a proposal: nothing is booked until a planner accepts, changes or
 * rejects it. Every decision is logged with the model version and the
 * capacity snapshot it was based on.
 *
 * The "model" here is a deterministic stand-in (rank in-window slots by
 * earliest expected release) so the GxP controls around it can be shown and
 * tested. In CSA terms the model output is never trusted on its own: the
 * planner confirmation gate is the risk control.
 *
 * Specified by specs/spec-scheduler.md
 */

export const SCHEDULER_MODEL_VERSION = 'pmoe-scheduler 2.3.0';

export interface CapacitySlot {
  slotId: string;
  line: string;
  /** UTC, ISO 8601. */
  startAt: string;
  /** UTC, ISO 8601. Expected QA release of a batch made in this slot. */
  expectedReleaseAt: string;
  available: boolean;
}

export interface CapacitySnapshot {
  snapshotId: string;
  capturedAt: string;
  slots: readonly CapacitySlot[];
}

export interface BatchOrder {
  orderId: string;
  therapyId: string;
  /** Target dose window, UTC ISO 8601. */
  doseWindow: { start: string; end: string };
}

export type ProposalStatus = 'PROPOSED' | 'FLAGGED' | 'ACCEPTED' | 'CHANGED' | 'REJECTED';
export type PlannerAction = 'ACCEPT' | 'CHANGE' | 'REJECT';

export interface SlotProposal {
  proposalId: string;
  orderId: string;
  therapyId: string;
  /** Slot proposed by the model, or null when the order is flagged. */
  slotId: string | null;
  expectedReleaseAt: string | null;
  status: ProposalStatus;
  reason: string;
  modelVersion: string;
  snapshotId: string;
}

export interface Booking {
  bookingId: string;
  proposalId: string;
  orderId: string;
  slotId: string;
  plannerId: string;
  bookedAt: string;
}

export interface DecisionLogEntry {
  at: string;
  modelVersion: string;
  snapshotId: string;
  proposalId: string;
  orderId: string;
  proposedSlotId: string | null;
  decision: PlannerAction;
  plannerId: string;
  bookedSlotId: string | null;
  comment?: string;
}

export interface PlannerDecision {
  plannerId: string;
  action: PlannerAction;
  /** Required for CHANGE: the slot the planner chose instead. */
  slotId?: string;
  comment?: string;
}

export interface SchedulerStore {
  proposals: Map<string, SlotProposal>;
  snapshots: Map<string, CapacitySnapshot>;
  bookings: Booking[];
  decisionLog: DecisionLogEntry[];
  nextProposal: number;
  nextBooking: number;
}

export class SchedulingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchedulingError';
  }
}

/**
 * In-memory scheduler store.
 * @nonRegulated: storage infrastructure only.
 */
export function createSchedulerStore(): SchedulerStore {
  return { proposals: new Map(), snapshots: new Map(), bookings: [], decisionLog: [], nextProposal: 1, nextBooking: 1 };
}

/**
 * Proposes a manufacturing slot whose expected release falls within the
 * patient's dose window, picking the earliest such release. If no available
 * slot qualifies the order is flagged for the planner.
 *
 * @itemId:code-propose-slot
 * @itemTitle:"proposeSlot (TypeScript)"
 * @itemFulfills:PMOE-14
 * @itemHasParent:spec-scheduler
 */
export function proposeSlot(store: SchedulerStore, order: BatchOrder, snapshot: CapacitySnapshot): SlotProposal {
  store.snapshots.set(snapshot.snapshotId, snapshot);
  const windowStart = Date.parse(order.doseWindow.start);
  const windowEnd = Date.parse(order.doseWindow.end);
  if (!(windowStart < windowEnd)) throw new SchedulingError(`Order ${order.orderId} has an invalid dose window.`);

  const candidates = snapshot.slots
    .filter((s) => s.available)
    .filter((s) => {
      const release = Date.parse(s.expectedReleaseAt);
      return release >= windowStart && release <= windowEnd;
    })
    .sort((a, b) => Date.parse(a.expectedReleaseAt) - Date.parse(b.expectedReleaseAt) || a.slotId.localeCompare(b.slotId));

  const best = candidates[0];
  const proposal: SlotProposal = {
    proposalId: `PR-${String(store.nextProposal++).padStart(5, '0')}`,
    orderId: order.orderId,
    therapyId: order.therapyId,
    slotId: best ? best.slotId : null,
    expectedReleaseAt: best ? best.expectedReleaseAt : null,
    status: best ? 'PROPOSED' : 'FLAGGED',
    reason: best
      ? `Earliest release within the dose window (${candidates.length} candidate slot(s)).`
      : 'No available slot releases within the dose window. Planner review required.',
    modelVersion: SCHEDULER_MODEL_VERSION,
    snapshotId: snapshot.snapshotId,
  };
  store.proposals.set(proposal.proposalId, proposal);
  return proposal;
}

/**
 * Records the planner's decision on a proposal and, for ACCEPT or CHANGE,
 * books the slot. This is the only path to a booking. Confirmation is
 * idempotent: repeating the decision already recorded (a double-click or a
 * client retry) returns the existing result without booking or logging again,
 * and a different decision on an already decided proposal is refused.
 *
 * @itemId:code-confirm-proposal
 * @itemTitle:"confirmProposal (TypeScript)"
 * @itemFulfills:PMOE-15,PMOE-16
 * @itemHasParent:spec-scheduler
 */
export function confirmProposal(
  store: SchedulerStore,
  proposalId: string,
  decision: PlannerDecision,
  now: Date,
): { proposal: SlotProposal; booking: Booking | null } {
  const proposal = store.proposals.get(proposalId);
  if (!proposal) throw new SchedulingError(`Unknown proposal ${proposalId}.`);
  if (!decision.plannerId) throw new SchedulingError('A planner must be identified to confirm a proposal.');

  if (proposal.status === 'ACCEPTED' || proposal.status === 'CHANGED' || proposal.status === 'REJECTED') {
    const existing = store.bookings.find((b) => b.proposalId === proposalId) ?? null;
    if (isSameDecision(proposal, existing, decision)) return { proposal, booking: existing };
    throw new SchedulingError(`Proposal ${proposalId} was already ${proposal.status.toLowerCase()}; create a new proposal to change the decision.`);
  }

  if (decision.action === 'ACCEPT') {
    if (!proposal.slotId) throw new SchedulingError('A flagged proposal has no slot to accept; change or reject it.');
    proposal.status = 'ACCEPTED';
  } else if (decision.action === 'CHANGE') {
    const snapshot = store.snapshots.get(proposal.snapshotId);
    const slot = snapshot?.slots.find((s) => s.slotId === decision.slotId);
    if (!slot || !slot.available) throw new SchedulingError(`Slot ${decision.slotId} is not available in snapshot ${proposal.snapshotId}.`);
    proposal.status = 'CHANGED';
  } else {
    proposal.status = 'REJECTED';
  }

  const booking = proposal.status === 'REJECTED'
    ? null
    : bookSlot(store, proposalId, decision.action === 'CHANGE' ? decision.slotId! : proposal.slotId!, decision.plannerId, now);

  logDecision(store, proposal, decision, booking, now);
  return { proposal, booking };
}

/**
 * Books a slot for a proposal. Refused unless a planner has accepted or
 * changed the proposal: the AI proposal alone can never book capacity.
 *
 * @itemId:code-book-slot
 * @itemTitle:"bookSlot (TypeScript)"
 * @itemFulfills:PMOE-15
 * @itemHasParent:spec-scheduler
 */
export function bookSlot(store: SchedulerStore, proposalId: string, slotId: string, plannerId: string, now: Date): Booking {
  const proposal = store.proposals.get(proposalId);
  if (!proposal) throw new SchedulingError(`Unknown proposal ${proposalId}.`);
  if (proposal.status !== 'ACCEPTED' && proposal.status !== 'CHANGED') {
    throw new SchedulingError(`Booking refused: proposal ${proposalId} has not been confirmed by a planner.`);
  }
  const existing = store.bookings.find((b) => b.proposalId === proposalId);
  if (existing) return existing;
  const booking: Booking = Object.freeze({
    bookingId: `BK-${String(store.nextBooking++).padStart(5, '0')}`,
    proposalId,
    orderId: proposal.orderId,
    slotId,
    plannerId,
    bookedAt: now.toISOString(),
  });
  store.bookings.push(booking);
  return booking;
}

/**
 * Read-only scheduler decision log.
 *
 * @itemId:code-get-decision-log
 * @itemTitle:"getDecisionLog (TypeScript)"
 * @itemFulfills:PMOE-16
 * @itemHasParent:spec-scheduler
 */
export function getDecisionLog(store: SchedulerStore): readonly DecisionLogEntry[] {
  return Object.freeze(store.decisionLog.slice());
}

function isSameDecision(proposal: SlotProposal, booking: Booking | null, decision: PlannerDecision): boolean {
  if (decision.action === 'ACCEPT') return proposal.status === 'ACCEPTED';
  if (decision.action === 'REJECT') return proposal.status === 'REJECTED';
  return proposal.status === 'CHANGED' && booking?.slotId === decision.slotId;
}

function logDecision(store: SchedulerStore, proposal: SlotProposal, decision: PlannerDecision, booking: Booking | null, now: Date): void {
  store.decisionLog.push(Object.freeze({
    at: now.toISOString(),
    modelVersion: proposal.modelVersion,
    snapshotId: proposal.snapshotId,
    proposalId: proposal.proposalId,
    orderId: proposal.orderId,
    proposedSlotId: proposal.slotId,
    decision: decision.action,
    plannerId: decision.plannerId,
    bookedSlotId: booking ? booking.slotId : null,
    ...(decision.comment ? { comment: decision.comment } : {}),
  }));
}
