import { useState } from 'react';
import { hasIdleLogoutFlag } from '../../lib/sessionActivity';

/** Shown on the sign-in page after an inactivity logout (until the next sign-in), to explain why. */
export default function IdleLogoutNotice() {
  const [visible] = useState(hasIdleLogoutFlag);

  if (!visible) return null;
  return (
    <div role="status" style={{ marginBottom: '1.25rem', padding: '0.75rem 1rem', borderRadius: '10px', background: '#FFF6EE', border: '1px solid #F0B98D', color: '#6B1A00', fontSize: '0.88rem', lineHeight: 1.5 }}>
      You were logged out after 30 minutes of inactivity. Please sign in again to continue.
    </div>
  );
}
