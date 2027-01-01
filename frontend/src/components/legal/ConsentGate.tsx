import { useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/NotificationContext';
import { consentMetadata, EMPTY_CONSENT, isConsentComplete, needsConsent } from '../../lib/consent';
import { supabase } from '../../lib/supabaseClient';
import ConsentFields from './ConsentFields';

const OPEN_PATHS = ['/terms', '/privacy', '/contact'];

/** Google creates an account without our sign-up form, so new users are asked here before they continue. */
export default function ConsentGate() {
  const { user, profile, signOut, loading } = useAuth();
  const { pathname } = useLocation();
  const { showToast } = useToast();
  const [value, setValue] = useState(EMPTY_CONSENT);
  const [saving, setSaving] = useState(false);

  if (loading || !user || !profile || OPEN_PATHS.includes(pathname)) return null;
  const isStudent = profile.role === 'customer' && profile.learner_type !== 'client';
  if (!needsConsent(user, isStudent)) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isConsentComplete(value, isStudent)) return;
    setSaving(true);
    // On success the auth listener refreshes the user, which closes this.
    const { error } = await supabase.auth.updateUser({ data: consentMetadata(value, isStudent) });
    if (error) showToast('error', 'We could not save your answer. Please try again.');
    setSaving(false);
  };

  return (
    <div className="tm-modal-overlay" role="presentation">
      <form className="tm-modal-card consent-gate" role="dialog" aria-modal="true" aria-labelledby="consent-title" onSubmit={submit}>
        <h3 id="consent-title" className="tm-modal-title">Before you continue</h3>
        <ConsentFields value={value} onChange={setValue} isStudent={isStudent} />
        <div className="tm-modal-buttons">
          <button type="button" className="btn btn-outline" onClick={() => void signOut()}>Log out</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Agree and continue'}</button>
        </div>
      </form>
    </div>
  );
}
