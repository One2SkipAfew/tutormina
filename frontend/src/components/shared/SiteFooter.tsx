import { Link } from 'react-router-dom';
import { COMPANY_URL, COPYRIGHT_YEAR, SCHOOLS_URL, TUTORMINA_URL } from '../../lib/company';
import type { Product } from '../../lib/company';

const BRANDS = {
  tutormina: { name: 'TutorMina', logo: '/logo.png?v=2', otherName: 'TutorMina Schools', otherUrl: SCHOOLS_URL },
  schools: { name: 'TutorMina Schools', logo: '/schools-logo.png', otherName: 'TutorMina', otherUrl: TUTORMINA_URL },
};

// Client-side navigation keeps the scroll position, which would leave visitors at the bottom of the new page.
const toTop = () => window.scrollTo({ top: 0, behavior: 'instant' });

/** The footer of both public sites. Each one links to the other. */
export default function SiteFooter({ product }: { product: Product }) {
  const brand = BRANDS[product];
  return (
    <footer className={`site-footer site-footer-${product}`}>
      <div className="container site-footer-inner">
        <div className="site-footer-brand">
          <img src={brand.logo} alt="" />
          <span>{brand.name}</span>
        </div>
        <nav className="footer-links" aria-label="Footer">
          <Link to="/terms" onClick={toTop}>Terms &amp; Conditions</Link>
          <Link to="/privacy" onClick={toTop}>Privacy Policy</Link>
          <Link to="/contact" onClick={toTop}>Contact Us</Link>
          <a href={brand.otherUrl}>{brand.otherName}</a>
        </nav>
        <p className="site-footer-copy">
          &copy; {COPYRIGHT_YEAR} <a href={COMPANY_URL} target="_blank" rel="noopener noreferrer">From B 2 C</a>. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
