---
itemId: spec-sequencing-intake
itemType: Software Item Spec
itemTitle: Sequencing intake - file integrity check and order hold
itemFulfills: {{FR-04}},{{FR-05}}
---

# Sequencing intake - file integrity check and order hold

Sequencing intake receives tumor and normal sequencing and bioinformatics result files from the lab, verifies their integrity against the lab's manifest, and holds the order until both results are accepted.

**GxP impact:** High for the integrity check (controls the risk of corrupted sequencing data driving the wrong design), Medium for the order hold. **Assurance:** scripted OQ for the checksum, unscripted testing for the hold, plus automated unit tests.

## Behavior

1. A sequencing order is opened for a therapy ID in status `AWAITING_RESULTS`.
2. For every result file the service computes the sha256 of the received content and compares it with the checksum in the lab manifest.
3. A file whose checksum does not match, or that is not listed in the manifest, is rejected. The rejection (file, reason, UTC time) is recorded on the order and the order stays in `AWAITING_RESULTS`.
4. An accepted file is recorded with its checksum and acceptance time.
5. The order moves to `RESULTS_ACCEPTED` only when both the tumor and the normal result are accepted.

## Data integrity (ALCOA+)

- Accurate and original: only files that match the lab's manifest checksum are used downstream.
- Complete: rejected files are recorded, not discarded silently.

## Implementation

`src/sequencing-intake.ts` - `openSequencingOrder`, `verifyChecksum`, `receiveResultFile`.

## Verification

`tests/sequencing-intake.test.ts`; manual OQ test "Sequencing file with bad checksum is rejected"; exploratory test "Order hold until both results arrive".
