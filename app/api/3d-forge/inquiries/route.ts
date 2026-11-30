import { createLocalAcceptance, MAX_INQUIRY_BODY_BYTES } from "@/lib/forge-inquiries.mjs";

async function readBoundedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_INQUIRY_BODY_BYTES) {
      await reader.cancel();
      throw new RangeError("body_too_large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" || process.env.FORGE_INQUIRY_ADAPTER !== "memory") {
    return Response.json({ code: "inquiry_unavailable", message: "Der sichere Anfrageeingang ist noch nicht eingerichtet. Nichts wurde übermittelt." }, { status: 503 });
  }

  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).origin !== new URL(request.url).origin) {
    return Response.json({ code: "origin_rejected", message: "Die Anfrage konnte nicht geprüft werden." }, { status: 403 });
  }
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return Response.json({ code: "unsupported_media_type" }, { status: 415 });
  }

  let body: unknown;
  try {
    const raw = await readBoundedBody(request);
    if (!raw) return Response.json({ code: "invalid_body" }, { status: 400 });
    body = JSON.parse(raw);
  } catch (error) {
    if (error instanceof RangeError) return Response.json({ code: "body_too_large" }, { status: 413 });
    return Response.json({ code: "invalid_json" }, { status: 400 });
  }

  const result = createLocalAcceptance(body);
  if (!result.ok) return Response.json({ code: "invalid_inquiry", errors: result.errors }, { status: 400 });
  return Response.json({
    accepted: true,
    mode: "local_test_only",
    duplicate: result.duplicate,
    inquiryReference: result.inquiryReference,
    message: "Nur dieser lokale Entwicklungstest wurde angenommen. Es wurde keine echte Anfrage an LNGR-FORGE gesendet und nichts gespeichert.",
  }, { status: result.duplicate ? 200 : 201 });
}
