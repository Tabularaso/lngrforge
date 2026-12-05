import { createHash, randomUUID } from "node:crypto";
import { createInquiryRateLimiter, MailConfigurationError, sendSongInquiry } from "@/lib/model-forge-mail.mjs";

export const runtime = "nodejs";
export const maxDuration = 30;
const MAX_BODY_BYTES = 64 * 1024;
const allow = createInquiryRateLimiter({ limit: 3, windowMs: 15 * 60_000 });
const briefingFields = ["occasion", "recipient", "language", "genre", "mood", "vocals", "story", "duration", "wishes", "title"] as const;
const credentials = /(?:sk-[a-z0-9_-]{18,}|AKIA[A-Z0-9]{16}|-----BEGIN [\w ]*PRIVATE KEY-----|\beyJ[\w-]{15,}\.[\w-]{15,}\.[\w-]{10,})/i;

function response(message: string, status: number, extra: Record<string, unknown> = {}) {
  return Response.json({ message, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

async function readJson(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("missing_body");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength; if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new Error("too_large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks.map((part) => Buffer.from(part)), size).toString("utf8"));
}

function text(value: unknown, max: number, multiline = false) {
  if (typeof value !== "string") return "";
  const normalized = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  const safe = multiline ? normalized : normalized.replace(/[\n\t]/g, " ");
  return safe.length <= max && !credentials.test(safe) ? safe : "";
}

export async function POST(request: Request) {
  const host = request.headers.get("x-forwarded-host")?.split(",")[0].trim() ?? request.headers.get("host");
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? new URL(request.url).protocol.slice(0, -1);
  const origin = request.headers.get("origin");
  let expected = ""; try { if (host) expected = new URL(`${protocol}://${host}`).origin; } catch { /* malformed host */ }
  if (!origin || origin !== expected) return response("Die Anfrage konnte nicht geprüft werden. Bitte lade die Seite neu.", 403);
  const address = request.headers.get("x-real-ip") ?? request.headers.get("x-vercel-forwarded-for") ?? "unknown";
  if (!allow(createHash("sha256").update(address).digest("hex"))) return response("Zu viele Anfragen in kurzer Zeit. Bitte versuche es später erneut.", 429);
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return response("Das Briefing ist zu umfangreich.", 413);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return response("Das Formular konnte nicht gelesen werden.", 415);
  let raw: unknown;
  try { raw = await readJson(request); } catch (error) { return response(error instanceof Error && error.message === "too_large" ? "Das Briefing ist zu umfangreich." : "Das Formular enthält ungültige Daten.", error instanceof Error && error.message === "too_large" ? 413 : 400); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return response("Bitte prüfe deine Angaben.", 400);
  const body = raw as Record<string, unknown>;
  if (text(body.website, 200)) return response("Die Anfrage konnte nicht verarbeitet werden.", 400);
  const name = text(body.name, 120), email = text(body.email, 254), lyrics = text(body.lyrics, 4000, true), style = text(body.style, 1200, true);
  if (name.length < 2 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return response("Bitte prüfe Namen und E-Mail-Adresse.", 400);
  if (body.rightsConfirmed !== true || body.privacyConfirmed !== true) return response("Bitte bestätige Rechte und Datenschutzhinweise.", 400);
  if (!body.briefing || typeof body.briefing !== "object" || Array.isArray(body.briefing)) return response("Das Songbriefing fehlt.", 400);
  const rawBriefing = body.briefing as Record<string, unknown>;
  const briefing: Record<string, string> = {};
  for (const field of briefingFields) {
    briefing[field] = text(rawBriefing[field], 600, field === "story" || field === "wishes");
    if (typeof rawBriefing[field] !== "string" || (rawBriefing[field] as string).length > 600 || credentials.test(rawBriefing[field] as string)) return response("Ein Briefingfeld ist ungültig oder zu lang.", 400);
  }
  if (!briefing.occasion && !briefing.story && !briefing.wishes) return response("Erzähl uns noch kurz, worum es in deinem Song gehen soll.", 400);
  const requestId = randomUUID();
  const reference = `LFG-MUSIC-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${requestId.slice(0, 6).toUpperCase()}`;
  try {
    const result = await sendSongInquiry({ requestId, reference, createdAt: new Date().toISOString(), name, email, briefingLines: briefingFields.map((field) => `${field}: ${briefing[field] || "Nicht angegeben"}`), lyrics, style });
    return response("Anfrage angenommen.", 200, { reference: result.reference });
  } catch (error) {
    if (error instanceof MailConfigurationError) return response("Der Anfrageversand ist momentan nicht verfügbar. Deine Angaben bleiben im Formular erhalten.", 503);
    console.error("Song inquiry delivery failed", error instanceof Error ? error.name : "unknown_error");
    return response("Deine Anfrage konnte gerade nicht übermittelt werden. Deine Angaben bleiben erhalten.", 502);
  }
}
