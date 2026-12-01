---
itemId: spec-design-request
itemType: Software Item Spec
itemTitle: Design request - version, approval e-signature and lock
itemFulfills: {{FR-06}},{{FR-07}}
---

# Design request - version, approval e-signature and lock

The design request turns the selected neoantigen design into a manufacturing request. It records the design version and the approver's electronic signature, and locks the request once approved.

**GxP impact:** High (controls the risk of an unapproved design change reaching manufacturing). **Assurance:** scripted OQ tests plus automated unit tests.

## Behavior

1. A design request is created as a `DRAFT` with therapy ID, construct ID, design version and neoantigen count (1 to 34). Incomplete content is refused.
2. A draft is released to manufacturing only through approval, which requires a 21 CFR Part 11 e-signature (see `spec-esignature`) by a user holding the `DESIGN_APPROVER` role, with meaning "Approved". Without a valid signature the request stays a draft.
3. The approval records the design version (inside the signed content), the signer's name and ID, the UTC time and the meaning, and binds the signature to the request content.
4. An approved request is locked. Edits never change it: they create a new `DRAFT` revision that references the approved one (`supersedes`) and needs its own approval. When the new revision is approved, the previous one becomes `SUPERSEDED`.
5. Manufacturing accepts a design only when the request is `APPROVED` and its signature still matches its content.

## Implementation

`src/design-request.ts` - `createDesignRequest`, `approveDesignRequest`, `editDesignRequest`, `isReleasableToManufacturing`.

## Verification

`tests/design-request.test.ts`; manual OQ tests "Design release requires approver e-signature" and "Approved design request cannot be edited".
