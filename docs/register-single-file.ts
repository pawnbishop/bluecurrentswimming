// Single-file version of the register function for the Supabase dashboard editor.
// Server-side signup guard: validation, bot check, rate limit, duplicate check, then Supabase Auth signUp
// (Supabase sends the email confirmation link; the account cannot log in until confirmed).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
function cors(req: Request): Record<string, string> {
  const allowed = Deno.env.get("ALLOWED_ORIGIN") || "*";   // set ALLOWED_ORIGIN to your site address to lock this down
  return { "Access-Control-Allow-Origin": allowed, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}
function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
}

const DISP = ["mailinator.com","tempmail.com","10minutemail.com","guerrillamail.com","yopmail.com","trashmail.com","sharklasers.com","getnada.com","temp-mail.org","throwaway.email"];

function nameErr(n: string): string {
  n = n.trim().replace(/\s+/g, " ");
  if (!/^[A-Za-z]+(?:['’-][A-Za-z]+)*(?: (?:[A-Za-z]\.?|[A-Za-z]+(?:['’-][A-Za-z]+)*))+$/.test(n)) return "Enter your first and last name using letters only.";
  if (n.length < 5 || n.length > 60) return "That name length looks wrong.";
  const long = n.replace(/\./g, "").split(" ").filter((x) => x.length >= 2);
  if (long.length < 2) return "Enter your first and last name.";
  for (const p of long) if (!/[aeiouy]/i.test(p)) return "Please enter your real name.";
  if (/(.)\1{3,}/i.test(n) || /qwert|asdf|zxcv|hjkl|\b(test|testing|fake)\b/i.test(n)) return "Please enter your real name.";
  return "";
}
function emailErr(e: string): string {
  const m = /^([a-z0-9._%+-]{2,40})@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})$/.exec(e.trim().toLowerCase());
  if (!m) return "Enter a valid email address.";
  if (DISP.includes(m[2])) return "Temporary email services are not accepted.";
  if (/(.)\1{4,}/.test(m[1])) return "That email looks invalid.";
  return "";
}
function normPhone(p: string): string | null {
  let d = p.replace(/[\s()-]/g, "");
  if (d.startsWith("+254")) d = d.slice(1); else if (d.startsWith("0")) d = "254" + d.slice(1);
  return /^254[17]\d{8}$/.test(d) ? d : null;
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  let b: Record<string, string>;
  try { b = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }

  if (b.hp) return json(req, { error: "Could not complete registration." }, 400);           // honeypot
  if (Number(b.elapsed) < 4000) return json(req, { error: "Please review the form and try again." }, 400);

  const phone = normPhone(String(b.phone ?? ""));
  const errors = [nameErr(String(b.full_name ?? "")), emailErr(String(b.email ?? ""))];
  if (!phone || /(\d)\1{6,}/.test(phone)) errors.push("Enter a valid Kenyan mobile number.");
  const pw = String(b.password ?? "");
  if (pw.length < 8 || pw.length > 72 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) errors.push("Use a password of 8+ characters with letters and a number.");
  const bad = errors.filter(Boolean);
  if (bad.length) return json(req, { error: bad.join(" ") }, 400);

  const secret = Deno.env.get("TURNSTILE_SECRET");                                            // CAPTCHA (skipped only if not configured)
  if (secret) {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: String(b.turnstile ?? ""), remoteip: ip }),
    });
    if (!(await r.json()).success) return json(req, { error: "Bot check failed. Please try again." }, 400);
  }

  const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ipHash = await sha256((req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown") + (Deno.env.get("IP_SALT") ?? ""));
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await svc.from("signup_attempts").select("*", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since);
  if ((count ?? 0) >= 15) return json(req, { error: "Too many attempts. Please try again later." }, 429);
  await svc.from("signup_attempts").insert({ ip_hash: ipHash });

  const { data: dup } = await svc.from("profiles").select("id").eq("phone", phone).maybeSingle();
  if (dup) return json(req, { error: "This phone number or email may already be registered." }, 409);

  const anon = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { error } = await anon.auth.signUp({
    email: String(b.email).trim().toLowerCase(), password: pw,
    options: { data: { full_name: String(b.full_name).trim().replace(/\s+/g, " "), phone }, emailRedirectTo: Deno.env.get("SITE_URL") },
  });
  if (error) return json(req, { error: "This phone number or email may already be registered." }, 409);
  return json(req, { ok: true, message: "Check your email and tap the confirmation link to activate your account." });
});
