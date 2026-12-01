---
itemId: spec-custody
itemType: Software Item Spec
itemTitle: Custody service - chain of identity check and custody log
itemFulfills: {{FR-02}},{{FR-03}}
---

# Custody service - chain of identity check and custody log

The custody service tracks every tumor and normal sample from intake to storage. It enforces chain of identity at each handoff and keeps an append-only chain of custody log.

**GxP impact:** High for the identity check (controls the risk of a sample mix-up), Medium for the custody log. **Assurance:** scripted OQ for the identity check, unscripted testing for log completeness, plus automated unit tests.

## Behavior

1. A sample is registered once, binding its barcode to exactly one therapy ID. Registering the same barcode again is refused.
2. A custody handoff requires a scan of the sample barcode and the therapy ID. The handoff goes through only when the scanned therapy ID equals the therapy ID bound at registration.
3. When the barcode is unknown or bound to a different therapy ID, the handoff is blocked with a chain-of-identity error, and the blocked attempt is itself logged.
4. Every custody event (registration, handoff, blocked handoff) is appended to the custody log with sequence number, sample ID, therapy ID, user, location and a UTC timestamp (ISO 8601, `Z` suffix).
5. The log is append-only. Entries are immutable once written; readers get a read-only view, optionally filtered to one sample.

## Data integrity (ALCOA+)

- Attributable: every event carries the user and location; events without them are refused.
- Contemporaneous and consistent: timestamps are UTC, whatever the site's local time zone.
- Original and complete: events are never edited or deleted; blocked attempts are kept.

## Implementation

`src/custody.ts` - `registerSample`, `recordHandoff`, `appendCustodyEvent`, `getCustodyLog`.

## Verification

`tests/custody.test.ts`; manual OQ test "Handoff is blocked on therapy ID / barcode mismatch"; exploratory test "Custody log completeness".
