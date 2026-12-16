/**
 * Creates admin accounts (email pre-confirmed, role "admin") using the Supabase service-role key.
 *
 * Nothing secret lives in this file: everything comes from the environment so it can be run
 * against local or production without committing credentials.
 *
 *   SUPABASE_URL=https://<ref>.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=<service role key> \
 *   ADMIN_PASSWORD='<a strong, unique password>' \
 *   ADMIN_EMAILS='you@example.com,other@example.com' \
 *   npx tsx create_admins.ts
 *
 * Use a unique password per environment and change it after first login. Never reuse one that has
 * ever been committed to a repository.
 */
import { createClient } from '@supabase/supabase-js';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable ${name}. See the header of this file.`);
    process.exit(1);
  }
  return value;
}

const supabaseUrl = requireEnv('SUPABASE_URL');
const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
const password = requireEnv('ADMIN_PASSWORD');
const emails = requireEnv('ADMIN_EMAILS').split(',').map((e) => e.trim()).filter(Boolean);

if (password.length < 12) {
  console.error('ADMIN_PASSWORD must be at least 12 characters.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

async function createAdmins() {
  console.log(`Creating ${emails.length} admin account(s) on ${new URL(supabaseUrl).host}...`);
  for (const email of emails) {
    const local = email.split('@')[0];
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { first_name: local, last_name: 'Admin', role: 'admin' },
    });

    if (error) {
      console.error(`Failed to create ${email}:`, error.message);
    } else {
      console.log(`Created ${email} (ID: ${data.user.id})`);
    }
  }
  console.log('Done.');
}

createAdmins();
