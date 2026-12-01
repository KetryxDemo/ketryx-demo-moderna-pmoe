# Scheduler keeps a 48-hour buffer before the end of the dose window

Change request: {{CR-1}} - Tighten the dose-window rule in the AI scheduler

## What changes

- The AI scheduler only proposes a manufacturing slot whose expected release is at least 48 hours before the patient's dose window closes (`DOSE_WINDOW_END_BUFFER_HOURS`).
- An order with no slot meeting the buffer is flagged for the planner instead of getting a late proposal.
- The scheduler spec (`spec-scheduler`) and its tests are updated to match.

## Traceability

- Functional requirements: {{FR-08}} (acceptance criterion changes), {{FR-09}} (more proposals reach the planner flagged)
- Spec: `spec-scheduler`
- Automated tests: `tests/scheduler.test.ts` (`@tests:` {{FR-08}})

## How it was made

AI-assisted change, written with Claude Code and reviewed by the developer.
