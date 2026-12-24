// DUXXLER STORE – Edge Function: send-delivery-email
// Sends the premium delivery email for an order that is ALREADY delivered. It never allocates stock.
//
// DEPLOY (Supabase dashboard): Edge Functions > Deploy a new function > Via Editor, name it exactly
//   send-delivery-email   then paste this whole file and click Deploy. Keep "Verify JWT" ON.
// SECRETS (Edge Functions > Secrets): ADMIN_EMAIL, and EITHER
//   a) SMTP:   SMTP_HOST, SMTP_PORT (use 465), SMTP_USER, SMTP_PASS, SMTP_FROM (e.g. noreply@duxxlerstore.live)
//   b) Resend: RESEND_API_KEY, SMTP_FROM
//   Optional: SMTP_FROM_NAME (default "DUXXLER STORE"). Supabase blocks outgoing ports 25 and 587, so use 465.

import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.14";

// ===== BEGIN BUILDER (pure functions: no network, easy to test) =====
const BRAND = "DUXXLER STORE";
const esc = (s: any) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const SECRETISH = /pass|pin|key|token|secret/i;

function parseSecret(type: string, secret: string) {
  const parts = String(secret || "").split(" | ").map((x) => x.trim()).filter(Boolean);
  const main = parts[0] || "", rest = parts.slice(1), fields: any[] = [];
  const labeled = (x: string) => { const i = x.indexOf(": "); return i > 0 && i < 28 ? [x.slice(0, i), x.slice(i + 2)] : null; };
  const extra = (x: string) => { const l = labeled(x); return l ? { label: l[0], value: l[1], kind: SECRETISH.test(l[0]) ? "secret" : "text" } : { label: "Note", value: x, kind: "text" }; };
  if (type === "code") fields.push({ label: "Redeem code", value: main, kind: "code" });
  else if (type === "link") fields.push({ label: "Access link", value: main, kind: "link" });
  else if (type === "custom") { parts.forEach((x) => fields.push(extra(x))); return fields; }
  else {
    const i = main.indexOf(":");
    if (i > 0) fields.push({ label: "Email / Username", value: main.slice(0, i).trim(), kind: "text" }, { label: "Password", value: main.slice(i + 1).trim(), kind: "secret" });
    else fields.push({ label: "Email / Username", value: main, kind: "text" });
  }
  rest.forEach((x) => fields.push(extra(x)));
  return fields;
}

function defaultSteps(type: string) {
  if (type === "code") return ["Open the official redemption page.", "Sign in to the appropriate account.", "Enter the redeem code shown above.", "Follow the on-screen redemption steps.", "Confirm that your subscription is activated."];
  if (type === "link") return ["Open the access link shown above.", "Sign in or create an account if asked.", "Accept the invitation or activation.", "Start using your subscription."];
  return ["Open the official product website or application.", "Enter the provided login email or username.", "Enter the provided password.", "Follow any additional account-specific instructions.", "Start using your subscription."];
}
const stepsOf = (p: any) => { const l = String(p.instructions || "").split("\n").map((x) => x.trim()).filter(Boolean); return l.length ? l : defaultSteps(p.delivery_type); };

const fmtDate = (d: any) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" });
function addMonths(start: string, m: number) { const d = new Date(start + "T00:00:00Z"); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d; }
const planLabel = (m: number) => m + (m == 1 ? " Month" : " Months");

