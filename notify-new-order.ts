// DUXXLER STORE – Edge Function: notify-new-order
// Tells the store owner about every new order within seconds: a premium email, plus an optional Telegram message.
// It only READS the order. It never changes stock, payments or delivery.
//
// DEPLOY (Supabase dashboard): Edge Functions > Deploy a new function > Via Editor, name it exactly
//   notify-new-order    paste this whole file, then Deploy.
//   IMPORTANT: open the function's settings/details and switch "Verify JWT" OFF (the database calls it without a login;
//   the function protects itself with the NOTIFY_SECRET instead).
// SECRETS (Edge Functions > Secrets):
//   NOTIFY_SECRET   – the secret shown in your admin panel when you click "Turn on instant order alerts"
//   ADMIN_EMAIL, SMTP_FROM and your email sender (RESEND_API_KEY, or SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS) – you already have these
//   Optional Telegram:  TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID

import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.14";

// ===== BEGIN BUILDER (pure functions: no network) =====
const BRAND = "DUXXLER STORE";
const esc = (s: any) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);
const taka = (n: any) => "৳" + Math.round(Number(n) || 0).toLocaleString("en-US");
const PMN: any = { bkash: "bKash", nagad: "Nagad" };
const planLabel = (m: number) => m + (m == 1 ? " month" : " months");
const when = (d: any) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });

function buildAlert(d: any) {
  const site = String(d.siteUrl || "").replace(/\/+$/, ""), link = site ? site + "/#admin" : "";
  const method = PMN[d.method] || "Mobile banking";
  const row = (k: string, v: string) => `<tr><td style="padding:6px 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#9d98c9;width:38%;vertical-align:top;">${esc(k)}</td><td style="padding:6px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#ffffff;font-weight:bold;word-break:break-word;">${v}</td></tr>`;
  const items = (d.items || []).map((i: any) => `<tr><td style="padding:9px 0;border-bottom:1px solid #2d2766;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#ffffff;">${esc(i.name)}<br><span style="font-size:12px;color:#9d98c9;">${esc(planLabel(i.m))} &times; ${esc(i.q)}</span></td><td align="right" style="padding:9px 0;border-bottom:1px solid #2d2766;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#ffffff;font-weight:bold;white-space:nowrap;">${esc(taka(i.price * i.q))}</td></tr>`).join("");
  const step = (n: number, t: string) => `<tr><td width="30" valign="top" style="padding:5px 0;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="24" height="24" align="center" style="width:24px;height:24px;border-radius:12px;background-color:#2a2170;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;">${n}</td></tr></table></td><td style="padding:5px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#d9d6f5;">${t}</td></tr>`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(BRAND)}</title>
