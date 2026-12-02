---
itemId: spec-scheduler
itemType: Software Item Spec
itemTitle: AI batch scheduler - slot proposal, planner confirmation and decision log
itemFulfills: PMOE-14,PMOE-15,PMOE-16
---

# AI batch scheduler - slot proposal, planner confirmation and decision log

The AI batch scheduler proposes a manufacturing slot for each patient batch from a real-time capacity snapshot and the patient's target dose window. A planner confirms every proposal before anything is booked.

**GxP impact:** High for the confirmation gate (controls the risk of the AI scheduler missing the dose window), Medium for the proposal and the decision log. **Assurance (CSA):** the model is an AI component, so its output is never trusted on its own. The planner confirmation gate is the risk control and gets scripted OQ testing; proposal quality gets unscripted testing across varied capacity snapshots; the decision log gets ad hoc review. Automated unit tests cover all three.

## Behavior

### Slot proposal

1. Inputs: the batch order (order ID, therapy ID, target dose window start and end in UTC) and a capacity snapshot (snapshot ID, capture time, slots with line, start time, expected release time and availability).
2. A slot qualifies when it is available and its expected release time falls within the dose window (window start <= expected release <= window end).
3. The scheduler proposes the qualifying slot with the earliest expected release (ties broken by slot ID) and states how many slots qualified.
4. When no slot qualifies, the order is `FLAGGED` for the planner with no proposed slot.
5. Every proposal records the scheduler model version and the capacity snapshot ID.

### Planner confirmation

6. No slot is booked from a proposal alone. Booking is refused unless a planner has confirmed the proposal.
7. The planner can ACCEPT the proposed slot, CHANGE it to another available slot in the same snapshot, or REJECT it. A flagged proposal can only be changed or rejected.
8. ACCEPT and CHANGE book the slot; REJECT books nothing.
9. Confirmation is idempotent. Repeating the decision already recorded for a proposal (for example a double-click on Confirm, or a client retry) returns the existing booking and creates no second booking and no second log entry. A different decision on a proposal that has already been decided is refused; the planner must work from a new proposal. A proposal never has more than one booking.

### Decision log

10. Every planner decision is logged with UTC time, model version, snapshot ID, proposal ID, order ID, proposed slot, decision, planner ID and booked slot (if any). The log is append-only.

## Implementation

`src/scheduler.ts` - `proposeSlot`, `confirmProposal`, `bookSlot`, `getDecisionLog`.

## Verification

`tests/scheduler.test.ts`; manual OQ test "No booking without planner confirmation"; exploratory test "Scheduler proposals against the dose window"; ad hoc test "Scheduler decision log spot check".
