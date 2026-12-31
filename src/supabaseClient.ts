import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Public Supabase URL & Publishable Key (protected by PostgreSQL Row Level Security).
// Can still be overridden via VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in .env or hosting env vars.
const DEFAULT_SUPABASE_URL = 'https://rvahthuttbhtcbxlltsx.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_uBm0INhvHQdyznKFAjN8FA_iz1r4-Tf';

const supabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || DEFAULT_SUPABASE_URL;
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  DEFAULT_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !supabaseUrl.includes('your-project-id') &&
  !supabaseAnonKey.includes('your-anon-public-key');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;