<style>@media only screen and (max-width:620px){.wrap{width:100%!important}.pad{padding:18px 14px!important}}</style></head>
<body style="margin:0;padding:0;background-color:#0b0720;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0b0720" style="background-color:#0b0720;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;">
<tr><td class="pad" style="padding:0 6px 18px 6px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="44" height="44" align="center" bgcolor="#00d9a0" style="width:44px;height:44px;border-radius:12px;background-color:#00d9a0;color:#07061a;font-family:Arial,Helvetica,sans-serif;font-size:26px;font-weight:bold;">$</td><td style="padding-left:12px;font-family:Arial,Helvetica,sans-serif;color:#ffffff;font-size:20px;font-weight:bold;letter-spacing:1px;">${esc(BRAND)}<br><span style="font-size:9px;letter-spacing:2px;color:#9d98c9;font-weight:normal;">ADMIN ALERT</span></td></tr></table></td></tr>
<tr><td class="pad" bgcolor="#5410e8" style="background-color:#5410e8;background-image:linear-gradient(135deg,#5410e8,#3a7bd5);border-radius:20px;padding:28px;font-family:Arial,Helvetica,sans-serif;"><div style="font-size:14px;color:#e6e2ff;">${d.test ? "Test alert – this is how a real alert looks" : "You have a new order"}</div><div style="font-size:30px;line-height:1.2;font-weight:bold;color:#ffffff;margin-top:6px;">Order #${esc(d.num)}</div><div style="font-size:34px;font-weight:bold;color:#ffffff;margin-top:10px;">${esc(taka(d.total))}</div><div style="font-size:14px;color:#e6e2ff;margin-top:6px;">${esc(method)} &nbsp;·&nbsp; ${esc(when(d.createdAt))}</div></td></tr>
<tr><td class="pad" style="padding:18px 6px 0 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background-color:#15103a;border:1px solid #2d2766;border-radius:16px;padding:18px 20px;">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#00ffa3;margin:0 0 8px 0;">Customer &amp; payment</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row("Customer", esc(d.name || "—"))}${row("Phone", esc(d.phone || "—"))}${row("Email", esc(d.email || "—"))}${row("Payment method", esc(method))}${row("Transaction ID", esc(d.trx || "—"))}${d.sender ? row("Sent from", esc(d.sender)) : ""}${d.discount ? row("Discount", esc(taka(d.discount)) + (d.code ? " (" + esc(d.code) + ")" : "")) : ""}</table></td></tr></table></td></tr>
<tr><td class="pad" style="padding:14px 6px 0 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background-color:#15103a;border:1px solid #2d2766;border-radius:16px;padding:18px 20px;">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#00ffa3;margin:0 0 6px 0;">Items</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items}<tr><td style="padding:12px 0 0 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#9d98c9;">Total</td><td align="right" style="padding:12px 0 0 0;font-family:Arial,Helvetica,sans-serif;font-size:18px;color:#ffffff;font-weight:bold;">${esc(taka(d.total))}</td></tr></table></td></tr></table></td></tr>
<tr><td class="pad" style="padding:14px 6px 0 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background-color:#15103a;border:1px solid #2d2766;border-radius:16px;padding:18px 20px;">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#00ffa3;margin:0 0 8px 0;">What to do next</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${step(1, `Open your ${esc(method)} app and find the payment with Transaction ID <b style="color:#ffffff;">${esc(d.trx || "")}</b>.`)}${step(2, `Make sure the amount is exactly <b style="color:#ffffff;">${esc(taka(d.total))}</b>.`)}${step(3, "Open the order below and click Verify payment and deliver.")}</table></td></tr></table></td></tr>
${link ? `<tr><td class="pad" align="center" style="padding:22px 6px 8px 6px;"><table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td align="center" bgcolor="#5410e8" style="border-radius:12px;background-color:#5410e8;background-image:linear-gradient(135deg,#5410e8,#3a7bd5);"><a href="${esc(link)}" style="display:inline-block;padding:15px 34px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:12px;">Review this order</a></td></tr></table></td></tr>` : ""}
<tr><td class="pad" style="border-top:1px solid #2d2766;padding:18px 6px 6px 6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.7;color:#8a85b8;text-align:center;">${d.pending != null ? `Orders waiting for verification: <b style="color:#ffffff;">${esc(d.pending)}</b><br>` : ""}You receive this because you are the ${esc(BRAND)} store admin.</td></tr>
</table></td></tr></table></body></html>`;

  const text = [`${BRAND} – ${d.test ? "TEST ALERT" : "New order"} #${d.num}`, ``, `Total: ${taka(d.total)} (${method})`, `Transaction ID: ${d.trx || "-"}${d.sender ? "  (from " + d.sender + ")" : ""}`, `Customer: ${d.name || "-"}`, `Phone: ${d.phone || "-"}`, `Email: ${d.email || "-"}`, d.discount ? `Discount: ${taka(d.discount)}${d.code ? " (" + d.code + ")" : ""}` : ``, ``, `Items:`,
    ...(d.items || []).map((i: any) => `- ${i.name} – ${planLabel(i.m)} x${i.q} – ${taka(i.price * i.q)}`), ``,
    `Next: check the payment in your ${method} app, then open the order and click Verify payment and deliver.`, link ? `Review order: ${link}` : ``, d.pending != null ? `Orders waiting for verification: ${d.pending}` : ``].filter((x) => x !== undefined).join("\n");
  const subject = `${d.test ? "[TEST] " : ""}New order #${d.num} – ${taka(d.total)} (${method})`;
  const tg = [`${d.test ? "TEST ALERT – " : ""}New order #${d.num}`, `${taka(d.total)} · ${method}`, `TrxID: ${d.trx || "-"}${d.sender ? " (from " + d.sender + ")" : ""}`, ...(d.items || []).map((i: any) => `${i.name} – ${planLabel(i.m)} ×${i.q}`), `Customer: ${d.name || "-"} · ${d.phone || "-"}`, d.pending != null ? `Waiting for verification: ${d.pending}` : ``, link ? `Open: ${link}` : ``].filter(Boolean).join("\n");
  return { subject, html, text, tg };
}
// ===== END BUILDER =====

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: any, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

