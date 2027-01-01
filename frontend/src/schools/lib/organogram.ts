import type { OrganogramPerson, OrganogramRole } from './types';

export const EMPTY_PERSON: OrganogramPerson = { first_name: '', last_name: '', email: '', phone: '' };

/** Roles every school has, shown at the top of each group. */
export const BUILT_IN_ROLES = {
  leadership: [
    { key: 'principal', title: 'Principal' },
    { key: 'vice_principal', title: 'Vice Principal' },
  ],
  admin: [
    { key: 'school_manager', title: 'School Manager' },
    { key: 'finance_manager', title: 'Finance Manager' },
    { key: 'hr_manager', title: 'HR Manager' },
  ],
} as const;

/** Presets offered when adding a role. Anything else can be typed as a custom title. */
export const ROLE_PRESETS: Record<OrganogramRole['category'], string[]> = {
  leadership: [
    'Deputy Principal',
    'Head of Foundation Phase',
    'Head of Intermediate Phase',
    'Head of Senior Phase',
    'Head of Department',
    'Grade Head',
    'Learning Support Coordinator',
    'Guidance Counsellor',
    'Sport Coordinator',
    'Governing Body Chair',
    'Parent Liaison Officer',
  ],
  admin: [
    'Secretary / Administrator',
    'Admin Clerk',
    'IT Administrator',
    'Librarian',
    'Transport Coordinator',
    'Health & Safety Officer',
    'Nurse / Sick Bay Coordinator',
    'Cashier / Fees Officer',
  ],
};

/** Admin logins the platform allows per school (Super Admins are counted separately). */
export const MAX_ADMIN_LOGINS = 5;

export function newOrganogramRoleId(): string {
  return crypto.randomUUID();
}
