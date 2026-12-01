---
itemId: spec-enrollment
itemType: Software Item Spec
itemTitle: Enrollment service - pseudonymous therapy ID
itemFulfills: {{FR-01}}
---

# Enrollment service - pseudonymous therapy ID

The enrollment service registers a patient enrolled by a clinical site and issues the pseudonymous therapy ID that every other PMOE module uses. Direct patient identifiers never leave this service.

**GxP impact:** High. Chain of identity starts here; this controls the risk of a sample mix-up. **Assurance:** scripted OQ test plus automated unit tests.

## Behavior

1. Enrollment requires a site ID and complete direct identifiers (full name, date of birth, site subject ID); otherwise it is refused.
2. The service issues a therapy ID of the form `TX-nnnnnn-c`, where `nnnnnn` is a strictly increasing sequence and `c` is a Luhn check digit.
3. A therapy ID is never reissued. Retiring an ID (for example after consent is withdrawn) keeps it reserved; the sequence never goes back.
4. Direct identifiers are stored only in the enrollment identity vault, keyed by therapy ID. The enrollment record returned to callers holds only therapy ID, site ID and enrollment time (UTC).
5. Any module can check that a therapy ID is well formed (format and check digit) before binding it to a sample.

## Data integrity (ALCOA+)

- Attributable: the site ID is recorded with every enrollment.
- Contemporaneous: enrollment time is stamped in UTC at the moment of enrollment.
- Original and enduring: issued and retired IDs are kept for the life of the system.

## Implementation

`src/enrollment.ts` - `enrollPatient`, `retireTherapyId`, `isWellFormedTherapyId`.

## Verification

`tests/enrollment.test.ts`; manual OQ test "Therapy ID is unique and never reused".
