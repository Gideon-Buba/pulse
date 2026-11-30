/**
 * Seeds sign-in-ready users into a LOCAL Supabase stack (`supabase start`).
 *
 *   cd backend
 *   npm run dev:seed-users
 *
 * Creates (or resets the password of) one approved admin and one approved
 * workstream lead, so the whole app, Users section included, is usable
 * straight after a `supabase db reset`.
 *
 * Refuses to run unless SUPABASE_URL points at localhost: these are
 * well-known dev credentials and must never land in the real project.
 */
import { createClient } from '@supabase/supabase-js';
import { config as loadEnv } from 'dotenv';
import { Database, UserRole } from '../src/types/database';

loadEnv();

const DEV_PASSWORD = 'pulse-dev-password';
const LEAD_WORKSTREAM_NAME = 'Research & Statistics Department';

interface DevUser {
  email: string;
  fullName: string;
  role: UserRole;
  workstreamName: string | null;
}

const DEV_USERS: readonly DevUser[] = [
  { email: 'dev.admin@nrs.gov.ng', fullName: 'Dev Admin', role: 'admin', workstreamName: null },
  {
    email: 'dev.lead@nrs.gov.ng',
    fullName: 'Dev Lead',
    role: 'workstream_lead',
    workstreamName: LEAD_WORKSTREAM_NAME,
  },
];

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main(): Promise<void> {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    fail('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (see backend/.env).');
  }
  const { hostname } = new URL(url);
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
    fail(`Refusing to seed dev users into ${hostname}: this script is for the local stack only.`);
  }

  const supabase = createClient<Database>(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: existing, error: listError } = await supabase.auth.admin.listUsers();
  if (listError) fail(`Could not list users: ${listError.message}`);

  for (const user of DEV_USERS) {
    let workstreamId: string | null = null;
    if (user.workstreamName) {
      const { data: ws, error } = await supabase
        .from('workstreams')
        .select('id')
        .eq('name', user.workstreamName)
        .single();
      if (error) fail(`Workstream "${user.workstreamName}" not found: ${error.message}`);
      workstreamId = ws.id;
    }

    let userId = existing.users.find((u) => u.email === user.email)?.id;
    if (userId) {
      const { error } = await supabase.auth.admin.updateUserById(userId, {
        password: DEV_PASSWORD,
      });
      if (error) fail(`Could not reset password for ${user.email}: ${error.message}`);
    } else {
      const { data, error } = await supabase.auth.admin.createUser({
        email: user.email,
        password: DEV_PASSWORD,
        email_confirm: true,
        user_metadata: { full_name: user.fullName },
      });
      if (error) fail(`Could not create ${user.email}: ${error.message}`);
      userId = data.user.id;
    }

    const { error: profileError } = await supabase.from('profiles').upsert({
      id: userId,
      full_name: user.fullName,
      email: user.email,
      role: user.role,
      workstream_id: workstreamId,
      status: 'approved',
      approved_at: new Date().toISOString(),
    });
    if (profileError) fail(`Could not upsert profile for ${user.email}: ${profileError.message}`);
    console.log(`✓ ${user.role.padEnd(15)} ${user.email}`);
  }

  console.log(`\nPassword for both: ${DEV_PASSWORD}`);
}

void main();
