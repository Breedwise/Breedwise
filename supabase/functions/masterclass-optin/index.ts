// ────────────────────────────────────────────────────────────────────
//  Breedwise — Masterclass opt-in intake (public endpoint)
//  Front door for the "Breeder's Revenue Accelerator" free masterclass.
//  Captures name + email and lands the lead in ALL THREE systems, in unison:
//    1. Sales OS (Supabase `leads`)  — source of truth; create OR update
//       an existing person (never clobber good data), mark marketing-qualified,
//       log an opt-in note.
//    2. CC360 / GoHighLevel          — UPSERT the contact + apply CRM tags
//       (masterclass-optin, revenue-accelerator, lead-magnet, channel) so
//       existing files get tagged/updated, and their nurture workflows fire.
//    3. Close                        — find-or-create the sales-CRM lead +
//       an opt-in note, so both CRMs stay in sync.
//  Honeypot + validation protected. Returns { ok, action, lead_id, ... }.
//  Top-of-funnel: marketing_qualified = true, NO closer is auto-assigned
//  (routing/setters work these), status only nudges new → engaged.
// ────────────────────────────────────────────────────────────────────
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CLOSE = Deno.env.get("CLOSE_API_KEY") ?? "";
const closeAuth = "Basic " + btoa(CLOSE + ":");
const GT = Deno.env.get("CC360_TOKEN") ?? "";
const LOC = Deno.env.get("CC360_LOCATION") ?? "";
const SLACK = Deno.env.get("SLACK_WEBHOOK") ?? "";

// Instant Slack alert (reuses the same webhook slack-notify uses). Returns true if it posted.
async function slackPing(text: string): Promise<boolean> {
  if (!SLACK) return false;
  try {
    const r = await fetch(SLACK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    return r.ok;
  } catch (_) { return false; }
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};
const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });
const emailOk = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

const OFFER = "Revenue Accelerator Masterclass";

// Marketing channel from UTM (mirrors lead-inbound's ghlChannel logic).
function channelFromUtm(utm: any): string {
  const blob = JSON.stringify(utm ?? {}).toLowerCase();
  if (/paid|cpc|ppc|\bad\b|ads|facebook|fbclid|meta/.test(blob)) return "IG_paid";
  if (/ig|instagram|dm|organic|social/.test(blob)) return "IG_inbound";
  return "other";
}

function noteBody(d: any, channel: string, label: string) {
  const lines = [
    `📥 ${label.toUpperCase()}`,
    ``,
    `Name: ${d.name}`,
    `Email: ${d.email}`,
    d.phone ? `Phone: ${d.phone}` : null,
    d.breeding ? `Breeding status: ${d.breeding}` : null,
    d.instagram ? `Instagram: @${String(d.instagram).replace(/^@/, "")}` : null,
    d.readiness_score != null ? `Readiness: ${d.readiness_score}/100${d.readiness_band ? ` (${d.readiness_band})` : ""}${d.readiness_pillars ? ` · Protect ${d.readiness_pillars.protect ?? "?"} / Attract ${d.readiness_pillars.attract ?? "?"} / Profit ${d.readiness_pillars.profit ?? "?"}` : ""}` : null,
    d.lead_score != null ? `Lead score: ${d.lead_score}/100${d.lead_band ? ` (${d.lead_band})` : ""}` : null,
    (d.ref || d.affiliate) ? `Referred by (affiliate ref): ${d.ref || d.affiliate}` : null,
    `Channel: ${channel}`,
    (d.fbc || d.fbclid) ? `Ad click id: captured (matchable to a booking)` : null,
    `Opted in: ${new Date().toISOString()}`,
  ].filter(Boolean) as string[];
  if (d.utm && Object.keys(d.utm).length) lines.push(`UTM: ${JSON.stringify(d.utm)}`);
  if (d.page) lines.push(`Page: ${d.page}`);
  return lines.join("\n");
}

