import { applyESignature, SignatureError, verifySignatureLink } from '../src/esignature';
import { directory, T0 } from './fixtures';

const record = { batchId: 'B-1', disposition: 'RELEASED', reason: 'Batch record reviewed' };

describe('Electronic signatures meet 21 CFR Part 11 @tests:{{FR-06}} @tests:{{FR-14}} @tests:spec-esignature', () => {
  it('shows signer name, date/time (UTC) and meaning, linked to the signed record', () => {
    const sig = applyESignature(directory, { userId: 'qreviewer', credential: 'qa-pass-1', role: 'QA_REVIEWER', meaning: 'Released', recordId: 'B-1#1', recordContent: record }, T0);
    expect(sig).toMatchObject({ signerId: 'qreviewer', signerName: 'Quinn Reviewer', meaning: 'Released', signedAt: '2026-03-02T09:00:00.000Z', recordId: 'B-1#1' });
    expect(verifySignatureLink(sig, 'B-1#1', record)).toBe(true);
  });

  it('refuses a wrong credential', () => {
    expect(() =>
      applyESignature(directory, { userId: 'qreviewer', credential: 'guess', role: 'QA_REVIEWER', meaning: 'Released', recordId: 'B-1#1', recordContent: record }, T0),
    ).toThrow(SignatureError);
  });

  it('refuses a signer without the required role', () => {
    expect(() =>
      applyESignature(directory, { userId: 'planner1', credential: 'plan-pass-1', role: 'QA_REVIEWER', meaning: 'Released', recordId: 'B-1#1', recordContent: record }, T0),
    ).toThrow(/does not hold role QA_REVIEWER/);
  });

  it('cannot be copied to another record or survive an edit of the signed record', () => {
    const sig = applyESignature(directory, { userId: 'qreviewer', credential: 'qa-pass-1', role: 'QA_REVIEWER', meaning: 'Released', recordId: 'B-1#1', recordContent: record }, T0);
    expect(verifySignatureLink(sig, 'B-2#1', record)).toBe(false);
    expect(verifySignatureLink(sig, 'B-1#1', { ...record, reason: 'edited' })).toBe(false);
    expect(Object.isFrozen(sig)).toBe(true);
  });

  it('does not depend on field order when hashing the record', () => {
    const sig = applyESignature(directory, { userId: 'qreviewer', credential: 'qa-pass-1', role: 'QA_REVIEWER', meaning: 'Released', recordId: 'B-1#1', recordContent: record }, T0);
    expect(verifySignatureLink(sig, 'B-1#1', { reason: record.reason, disposition: record.disposition, batchId: record.batchId })).toBe(true);
  });
});
