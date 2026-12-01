# PMOE - Personalized Medicine Orchestration Engine

A small TypeScript service used to demo how [Ketryx](https://www.ketryx.com/platform) keeps a **GxP computerized system** in a validated state while it changes. Validation follows CSV, using the FDA's risk-based Computer Software Assurance (CSA) approach.

> **PMOE is illustrative.** It is a made-up system, modelled loosely on publicly described individualized-therapy workflows. It contains no customer data, no customer-internal design, and talks to no external services: every store is in memory.

## What the engine does

PMOE routes one patient's individualized therapy from enrollment to shipment. Each module maps to one use case and a handful of functional requirements. The requirements live in Jira and Ketryx (project key `PMOE`), not in this repo.

| Module | Code | Spec (Ketryx git item) | Functional requirements | Automated tests |
|---|---|---|---|---|
| Patient enrollment | `src/enrollment.ts` | `spec-enrollment` | FR-01 | `tests/enrollment.test.ts` |
| Chain of identity and custody | `src/custody.ts` | `spec-custody` | FR-02, FR-03 | `tests/custody.test.ts` |
| Sequencing intake | `src/sequencing-intake.ts` | `spec-sequencing-intake` | FR-04, FR-05 | `tests/sequencing-intake.test.ts` |
| Neoantigen design request | `src/design-request.ts` | `spec-design-request` | FR-06, FR-07 | `tests/design-request.test.ts` |
| AI batch scheduler | `src/scheduler.ts` | `spec-scheduler` | FR-08, FR-09, FR-10 | `tests/scheduler.test.ts` |
| MES batch handoff | `src/mes-handoff.ts` | `spec-mes-handoff` | FR-11, FR-12 | `tests/mes-handoff.test.ts` |
| QA disposition and release | `src/qa-release.ts` | `spec-qa-release` | FR-13, FR-14, FR-15 | `tests/qa-release.test.ts` |
| Electronic signatures (shared) | `src/esignature.ts` | `spec-esignature` | FR-06, FR-14 | `tests/esignature.test.ts` |

The AI batch scheduler is the CSA story: the model only *proposes* a slot. A planner must confirm every proposal before anything is booked, and every decision is logged with the model version and capacity snapshot. That confirmation gate is the risk control, so it gets the deepest (scripted) testing.

## How traceability works

```
Use case (Jira)                     URS
  └─ Functional requirement (Jira)  FRS: GxP impact + CSA assurance activity
       ├─ Spec  specs/*.md          Software Item Spec, itemFulfills -> requirement
       │    └─ Code  src/*.ts       @itemId / @itemFulfills / @itemHasParent JSDoc
       ├─ Test case (Ketryx)        manual OQ / exploratory / ad hoc
       ├─ Automated test            tests/*.test.ts, @tests:<requirement> in the name
       └─ Risk (Ketryx)             IS_RISK_CONTROLLED_BY -> requirement
```

- **Specs** are Ketryx git-based items. The front matter sets the item:

  ```markdown
  ---
  itemId: spec-scheduler
  itemType: Software Item Spec
  itemTitle: AI batch scheduler - slot proposal, planner confirmation and decision log
  itemFulfills: PMOE-14,PMOE-15,PMOE-16
  ---
  ```

- **Code**: each exported GxP function carries JSDoc tags, so Ketryx shows it as a function-level item under its spec:

  ```ts
  /**
   * @itemId:code-propose-slot
   * @itemTitle:"proposeSlot (TypeScript)"
   * @itemFulfills:PMOE-14
   * @itemHasParent:spec-scheduler
   */
  ```

  In-memory store factories and test doubles are marked `@nonRegulated`, so the traceability gate knows they are untraced on purpose.

- **Tests**: every `describe()` title carries `@tests:<requirement>` (and `@tests:spec-<module>`). Jest writes JUnit XML, CI reports it to Ketryx, and Ketryx links each result to the requirement it verifies.

`ketryx.json` tells Ketryx to scan `specs/`, `src/` and `tests/`.

## ID placeholders

The Ketryx items do not exist when the repo is first built, so every requirement, anomaly or change-request reference is written as a placeholder, for example `{{FR-08}}`, `{{AN-2}}` or `{{CR-1}}`. Fill them once the items exist:

```bash
# map.json: { "FR-08": "PMOE-14", ... } or the seeding output { "FR-08": { "id": "KXITM...", "jiraKey": "PMOE-14" } }
node scripts/fill-ids.mjs map.json --dry-run     # preview
node scripts/fill-ids.mjs map.json               # replace across the repo
node scripts/fill-ids.mjs --check                # exit 1 if any placeholder is left
```

For object values the script uses `jiraKey`, then `key`, then `id` (override with `--field id`). See `scripts/ids.example.json`. README.md and the script itself are skipped.

The traceability gate rejects unfilled placeholders, so fill them before pushing. With the demo branches already cut:

```bash
git checkout main && node scripts/fill-ids.mjs map.json && git commit -am "Fill Ketryx item ids"
for b in feature/cr-1-dose-window-buffer fix/an-2-idempotent-confirm; do
  git checkout "$b" && git rebase main \
    && node scripts/fill-ids.mjs map.json && git commit -am "Fill Ketryx item ids" || true
done
```

(The second fill on each branch picks up ids the branch itself adds, such as `{{AN-2}}` and `{{CR-1}}`. Commit messages are not rewritten.)

## CI and pull-request workflows

| Workflow | Trigger | What it does |
|---|---|---|
| `cicd.yml` (CI/CD Build) | push, PR | `npm ci`, type check, Jest with JUnit and coverage; reports test results (`ci-jest`) and an SPDX SBOM (`ci-sbom`) to Ketryx with `Ketryx/ketryx-github-action@v1`; advisory Ketryx release-status check on PRs. |
| `ketryx-traceability-gate.yml` | every PR | Blocking. Stage 1 lints every touched file in `src/`, `specs/`, `tests/` for trace tags that resolve (`.github/scripts/trace-gate.mjs`). Stage 2 pins a hidden Ketryx version to the PR head and checks each touched item landed with a trace to a functional requirement and test coverage. Posts one sticky comment. |
| `ketryx-change-impact.yml` | every PR | Advisory. Claude walks the Ketryx MCP from the diff and posts one comment: GxP impact, impacted functional requirements and test cases, risks, Part 11 / ALCOA+ effect, CSA testing to repeat, validation documents to regenerate, and whether a change request is needed. |
| `claude-pr-review.yml` | `claude-review` label | On-demand code review with Ketryx context (requirement coverage, data integrity, broken traces). |

Required repository settings:

| Kind | Name | Value |
|---|---|---|
| Variable | `KETRYX_URL` | e.g. `https://demo.ketryx.com` (no trailing slash) |
| Variable | `KETRYX_PROJECT` | Ketryx project id (`KXPRJ...`) |
| Secret | `KETRYX_API_KEY` | Ketryx API key for the project |
| Secret | `ANTHROPIC_API_KEY` | for the two Claude workflows |

`.github/mcp-config.json` points Claude at `${KETRYX_URL}/api/mcp`.

## The two demo pull requests

Both land in version 1.1 and run through the same gate and impact check.

1. **`feature/cr-1-dose-window-buffer`** - the *AI-assisted* change (change request CR-1). Clinical operations asked for a 48-hour buffer before the end of the dose window. The scheduler now only proposes slots whose expected release is at least 48 hours before the window closes. The change updates `src/scheduler.ts`, the scheduler spec text and the scheduler tests. Expect the change-impact comment to flag FR-08 (acceptance criterion changes), FR-09, and their test cases.
2. **`fix/an-2-idempotent-confirm`** - the *manual* defect fix (anomaly AN-2, change request CR-2). A double-click on Confirm could book the same slot twice. Planner confirmation is now idempotent: repeating the same decision returns the existing booking, and a conflicting second decision is refused. Adds a regression test tagged `@tests:` to the anomaly.

Each branch has a `change-notes/*.md` file to use as the PR description.

## Run locally

```bash
npm ci
npm test            # Jest
npm run test:ci     # Jest with JUnit (test-results/jest-junit.xml) and lcov coverage
npm run typecheck
```

Node 20 or later.
