---
itemId: spec-qa-release
itemType: Software Item Spec
itemTitle: QA release - disposition e-signature, shipment block and dose timing
itemFulfills: {{FR-13}},{{FR-14}},{{FR-15}}
---

# QA release - disposition e-signature, shipment block and dose timing

QA release records QA's disposition of each batch, blocks shipment of anything not released, and alerts the clinical site when delivery would miss the dose window.

**GxP impact:** High for disposition and the shipment block (controls the risk of shipping an unreleased batch), Low for dose-timing alerts. **Assurance:** scripted OQ tests for disposition and shipment block, ad hoc testing for alerts, plus automated unit tests.

## Behavior

1. QA records a disposition of `RELEASED`, `REJECTED` or `ON_HOLD` for a batch with a non-empty reason.
2. Every disposition is signed with a 21 CFR Part 11 e-signature (see `spec-esignature`) by a user holding the `QA_REVIEWER` role. The signature meaning follows the disposition: Released, Rejected, Placed on hold.
3. Dispositions are appended to the batch's audit trail and never overwritten. The latest disposition is the current one.
4. A shipment can be created only when the batch's current disposition is `RELEASED` and its signature still matches the disposition record. Otherwise the shipment is blocked, including for batches with no disposition yet.
5. For each shipment, the expected delivery time is checked against the patient's dose window. If it falls before or after the window, an alert is raised for the clinical site.

## Implementation

`src/qa-release.ts` - `recordDisposition`, `currentDisposition`, `createShipment`, `checkDoseTiming`.

## Verification

`tests/qa-release.test.ts`; manual OQ tests "Shipment blocked unless QA released" and "QA disposition records reason and e-signature"; ad hoc test "Site alert when delivery misses the dose window".
