import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let weatherClient: SupabaseClient<any, 'weather', any> | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_ANON_KEY.includes('your-supabase-anon-key')
  );
}

/**
 * Returns a Supabase client strictly isolated to the `weather` schema.
 * GUARDRAIL: Never accesses or mutates the `public` schema.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getWeatherSupabase(): SupabaseClient<any, 'weather', any> | null {
  if (!isSupabaseConfigured()) return null;
  if (!weatherClient) {
    weatherClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      db: { schema: 'weather' },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return weatherClient;
}
