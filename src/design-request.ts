/**
 * Neoantigen design request: version, approval e-signature and lock.
 *
 * A design request records the selected construct and its design version. It
 * can only be released to manufacturing with an approver's Part 11
 * e-signature. Once approved it is locked: an edit never changes the approved
 * record, it creates a new version that needs its own approval.
 *
 * Specified by specs/spec-design-request.md
 */

import { applyESignature, ESignature, SignerDirectory, verifySignatureLink } from './esignature';

export type DesignRequestStatus = 'DRAFT' | 'APPROVED' | 'SUPERSEDED';

export interface DesignContent {
  therapyId: string;
  constructId: string;
  designVersion: string;
  neoantigenCount: number;
}

export interface DesignRequest {
  requestId: string;
  /** Revision of this request, starting at 1. */
  revision: number;
  status: DesignRequestStatus;
  content: DesignContent;
  approval?: ESignature;
  supersedes?: string;
}

export interface DesignStore {
  requests: Map<string, DesignRequest>;
  nextId: number;
}

export const DESIGN_APPROVER_ROLE = 'DESIGN_APPROVER';
export const MAX_NEOANTIGENS = 34;

export class DesignRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DesignRequestError';
  }
}

/**
 * In-memory design store.
 * @nonRegulated: storage infrastructure only.
 */
export function createDesignStore(): DesignStore {
  return { requests: new Map(), nextId: 1 };
}

/**
 * Creates a draft design request for a selected construct.
 *
 * @itemId:code-create-design-request
 * @itemTitle:"createDesignRequest (TypeScript)"
 * @itemFulfills:{{FR-06}}
 * @itemHasParent:spec-design-request
 */
export function createDesignRequest(store: DesignStore, content: DesignContent): DesignRequest {
  validateContent(content);
  const request: DesignRequest = { requestId: `DR-${String(store.nextId++).padStart(5, '0')}`, revision: 1, status: 'DRAFT', content: { ...content } };
  store.requests.set(request.requestId, request);
  return request;
}

/**
 * Releases a draft to manufacturing. Requires a valid approver e-signature
 * bound to the request content; the approved request is frozen.
 *
 * @itemId:code-approve-design-request
 * @itemTitle:"approveDesignRequest (TypeScript)"
 * @itemFulfills:{{FR-06}},{{FR-07}}
 * @itemHasParent:spec-design-request
 */
export function approveDesignRequest(
  store: DesignStore,
  directory: SignerDirectory,
  requestId: string,
  signer: { userId: string; credential: string },
  now: Date,
): DesignRequest {
  const request = getRequest(store, requestId);
  if (request.status !== 'DRAFT') throw new DesignRequestError(`${requestId} is ${request.status} and cannot be approved.`);

  const approval = applyESignature(directory, {
    ...signer,
    role: DESIGN_APPROVER_ROLE,
    meaning: 'Approved',
    recordId: requestId,
    recordContent: request.content,
  }, now);

  const approved: DesignRequest = Object.freeze({ ...request, status: 'APPROVED', content: Object.freeze({ ...request.content }), approval });
  store.requests.set(requestId, approved);
  if (request.supersedes) {
    const previous = store.requests.get(request.supersedes);
    if (previous) store.requests.set(previous.requestId, Object.freeze({ ...previous, status: 'SUPERSEDED' }));
  }
  return approved;
}

/**
 * Edits a design request. A draft is edited in place. An approved request is
 * never modified: the edit creates a new draft revision that needs approval,
 * and the approved revision is marked superseded once the new one is approved.
 *
 * @itemId:code-edit-design-request
 * @itemTitle:"editDesignRequest (TypeScript)"
 * @itemFulfills:{{FR-07}}
 * @itemHasParent:spec-design-request
 */
export function editDesignRequest(
  store: DesignStore,
  requestId: string,
  changes: Partial<Omit<DesignContent, 'therapyId'>>,
): { request: DesignRequest; newRevisionCreated: boolean } {
  const current = getRequest(store, requestId);
  const content = { ...current.content, ...changes };
  validateContent(content);

  if (current.status === 'DRAFT') {
    current.content = content;
    return { request: current, newRevisionCreated: false };
  }
  if (current.status !== 'APPROVED') throw new DesignRequestError(`${requestId} is ${current.status} and cannot be edited.`);

  const revision: DesignRequest = {
    requestId: `DR-${String(store.nextId++).padStart(5, '0')}`,
    revision: current.revision + 1,
    status: 'DRAFT',
    content,
    supersedes: current.requestId,
  };
  store.requests.set(revision.requestId, revision);
  return { request: revision, newRevisionCreated: true };
}

/**
 * True only for an approved request whose signature still matches its content.
 * Manufacturing calls this before accepting a design.
 *
 * @itemId:code-is-releasable-design
 * @itemTitle:"isReleasableToManufacturing (TypeScript)"
 * @itemFulfills:{{FR-06}},{{FR-07}}
 * @itemHasParent:spec-design-request
 */
export function isReleasableToManufacturing(request: DesignRequest): boolean {
  return request.status === 'APPROVED' && !!request.approval && verifySignatureLink(request.approval, request.requestId, request.content);
}

function getRequest(store: DesignStore, requestId: string): DesignRequest {
  const r = store.requests.get(requestId);
  if (!r) throw new DesignRequestError(`Unknown design request ${requestId}.`);
  return r;
}

function validateContent(c: DesignContent): void {
  if (!c.therapyId || !c.constructId || !c.designVersion) throw new DesignRequestError('Therapy ID, construct ID and design version are required.');
  if (!Number.isInteger(c.neoantigenCount) || c.neoantigenCount < 1 || c.neoantigenCount > MAX_NEOANTIGENS) {
    throw new DesignRequestError(`Neoantigen count must be between 1 and ${MAX_NEOANTIGENS}.`);
  }
}
