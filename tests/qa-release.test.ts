import { checkDoseTiming, createReleaseStore, createShipment, currentDisposition, recordDisposition, ShipmentBlockedError } from '../src/qa-release';
import { at, directory, iso, T0 } from './fixtures';

const qa = { userId: 'qreviewer', credential: 'qa-pass-1' };
const ship = { batchId: 'B-1', siteId: 'SITE-01', expectedDeliveryAt: iso(48) };

describe('Shipment is blocked for batches not released by QA @tests:{{FR-13}} @tests:spec-qa-release', () => {
  it('blocks shipment of a batch with no disposition', () => {
    expect(() => createShipment(createReleaseStore(), ship, T0)).toThrow(ShipmentBlockedError);
  });

  it('blocks shipment of a batch on hold, and allows it after QA release', () => {
    const store = createReleaseStore();
    recordDisposition(store, directory, { batchId: 'B-1', disposition: 'ON_HOLD', reason: 'Pending sterility result' }, qa, T0);
    expect(() => createShipment(store, ship, at(1))).toThrow(/ON_HOLD, not RELEASED/);

    recordDisposition(store, directory, { batchId: 'B-1', disposition: 'RELEASED', reason: 'Sterility passed' }, qa, at(2));
    expect(createShipment(store, ship, at(3))).toMatchObject({ batchId: 'B-1', siteId: 'SITE-01' });
  });

  it('blocks shipment of a rejected batch', () => {
    const store = createReleaseStore();
    recordDisposition(store, directory, { batchId: 'B-1', disposition: 'REJECTED', reason: 'Out of specification' }, qa, T0);
    expect(() => createShipment(store, ship, at(1))).toThrow(/REJECTED/);
  });

  it('blocks shipment when the release record no longer matches its signature', () => {
    const store = createReleaseStore();
    recordDisposition(store, directory, { batchId: 'B-1', disposition: 'RELEASED', reason: 'ok' }, qa, T0);
    // Simulate tampering with the stored record (bypassing the freeze).
    store.dispositions[0] = { ...store.dispositions[0], reason: 'changed after signing' };
    expect(() => createShipment(store, ship, at(1))).toThrow(/signature/);
  });
});

describe('QA disposition is recorded with reason and e-signature @tests:{{FR-14}} @tests:spec-qa-release', () => {
  it('records disposition, reason, reviewer, time and signature meaning', () => {
    const store = createReleaseStore();
    const rec = recordDisposition(store, directory, { batchId: 'B-1', disposition: 'REJECTED', reason: 'Out of specification' }, qa, T0);
    expect(rec).toMatchObject({ batchId: 'B-1', disposition: 'REJECTED', reason: 'Out of specification', recordedAt: '2026-03-02T09:00:00.000Z' });
    expect(rec.signature).toMatchObject({ signerName: 'Quinn Reviewer', meaning: 'Rejected', role: 'QA_REVIEWER' });
  });

  it('requires a reason', () => {
    expect(() => recordDisposition(createReleaseStore(), directory, { batchId: 'B-1', disposition: 'RELEASED', reason: '  ' }, qa, T0)).toThrow(/reason/);
  });

  it('requires a QA reviewer signature', () => {
    expect(() =>
      recordDisposition(createReleaseStore(), directory, { batchId: 'B-1', disposition: 'RELEASED', reason: 'ok' }, { userId: 'dapprover', credential: 'design-pass-1' }, T0),
    ).toThrow(/QA_REVIEWER/);
  });

  it('keeps every disposition in the audit trail, with the latest as current', () => {
    const store = createReleaseStore();
    recordDisposition(store, directory, { batchId: 'B-1', disposition: 'ON_HOLD', reason: 'Pending' }, qa, T0);
    recordDisposition(store, directory, { batchId: 'B-1', disposition: 'RELEASED', reason: 'Passed' }, qa, at(1));
    expect(store.dispositions.map((d) => d.disposition)).toEqual(['ON_HOLD', 'RELEASED']);
    expect(currentDisposition(store, 'B-1')!.disposition).toBe('RELEASED');
    expect(Object.isFrozen(store.dispositions[0])).toBe(true);
  });
});

describe('Shipment and dose timing are tracked @tests:{{FR-15}} @tests:spec-qa-release', () => {
  const window = { start: iso(24), end: iso(72) };

  it('raises a site alert when expected delivery is after the dose window', () => {
    const store = createReleaseStore();
    recordDisposition(store, directory, { batchId: 'B-1', disposition: 'RELEASED', reason: 'ok' }, qa, T0);
    const late = createShipment(store, { ...ship, expectedDeliveryAt: iso(80) }, at(1));
    expect(checkDoseTiming(late, window)).toMatchObject({ siteId: 'SITE-01', message: expect.stringMatching(/after the dose window/) });
  });

  it('raises no alert when delivery is inside the window', () => {
    const store = createReleaseStore();
    recordDisposition(store, directory, { batchId: 'B-1', disposition: 'RELEASED', reason: 'ok' }, qa, T0);
    expect(checkDoseTiming(createShipment(store, ship, at(1)), window)).toBeNull();
  });
});