function buildEmail(d: any) {
  const site = String(d.siteUrl || "").replace(/\/+$/, ""), dash = site ? site + "/#account" : "#";
  const support = d.supportEmail ? `<a href="mailto:${esc(d.supportEmail)}" style="color:#00ffa3;text-decoration:none;">${esc(d.supportEmail)}</a>` : "";
  const box = (inner: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px 0;"><tr><td style="background-color:#0b0720;border:1px solid #2d2766;border-radius:12px;padding:12px 14px;color:#ffffff;font-family:Consolas,Menlo,'Courier New',monospace;font-size:15px;line-height:1.5;word-break:break-all;">${inner}</td></tr></table>`;
  const lab = (t: string) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#9d98c9;margin:0 0 6px 0;">${esc(t)}</div>`;
  const btn = (href: string, text: string, green?: boolean) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0;"><tr><td align="center" bgcolor="${green ? "#00c98d" : "#5410e8"}" style="border-radius:12px;background-color:${green ? "#00c98d" : "#5410e8"};${green ? "" : "background-image:linear-gradient(135deg,#5410e8,#3a7bd5);"}"><a href="${esc(href)}" style="display:inline-block;padding:14px 30px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:${green ? "#04210f" : "#ffffff"};text-decoration:none;border-radius:12px;">${esc(text)}</a></td></tr></table>`;
  const cards = d.items.map((it: any) => {
    const logo = /^https?:\/\//.test(it.logo || "")
      ? `<img src="${esc(it.logo)}" width="48" height="48" alt="" style="display:block;width:48px;height:48px;border-radius:12px;background-color:#ffffff;object-fit:contain;">`
      : `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="48" height="48" align="center" style="width:48px;height:48px;border-radius:12px;background-color:${esc(it.color || "#5410e8")};color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:bold;">${esc((it.product || "?")[0])}</td></tr></table>`;
    let access = "";
    if (d.policy === "email") {
      access = it.fields.map((f: any) => {
        if (f.kind === "code") return lab(f.label) + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px 0;"><tr><td align="center" style="background-color:#0b0720;border:2px dashed #00ffa3;border-radius:12px;padding:18px 12px;color:#ffffff;font-family:Consolas,Menlo,'Courier New',monospace;font-size:22px;letter-spacing:2px;font-weight:bold;word-break:break-all;">${esc(f.value)}</td></tr></table>`;
        if (f.kind === "link" && /^https?:\/\//.test(f.value)) return lab(f.label) + box(esc(f.value)) + btn(f.value, "Open access link", true);
        return lab(f.label) + box(esc(f.value));
      }).join("");
    } else {
      access = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px 0;"><tr><td style="background-color:#0b0720;border:1px solid #2d2766;border-radius:12px;padding:16px;color:#d9d6f5;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;">For your security, your access details are not shown in this email. Open your DUXXLER STORE account to view and copy them safely.</td></tr></table>`;
    }
    const steps = it.steps.map((s: string, i: number) => `<tr><td width="30" valign="top" style="padding:5px 0;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="24" height="24" align="center" style="width:24px;height:24px;border-radius:12px;background-color:#2a2170;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;">${i + 1}</td></tr></table></td><td style="padding:5px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#d9d6f5;">${esc(s)}</td></tr>`).join("");
    const url = it.type === "code" ? it.redeemUrl : it.loginUrl;
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px 0;"><tr><td style="background-color:#15103a;border:1px solid #2d2766;border-radius:18px;padding:22px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="60" valign="middle">${logo}</td><td valign="middle" style="font-family:Arial,Helvetica,sans-serif;"><div style="font-size:18px;font-weight:bold;color:#ffffff;">${esc(it.product)}</div><div style="font-size:13px;color:#9d98c9;">Plan: ${esc(planLabel(it.months))} &nbsp;·&nbsp; Valid until ${esc(fmtDate(it.end))}</div></td></tr></table>
<div style="height:16px;line-height:16px;font-size:12px;">&nbsp;</div>
<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#00ffa3;margin:0 0 12px 0;">${it.type === "code" ? "Your redeem code" : "Account access details"}</div>
${access}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 16px 0;"><tr><td width="33%" style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#9d98c9;">Starts<br><b style="font-size:14px;color:#ffffff;">${esc(fmtDate(it.start))}</b></td><td width="33%" style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#9d98c9;">Expires<br><b style="font-size:14px;color:#ffffff;">${esc(fmtDate(it.end))}</b></td><td width="34%" style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#9d98c9;">Status<br><b style="font-size:14px;color:#00ffa3;">Active</b></td></tr></table>
${it.message ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px 0;"><tr><td style="background-color:#1d1650;border-left:3px solid #00ffa3;border-radius:8px;padding:12px 14px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#ffffff;">${esc(it.message)}</td></tr></table>` : ""}
<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#00ffa3;margin:0 0 8px 0;">How to access your product</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${steps}</table>
${url && /^https?:\/\//.test(url) ? btn(url, it.type === "code" ? "Open official redemption page" : "Open official website") : ""}
</td></tr></table>`;
  }).join("");

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(BRAND)}</title>
<style>@media only screen and (max-width:620px){.wrap{width:100%!important}.pad{padding:18px 14px!important}}</style></head>
<body style="margin:0;padding:0;background-color:#0b0720;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0b0720" style="background-color:#0b0720;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;">
<tr><td class="pad" style="padding:0 6px 18px 6px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="44" height="44" align="center" bgcolor="#00d9a0" style="width:44px;height:44px;border-radius:12px;background-color:#00d9a0;color:#07061a;font-family:Arial,Helvetica,sans-serif;font-size:26px;font-weight:bold;">$</td><td style="padding-left:12px;font-family:Arial,Helvetica,sans-serif;color:#ffffff;font-size:20px;font-weight:bold;letter-spacing:1px;">${esc(BRAND)}<br><span style="font-size:9px;letter-spacing:2px;color:#9d98c9;font-weight:normal;">DIGITAL PRODUCT AND SERVICE</span></td></tr></table></td></tr>
<tr><td class="pad" bgcolor="#5410e8" style="background-color:#5410e8;background-image:linear-gradient(135deg,#5410e8,#3a7bd5);border-radius:20px;padding:30px 28px;font-family:Arial,Helvetica,sans-serif;"><div style="font-size:28px;line-height:1.2;font-weight:bold;color:#ffffff;">Your Digital Product Is Ready!</div><div style="font-size:15px;color:#e6e2ff;margin-top:8px;">Order #${esc(d.orderNum)}</div></td></tr>
<tr><td class="pad" style="padding:24px 6px 6px 6px;font-family:Arial,Helvetica,sans-serif;color:#d9d6f5;font-size:15px;line-height:1.65;"><p style="margin:0 0 12px 0;color:#ffffff;font-size:17px;">Hello ${esc(d.name || "there")},</p><p style="margin:0;">Thank you for purchasing from ${esc(BRAND)}. Your payment has been confirmed, and your digital product has been successfully delivered.</p></td></tr>
<tr><td class="pad" style="padding:18px 6px 6px 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background-color:#15103a;border:1px solid #2d2766;border-radius:14px;padding:16px 18px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.9;color:#d9d6f5;"><span style="color:#9d98c9;">Order ID:</span> <b style="color:#ffffff;">#${esc(d.orderNum)}</b><br><span style="color:#9d98c9;">Product:</span> <b style="color:#ffffff;">${esc(d.items.map((i: any) => i.product).filter((v: any, k: number, a: any[]) => a.indexOf(v) === k).join(", "))}</b><br><span style="color:#9d98c9;">Plan:</span> <b style="color:#ffffff;">${esc(d.items.map((i: any) => planLabel(i.months)).filter((v: any, k: number, a: any[]) => a.indexOf(v) === k).join(", "))}</b><br><span style="color:#9d98c9;">Payment method:</span> <b style="color:#ffffff;">${esc(d.paymentMethod)}</b><br><span style="color:#9d98c9;">Payment status:</span> <b style="color:#00ffa3;">Paid</b></td></tr></table></td></tr>
<tr><td class="pad" style="padding:18px 6px 0 6px;">${cards}</td></tr>
<tr><td class="pad" align="center" style="padding:6px 6px 22px 6px;font-family:Arial,Helvetica,sans-serif;"><div style="color:#9d98c9;font-size:13px;margin-bottom:8px;">Your purchase is always available in your account.</div><table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td align="center" bgcolor="#5410e8" style="border-radius:12px;background-color:#5410e8;background-image:linear-gradient(135deg,#5410e8,#3a7bd5);"><a href="${esc(dash)}" style="display:inline-block;padding:15px 34px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:12px;">View my purchase</a></td></tr></table></td></tr>
<tr><td class="pad" style="border-top:1px solid #2d2766;padding:20px 6px 8px 6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.7;color:#8a85b8;text-align:center;">Thank you for choosing ${esc(BRAND)}.<br>${support ? "For assistance, contact " + support + ".<br>" : "For assistance, reply to this email or contact our support team.<br>"}${site ? `<a href="${esc(site)}" style="color:#00ffa3;text-decoration:none;">${esc(site.replace(/^https?:\/\//, ""))}</a><br>` : ""}&copy; ${new Date().getFullYear()} ${esc(BRAND)} · Your Digital World, One Store.</td></tr>
</table></td></tr></table></body></html>`;

  const text: string[] = [`${BRAND} – Your Digital Product Is Ready!`, ``, `Hello ${d.name || "there"},`, ``, `Thank you for purchasing from ${BRAND}. Your payment has been confirmed and your digital product has been delivered.`, ``, `Order ID: #${d.orderNum}`, `Payment method: ${d.paymentMethod}`, `Payment status: Paid`, ``];
  d.items.forEach((it: any) => {
    text.push(`== ${it.product} (${planLabel(it.months)}) ==`, `Starts: ${fmtDate(it.start)}`, `Expires: ${fmtDate(it.end)}`);
    if (d.policy === "email") it.fields.forEach((f: any) => text.push(`${f.label}: ${f.value}`));
    else text.push(`Your access details are available in your account: ${dash}`);
    if (it.message) text.push(``, it.message);
    text.push(``, `How to access:`); it.steps.forEach((s: string, i: number) => text.push(`${i + 1}. ${s}`));
    const u = it.type === "code" ? it.redeemUrl : it.loginUrl; if (u) text.push(`Official page: ${u}`);
    text.push(``);
  });
  text.push(`View your purchase: ${dash}`, ``, `Thank you for choosing ${BRAND}.`, d.supportEmail ? `Support: ${d.supportEmail}` : ``, site ? `Website: ${site}` : ``);
  const subject = `Your DUXXLER STORE order #${d.orderNum} is ready`;
  return { subject, html, text: text.join("\n") };
}
// ===== END BUILDER =====

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: any, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const PM: any = { bkash: "bKash", nagad: "Nagad" };

async function compose(sb: any, row: any) {
  const { data: order } = await sb.from("orders").select("*").eq("id", row.order_id).single();
  if (!order) throw new Error("Order not found");
  const { data: inv } = await sb.from("inventory").select("id,product_id,months,secret,line").eq("order_id", order.id).eq("status", "sold").order("line");
  if (!inv || !inv.length) throw new Error("No delivered items for this order");   // never allocates stock
  const { data: subs } = await sb.from("subscriptions").select("*").eq("order_id", order.id);
  const ids = [...new Set(inv.map((i: any) => i.product_id).filter(Boolean))];
  const { data: prods } = await sb.from("products").select("*").in("id", ids);
  const { data: st } = await sb.from("settings").select("*").eq("id", 1).single();
  const items = inv.map((i: any) => {
    const p = (prods || []).find((x: any) => x.id === i.product_id) || { name: "Digital product", delivery_type: "account", instructions: "" };
    const s = (subs || []).find((x: any) => x.inventory_id === i.id);
    const months = s ? s.months : (i.months || 1), start = s ? s.start : new Date().toISOString().slice(0, 10);
    return { product: p.name, color: p.color, logo: p.logo, type: p.delivery_type, months, start, end: addMonths(start, months), fields: parseSecret(p.delivery_type, i.secret), steps: stepsOf(p), loginUrl: p.login_url, redeemUrl: p.redeem_url, message: p.delivery_message };
  });
  return buildEmail({ name: order.name, orderNum: order.num, paymentMethod: PM[order.payment_method] || "Mobile banking", items, policy: (st && st.cred_policy) || "email", siteUrl: (st && st.site_url) || "", supportEmail: (st && st.support_email) || Deno.env.get("SMTP_FROM") || "" });
}

function friendly(msg: string) {
  const m = String(msg || "");
  if (/rejected the recipient/i.test(m)) return m + "  → The mail server refused the customer's email address. Check it for typos, or ask the customer for another address.";
  if (/domain.*(not|isn.t).*verif|not verified|verify.*domain/i.test(m)) return m + "  → The sender domain is not verified at your email provider (for example Resend). Verify duxxlerstore.live there, or use a sender address on a verified domain.";
  if (/ECONNREFUSED|ETIMEDOUT|timed? ?out|ENOTFOUND|EAI_AGAIN|Connection (closed|refused)|getaddrinfo/i.test(m)) return m + "  → Could not connect to the mail server. Check SMTP_HOST, and use port 465 (Supabase blocks ports 25 and 587).";
  if (/535|EAUTH|Invalid login|authentication (failed|unsuccessful)|Username and Password not accepted/i.test(m)) return m + "  → The mail server rejected the login. Check SMTP_USER and SMTP_PASS (no spaces) – for Resend the user is 'resend' and the password is your API key.";
  if (/550|553|554|relay|sender.*(rejected|not allowed)|from address/i.test(m)) return m + "  → The mail server refused the sender address. SMTP_FROM must be an address your provider allows.";
  if (/API key|401|invalid.*key/i.test(m)) return m + "  → The email API key is wrong or missing. Check RESEND_API_KEY.";
  return m;
}

async function deliver(mail: any, to: string) {
  const fromAddr = Deno.env.get("SMTP_FROM") || "", fromName = Deno.env.get("SMTP_FROM_NAME") || "DUXXLER STORE";
  if (!fromAddr) throw new Error("SMTP_FROM secret is not set");
  const key = Deno.env.get("RESEND_API_KEY");
  if (key) {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ from: `${fromName} <${fromAddr}>`, to: [to], subject: mail.subject, ...(mail.html ? { html: mail.html } : {}), text: mail.text }) });
    const rt = await r.text();
    if (!r.ok) throw new Error("Resend: " + rt.slice(0, 200));
    let id = ""; try { id = JSON.parse(rt).id || ""; } catch (_) { /* ignore */ }
    return { via: "Resend", ref: id };
  }
  const host = Deno.env.get("SMTP_HOST"), port = Number(Deno.env.get("SMTP_PORT") || 465);
  if (!host) throw new Error("SMTP_HOST secret is not set");
  const tr = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user: Deno.env.get("SMTP_USER"), pass: Deno.env.get("SMTP_PASS") }, connectionTimeout: 15000, socketTimeout: 20000 });
  const info: any = await tr.sendMail({ from: `"${fromName}" <${fromAddr}>`, to, subject: mail.subject, ...(mail.html ? { html: mail.html } : {}), text: mail.text, headers: { "Auto-Submitted": "auto-generated" } });
  const accepted = (info.accepted || []).map(String);
  if (!accepted.length) throw new Error("The mail server rejected the recipient " + to + (info.response ? ": " + String(info.response).slice(0, 120) : ""));
  return { via: "SMTP", ref: String(info.messageId || "") };
}

async function processOne(sb: any, row: any) {
  const stale = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  // Claim the row so two parallel calls can never send the same email twice
  let q = sb.from("order_emails").update({ status: "sending", attempts: row.attempts + 1, claimed_at: new Date().toISOString() }).eq("id", row.id);
  q = row.status === "sending" ? q.eq("status", "sending").lt("claimed_at", stale) : q.in("status", ["pending", "failed"]);
  const { data: claimed, error: claimErr } = await q.select().maybeSingle();
  if (claimErr) return { id: row.id, status: "failed", error: "Database: " + claimErr.message };
  if (!claimed) return { id: row.id, skipped: true };
  try {
    const mail = await compose(sb, claimed);
    const res: any = await deliver(mail, claimed.to_email);
    const done: any = { status: "sent", sent_at: new Date().toISOString(), last_error: null };
    let up: any = await sb.from("order_emails").update({ ...done, provider_ref: res.ref || null }).eq("id", claimed.id);
    if (up.error) await sb.from("order_emails").update(done).eq("id", claimed.id);
    await sb.from("order_events").insert({ order_id: claimed.order_id, kind: "email", message: `Delivery email accepted by the mail server (${res.via}${res.ref ? ", ref " + res.ref : ""}) for ${claimed.to_email}` });
    return { id: claimed.id, status: "sent", to: claimed.to_email };
  } catch (e) {
    const msg = friendly(String((e as any)?.message || e)).slice(0, 400);
    await sb.from("order_emails").update({ status: "failed", last_error: msg }).eq("id", claimed.id);
    await sb.from("order_events").insert({ order_id: claimed.order_id, kind: "email", message: `Delivery email failed: ${msg}` });
    return { id: claimed.id, status: "failed", error: msg };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, srv = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = (Deno.env.get("ADMIN_EMAIL") || "").toLowerCase();
    const uc = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
    const { data: u } = await uc.auth.getUser();
    if (!admin || !u?.user?.email || u.user.email.toLowerCase() !== admin) return json({ error: "Not allowed" }, 403);
    const sb = createClient(url, srv);
    const body = await req.json().catch(() => ({}));
    if (body.check) {   // setup check: reports which settings exist, never their values
      const t = await sb.from("order_emails").select("id").limit(1);
      return json({ check: true, version: "10", db_ok: !t.error, db_error: t.error ? t.error.message : null, admin_set: !!admin, from_set: !!Deno.env.get("SMTP_FROM"),
        mode: Deno.env.get("RESEND_API_KEY") ? "resend" : Deno.env.get("SMTP_HOST") ? "smtp" : "none",
        smtp_complete: !!(Deno.env.get("SMTP_HOST") && Deno.env.get("SMTP_USER") && Deno.env.get("SMTP_PASS")) });
    }
    if (body.test_delivery) {   // sends the REAL delivery email design with sample data to the signed-in admin only
      try {
        const { data: st } = await sb.from("settings").select("*").eq("id", 1).single();
        const start = new Date().toISOString().slice(0, 10);
        const mail = buildEmail({ name: "Test Customer", orderNum: "TEST", paymentMethod: "bKash", policy: (st && st.cred_policy) || "email", siteUrl: (st && st.site_url) || "", supportEmail: (st && st.support_email) || Deno.env.get("SMTP_FROM") || "",
          items: [{ product: "Sample Product (test)", color: "#5410e8", logo: "", type: "account", months: 1, start, end: addMonths(start, 1), fields: parseSecret("account", "test.user@example.com:SamplePassword123 | Profile: 1"), steps: defaultSteps("account"), loginUrl: "https://example.com", redeemUrl: "", message: "This is a design and delivery test." }] });
        const variant = String(body.variant || "full");   // "text" = plain text only, "nolinks" = design without any links, "full" = everything
        mail.subject = "[TEST " + variant.toUpperCase() + "] " + mail.subject;
        let toSend: any = mail;
        if (variant === "text") toSend = { subject: mail.subject, html: undefined, text: mail.text };
        if (variant === "nolinks") toSend = { subject: mail.subject, text: mail.text.replace(/https?:\/\/\S+/g, "(link removed)"), html: mail.html.replace(/<a [^>]*>([\s\S]*?)<\/a>/g, "$1") };
        const tr: any = await deliver(toSend, u.user.email);
        return json({ test_delivery: "sent", variant, to: u.user.email, via: tr.via, ref: tr.ref, policy: (st && st.cred_policy) || "email" });
      } catch (e) { return json({ error: friendly(String((e as any)?.message || e)) }, 500); }
    }
    if (body.lookup) {  // asks the mail provider what really happened to one email (Resend only)
      const { data: m, error: le } = await sb.from("order_emails").select("id,to_email,provider_ref").eq("id", body.lookup).maybeSingle();
      if (le) throw new Error("Database: " + le.message);
      if (!m) return json({ error: "Email record not found" }, 404);
      if (!m.provider_ref) return json({ lookup: "no_ref", to: m.to_email });
      const rk = Deno.env.get("RESEND_API_KEY");
      if (!rk) return json({ lookup: "smtp", to: m.to_email });
      const rr = await fetch("https://api.resend.com/emails/" + encodeURIComponent(m.provider_ref), { headers: { Authorization: "Bearer " + rk } });
      const rt = await rr.text();
      if (!rr.ok) return json({ error: "Resend: " + rt.slice(0, 150) }, 502);
      let ev = "unknown"; try { ev = JSON.parse(rt).last_event || "unknown"; } catch (_) { /* ignore */ }
      return json({ lookup: "resend", to: m.to_email, last_event: ev });
    }
    if (body.test) {    // sends a short test message to the signed-in admin only
      try {
        const tr: any = await deliver({ subject: "DUXXLER STORE – test email", html: "<p style=\"font-family:Arial,sans-serif\">Your DUXXLER STORE email delivery is working. Customers will now receive their delivery emails.</p>", text: "Your DUXXLER STORE email delivery is working." }, u.user.email);
        return json({ test: "sent", to: u.user.email, via: tr.via, ref: tr.ref });
      } catch (e) { return json({ error: friendly(String((e as any)?.message || e)) }, 500); }
    }
    let rows: any[] = [];
    if (body.retry) {
      const stale = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const a = await sb.from("order_emails").select("*").in("status", ["pending", "failed"]).lt("attempts", 5).order("created_at").limit(20);
      if (a.error) throw new Error("Database: " + a.error.message);
      const b = await sb.from("order_emails").select("*").eq("status", "sending").lt("claimed_at", stale).lt("attempts", 5).limit(20);
      if (b.error) throw new Error("Database: " + b.error.message);
      rows = [...(a.data || []), ...(b.data || [])];
    } else if (body.email_id) {
      const { data, error } = await sb.from("order_emails").select("*").eq("id", body.email_id).in("status", ["pending", "failed"]);
      if (error) throw new Error("Database: " + error.message);
      rows = data || [];
    } else if (body.order_id) {
      const { data, error } = await sb.from("order_emails").select("*").eq("order_id", body.order_id).in("status", ["pending", "failed"]).order("created_at", { ascending: false }).limit(1);
      if (error) throw new Error("Database: " + error.message);
      rows = data || [];
      if (!rows.length) {
        const { data: prior, error: e2 } = await sb.from("order_emails").select("id,status,sent_at,kind").eq("order_id", body.order_id).limit(5);
        if (e2) throw new Error("Database: " + e2.message);
        if (prior && prior.length) {
          const sent = prior.find((m: any) => m.status === "sent");
          return json({ results: [], note: sent ? "already_sent" : "in_progress", sent_at: sent ? sent.sent_at : null });
        }
        // Delivered before the email system existed: create the ONE initial delivery email row (idempotent) and send it
        const { data: o, error: e3 } = await sb.from("orders").select("id,email,delivery_status").eq("id", body.order_id).maybeSingle();
        if (e3) throw new Error("Database: " + e3.message);
        if (!o) return json({ results: [], note: "order_not_found" });
        if (o.delivery_status === "pending") return json({ results: [], note: "not_delivered" });
        if (!o.email) return json({ results: [], note: "no_customer_email" });
        const ins = await sb.from("order_emails").insert({ order_id: o.id, kind: "delivery", status: "pending", to_email: o.email }).select().maybeSingle();
        if (ins.error && ins.error.code !== "23505") throw new Error("Database: " + ins.error.message);
        if (ins.data) rows = [ins.data];   // a unique index guarantees only one initial delivery email per order
      }
    }
    const results = [];
    for (const r of rows) results.push(await processOne(sb, r));
    return json({ results });
  } catch (e) {
    return json({ error: String((e as any)?.message || e) }, 500);
  }
});