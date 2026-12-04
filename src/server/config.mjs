import './env.mjs';
import { createClient } from '@supabase/supabase-js';
import { fileURLToPath } from 'node:url';
import { deploymentPortal } from './portal.mjs';

const required = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY'];
const missing = required.filter((name) => !process.env[name]);

if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(', ')}`);
  console.error('Create a local .env file and add your Supabase project credentials.');
  process.exit(1);
}

const portal = deploymentPortal(process.env.RIZLIFE_PORTAL);
const appUrl = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${Number(process.env.PORT || 8765)}`);
const studentAppUrl = portal === 'faculty'
  ? new URL(process.env.STUDENT_PORTAL_URL || 'https://rizlife-student.vercel.app').origin
  : appUrl;

export const config = {
  portal,
  port: Number(process.env.PORT || 8765),
  publicDirectory: fileURLToPath(new URL('../../public/', import.meta.url)),
  supabaseUrl: process.env.SUPABASE_URL,
  publicKey: process.env.SUPABASE_PUBLISHABLE_KEY,
  microsoftStudentSignIn: portal === 'student' || (portal === 'combined' && (
    (process.env.MICROSOFT_STUDENT_SIGN_IN || '').trim().toLowerCase() === 'true'
    || Boolean(process.env.APC_MICROSOFT_TENANT_ID?.trim())
  )),
  appUrl,
  studentAppUrl,
};

export const admin = createClient(config.supabaseUrl, process.env.SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

export function createAuthClient() {
  return createClient(config.supabaseUrl, config.publicKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
