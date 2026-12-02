# Planner confirmation is idempotent (no double booking)

Anomaly: PMOE-69 - Scheduler retry can book the same slot twice
Change request: PMOE-71 - Fix double booking on planner confirm

## What changes

- Confirming a proposal that is already decided with the same decision (double-click on Confirm, client retry) returns the existing booking. No second booking and no second decision-log entry are created.
- A different decision on an already decided proposal is refused.
- `bookSlot` never creates a second booking for the same proposal.

## Traceability

- Functional requirement: PMOE-15
- Spec: `spec-scheduler` (behavior 9 added)
- Regression test: `tests/scheduler.test.ts`, tagged `@tests:` PMOE-69 and PMOE-15

## How it was made

Manual defect fix.
