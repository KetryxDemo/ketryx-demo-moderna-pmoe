import {
  approveDesignRequest,
  createDesignRequest,
  createDesignStore,
  DesignContent,
  editDesignRequest,
  isReleasableToManufacturing,
} from '../src/design-request';
import { SignatureError } from '../src/esignature';
import { directory, T0 } from './fixtures';

const content: DesignContent = { therapyId: 'TX-000001-8', constructId: 'CON-77', designVersion: '1.0', neoantigenCount: 34 };
const approver = { userId: 'dapprover', credential: 'design-pass-1' };

describe('Design release requires an approver e-signature @tests:{{FR-06}} @tests:spec-design-request', () => {
  it('is not releasable to manufacturing as a draft', () => {
    const store = createDesignStore();
    const draft = createDesignRequest(store, content);
    expect(draft.status).toBe('DRAFT');
    expect(isReleasableToManufacturing(draft)).toBe(false);
  });

  it('records design version, signer, time and meaning when approved', () => {
    const store = createDesignStore();
    const draft = createDesignRequest(store, content);
    const approved = approveDesignRequest(store, directory, draft.requestId, approver, T0);
    expect(approved.status).toBe('APPROVED');
    expect(approved.content.designVersion).toBe('1.0');
    expect(approved.approval).toMatchObject({ signerName: 'Dana Approver', meaning: 'Approved', signedAt: '2026-03-02T09:00:00.000Z', role: 'DESIGN_APPROVER' });
    expect(isReleasableToManufacturing(approved)).toBe(true);
  });

  it('refuses approval with an invalid credential or by a user without the approver role', () => {
    const store = createDesignStore();
    const draft = createDesignRequest(store, content);
    expect(() => approveDesignRequest(store, directory, draft.requestId, { userId: 'dapprover', credential: 'nope' }, T0)).toThrow(SignatureError);
    expect(() => approveDesignRequest(store, directory, draft.requestId, { userId: 'qreviewer', credential: 'qa-pass-1' }, T0)).toThrow(/DESIGN_APPROVER/);
    expect(store.requests.get(draft.requestId)!.status).toBe('DRAFT');
  });

  it('refuses a design with more than 34 neoantigens', () => {
    expect(() => createDesignRequest(createDesignStore(), { ...content, neoantigenCount: 35 })).toThrow(/between 1 and 34/);
  });
});

describe('Approved design requests cannot be edited @tests:{{FR-07}} @tests:spec-design-request', () => {
  it('leaves the approved request unchanged and creates a new draft revision on edit', () => {
    const store = createDesignStore();
    const draft = createDesignRequest(store, content);
    const approved = approveDesignRequest(store, directory, draft.requestId, approver, T0);

    const { request: revision, newRevisionCreated } = editDesignRequest(store, approved.requestId, { designVersion: '1.1' });

    expect(newRevisionCreated).toBe(true);
    expect(store.requests.get(approved.requestId)!.content.designVersion).toBe('1.0');
    expect(revision).toMatchObject({ status: 'DRAFT', revision: 2, supersedes: approved.requestId });
    expect(isReleasableToManufacturing(revision)).toBe(false);
  });

  it('marks the old revision superseded once the new revision is approved', () => {
    const store = createDesignStore();
    const draft = createDesignRequest(store, content);
    approveDesignRequest(store, directory, draft.requestId, approver, T0);
    const { request: revision } = editDesignRequest(store, draft.requestId, { designVersion: '1.1' });
    approveDesignRequest(store, directory, revision.requestId, approver, T0);
    expect(store.requests.get(draft.requestId)!.status).toBe('SUPERSEDED');
    expect(isReleasableToManufacturing(store.requests.get(draft.requestId)!)).toBe(false);
  });

  it('cannot be changed by mutating the approved object directly', () => {
    const store = createDesignStore();
    const draft = createDesignRequest(store, content);
    const approved = approveDesignRequest(store, directory, draft.requestId, approver, T0);
    expect(() => { (approved.content as DesignContent).designVersion = '9.9'; }).toThrow(TypeError);
  });

  it('allows a draft to be edited in place', () => {
    const store = createDesignStore();
    const draft = createDesignRequest(store, content);
    const { request, newRevisionCreated } = editDesignRequest(store, draft.requestId, { neoantigenCount: 20 });
    expect(newRevisionCreated).toBe(false);
    expect(request.content.neoantigenCount).toBe(20);
  });
});
