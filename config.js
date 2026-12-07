// Public settings only. The anon key is designed to be public; Row Level Security protects the data.
// NEVER put the service_role key, Daraja secrets or any password in this file.
window.BC_CONFIG = {
  SUPABASE_URL: "",            // e.g. https://abcdxyz.supabase.co
  SUPABASE_ANON_KEY: "",       // Project Settings > API > anon public key
  TURNSTILE_SITE_KEY: ""       // optional: Cloudflare Turnstile site key (free)
};
// Live mode switches on only when both Supabase values are filled in.
window.BC_LIVE = !!(window.BC_CONFIG.SUPABASE_URL && window.BC_CONFIG.SUPABASE_ANON_KEY);
