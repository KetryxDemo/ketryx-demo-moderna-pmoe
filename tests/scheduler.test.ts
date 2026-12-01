import {
  BatchOrder,
  bookSlot,
  CapacitySnapshot,
  confirmProposal,
  createSchedulerStore,
  getDecisionLog,
  proposeSlot,
  SCHEDULER_MODEL_VERSION,
} from '../src/scheduler';
import { at, iso } from './fixtures';

const day = (n: number) => iso(24 * n);

const order: BatchOrder = { orderId: 'ORD-1', therapyId: 'TX-000001-8', doseWindow: { start: day(28), end: day(35) } };

function snapshot(slots: Array<[id: string, releaseDay: number, available?: boolean]>): CapacitySnapshot {
  return {
    snapshotId: 'CAP-2026-03-02T09',
    capturedAt: day(0),
    slots: slots.map(([slotId, releaseDay, available = true]) => ({
      slotId,
      line: 'Line 2',
      startAt: day(releaseDay - 25),
      expectedReleaseAt: day(releaseDay),
      available,
    })),
  };
}

const capacity = snapshot([
  ['S-A', 27],
  ['S-C', 29, false],
  ['S-B', 30],
  ['S-E', 32],
]);

describe('AI scheduler proposes a batch slot within the target dose window @tests:PMOE-14 @tests:spec-scheduler', () => {
  it('proposes the earliest available slot whose expected release is inside the window', () => {
    const p = proposeSlot(createSchedulerStore(), order, capacity);
    expect(p.status).toBe('PROPOSED');
    expect(p.slotId).toBe('S-B');
    expect(p.reason).toMatch(/2 candidate slot/);
  });

  it('never proposes a slot that releases before the window or is unavailable', () => {
    const p = proposeSlot(createSchedulerStore(), order, snapshot([['S-A', 27], ['S-C', 29, false]]));
    expect(p.slotId).toBeNull();
  });

  it('flags the order for the planner when no slot fits the window', () => {
    const p = proposeSlot(createSchedulerStore(), order, snapshot([['S-A', 27], ['S-Z', 40]]));
    expect(p.status).toBe('FLAGGED');
    expect(p.reason).toMatch(/Planner review required/);
  });

  it('accepts a slot whose expected release is on the last day of the window', () => {
    const p = proposeSlot(createSchedulerStore(), order, snapshot([['S-D', 35]]));
    expect(p.status).toBe('PROPOSED');
    expect(p.slotId).toBe('S-D');
  });

  it('records the model version and capacity snapshot on every proposal', () => {
    const p = proposeSlot(createSchedulerStore(), order, capacity);
    expect(p.modelVersion).toBe(SCHEDULER_MODEL_VERSION);
    expect(p.snapshotId).toBe('CAP-2026-03-02T09');
  });
});

describe('Planner confirms every AI proposal before booking @tests:PMOE-15 @tests:spec-scheduler', () => {
  it('refuses to book a slot from an unconfirmed AI proposal', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    expect(() => bookSlot(store, p.proposalId, p.slotId!, 'planner1', at(1))).toThrow(/not been confirmed by a planner/);
    expect(store.bookings).toHaveLength(0);
  });

  it('books the proposed slot when the planner accepts', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    const { booking } = confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'ACCEPT' }, at(1));
    expect(booking).toMatchObject({ slotId: 'S-B', plannerId: 'planner1', orderId: 'ORD-1' });
  });

  it('books the planner-chosen slot when the planner changes the proposal', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    const { booking, proposal } = confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'CHANGE', slotId: 'S-E' }, at(1));
    expect(proposal.status).toBe('CHANGED');
    expect(booking!.slotId).toBe('S-E');
  });

  it('refuses a change to a slot that is not available in the snapshot', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    expect(() => confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'CHANGE', slotId: 'S-C' }, at(1))).toThrow(/not available/);
  });

  it('books nothing when the planner rejects', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    const { booking } = confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'REJECT', comment: 'Line 2 maintenance' }, at(1));
    expect(booking).toBeNull();
    expect(store.bookings).toHaveLength(0);
  });

  it('does not let a planner accept a flagged proposal that has no slot', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, snapshot([['S-Z', 40]]));
    expect(() => confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'ACCEPT' }, at(1))).toThrow(/change or reject/);
  });
});

describe('Scheduler model version and planner decision are logged @tests:PMOE-16 @tests:spec-scheduler', () => {
  it('logs model version, snapshot, proposal and planner decision for every booking', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'CHANGE', slotId: 'S-E', comment: 'Keep Line 2 free' }, at(1));
    expect(getDecisionLog(store)).toEqual([
      {
        at: at(1).toISOString(),
        modelVersion: SCHEDULER_MODEL_VERSION,
        snapshotId: 'CAP-2026-03-02T09',
        proposalId: p.proposalId,
        orderId: 'ORD-1',
        proposedSlotId: 'S-B',
        decision: 'CHANGE',
        plannerId: 'planner1',
        bookedSlotId: 'S-E',
        comment: 'Keep Line 2 free',
      },
    ]);
  });

  it('logs rejections too, and the log cannot be edited', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'REJECT' }, at(1));
    const log = getDecisionLog(store);
    expect(log[0]).toMatchObject({ decision: 'REJECT', bookedSlotId: null });
    expect(() => { (log[0] as { plannerId: string }).plannerId = 'x'; }).toThrow(TypeError);
  });
});

describe('Regression: a repeated planner confirmation books only once @tests:{{AN-2}} @tests:{{FR-09}} @tests:spec-scheduler', () => {
  it('creates one booking and one log entry when the planner double-clicks Confirm', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    const first = confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'ACCEPT' }, at(1));
    const second = confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'ACCEPT' }, at(1));
    expect(store.bookings).toHaveLength(1);
    expect(second.booking).toEqual(first.booking);
    expect(getDecisionLog(store)).toHaveLength(1);
  });

  it('returns the existing booking when the same change is confirmed twice', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'CHANGE', slotId: 'S-E' }, at(1));
    const again = confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'CHANGE', slotId: 'S-E' }, at(2));
    expect(again.booking!.slotId).toBe('S-E');
    expect(store.bookings).toHaveLength(1);
  });

  it('refuses a conflicting second decision on an already decided proposal', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'ACCEPT' }, at(1));
    expect(() => confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'CHANGE', slotId: 'S-E' }, at(2))).toThrow(/already accepted/);
    expect(() => confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'REJECT' }, at(2))).toThrow(/already accepted/);
    expect(store.bookings).toHaveLength(1);
  });

  it('never creates a second booking for a proposal through bookSlot', () => {
    const store = createSchedulerStore();
    const p = proposeSlot(store, order, capacity);
    const { booking } = confirmProposal(store, p.proposalId, { plannerId: 'planner1', action: 'ACCEPT' }, at(1));
    expect(bookSlot(store, p.proposalId, 'S-B', 'planner1', at(2))).toEqual(booking);
    expect(store.bookings).toHaveLength(1);
  });
});
