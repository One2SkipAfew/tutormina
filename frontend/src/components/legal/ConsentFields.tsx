import type { ConsentValue } from '../../lib/consent';

const newTab = { target: '_blank', rel: 'noopener noreferrer' };

/** Terms acceptance for everyone, and the under-18 question with parental consent for students. */
export default function ConsentFields({ value, onChange, isStudent }: {
  value: ConsentValue; onChange: (value: ConsentValue) => void; isStudent: boolean;
}) {
  const set = (patch: Partial<ConsentValue>) => onChange({ ...value, ...patch });
  return (
    <div className="consent-fields">
      {isStudent && (
        <fieldset>
          <legend>Is the student 18 or older?</legend>
          <label><input type="radio" name="student-age" required checked={value.under18 === false} onChange={() => set({ under18: false })} /> <span>Yes, 18 or older</span></label>
          <label><input type="radio" name="student-age" required checked={value.under18 === true} onChange={() => set({ under18: true })} /> <span>No, under 18</span></label>
        </fieldset>
      )}
      {isStudent && value.under18 && (
        <div className="consent-guardian">
          <p>A parent or legal guardian must complete this part.</p>
          <label className="consent-text">Parent or guardian&rsquo;s full name
            <input type="text" required value={value.guardianName} onChange={e => set({ guardianName: e.target.value })} />
          </label>
          <label className="consent-text">Parent or guardian&rsquo;s email address
            <input type="email" required value={value.guardianEmail} onChange={e => set({ guardianEmail: e.target.value })} />
          </label>
          <label>
            <input type="checkbox" required checked={value.guardianConsent} onChange={e => set({ guardianConsent: e.target.checked })} />
            <span>I am this student&rsquo;s parent or legal guardian. I consent to them using TutorMina and to the processing of their personal information as described in the Privacy Policy, and I accept the Terms and Conditions for them.</span>
          </label>
        </div>
      )}
      <label>
        <input type="checkbox" required checked={value.accepted} onChange={e => set({ accepted: e.target.checked })} />
        <span>
          I have read and agree to the <a href="/terms" {...newTab}>Terms and Conditions</a>, including the limits on TutorMina&rsquo;s liability, and I have read the <a href="/privacy" {...newTab}>Privacy Policy</a>.
        </span>
      </label>
    </div>
  );
}
