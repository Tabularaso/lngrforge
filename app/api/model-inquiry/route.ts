import { createHash } from "node:crypto";
import { createEmptyBriefing, detectImageType, MAX_REFERENCE_BYTES, MAX_REFERENCE_IMAGES, MAX_REFERENCE_UPLOAD_BYTES, validateBriefing, validateReferenceImage } from "@/lib/model-forge.mjs";
import { createInquiryRateLimiter, MailConfigurationError, sendModelInquiry } from "@/lib/model-forge-mail.mjs";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const RATE_LIMITER = createInquiryRateLimiter({ limit: 3, windowMs: 15 * 60_000 });

class PayloadTooLargeError extends Error {}

function jsonResponse(body: Record<string, unknown>, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function cleanText(value: FormDataEntryValue | null, maxLength: number, multiline = false) {
  if (typeof value !== "string") return "";
  const normalized = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  const result = multiline ? normalized.trim() : normalized.replace(/[\n\t]/g, " ").trim();
  return result.length <= maxLength ? result : "";
}

function requestKey(request: Request) {
  const address = request.headers.get("x-real-ip") ?? request.headers.get("x-vercel-forwarded-for") ?? "unknown";
  return createHash("sha256").update(address).digest("hex");
}

async function readLimitedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("missing_body");

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total);
}

function makeReference(requestId: string) {
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `LFG-3D-${date}-${requestId.slice(0, 6).toUpperCase()}`;
}

function isBoundedJpeg(bytes: Uint8Array) {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return false;
  let offset = 2;
  let frameFound = false;
  while (offset < bytes.length - 2) {
    if (bytes[offset] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return false;
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 7) return false;
      const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
      const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
      if (width < 1 || height < 1 || width > 10_000 || height > 10_000 || width * height > 40_000_000) return false;
      frameFound = true;
    }
    offset += length;
  }
  return frameFound;
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host");
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProtocol || new URL(request.url).protocol.replace(":", "");
  let expectedOrigin = "";
  try { if (host && (protocol === "http" || protocol === "https")) expectedOrigin = new URL(`${protocol}://${host}`).origin; } catch { /* malformed host */ }
  if (!origin || origin !== expectedOrigin) {
    return jsonResponse({ message: "Die Anfrage konnte nicht geprüft werden. Bitte lade die Seite neu und versuche es erneut." }, 403);
  }

  if (!RATE_LIMITER(requestKey(request))) {
    return jsonResponse({ message: "Zu viele Anfragen in kurzer Zeit. Bitte warte einige Minuten und versuche es erneut." }, 429);
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    return jsonResponse({ message: "Die Anfrage oder die Bilder sind zusammen zu groß. Bitte reduziere die Anzahl der Referenzbilder." }, 413);
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) {
    return jsonResponse({ message: "Das Anfrageformular konnte nicht gelesen werden. Bitte lade die Seite neu." }, 415);
  }

  let formData: FormData;
  try {
    const body = await readLimitedBody(request);
    formData = await new Request("http://localhost", { method: "POST", headers: { "content-type": contentType }, body }).formData();
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return jsonResponse({ message: "Die Anfrage ist zu groß. Bitte reduziere die Anzahl der Referenzbilder." }, 413);
    }
    return jsonResponse({ message: "Das Anfrageformular konnte nicht gelesen werden. Bitte prüfe deine Eingaben und versuche es erneut." }, 400);
  }

  const description = cleanText(formData.get("description"), 3000, true);
  const delivery = cleanText(formData.get("delivery"), 24) as "digital" | "physical" | "both" | "consultation" | "";
  const dimensions = cleanText(formData.get("dimensions"), 120);
  const name = cleanText(formData.get("name"), 120);
  const email = cleanText(formData.get("email"), 254);
  const rightsConfirmed = formData.get("rightsConfirmed") === "true";
  const privacyConfirmed = formData.get("privacyConfirmed") === "true";
  const requestId = cleanText(formData.get("requestId"), 36);

  if (cleanText(formData.get("website"), 300)) {
    return jsonResponse({ message: "Die Anfrage konnte nicht verarbeitet werden." }, 400);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return jsonResponse({ message: "Das Formular ist abgelaufen. Bitte lade die Seite neu und versuche es erneut." }, 400);
  }
  if (description.length < 5 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || name.length < 2) {
    return jsonResponse({ message: "Bitte prüfe deine Beschreibung, deinen Namen und deine E-Mail-Adresse." }, 400);
  }
  if (!privacyConfirmed) {
    return jsonResponse({ message: "Bitte bestätige zuerst die Datenschutzhinweise." }, 400);
  }

  const references = formData.getAll("references");
  if (references.some((item) => typeof item === "string")) {
    return jsonResponse({ message: "Mindestens eine Referenzdatei ist ungültig." }, 400);
  }
  const files = references.filter((item): item is File => item instanceof File && item.size > 0);
  if (references.some((item) => item instanceof File && item.size === 0)) {
    return jsonResponse({ message: "Ein Referenzbild ist leer oder ungültig." }, 400);
  }
  if (files.length > MAX_REFERENCE_IMAGES) {
    return jsonResponse({ message: `Bitte übermittle höchstens ${MAX_REFERENCE_IMAGES} Bilder.` }, 400);
  }
  if (files.length && !rightsConfirmed) {
    return jsonResponse({ message: "Bitte bestätige die erforderlichen Rechte an deinen Referenzbildern." }, 400);
  }

  const referenceBytes = files.reduce((total, file) => total + file.size, 0);
  if (referenceBytes > MAX_REFERENCE_UPLOAD_BYTES) {
    return jsonResponse({ message: "Die komprimierten Referenzbilder dürfen zusammen höchstens 3 MB groß sein." }, 413);
  }

  const uploaded = [];
  for (const file of files) {
    if (file.size > MAX_REFERENCE_BYTES) {
      return jsonResponse({ message: "Ein Referenzbild überschreitet die erlaubte Dateigröße." }, 413);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const validation = validateReferenceImage({ name: file.name, size: file.size, bytes });
    const mimeType = detectImageType(bytes);
    if (!validation.ok || mimeType !== "image/jpeg" || file.type !== "image/jpeg" || !isBoundedJpeg(bytes)) {
      return jsonResponse({ message: "Mindestens ein Referenzbild ist beschädigt oder kein unterstütztes JPG-, PNG- oder WebP-Bild." }, 400);
    }
    uploaded.push({ name: file.name, mimeType, bytes });
  }

  const inquiry = {
    requestId,
    reference: makeReference(requestId),
    createdAt: new Date().toISOString(),
    name,
    email,
    description,
    delivery,
    dimensions,
    references: uploaded,
  };

  const briefingErrors = validateBriefing({ ...createEmptyBriefing(), description, delivery, formats: [], quantity: "1" }, rightsConfirmed || uploaded.length === 0);
  if (briefingErrors.length) {
    return jsonResponse({ message: briefingErrors[0] }, 400);
  }

  try {
    const result = await sendModelInquiry(inquiry);
    return jsonResponse({ reference: result.reference }, 200);
  } catch (error) {
    if (error instanceof MailConfigurationError) {
      return jsonResponse({ message: "Der Anfrageversand ist momentan nicht verfügbar. Deine Eingaben bleiben im Formular erhalten; bitte versuche es später erneut." }, 503);
    }
    console.error("Model inquiry delivery failed", error instanceof Error ? error.name : "unknown_error");
    return jsonResponse({ message: "Deine Anfrage konnte gerade nicht übermittelt werden. Deine Eingaben bleiben erhalten; bitte versuche es erneut." }, 502);
  }
}
