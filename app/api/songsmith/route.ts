import { createHash } from "node:crypto";
import { conversationalTurn } from "@/lib/songsmith/conversation";
import { parseChat, type ChatInput } from "@/lib/songsmith/schema";
import { createGroqProvider } from "@/lib/songsmith/provider.mjs";

export const runtime = "nodejs";
export const maxDuration = 20;

const MAX_BODY_BYTES = 48 * 1024;
const FREE_GROQ_MODEL = "openai/gpt-oss-120b";
const attempts = new Map<string, number[]>();
const fields = ["occasion", "recipient", "language", "genre", "mood", "vocals", "story", "duration", "wishes", "title"] as const;
type Action = "chat" | "generate";

function safeResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff", Vary: "Origin" } });
}

function allow(key: string) {
  const now = Date.now();
  for (const [stored, times] of attempts) {
    const recent = times.filter((time) => now - time < 15 * 60_000);
    if (recent.length) attempts.set(stored, recent); else attempts.delete(stored);
  }
  if (attempts.size > 10_000 && !attempts.has(key)) attempts.delete(attempts.keys().next().value!);
  const recent = attempts.get(key) ?? [];
  if (recent.length >= 5) return false;
  attempts.set(key, [...recent, now]);
  return true;
}

function failureCategory(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  if (code === "AI_RATE_LIMITED") return "provider_rate_limited";
  if (code === "AI_SCHEMA_INVALID" || code === "AI_RESPONSE_INVALID" || code === "AI_INPUT_TOO_LARGE") return "invalid_model_response_or_input";
  if (code === "AI_NOT_CONFIGURED" || code === "AI_CONFIG_INVALID") return "configuration";
  if (code === "TimeoutError" || code === "AbortError") return "timeout";
  return "provider_unavailable";
}

function fallback(input: ChatInput, action: Action) {
  const turn = conversationalTurn({ briefing: input.briefing, artifacts: input.artifacts, ...(input.production ? { production: input.production } : {}) }, input.history, input.message, "de", action, input.nextField);
  return { ...turn, mode: "demo" as const, notice: "Regelbasierter Demo-Modus. Die KI war nicht verf�gbar oder wurde nicht aktiviert; deine Angaben bleiben erhalten." };
}

export async function POST(request: Request) {
  try {
    const host = request.headers.get("x-forwarded-host")?.split(",")[0].trim() ?? request.headers.get("host");
    const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? new URL(request.url).protocol.slice(0, -1);
    const origin = request.headers.get("origin");
    let expected = "";
    try { if (host) expected = new URL(`${protocol}://${host}`).origin; } catch { /* malformed host */ }
    if (!origin || origin !== expected) return safeResponse({ message: "Die Anfrage konnte nicht gepr�ft werden. Bitte lade die Seite neu." }, 403);
    const address = request.headers.get("x-real-ip") ?? request.headers.get("x-vercel-forwarded-for") ?? "unknown";
    const key = createHash("sha256").update(address).digest("hex");
    if (!allow(key)) return safeResponse({ message: "Zu viele Nachrichten in kurzer Zeit. Bitte warte kurz." }, 429);
    const declaredLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return safeResponse({ message: "Das Briefing ist zu umfangreich." }, 413);
    if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return safeResponse({ message: "Die Nachricht konnte nicht gelesen werden." }, 415);
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = request.body?.getReader();
    if (!reader) return safeResponse({ message: "Die Nachricht fehlt." }, 400);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) { await reader.cancel(); return safeResponse({ message: "Das Briefing ist zu umfangreich." }, 413); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const raw = JSON.parse(Buffer.concat(chunks.map((part) => Buffer.from(part)), size).toString("utf8")) as Record<string, unknown>;
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || (raw.action !== "chat" && raw.action !== "generate")) return safeResponse({ message: "Die Anfrage ist ung�ltig." }, 400);
    const action = raw.action as Action;
    const chat = { ...raw };
    delete chat.action;
    const input = parseChat(chat);
    if (!input.aiConsent) return safeResponse(fallback(input, action));
    if (process.env.SONGSMITH_AI_ENABLED !== "true" || !process.env.GROQ_API_KEY || (process.env.SONGSMITH_AI_MODEL && process.env.SONGSMITH_AI_MODEL !== FREE_GROQ_MODEL)) return safeResponse(fallback(input, action));
    try {
      const respond = createGroqProvider({ apiKey: process.env.GROQ_API_KEY, model: FREE_GROQ_MODEL });
      const modelTurn = await respond({ ...input, action });
      const briefing = Object.fromEntries(fields.map((field) => [field, modelTurn.briefing[field] || input.briefing[field]]));
      const artifacts = { lyrics: modelTurn.artifacts.lyrics || input.artifacts.lyrics, style: modelTurn.artifacts.style || input.artifacts.style };
      console.info("Songsmith AI response generated", { model: modelTurn.model, usage: modelTurn.usage });
      return safeResponse({ ...modelTurn, briefing, artifacts });
    } catch (error) {
      console.error("Songsmith AI request fell back", { category: failureCategory(error) });
      return safeResponse(fallback(input, action));
    }
  } catch {
    return safeResponse({ message: "Die Nachricht konnte nicht verarbeitet werden. Deine Angaben bleiben erhalten." }, 400);
  }
}

