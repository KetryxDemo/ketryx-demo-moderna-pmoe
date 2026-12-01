// Shared test fixtures. Not a test file: carries no Ketryx trace tags.
import { createSignerDirectory } from '../src/esignature';

export const T0 = new Date('2026-03-02T09:00:00Z');

/** T0 plus the given number of hours. */
export function at(hours: number): Date {
  return new Date(T0.getTime() + hours * 3600_000);
}

export function iso(hours: number): string {
  return at(hours).toISOString();
}

export const directory = createSignerDirectory([
  { userId: 'dapprover', fullName: 'Dana Approver', roles: ['DESIGN_APPROVER'], credential: 'design-pass-1' },
  { userId: 'qreviewer', fullName: 'Quinn Reviewer', roles: ['QA_REVIEWER'], credential: 'qa-pass-1' },
  { userId: 'planner1', fullName: 'Pat Planner', roles: ['PLANNER'], credential: 'plan-pass-1' },
]);
