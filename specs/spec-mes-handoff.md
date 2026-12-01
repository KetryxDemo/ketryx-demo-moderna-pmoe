---
itemId: spec-mes-handoff
itemType: Software Item Spec
itemTitle: MES handoff - idempotent batch send and status reconciliation
itemFulfills: {{FR-11}},{{FR-12}}
---

# MES handoff - idempotent batch send and status reconciliation

The MES handoff sends each confirmed patient batch to the manufacturing execution system and keeps batch status in step with MES events.

**GxP impact:** High for the exactly-once send (controls the risk of a duplicate batch at MES), Low for status reconciliation. **Assurance:** scripted OQ for the send, supplier (vendor) evidence for MES event delivery, plus automated unit tests.

## Behavior

1. Each send carries an idempotency key derived from the batch ID and booking ID (`pmoe:<batchId>:<bookingId>`). The key is the same on every retry and after a restart.
2. On a transient failure (MES unreachable, acknowledgement lost) the send is retried with the same key, up to a configured number of attempts (default 3). MES returns the existing order for a key it has already seen, so a retry never creates a second order.
3. Once a batch is acknowledged it is recorded as `SENT` with the MES order ID; a later send for the same batch is not repeated and returns the existing MES order ID.
4. If every attempt fails, the send is reported as `FAILED` with the last error, and nothing is recorded as sent.
5. MES status events (`IN_PROGRESS`, `COMPLETE`, `FAILED`) update batch status in time order; events older than the current status are ignored, and events for unknown batches are reported as unmatched.
6. Any batch that is not complete or failed and has had no status update for more than 24 hours is flagged as stale.

## Implementation

`src/mes-handoff.ts` - `mesIdempotencyKey`, `sendBatchToMes`, `reconcileMesStatus`. `createInMemoryMes` is a test double for the MES interface.

## Verification

`tests/mes-handoff.test.ts`; manual OQ test "MES send is idempotent under retry".