// ---- Close (sales CRM) — find-or-create by email ----
async function findOrCreateCloseLead(d: any): Promise<string | null> {
  if (!CLOSE) return null;
  try {
    if (d.email) {
      const q = encodeURIComponent('email_address:"' + d.email + '"');
      const r = await fetch("https://api.close.com/api/v1/lead/?_limit=1&query=" + q, { headers: { Authorization: closeAuth } });
      if (r.ok) { const js = await r.json(); if (js.data?.[0]?.id) return js.data[0].id; }
    }
    const body = {
      name: d.name,
      contacts: [{ name: d.name, emails: d.email ? [{ email: d.email, type: "office" }] : [], phones: d.phone ? [{ phone: d.phone, type: "office" }] : [] }],
    };
    const cr = await fetch("https://api.close.com/api/v1/lead/", { method: "POST", headers: { Authorization: closeAuth, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (cr.ok) { const cd = await cr.json(); return cd.id ?? null; }
  } catch (_) { /* non-fatal */ }
  return null;
}
async function addCloseNote(leadId: string, body: string) {
  await fetch("https://api.close.com/api/v1/activity/note/", {
    method: "POST", headers: { Authorization: closeAuth, "Content-Type": "application/json" },
    body: JSON.stringify({ lead_id: leadId, note: body }),
  }).catch(() => {});
}

// ---- Close pipeline: put the opt-in ON the pipeline board (an Opportunity), not just a bare contact ----
// A Close *lead* doesn't show on the pipeline; only an Opportunity does. We open one at the pipeline's
// entry stage, in a single primary pipeline, idempotently (never a duplicate per lead).
let _ctx: { statuses: any[]; pipelineId: string | null } | null = null;
async function closeCtx() {
  if (_ctx) return _ctx;
  let statuses: any[] = [];
  try {
    const r = await fetch("https://api.close.com/api/v1/status/opportunity/", { headers: { Authorization: closeAuth } });
    statuses = r.ok ? ((await r.json()).data || []) : [];
  } catch (_) { statuses = []; }
  const byPipe: Record<string, any[]> = {};
  statuses.forEach((s) => { (byPipe[s.pipeline_id] = byPipe[s.pipeline_id] || []).push(s); });
  const envPipe = Deno.env.get("CLOSE_PIPELINE_ID") || "";
  let primary: string | null = envPipe && byPipe[envPipe] ? envPipe : null;
  if (!primary) { let bestN = -1; for (const pid in byPipe) { const n = byPipe[pid].filter((s) => (s.type || "active") === "active").length; if (n > bestN) { bestN = n; primary = pid; } } }
  _ctx = { statuses: primary ? statuses.filter((s) => s.pipeline_id === primary) : statuses, pipelineId: primary };
  return _ctx;
}
function entryStatusId(statuses: any[]): string | null {
  const active = statuses.filter((s) => (s.type || "active") === "active");
  if (!active.length) return null;
  const kw = active.find((s) => ["new", "lead", "inbound", "opt", "webinar"].some((k) => String(s.label || "").toLowerCase().includes(k)));
  return (kw || active[0]).id;
}
async function ensureCloseOpportunity(closeId: string, source: string): Promise<string> {
  if (!CLOSE || !closeId) return "skipped";
  try {
    const ctx = await closeCtx();
    const statusId = entryStatusId(ctx.statuses);
    if (!statusId) return "no-status";
    const ex = await fetch(`https://api.close.com/api/v1/opportunity/?lead_id=${encodeURIComponent(closeId)}&_limit=1`, { headers: { Authorization: closeAuth } });
    if (ex.ok && (await ex.json()).data?.[0]?.id) return "exists";   // idempotent — one opp per lead
    const cr = await fetch("https://api.close.com/api/v1/opportunity/", {
      method: "POST", headers: { Authorization: closeAuth, "Content-Type": "application/json" },
      body: JSON.stringify({ lead_id: closeId, status_id: statusId, confidence: 20, note: source }),
    });
    return cr.ok ? "created" : "create-failed-" + cr.status;
  } catch (_) { return "error"; }
}

// ---- CC360 / GoHighLevel — UPSERT so existing files get tagged, not duplicated ----
async function upsertCC360(d: any, channel: string): Promise<{ ok: boolean; id?: string; status?: number; reason?: string }> {
  if (!GT || !LOC) return { ok: false, reason: "no token" };
  const [first, ...rest] = (d.name || "").split(" ");
  // Funnel-aware tagging. The Case Study funnel drives its own CC360 workflow, so
  // it must apply THAT workflow's exact "Contact Tag" trigger tags. Every other
  // opt-in keeps the original masterclass tags so its nurture still fires.
  const isCaseStudy = /case[\s-]?study/i.test(`${d.source || ""} ${d.page || ""}`);
  const isReadiness = /readiness scorecard/i.test(`${d.source || ""} ${d.page || ""}`);
  const isLitter = /litter[\s-]?blueprint|profitable litter/i.test(`${d.source || ""} ${d.page || ""}`);
  const isPuppyContent = /puppy[\s-]?content/i.test(`${d.source || ""} ${d.page || ""}`);
  const chTag = channel === "IG_paid" ? "ig-paid" : channel === "IG_inbound" ? "ig-inbound" : "channel-other";
  const tags = isCaseStudy
    ? ["case study - opted in", ...(channel === "IG_paid" ? ["case study - fb ad lead"] : [])]
    : isPuppyContent
    ? ["puppy-content-playbook", "lead-magnet", chTag]
    : isLitter
    ? ["profitable-litter-blueprint", "webinar-registrant", "lead-magnet", chTag]
    : ["masterclass-optin", "revenue-accelerator", "lead-magnet", chTag];
  // Readiness Scorecard completion (they're already a registrant): add a distinct signal + band so
  // Regina's qualifying call has the score, without disturbing the registrant's existing tags.
  if (isReadiness) {
    tags.push("readiness-scorecard-completed");
    if (d.readiness_band) tags.push("readiness-" + String(d.readiness_band).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30));
  }
  // Replay opt-in (they watched/are watching the recording, not the live event) — distinct signal so
  // the automation sends them straight to "watch -> book" instead of live-event reminders.
  if (/replay/i.test(`${d.source || ""} ${d.page || ""}`)) tags.push("replay-registrant");
  // Lead-scoring opt-in: carry the fit band so the team can prioritize (lead-hot / lead-warm / lead-cold).
  if (d.lead_band) tags.push("lead-" + String(d.lead_band).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 20));
  if (d.utm?.utm_campaign) tags.push("campaign-" + String(d.utm.utm_campaign).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40));
  // v2 upsert: merges by email/phone within the location, ADDS tags to existing contacts.
  const base: any = {
    locationId: LOC,
    firstName: first || d.name, lastName: rest.join(" ") || undefined,
    email: d.email, phone: d.phone || undefined,
    source: isCaseStudy ? "Case Study Opt-in" : isReadiness ? "Profitable Litter Readiness Scorecard" : isPuppyContent ? "Puppy Content Playbook" : isLitter ? "Profitable Litter Blueprint" : OFFER, tags,
  };
  // Carry the breeding stage (key: breeding_stage) and Instagram handle (key: instagram) into
  // CC360 custom fields so they show on the contact + Internal Notification. Best-effort: if a
  // field key doesn't exist, step DOWN a tier (drop Instagram, then drop all custom fields) and
  // retry so the contact + tags (the workflow trigger) always land.
  const cf: any[] = [];
  if (d.breeding) cf.push({ key: "breeding_stage", field_value: String(d.breeding) });
  if (d.instagram) cf.push({ key: "instagram", field_value: String(d.instagram).replace(/^@/, "") });
  if (d.lead_score != null) cf.push({ key: "lead_score", field_value: String(d.lead_score) });
  if (d.readiness_score != null) cf.push({ key: "readiness_score", field_value: String(d.readiness_score) });
  // Ad-attribution custom fields. Meta's Conversions API (fired by GHL on the later booking) needs
  // the click id (fbc) + browser id (fbp) to match a booking back to the ad; the UTMs let the team
  // tell paid leads from organic in GHL. These keys must exist as CC360 custom fields — if any is
  // missing the upsert retries on a lower tier (see below) so lead capture never fails.
  const attr: any[] = [];
  if (d.fbp) attr.push({ key: "fbp", field_value: String(d.fbp) });
  if (d.fbc) attr.push({ key: "fbc", field_value: String(d.fbc) });
  if (d.fbclid) attr.push({ key: "fbclid", field_value: String(d.fbclid) });
  const u = d.utm || {};
  ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach((k) => { if (u[k]) attr.push({ key: k, field_value: String(u[k]) }); });
  if (d.page) attr.push({ key: "landing_url", field_value: String(d.page) });
  cf.push(...attr);
  // Try richest payload first, then step DOWN so the trigger tags (and at least fbc/fbp) still land:
  //   full (all custom fields) -> attribution-only -> breeding-only -> no custom fields.
  const tiers: any[] = [base];
  if (d.breeding) tiers.unshift({ ...base, customFields: [{ key: "breeding_stage", field_value: String(d.breeding) }] });
  if (attr.length) tiers.unshift({ ...base, customFields: attr });                      // attribution survives even if other field keys are absent
  if (cf.length > (d.breeding ? 1 : 0)) tiers.unshift({ ...base, customFields: cf });   // full tier first
  const doUpsert = (body: any) => fetch("https://services.leadconnectorhq.com/contacts/upsert", {
    method: "POST",
    headers: { Authorization: "Bearer " + GT, Version: "2021-07-28", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  try {
    let r: any = null;
    for (const body of tiers) { r = await doUpsert(body); if (r.ok) break; }  // first tier that lands wins
    if (r && r.ok) { const cd = await r.json(); return { ok: true, id: cd?.contact?.id ?? cd?.id, status: r.status }; }
    return { ok: false, status: r?.status };
  } catch (e) { return { ok: false, reason: String(e) }; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return j({ error: "POST only" }, 405);
  let d: any;
  try { d = await req.json(); } catch { return j({ error: "invalid json" }, 400); }

  if (d.company) return j({ ok: true });                              // honeypot
  const name = String(d.name || "").trim();
  const email = String(d.email || "").trim().toLowerCase();
  const phone = String(d.phone || "").trim();
  if (!name || !emailOk(email)) return j({ error: "name and a valid email are required" }, 400);
  d = { ...d, name, email, phone };

  // Run the full fan-out as a tracked background task. The opt-in page navigates to /watch
  // right after submit (and aborts its request), which previously CANCELLED this function
  // mid-flight — CC360 (step 1) landed, but the later Close + Slack steps were killed.
  // EdgeRuntime.waitUntil keeps the isolate alive until every step finishes, disconnect or not.
  const work = (async () => {

  // Affiliate attribution — a lead who arrives through ?ref=CODE is tied to that
  // partner. First-touch: we never overwrite an existing referrer downstream.
  const refCode = String(d.ref || d.affiliate || "").trim();
  let affiliateId: string | null = null;
  if (refCode) {
    try {
      const a = await supabase.from("affiliates").select("id").ilike("ref_code", refCode).limit(1).maybeSingle();
      affiliateId = a.data?.id != null ? String(a.data.id) : null;
    } catch (_) { /* affiliates schema not applied yet — non-fatal */ }
  }

  const channel = channelFromUtm(d.utm);
  const isCaseStudy = /case[\s-]?study/i.test(`${d.source || ""} ${d.page || ""}`);
  const isLitter = /litter[\s-]?blueprint|profitable litter/i.test(`${d.source || ""} ${d.page || ""}`);
  // Funnel-aware naming so a Free Case Study opt-in is never labeled "Masterclass".
  // Prefer the source the form declares (e.g. "Case Study Opt-in"); else fall back by funnel.
  const isReadiness = /readiness scorecard/i.test(`${d.source || ""} ${d.page || ""}`);
  const isPuppyContent = /puppy[\s-]?content/i.test(`${d.source || ""} ${d.page || ""}`);
  const funnelLabel = String(d.source || "").trim() || (isCaseStudy ? "Free Case Study Opt-in" : isLitter ? "Profitable Litter Blueprint Opt-in" : "Masterclass Opt-in");
  const offerLabel = isCaseStudy ? "Free Case Study" : isReadiness ? "Profitable Litter Readiness Scorecard" : isPuppyContent ? "Puppy Content Playbook" : isLitter ? "Profitable Litter Blueprint" : OFFER;
  const result: any = { ok: true, action: null, os: false, close: false, cc360: false, offer: offerLabel };

  // 2) CC360 / GHL — upsert first so we can carry cc360_id onto the Sales OS row (keeps identity in sync).
  let cc360Id: string | null = null;
  try {
    const cc = await upsertCC360(d, channel);
    result.cc360 = cc.ok; cc360Id = cc.id ?? null;
    if (!cc.ok) result.cc360_status = cc.status;
  } catch (e) { result.cc360_error = String((e as any)?.message ?? e); }

  // 3) Close — find-or-create the sales-CRM lead (dedup by email).
  let closeId: string | null = null;
  try { closeId = await findOrCreateCloseLead(d); result.close = !!closeId; }
  catch (e) { result.close_error = String((e as any)?.message ?? e); }

  // 1) Sales OS — the source of truth. One row per person; never clobber good data.
  try {
    // Identity resolution: match on email OR any external id we just learned.
    let existing: any = null;
    if (email) {
      const r = await supabase.from("leads").select("lead_id,status,marketing_qualified,current_owner_id,cc360_id,close_id,affiliate_id").eq("email", email).limit(1).maybeSingle();
      existing = r.data ?? null;
    }
    if (!existing && cc360Id) {
      const r = await supabase.from("leads").select("lead_id,status,marketing_qualified,current_owner_id,cc360_id,close_id,affiliate_id").eq("cc360_id", cc360Id).limit(1).maybeSingle();
      existing = r.data ?? null;
    }

    let leadId: string | null = null;
    if (existing) {
      // UPDATE existing file — fill blanks only, mark MQL, gentle status nudge.
      const patch: any = { marketing_qualified: true };
      if (name && name !== "Unknown") patch.name = name;
      if (phone) patch.phone = phone;
      if (cc360Id && !existing.cc360_id) patch.cc360_id = cc360Id;
      if (closeId && !existing.close_id) patch.close_id = closeId;
      if (affiliateId && !existing.affiliate_id) patch.affiliate_id = affiliateId; // first-touch attribution
      // Only advance a cold lead to "engaged" — never downgrade someone already in the pipeline.
      if (!existing.status || existing.status === "new") patch.status = "engaged";
      await supabase.from("leads").update(patch).eq("lead_id", existing.lead_id);
      leadId = existing.lead_id;
      result.action = "updated";
    } else {
      // NEW top-of-funnel lead — marketing-qualified, unassigned (setters/routing work these).
      const ins = await supabase.from("leads").insert({
        name, email, phone: phone || null,
        channel, first_source_system: "CC360",
        marketing_qualified: true, sales_qualified: false, status: "new",
        cc360_id: cc360Id, close_id: closeId, affiliate_id: affiliateId,
      }).select("lead_id").single();
      leadId = ins.data?.lead_id ?? null;
      result.action = "inserted";
    }

    if (leadId) {
      result.os = true; result.lead_id = leadId;
      // Opt-in note (best-effort — a schema/constraint mismatch must not fail capture).
      try { await supabase.from("lead_notes").insert({ lead_id: leadId, kind: "note", body: noteBody(d, channel, funnelLabel), ts: new Date().toISOString() }); }
      catch (_) { /* non-fatal */ }
    }
  } catch (e) { result.os_error = String((e as any)?.message ?? e); }

  // Close note last, now that we know the story (best-effort).
  try { if (closeId) await addCloseNote(closeId, noteBody(d, channel, funnelLabel)); } catch (_) { /* non-fatal */ }

  // Put the opt-in ON the Close pipeline (Opportunity), so it shows on the board — not just as a contact.
  try { if (closeId) result.close_opp = await ensureCloseOpportunity(closeId, refCode ? `${funnelLabel} · Affiliate: ${refCode}` : funnelLabel); } catch (_) { /* non-fatal */ }

  // Instant Slack alert for Case Study opt-ins — full detail, fires the moment they submit
  // (independent of the CC360 workflow). Mark the OS row notified so the slack-notify cron
  // doesn't double-post the same lead.
  if (isCaseStudy && SLACK) {
    const chLabel = channel === "IG_paid" ? "Paid / FB ad" : channel === "IG_inbound" ? "Organic / IG" : "Other";
    const msg = [
      "🎯 *New Case Study opt-in*",
      `*Name:* ${name}`,
      `*Email:* ${email}`,
      `*Phone:* ${phone || "—"}`,
      d.breeding ? `*Breeding:* ${d.breeding}` : null,
      d.instagram ? `*Instagram:* @${String(d.instagram).replace(/^@/, "")}` : null,
      `*Source:* ${chLabel}`,
      refCode ? `*Affiliate ref:* ${refCode}` : null,
      d.page ? `*Page:* ${d.page}` : null,
    ].filter(Boolean).join("\n");
    result.slack = await slackPing(msg);
    if (result.slack && result.lead_id) {
      try { await supabase.from("leads").update({ slack_notified: true }).eq("lead_id", result.lead_id); } catch (_) { /* non-fatal */ }
    }
  }

  return result;
  })();

  // Keep the function alive until the fan-out completes even if the browser has already
  // redirected away. Falls back to a plain await on runtimes without waitUntil.
  try { (globalThis as any).EdgeRuntime?.waitUntil?.(work); } catch (_) { /* older runtime */ }
  return j(await work);
});
