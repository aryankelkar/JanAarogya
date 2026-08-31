/**
 * Supabase client initialization wrapper.
 * Aligned with Architecture.md §3, §5, and Rules.md §3.
 */

import { createClient } from '@supabase/supabase-js';
import { logger } from '../core/logger';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_KEY ||
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'placeholder-anon-key';

if (!process.env.EXPO_PUBLIC_SUPABASE_URL) {
  logger.warn('SupabaseClient', 'EXPO_PUBLIC_SUPABASE_URL not configured. Running with fallback placeholder.');
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});