function friendly(msg: string) {
  const m = String(msg || "");
  if (/domain.*(not|isn.t).*verif|not verified/i.test(m)) return m + "  → The sender domain is not verified at your email provider.";
  if (/ECONNREFUSED|ETIMEDOUT|timed? ?out|ENOTFOUND|EAI_AGAIN|Connection (closed|refused)/i.test(m)) return m + "  → Could not connect to the mail server. Use SMTP port 465.";
  if (/535|EAUTH|Invalid login|authentication (failed|unsuccessful)/i.test(m)) return m + "  → The mail server rejected the login (SMTP_USER / SMTP_PASS).";
  return m;
}

async function sendEmail(mail: any, to: string) {
  const fromAddr = Deno.env.get("SMTP_FROM") || "", fromName = Deno.env.get("SMTP_FROM_NAME") || "DUXXLER STORE";
  if (!fromAddr) throw new Error("SMTP_FROM secret is not set");
  const key = Deno.env.get("RESEND_API_KEY");
  if (key) {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ from: `${fromName} <${fromAddr}>`, to: [to], subject: mail.subject, html: mail.html, text: mail.text }) });
    const t = await r.text();
    if (!r.ok) throw new Error("Resend: " + t.slice(0, 200));
    return "Resend";
  }
  const host = Deno.env.get("SMTP_HOST"), port = Number(Deno.env.get("SMTP_PORT") || 465);
  if (!host) throw new Error("SMTP_HOST secret is not set");
  const tr = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user: Deno.env.get("SMTP_USER"), pass: Deno.env.get("SMTP_PASS") }, connectionTimeout: 15000, socketTimeout: 20000 });
  const info: any = await tr.sendMail({ from: `"${fromName}" <${fromAddr}>`, to, subject: mail.subject, html: mail.html, text: mail.text, headers: { "Auto-Submitted": "auto-generated" } });
  if (!(info.accepted || []).length) throw new Error("The mail server rejected the recipient " + to);
  return "SMTP";
}

async function sendTelegram(text: string) {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN"), chat = Deno.env.get("TELEGRAM_CHAT_ID");
  if (!token || !chat) return null;
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }) });
  const t = await r.text();
  if (!r.ok) throw new Error("Telegram: " + t.slice(0, 160));
  return "Telegram";
}

