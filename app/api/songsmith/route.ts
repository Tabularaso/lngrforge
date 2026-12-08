import { createHash } from "node:crypto";
import { conversationalTurn } from "@/lib/songsmith/conversation";
import { parseChat, type ChatInput } from "@/lib/songsmith/schema";
import { createGroqProvider } from "@/lib/songsmith/provider.mjs";
import { DEFAULT_SONGSMITH_MODEL, isSongsmithModelId } from "@/lib/songsmith/models";

export const runtime = "nodejs";
export const maxDuration = 20;

const MAX_BODY_BYTES = 48 * 1024;
const FREE_GROQ_MODEL = DEFAULT_SONGSMITH_MODEL;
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

type FallbackCategory = "consent_missing" | "ai_disabled" | "missing_configuration" | "model_not_allowed" | "auth_failure" | "rate_limit" | "model_error" | "timeout" | "invalid_model_response" | "input_too_large" | "provider_unavailable" | "internal_processing";

function failureCategory(error: unknown): FallbackCategory {
  const code = error instanceof Error ? error.message : "";
  if (code === "AI_RATE_LIMITED") return "rate_limit";
  if (code === "AI_AUTH_FAILED") return "auth_failure";
  if (code === "AI_MODEL_ERROR") return "model_error";
  if (code === "AI_SCHEMA_INVALID" || code === "AI_RESPONSE_INVALID" || code === "AI_RESPONSE_TRUNCATED") return "invalid_model_response";
  if (code === "AI_INPUT_TOO_LARGE") return "input_too_large";
  if (code === "AI_NOT_CONFIGURED") return "missing_configuration";
  if (code === "AI_CONFIG_INVALID") return "model_not_allowed";
  if (code === "TimeoutError" || code === "AbortError") return "timeout";
  if (error instanceof TypeError) return "provider_unavailable";
  return "internal_processing";
}

function logFallback(category: FallbackCategory, error?: unknown, model: string = FREE_GROQ_MODEL) {
  const statusCode = error && typeof error === "object" && "status" in error && typeof error.status === "number" ? error.status : null;
  const code = error instanceof Error && ["AI_RATE_LIMITED", "AI_AUTH_FAILED", "AI_MODEL_ERROR", "AI_SCHEMA_INVALID", "AI_RESPONSE_INVALID", "AI_RESPONSE_TRUNCATED", "AI_INPUT_TOO_LARGE", "AI_NOT_CONFIGURED", "AI_CONFIG_INVALID", "AI_PROVIDER_UNAVAILABLE", "TimeoutError", "AbortError"].includes(error.message) ? error.message : null;
  const details = error && typeof error === "object" && "safeDiagnostic" in error && error.safeDiagnostic && typeof error.safeDiagnostic === "object" ? error.safeDiagnostic as Record<string, unknown> : {};
  const safe = (value: unknown, allowed: string[]) => typeof value === "string" && allowed.includes(value) ? value : null;
  const providerCode = typeof details.code === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(details.code) ? details.code : null;
  const promptChars = typeof details.promptChars === "number" && Number.isSafeInteger(details.promptChars) && details.promptChars >= 0 && details.promptChars <= 12_000 ? details.promptChars : null;
  const tokenCount = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 100_000 ? value : null;
  console.error("Songsmith AI request fell back", {
    category, model: isSongsmithModelId(model) ? model : FREE_GROQ_MODEL, statusCode, code,
    stage: safe(details.stage, ["provider_http", "schema_validation", "response_body", "response_json", "model_completion", "model_content"]),
    field: safe(details.field, ["root", "briefing", "artifacts", "nextField", "titles", "briefing.occasion", "briefing.recipient", "briefing.language", "briefing.genre", "briefing.mood", "briefing.vocals", "briefing.story", "briefing.duration", "briefing.wishes", "briefing.title", "artifacts.lyrics", "artifacts.style", "reply", "titles.0", "titles.1", "titles.2"]),
    reason: safe(details.reason, ["not_object", "keys_mismatch", "invalid_value", "over_limit_or_not_array", "not_string", "over_limit", "control_character", "missing", "over_byte_limit", "invalid_envelope", "missing_or_over_limit", "invalid_json"]),
    finishReason: safe(details.finishReason, ["stop", "length", "content_filter", "tool_calls", "function_call"]),
    providerType: safe(details.type, ["invalid_request_error", "authentication_error", "permission_error", "rate_limit_error", "server_error"]),
    providerCode,
    providerParam: safe(details.param, ["model", "messages", "response_format", "reasoning_effort", "reasoning_format", "include_reasoning", "max_completion_tokens", "temperature", "top_p"]),
    providerReason: safe(details.reason, ["reasoning_format_rejected", "reasoning_effort_rejected", "structured_output_rejected", "token_limit_rejected", "sampling_parameter_rejected", "provider_rejected_request"]),
    promptChars, maxInputChars: 12_000, maxHistory: 8,
    maxCompletionTokens: model === "qwen/qwen3.8-27b" ? 3_600 : 1_800,
    promptTokens: tokenCount(details.promptTokens), completionTokens: tokenCount(details.completionTokens),
    totalTokens: tokenCount(details.totalTokens), reasoningTokens: tokenCount(details.reasoningTokens),
    reasoningEffort: "low", includeReasoning: false, responseFormat: "json_schema_strict",
  });
}

