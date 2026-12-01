import { ChainOfIdentityError, createCustodyStore, getCustodyLog, recordHandoff, registerSample } from '../src/custody';
import { at, T0 } from './fixtures';

function setup() {
  const store = createCustodyStore();
  registerSample(store, { barcode: 'BC-1001', therapyId: 'TX-000001-8', type: 'TUMOR' }, { userId: 'intake1', location: 'Site 01 intake' }, T0);
  registerSample(store, { barcode: 'BC-2002', therapyId: 'TX-000002-6', type: 'TUMOR' }, { userId: 'intake1', location: 'Site 01 intake' }, T0);
  return store;
}

describe('Chain of identity is verified at every sample handoff @tests:{{FR-02}} @tests:spec-custody', () => {
  it('allows a handoff when the scanned therapy ID matches the sample', () => {
    const store = setup();
    const event = recordHandoff(store, { sampleBarcode: 'BC-1001', therapyId: 'TX-000001-8', userId: 'courier7', location: 'Lab receiving' }, at(2));
    expect(event.type).toBe('HANDOFF');
  });

  it('blocks a handoff when the barcode is bound to a different therapy ID, and logs the attempt', () => {
    const store = setup();
    expect(() =>
      recordHandoff(store, { sampleBarcode: 'BC-2002', therapyId: 'TX-000001-8', userId: 'courier7', location: 'Lab receiving' }, at(2)),
    ).toThrow(ChainOfIdentityError);
    const last = getCustodyLog(store, 'BC-2002').at(-1)!;
    expect(last.type).toBe('HANDOFF_BLOCKED');
    expect(last.detail).toBe('bound to TX-000002-6');
  });

  it('blocks a handoff for an unknown sample barcode', () => {
    const store = setup();
    expect(() =>
      recordHandoff(store, { sampleBarcode: 'BC-9999', therapyId: 'TX-000001-8', userId: 'courier7', location: 'Lab receiving' }, at(2)),
    ).toThrow(/Chain of identity mismatch/);
  });

  it('refuses to register the same barcode twice', () => {
    const store = setup();
    expect(() => registerSample(store, { barcode: 'BC-1001', therapyId: 'TX-000002-6', type: 'NORMAL' }, { userId: 'intake1', location: 'x' }, T0)).toThrow(/already registered/);
  });
});

describe('Custody events are recorded with UTC time and user in an append-only log @tests:{{FR-03}} @tests:spec-custody', () => {
  it('records time (UTC), user, location and sample ID for each event', () => {
    const store = setup();
    recordHandoff(store, { sampleBarcode: 'BC-1001', therapyId: 'TX-000001-8', userId: 'courier7', location: 'Lab receiving' }, new Date('2026-03-02T14:30:00-05:00'));
    const handoff = getCustodyLog(store, 'BC-1001').at(-1)!;
    expect(handoff).toMatchObject({ userId: 'courier7', location: 'Lab receiving', sampleBarcode: 'BC-1001' });
    expect(handoff.timestamp).toBe('2026-03-02T19:30:00.000Z');
  });

  it('does not allow log entries to be edited or the log to be rewritten', () => {
    const store = setup();
    const log = getCustodyLog(store);
    expect(() => { (log[0] as { userId: string }).userId = 'someone-else'; }).toThrow(TypeError);
    expect(() => { (log as unknown as unknown[]).pop(); }).toThrow(TypeError);
    expect(getCustodyLog(store)).toHaveLength(2);
  });

  it('numbers events in the order they happened', () => {
    const store = setup();
    recordHandoff(store, { sampleBarcode: 'BC-1001', therapyId: 'TX-000001-8', userId: 'courier7', location: 'Lab receiving' }, at(1));
    expect(getCustodyLog(store).map((e) => e.seq)).toEqual([1, 2, 3]);
  });
});
