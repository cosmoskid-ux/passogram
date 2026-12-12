import { createClient } from "@supabase/supabase-js";

// Preview must use its own Supabase project. Production remains isolated.
export const supabaseUrl = "https://pghvjyxjamcybnsokfmj.supabase.co";
export const supabasePublishableKey = "sb_publishable_0Inhuii6EtHS0QSqUIpHHw_ok-dG7FU";

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true
  }
});