const fallbackNotices: Record<FallbackCategory, string> = {
  consent_missing: "Regelbasierter Demo-Modus: Die KI-Einwilligung wurde nicht erteilt. Deine Angaben bleiben erhalten.",
  ai_disabled: "Regelbasierter Demo-Modus: Der KI-Dienst ist für dieses Preview deaktiviert. Deine Angaben bleiben erhalten.",
  missing_configuration: "Regelbasierter Demo-Modus: Die KI-Konfiguration fehlt. Deine Angaben bleiben erhalten.",
  model_not_allowed: "Regelbasierter Demo-Modus: Das konfigurierte Modell ist für den kostenlosen Betrieb nicht freigegeben. Deine Angaben bleiben erhalten.",
  auth_failure: "Regelbasierter Demo-Modus: Die KI-Anmeldung ist fehlgeschlagen. Bitte versuche es später erneut; deine Angaben bleiben erhalten.",
  rate_limit: "Regelbasierter Demo-Modus: Das kostenlose KI-Kontingent ist derzeit ausgeschöpft. Bitte versuche es später erneut; deine Angaben bleiben erhalten.",
  model_error: "Regelbasierter Demo-Modus: Das KI-Modell konnte diese Anfrage nicht verarbeiten. Deine Angaben bleiben erhalten.",
  timeout: "Regelbasierter Demo-Modus: Die KI-Antwort hat zu lange gedauert. Bitte versuche es erneut; deine Angaben bleiben erhalten.",
  invalid_model_response: "Regelbasierter Demo-Modus: Die KI-Antwort hatte ein ungültiges Format. Deine Angaben bleiben erhalten.",
  input_too_large: "Regelbasierter Demo-Modus: Das Gespräch ist für eine einzelne KI-Anfrage zu umfangreich. Deine Angaben bleiben erhalten.",
  provider_unavailable: "Regelbasierter Demo-Modus: Die KI ist vorübergehend nicht erreichbar. Deine Angaben bleiben erhalten.",
  internal_processing: "Regelbasierter Demo-Modus: Die KI-Antwort konnte intern nicht verarbeitet werden. Deine Angaben bleiben erhalten.",
};

function fallback(input: ChatInput, action: Action, category: FallbackCategory) {
  const turn = conversationalTurn({ briefing: input.briefing, artifacts: input.artifacts, ...(input.production ? { production: input.production } : {}) }, input.history, input.message, "de", action, input.nextField);
  return { ...turn, mode: "demo" as const, notice: fallbackNotices[category], fallbackReason: category };
}

export async function POST(request: Request) {
  try {
    const host = request.headers.get("x-forwarded-host")?.split(",")[0].trim() ?? request.headers.get("host");
    const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? new URL(request.url).protocol.slice(0, -1);
    const origin = request.headers.get("origin");
    let expected = "";
    try { if (host) expected = new URL(`${protocol}://${host}`).origin; } catch { /* malformed host */ }
    if (!origin || origin !== expected) return safeResponse({ message: "Die Anfrage konnte nicht geprüft werden. Bitte lade die Seite neu." }, 403);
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
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || (raw.action !== "chat" && raw.action !== "generate")) return safeResponse({ message: "Die Anfrage ist ungültig." }, 400);
    const action = raw.action as Action;
    const requestedModel = raw.model;
    const chat = { ...raw };
    delete chat.action;
    delete chat.model;
    const input = parseChat(chat);
    const isPreview = process.env.VERCEL_ENV === "preview";
    if (isPreview && requestedModel !== undefined && !isSongsmithModelId(requestedModel)) return safeResponse({ message: "Das gewählte Preview-Modell ist nicht freigegeben." }, 400);
    const selectedModel = isPreview && isSongsmithModelId(requestedModel)
      ? requestedModel
      : (process.env.SONGSMITH_AI_MODEL || FREE_GROQ_MODEL);
    if (!input.aiConsent) { logFallback("consent_missing"); return safeResponse(fallback(input, action, "consent_missing")); }
    if (process.env.SONGSMITH_AI_ENABLED !== "true") { logFallback("ai_disabled"); return safeResponse(fallback(input, action, "ai_disabled")); }
    if (!process.env.GROQ_API_KEY) { logFallback("missing_configuration"); return safeResponse(fallback(input, action, "missing_configuration")); }
    if (!isSongsmithModelId(selectedModel) || (!isPreview && selectedModel !== FREE_GROQ_MODEL)) { logFallback("model_not_allowed"); return safeResponse(fallback(input, action, "model_not_allowed")); }
    try {
      const respond = createGroqProvider({ apiKey: process.env.GROQ_API_KEY, model: selectedModel as string });
      const modelTurn = await respond({ ...input, action });
      const briefing = Object.fromEntries(fields.map((field) => [field, modelTurn.briefing[field] || input.briefing[field]]));
      const artifacts = { lyrics: modelTurn.artifacts.lyrics || input.artifacts.lyrics, style: modelTurn.artifacts.style || input.artifacts.style };
      const completionMetadata = modelTurn as typeof modelTurn & { finishReason?: string | null; maxCompletionTokens?: number };
      console.info("Songsmith AI response generated", {
        model: modelTurn.model,
        finishReason: completionMetadata.finishReason ?? null,
        maxCompletionTokens: completionMetadata.maxCompletionTokens ?? (selectedModel === "qwen/qwen3.8-27b" ? 3_600 : 1_800),
        usage: modelTurn.usage,
      });
      return safeResponse({ ...modelTurn, briefing, artifacts });
    } catch (error) {
      const category = failureCategory(error);
      logFallback(category, error, selectedModel);
      return safeResponse(fallback(input, action, category));
    }
  } catch {
    return safeResponse({ message: "Die Nachricht konnte nicht verarbeitet werden. Deine Angaben bleiben erhalten." }, 400);
  }
}
