/**
 * Patient enrollment: pseudonymous therapy IDs.
 *
 * Every enrolled patient gets a unique therapy ID that is never reissued, even
 * after it is retired. Direct patient identifiers stay inside this module's
 * identity vault; everything downstream (custody, sequencing, manufacturing,
 * QA) sees only the therapy ID.
 *
 * Specified by specs/spec-enrollment.md
 */

export interface PatientIdentifiers {
  fullName: string;
  dateOfBirth: string;
  siteSubjectId: string;
}

export interface EnrollmentRecord {
  therapyId: string;
  siteId: string;
  /** UTC, ISO 8601. */
  enrolledAt: string;
}

export interface EnrollmentStore {
  /** Last sequence number used. Never decreases, so IDs are never reused. */
  sequence: number;
  issued: Set<string>;
  retired: Set<string>;
  /** therapyId -> direct identifiers. Private to the enrollment service. */
  identityVault: Map<string, PatientIdentifiers>;
}

export class EnrollmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnrollmentError';
  }
}

/**
 * In-memory enrollment store.
 * @nonRegulated: storage infrastructure only.
 */
export function createEnrollmentStore(): EnrollmentStore {
  return { sequence: 0, issued: new Set(), retired: new Set(), identityVault: new Map() };
}

/**
 * Enrolls a patient and returns a pseudonymous enrollment record. The record
 * carries no direct identifiers.
 *
 * @itemId:code-enroll-patient
 * @itemTitle:"enrollPatient (TypeScript)"
 * @itemFulfills:{{FR-01}}
 * @itemHasParent:spec-enrollment
 */
export function enrollPatient(
  store: EnrollmentStore,
  input: { siteId: string; patient: PatientIdentifiers },
  now: Date,
): EnrollmentRecord {
  if (!input.siteId) throw new EnrollmentError('Site ID is required.');
  const { fullName, dateOfBirth, siteSubjectId } = input.patient;
  if (!fullName || !dateOfBirth || !siteSubjectId) throw new EnrollmentError('Patient identifiers are incomplete.');

  let therapyId: string;
  do {
    store.sequence += 1;
    therapyId = formatTherapyId(store.sequence);
  } while (store.issued.has(therapyId) || store.retired.has(therapyId));

  store.issued.add(therapyId);
  store.identityVault.set(therapyId, { fullName, dateOfBirth, siteSubjectId });
  return Object.freeze({ therapyId, siteId: input.siteId, enrolledAt: now.toISOString() });
}

/**
 * Retires a therapy ID (e.g. withdrawn consent). The ID is never reissued.
 *
 * @itemId:code-retire-therapy-id
 * @itemTitle:"retireTherapyId (TypeScript)"
 * @itemFulfills:{{FR-01}}
 * @itemHasParent:spec-enrollment
 */
export function retireTherapyId(store: EnrollmentStore, therapyId: string): void {
  if (!store.issued.has(therapyId)) throw new EnrollmentError(`Unknown therapy ID ${therapyId}.`);
  store.retired.add(therapyId);
}

/**
 * True when the ID is well formed and its check digit matches, so a mistyped
 * therapy ID is caught before it can be bound to a sample.
 *
 * @itemId:code-is-well-formed-therapy-id
 * @itemTitle:"isWellFormedTherapyId (TypeScript)"
 * @itemFulfills:{{FR-01}}
 * @itemHasParent:spec-enrollment
 */
export function isWellFormedTherapyId(therapyId: string): boolean {
  const m = /^TX-(\d{6})-(\d)$/.exec(therapyId);
  return !!m && checkDigit(m[1]) === Number(m[2]);
}

function formatTherapyId(sequence: number): string {
  const body = String(sequence).padStart(6, '0');
  return `TX-${body}-${checkDigit(body)}`;
}

/** Luhn check digit over the numeric body, catching single-digit transcription errors. */
function checkDigit(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}
