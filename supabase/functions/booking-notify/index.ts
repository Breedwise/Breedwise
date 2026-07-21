// ────────────────────────────────────────────────────────────────────
//  Breedwise — instant Slack alert when a Case Study call is BOOKED ("application").
//  CC360's "Call Booked" workflow calls this via a Webhook action.
//  POST (JSON) ?secret=WEBHOOK_SECRET  → posts a formatted message to SLACK_WEBHOOK.
//  Field-flexible: maps whatever the workflow sends (contact + appointment merge fields).
// ────────────────────────────────────────────────────────────────────
const SLACK = Deno.env.get("SLACK_WEBHOOK") ?? "";
// Dedicated gate for this webhook so it doesn't depend on the shared WEBHOOK_SECRET
// (which can't be read back out of Supabase). Falls back to WEBHOOK_SECRET if unset.
const SHARED = Deno.env.get("BOOKING_NOTIFY_SECRET") ?? Deno.env.get("WEBHOOK_SECRET") ?? "";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-webhook-secret",
};
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });

async function slack(text: string): Promise<boolean> {
  if (!SLACK) return false;
  try { const r = await fetch(SLACK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }); return r.ok; }
  catch (_) { return false; }
}

// first non-empty value across a list of possible keys (workflows name fields inconsistently)
const pick = (d: any, ...keys: string[]) => {
  for (const k of keys) { const v = d?.[k]; if (v != null && String(v).trim() !== "") return String(v).trim(); }
  return "";
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "POST only" }, 405);

  const url = new URL(req.url);
  const secret = req.headers.get("x-webhook-secret") ?? url.searchParams.get("secret") ?? "";
  if (SHARED && secret !== SHARED) return j({ error: "unauthorized" }, 401);

  let d: any = {};
  try { d = await req.json(); } catch { /* allow empty/other */ }

  const name  = pick(d, "name", "full_name", "contact_name", "fullName") ||
                [pick(d, "first_name", "firstName"), pick(d, "last_name", "lastName")].filter(Boolean).join(" ");
  const email = pick(d, "email", "contact_email");
  const phone = pick(d, "phone", "contact_phone", "phone_number");
  const when  = pick(d, "when", "appointment_time", "start_time", "startTime", "appointment_start_time", "selected_slot");
  const cal   = pick(d, "calendar", "calendar_name", "appointment_title") || "Breeding Program & Enrollment Call";

  const msg = [
    "📅 *New call booked — Case Study funnel*",
    `*Name:* ${name || "—"}`,
    `*Email:* ${email || "—"}`,
    `*Phone:* ${phone || "—"}`,
    `*When:* ${when || "see calendar invite"}`,
    `*Call:* ${cal}`,
  ].join("\n");

  const ok = await slack(msg);
  return j({ ok: true, slack: ok });
});
