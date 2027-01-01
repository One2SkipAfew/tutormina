import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { COMPANY_ADDRESS, COMPANY_NAME, COMPANY_REG_NUMBER, CONTACT_EMAIL, LEGAL_LAST_UPDATED } from '../../lib/company';

/** Shared frame for the Terms and Privacy pages of TutorMina and TutorMina Schools. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="legal-page animate-fade-in">
      <article className="glass-card legal-card">
        <h1>{title}</h1>
        <p className="legal-updated">Last updated: {LEGAL_LAST_UPDATED}</p>
        {children}
      </article>
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2>{title}</h2>{children}</section>;
}

/** Terms that limit liability or shift risk. The Consumer Protection Act (s 49) requires these to stand out. */
export function LegalNotice({ children }: { children: ReactNode }) {
  return <div className="legal-notice">{children}</div>;
}

export function CompanyDetails() {
  return (
    <p>
      {COMPANY_NAME}<br />
      Registration number: {COMPANY_REG_NUMBER}<br />
      Address: {COMPANY_ADDRESS}<br />
      Email: <ContactEmail /><br />
      Or use our <Link to="/contact">contact form</Link>.
    </p>
  );
}

export function ContactEmail() {
  return <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
}
