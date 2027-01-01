import type { User } from '@supabase/supabase-js';
import { LEGAL_LAST_UPDATED } from './company';

/**
 * Acceptance of the Terms, plus parental consent for students under 18. It is stored in the
 * Supabase Auth user metadata, so it is written in the same request that creates the account.
 */
export interface ConsentValue {
  accepted: boolean;
  /** Students only: null until they answer. */
  under18: boolean | null;
  guardianName: string;
  guardianEmail: string;
  guardianConsent: boolean;
}

export const EMPTY_CONSENT: ConsentValue = {
  accepted: false, under18: null, guardianName: '', guardianEmail: '', guardianConsent: false,
};

/** Accounts created before sign-up asked for consent are not interrupted. */
const CONSENT_REQUIRED_FROM = Date.parse('2027-01-01T16:00:00Z');

export function isConsentComplete(value: ConsentValue, isStudent: boolean): boolean {
  if (!value.accepted) return false;
  if (!isStudent || value.under18 === false) return true;
  return value.under18 === true && value.guardianConsent
    && value.guardianName.trim() !== '' && value.guardianEmail.includes('@');
}

export function consentMetadata(value: ConsentValue, isStudent: boolean): Record<string, string | boolean> {
  const now = new Date().toISOString();
  return {
    terms_accepted_at: now,
    terms_version: LEGAL_LAST_UPDATED,
    ...(isStudent && value.under18 !== null ? { under_18: value.under18 } : {}),
    ...(isStudent && value.under18 ? {
      guardian_name: value.guardianName.trim(),
      guardian_email: value.guardianEmail.trim(),
      guardian_consent_at: now,
    } : {}),
  };
}

/** True for new accounts that skipped the sign-up form, such as those created with Google. */
export function needsConsent(user: User, isStudent: boolean): boolean {
  if (Date.parse(user.created_at) < CONSENT_REQUIRED_FROM) return false;
  const meta = user.user_metadata ?? {};
  return !meta.terms_accepted_at || (isStudent && typeof meta.under_18 !== 'boolean');
}
