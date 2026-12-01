---
itemId: spec-esignature
itemType: Software Item Spec
itemTitle: Electronic signature service (21 CFR Part 11)
itemFulfills: {{FR-06}},{{FR-14}}
---

# Electronic signature service (21 CFR Part 11)

A shared service used by the design request and QA release modules to apply electronic signatures that meet 21 CFR Part 11 subpart C.

**GxP impact:** High. **Assurance:** scripted OQ tests in the calling modules plus automated unit tests.

## Behavior

1. A signature is applied only after the signer re-authenticates with user ID and credential. Credentials are held as sha256 hashes, never in clear text.
2. The signer must hold the role the signature requires (for example `DESIGN_APPROVER`, `QA_REVIEWER`); otherwise the signature is refused.
3. Each signature shows the signer's full name and ID, the role, the UTC date and time, and the meaning (Approved, Released, Rejected, Placed on hold, Reviewed).
4. Each signature is linked to its record: it stores the record ID and a hash of the record content. A signature cannot be copied onto another record, and it no longer verifies if the signed record changes.
5. Applied signatures are immutable.

## Implementation

`src/esignature.ts` - `applyESignature`, `verifySignatureLink`.

## Verification

`tests/esignature.test.ts`; covered further by the design request and QA disposition tests.
