/**
 * TutorMina Schools runs from the same Netlify site and bundle as TutorMina.
 * It is selected by hostname (schools.tutormina.africa) or, anywhere else (localhost, the
 * netlify.app URL, tutormina.africa), by visiting /schools.
 */
export const SCHOOLS_PATH = '/schools';

export function isSchoolsHost(): boolean {
  const host = window.location.hostname;
  return host.startsWith('schools.') || host.includes('tutormina-schools') || import.meta.env.VITE_APP_MODE === 'schools';
}

/** Router basename for the schools app, or null when the current URL belongs to TutorMina. */
export function schoolsBasename(): string | null {
  if (isSchoolsHost()) return '';
  const path = window.location.pathname;
  if (path === SCHOOLS_PATH || path.startsWith(`${SCHOOLS_PATH}/`)) return SCHOOLS_PATH;
  return null;
}

/** Absolute URL of a schools page, for invite links and auth redirects. */
export function schoolsUrl(path: string): string {
  const base = schoolsBasename() ?? SCHOOLS_PATH;
  return `${window.location.origin}${base}${path.startsWith('/') ? path : `/${path}`}`;
}
