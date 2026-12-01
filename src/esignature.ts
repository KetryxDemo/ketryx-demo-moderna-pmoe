/**
 * Electronic signatures (21 CFR Part 11, subpart C).
 *
 * A signature is applied by a registered signer who re-authenticates with a
 * credential, states the meaning of the signature, and is bound to the exact
 * content of the record it signs (content hash), so it cannot be copied onto
 * another record or survive an edit of the signed one.
 *
 * Specified by specs/spec-esignature.md
 */

import { createHash } from 'node:crypto';

export type SignatureMeaning = 'Approved' | 'Released' | 'Rejected' | 'Placed on hold' | 'Reviewed';

export interface Signer {
  userId: string;
  fullName: string;
  roles: readonly string[];
  /** sha256 of the signer's credential. The credential itself is never stored. */
  credentialHash: string;
}

export interface SignerDirectory {
  signers: Map<string, Signer>;
}

export interface ESignature {
  signerId: string;
  signerName: string;
  role: string;
  meaning: SignatureMeaning;
  /** UTC, ISO 8601. */
  signedAt: string;
  recordId: string;
  /** sha256 of the signed record content. */
  recordHash: string;
}

export interface SignatureRequest {
  userId: string;
  credential: string;
  role: string;
  meaning: SignatureMeaning;
  recordId: string;
  recordContent: unknown;
}

export class SignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignatureError';
  }
}

/**
 * In-memory signer directory (stands in for the identity provider).
 * @nonRegulated: test and demo infrastructure, no GxP decision is made here.
 */
export function createSignerDirectory(
  entries: ReadonlyArray<{ userId: string; fullName: string; roles: string[]; credential: string }>,
): SignerDirectory {
  const signers = new Map<string, Signer>();
  for (const e of entries) {
    signers.set(e.userId, { userId: e.userId, fullName: e.fullName, roles: e.roles, credentialHash: sha256(e.credential) });
  }
  return { signers };
}

/**
 * Applies a Part 11 e-signature to a record after re-authenticating the signer
 * and checking they hold the role the signature requires.
 *
 * @itemId:code-apply-esignature
 * @itemTitle:"applyESignature (TypeScript)"
 * @itemFulfills:{{FR-06}},{{FR-14}}
 * @itemHasParent:spec-esignature
 */
export function applyESignature(directory: SignerDirectory, req: SignatureRequest, now: Date): ESignature {
  const signer = directory.signers.get(req.userId);
  if (!signer || signer.credentialHash !== sha256(req.credential)) {
    throw new SignatureError('Signature refused: user ID and credential do not match a registered signer.');
  }
  if (!signer.roles.includes(req.role)) {
    throw new SignatureError(`Signature refused: ${signer.userId} does not hold role ${req.role}.`);
  }
  return Object.freeze({
    signerId: signer.userId,
    signerName: signer.fullName,
    role: req.role,
    meaning: req.meaning,
    signedAt: now.toISOString(),
    recordId: req.recordId,
    recordHash: hashRecord(req.recordContent),
  });
}

/**
 * True when the signature belongs to this record and the record has not
 * changed since it was signed.
 *
 * @itemId:code-verify-esignature
 * @itemTitle:"verifySignatureLink (TypeScript)"
 * @itemFulfills:{{FR-06}},{{FR-14}}
 * @itemHasParent:spec-esignature
 */
export function verifySignatureLink(signature: ESignature, recordId: string, recordContent: unknown): boolean {
  return signature.recordId === recordId && signature.recordHash === hashRecord(recordContent);
}

/** Stable sha256 of a record's content (keys sorted so field order does not matter). */
function hashRecord(content: unknown): string {
  return sha256(stableStringify(content));
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}
