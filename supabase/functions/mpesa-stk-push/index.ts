// Starts an M-Pesa STK Push for a booking. The amount ALWAYS comes from the database, never from the browser.
// Payment is confirmed only by mpesa-callback. Sandbox by default.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { cors, json } from "../_shared/cors.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const BASE = env("MPESA_ENV") === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const uc = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await uc.auth.getUser();
  if (!user) return json(req, { error: "Sign in required" }, 401);

  let booking_id = "";
  try { booking_id = String((await req.json()).booking_id ?? ""); } catch { /* ignore */ }
  const svc = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));

  const { data: booking } = await svc.from("bookings").select("id,amount_kes,status,expires_at")
    .eq("id", booking_id).eq("user_id", user.id).maybeSingle();
  if (!booking || booking.status !== "pending_payment" || new Date(booking.expires_at) < new Date())
    return json(req, { error: "Booking not payable" }, 400);

  const { data: profile } = await svc.from("profiles").select("phone,suspended").eq("id", user.id).single();
  if (!profile?.phone || profile.suspended) return json(req, { error: "Account cannot pay" }, 403);

  const { data: recent } = await svc.from("payments").select("id").eq("booking_id", booking.id).eq("status", "pending")
    .gte("created_at", new Date(Date.now() - 120_000).toISOString());
  if (recent?.length) return json(req, { error: "A payment prompt is already on your phone. Please wait." }, 409);

  const tokRes = await fetch(`${BASE}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: "Basic " + btoa(`${env("MPESA_CONSUMER_KEY")}:${env("MPESA_CONSUMER_SECRET")}`) },
  });
  if (!tokRes.ok) return json(req, { error: "Payment service unavailable" }, 502);
  const { access_token } = await tokRes.json();

  const ts = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const shortcode = env("MPESA_SHORTCODE");
  const res = await fetch(`${BASE}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: btoa(shortcode + env("MPESA_PASSKEY") + ts),
      Timestamp: ts,
      TransactionType: "CustomerPayBillOnline",
      Amount: booking.amount_kes,
      PartyA: profile.phone, PartyB: shortcode, PhoneNumber: profile.phone,
      CallBackURL: `${env("SUPABASE_URL")}/functions/v1/mpesa-callback?token=${env("MPESA_CALLBACK_TOKEN")}`,
      AccountReference: "BC-" + booking.id.slice(0, 8), TransactionDesc: "BlueCurrent",
    }),
  });
  const out = await res.json();
  if (out.ResponseCode !== "0") return json(req, { error: "Could not start payment. Please try again." }, 502);

  const { error } = await svc.from("payments").insert({
    booking_id: booking.id, user_id: user.id, amount_kes: booking.amount_kes, phone: profile.phone,
    checkout_request_id: out.CheckoutRequestID, merchant_request_id: out.MerchantRequestID,
  });
  if (error) console.error("payment insert failed", out.CheckoutRequestID, error.message);   // reconcile via Daraja dashboard
  return json(req, { ok: true, message: "Check your phone and enter your M-Pesa PIN." });
});
