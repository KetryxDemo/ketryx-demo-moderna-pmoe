import { createHandoffStore, createInMemoryMes, reconcileMesStatus, sendBatchToMes } from '../src/mes-handoff';
import { at, iso } from './fixtures';

const batch = { batchId: 'B-1', bookingId: 'BK-00001', therapyId: 'TX-000001-8', slotId: 'S-B' };

describe('Confirmed batches are sent to MES exactly once @tests:{{FR-11}} @tests:spec-mes-handoff', () => {
  it('creates exactly one MES order when the acknowledgement is lost and the engine retries', () => {
    const store = createHandoffStore();
    const mes = createInMemoryMes({ dropAckAfterReceive: 1 });
    const result = sendBatchToMes(store, mes.client, batch, at(0));
    expect(result).toMatchObject({ outcome: 'SENT', attempts: 2 });
    expect(mes.orders()).toHaveLength(1);
  });

  it('retries when MES is unreachable and still creates one order', () => {
    const store = createHandoffStore();
    const mes = createInMemoryMes({ failBeforeReceive: 2 });
    expect(sendBatchToMes(store, mes.client, batch, at(0))).toMatchObject({ outcome: 'SENT', attempts: 3 });
    expect(mes.orders()).toHaveLength(1);
  });

  it('does not resend a batch that MES already acknowledged', () => {
    const store = createHandoffStore();
    const mes = createInMemoryMes();
    const first = sendBatchToMes(store, mes.client, batch, at(0));
    const second = sendBatchToMes(store, mes.client, batch, at(1));
    expect(second).toEqual({ outcome: 'ALREADY_SENT', mesOrderId: first.mesOrderId, attempts: 0 });
    expect(mes.orders()).toHaveLength(1);
  });

  it('uses the same idempotency key after a failed send is retried later', () => {
    const mes = createInMemoryMes({ dropAckAfterReceive: 3 });
    const store = createHandoffStore();
    expect(sendBatchToMes(store, mes.client, batch, at(0)).outcome).toBe('FAILED');
    expect(sendBatchToMes(store, mes.client, batch, at(1)).outcome).toBe('SENT');
    expect(mes.orders()).toHaveLength(1);
  });
});

describe('Batch record status is reconciled from MES @tests:{{FR-12}} @tests:spec-mes-handoff', () => {
  it('applies MES events in time order and ignores stale ones', () => {
    const store = createHandoffStore();
    sendBatchToMes(store, createInMemoryMes().client, batch, at(0));
    const r = reconcileMesStatus(store, [
      { batchId: 'B-1', status: 'COMPLETE', at: iso(30) },
      { batchId: 'B-1', status: 'IN_PROGRESS', at: iso(2) },
      { batchId: 'B-404', status: 'IN_PROGRESS', at: iso(3) },
    ], at(31));
    expect(store.status.get('B-1')!.status).toBe('COMPLETE');
    expect(r.unmatched).toEqual(['B-404']);
  });

  it('flags a batch with no status update for more than 24 hours', () => {
    const store = createHandoffStore();
    sendBatchToMes(store, createInMemoryMes().client, batch, at(0));
    expect(reconcileMesStatus(store, [], at(24)).stale).toEqual([]);
    expect(reconcileMesStatus(store, [], at(25)).stale).toEqual(['B-1']);
  });
});
