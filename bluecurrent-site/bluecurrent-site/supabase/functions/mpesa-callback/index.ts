// Safaricom calls this URL with the payment result. Public endpoint protected by a secret token in the URL.
// Idempotent: repeating a callback never creates a second payment, booking confirmation or receipt.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const ack = () => new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), { headers: { "Content-Type": "application/json" } });

function safeEqual(a: string, b: string) {
  if (a.length !== b.length || !a) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!safeEqual(token, Deno.env.get("MPESA_CALLBACK_TOKEN") ?? "")) return new Response("Unauthorized", { status: 401 });

  let body: any;
  try { body = await req.json(); } catch { return new Response("Bad request", { status: 400 }); }
  const cb = body?.Body?.stkCallback;
  if (!cb?.CheckoutRequestID) return new Response("Bad request", { status: 400 });

  const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  await svc.from("payment_callbacks").upsert({ checkout_request_id: cb.CheckoutRequestID, raw: body },
    { onConflict: "checkout_request_id", ignoreDuplicates: true });                       // keep the first raw record

  const items: { Name: string; Value: unknown }[] = cb.CallbackMetadata?.Item ?? [];
  const get = (n: string) => items.find((i) => i.Name === n)?.Value;
  const { data, error } = await svc.rpc("process_stk_result", {
    p_checkout: cb.CheckoutRequestID, p_code: Number(cb.ResultCode), p_desc: String(cb.ResultDesc ?? ""),
    p_receipt: (get("MpesaReceiptNumber") as string) ?? null, p_amount: get("Amount") != null ? Number(get("Amount")) : null,
  });
  if (error) console.error("process_stk_result failed", cb.CheckoutRequestID, error.message);
  else console.log("callback", cb.CheckoutRequestID, data);
  return ack();
});