// Sends through every configured channel; succeeds if at least one works
async function alertOwner(mail: any) {
  const to = Deno.env.get("ADMIN_EMAIL") || "";
  const ok: string[] = [], bad: string[] = [];
  try { if (!to) throw new Error("ADMIN_EMAIL secret is not set"); ok.push(await sendEmail(mail, to)); } catch (e) { bad.push("Email: " + friendly(String((e as any)?.message || e))); }
  try { const t = await sendTelegram(mail.tg); if (t) ok.push(t); } catch (e) { bad.push(String((e as any)?.message || e)); }
  return { ok, bad };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, srv = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const secret = Deno.env.get("NOTIFY_SECRET") || "", admin = (Deno.env.get("ADMIN_EMAIL") || "").toLowerCase();
    const body = await req.json().catch(() => ({}));
    const hdr = req.headers.get("x-webhook-secret") || "";
    let mode = "";
    if (secret && hdr && same(hdr, secret)) mode = "hook";
    else {
      const uc = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
      const { data: u } = await uc.auth.getUser();
      if (admin && u?.user?.email && u.user.email.toLowerCase() === admin) mode = "admin";
    }
    if (!mode) return json({ error: "Not allowed" }, 403);
    const sb = createClient(url, srv);
    const { data: st } = await sb.from("settings").select("site_url").eq("id", 1).maybeSingle();
    const siteUrl = (st && st.site_url) || "";

    if (body.check) {
      if (mode !== "admin") return json({ error: "Not allowed" }, 403);
      return json({ check: true, version: "1", secret_set: !!secret, admin_set: !!admin, from_set: !!Deno.env.get("SMTP_FROM"),
        mode: Deno.env.get("RESEND_API_KEY") ? "resend" : Deno.env.get("SMTP_HOST") ? "smtp" : "none", telegram: !!(Deno.env.get("TELEGRAM_BOT_TOKEN") && Deno.env.get("TELEGRAM_CHAT_ID")) });
    }
    if (body.test) {
      if (mode !== "admin") return json({ error: "Not allowed" }, 403);
      const mail = buildAlert({ test: true, num: "TEST", total: 1250, discount: 0, method: "bkash", trx: "8N7A6D5EE7", sender: "01XXXXXXXXX", name: "Test Customer", phone: "01XXXXXXXXX", email: "customer@example.com", createdAt: new Date().toISOString(), pending: 1, siteUrl,
        items: [{ name: "Sample Product", m: 1, q: 1, price: 1250 }] });
      const r = await alertOwner(mail);
      return r.ok.length ? json({ test: "sent", channels: r.ok, problems: r.bad }) : json({ error: r.bad.join(" | ") || "No channel is configured" }, 500);
    }
    if (body.order_id) {
      const id = String(body.order_id);
      if (!body.force) {   // idempotent: one alert per order
        const { data: done, error: de } = await sb.from("order_events").select("id").eq("order_id", id).eq("kind", "admin_alert").limit(1);
        if (de) throw new Error("Database: " + de.message);
        if (done && done.length) return json({ skipped: "already_alerted" });
      }
      const { data: o, error: oe } = await sb.from("orders").select("*").eq("id", id).maybeSingle();
      if (oe) throw new Error("Database: " + oe.message);
      if (!o) return json({ error: "Order not found" }, 404);
      const { count } = await sb.from("orders").select("id", { count: "exact", head: true }).eq("payment_status", "verifying").not("status", "in", "(cancelled,failed,refunded)");
      const mail = buildAlert({ num: o.num, total: o.total, discount: o.discount, code: o.code, method: o.payment_method, trx: o.trx_id, sender: o.sender_number, name: o.name, phone: o.phone, email: o.email, createdAt: o.created_at, items: o.items, pending: count, siteUrl });
      const r = await alertOwner(mail);
      await sb.from("order_events").insert({ order_id: id, kind: r.ok.length ? "admin_alert" : "admin_alert_failed", message: r.ok.length ? `Owner alerted via ${r.ok.join(" + ")}` : `Owner alert failed: ${r.bad.join(" | ").slice(0, 300)}` });
      return json({ alerted: r.ok, problems: r.bad });
    }
    return json({ error: "Nothing to do" }, 400);
  } catch (e) {
    return json({ error: String((e as any)?.message || e) }, 500);
  }
});