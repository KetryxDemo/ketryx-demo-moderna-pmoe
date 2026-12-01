import { createEnrollmentStore, enrollPatient, isWellFormedTherapyId, retireTherapyId } from '../src/enrollment';
import { T0 } from './fixtures';

const patient = (n: number) => ({ fullName: `Test Patient ${n}`, dateOfBirth: '1970-01-01', siteSubjectId: `S-${n}` });

describe('Enrollment assigns a unique pseudonymous therapy ID @tests:{{FR-01}} @tests:spec-enrollment', () => {
  it('issues unique therapy IDs for 50 enrollments, and never reissues a retired ID', () => {
    const store = createEnrollmentStore();
    const ids = Array.from({ length: 50 }, (_, i) => enrollPatient(store, { siteId: 'SITE-01', patient: patient(i) }, T0).therapyId);
    retireTherapyId(store, ids[10]);
    const next = enrollPatient(store, { siteId: 'SITE-01', patient: patient(51) }, T0).therapyId;

    const all = [...ids, next];
    expect(new Set(all).size).toBe(51);
    expect(next).not.toBe(ids[10]);
  });

  it('returns an enrollment record with no direct patient identifiers', () => {
    const store = createEnrollmentStore();
    const record = enrollPatient(store, { siteId: 'SITE-01', patient: patient(1) }, T0);
    expect(Object.keys(record).sort()).toEqual(['enrolledAt', 'siteId', 'therapyId']);
    expect(JSON.stringify(record)).not.toContain('Test Patient');
    expect(record.enrolledAt).toBe('2026-03-02T09:00:00.000Z');
    expect(store.identityVault.get(record.therapyId)?.fullName).toBe('Test Patient 1');
  });

  it('issues well-formed IDs whose check digit catches a mistyped digit', () => {
    const store = createEnrollmentStore();
    const { therapyId } = enrollPatient(store, { siteId: 'SITE-01', patient: patient(1) }, T0);
    expect(therapyId).toMatch(/^TX-\d{6}-\d$/);
    expect(isWellFormedTherapyId(therapyId)).toBe(true);
    const typo = therapyId.replace(/^TX-(\d)/, (_, d) => `TX-${(Number(d) + 1) % 10}`);
    expect(isWellFormedTherapyId(typo)).toBe(false);
  });

  it('refuses enrollment with incomplete identifiers', () => {
    const store = createEnrollmentStore();
    expect(() => enrollPatient(store, { siteId: 'SITE-01', patient: { ...patient(1), dateOfBirth: '' } }, T0)).toThrow(/incomplete/);
    expect(() => enrollPatient(store, { siteId: '', patient: patient(1) }, T0)).toThrow(/Site ID/);
  });
});
