import { createClient } from "@supabase/supabase-js";

// Publishable keys are designed for browser use. Never put a service_role or secret key here.
const supabaseUrl = "https://rdtmunukwhsahgvealwv.supabase.co";
const supabasePublishableKey = "sb_publishable_zxXKPjfvyDq_ELStdaDf_g_PYuEHdw8";

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true
  }
});
