/**
 * Lists auth users and profiles, to sanity-check an environment. Uses the service-role key from
 * the environment (never commit one):
 *
 *   SUPABASE_URL=http://127.0.0.1:55321 SUPABASE_SERVICE_ROLE_KEY=<key> npx tsx check_users.ts
 */
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. See the header of this file.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

async function checkUsers() {
  const { data: users, error: err1 } = await supabase.auth.admin.listUsers();
  if (err1) {
    console.error('Error fetching auth users:', err1);
    return;
  }
  console.log('AUTH USERS:', JSON.stringify(users.users.map(u => ({ email: u.email, confirmed_at: u.confirmed_at, last_sign_in_at: u.last_sign_in_at })), null, 2));

  const { data: profiles, error: err2 } = await supabase.from('profiles').select('email, role, status');
  if (err2) {
    console.error('Error fetching profiles:', err2);
    return;
  }
  console.log('PROFILES:', JSON.stringify(profiles, null, 2));
}

checkUsers();
