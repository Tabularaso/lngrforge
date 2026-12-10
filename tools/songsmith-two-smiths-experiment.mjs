#!/usr/bin/env node
// two-smiths-runner-revision: compact-director-brief-v1
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CAMPAIGN_PATH = path.join(ROOT, "tests/fixtures/songsmith-arena-campaign.json");
const BASELINE_PATH = path.join(ROOT, "tests/fixtures/songsmith-two-smiths-baseline-v5.json");
const REPORT_PATH = process.env.SONGSMITH_TWO_SMITHS_REPORT || path.join(ROOT, "songsmith-two-smiths-report.md");
const STATE_PATH = process.env.SONGSMITH_TWO_SMITHS_STATE || path.join(ROOT, "songsmith-two-smiths-state.json");
const MODEL = process.env.SONGSMITH_TWO_SMITHS_MODEL || "openai/gpt-oss-120b";
const PROVIDER = MODEL.startsWith("@cf/") ? "cloudflare" : MODEL.endsWith(":free") ? "openrouter" : "groq";
const MODEL_LABEL = MODEL === "openai/gpt-oss-120b" ? "GPT-OSS 120B" : MODEL;
const MODEL_ALLOWLIST = {
  groq: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"],
  cloudflare: ["@cf/zai-org/glm-4.7-flash", "@cf/google/gemma-4-26b-a4b-it", "@cf/nvidia/nemotron-3-120b-a12b"],
  openrouter: ["nvidia/nemotron-3-ultra-550b-a55b:free", "google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free"],
};
const BASELINE_OUTPUT_BUDGET = 1800;
const MODEL_OUTPUT_BUDGET = MODEL === "qwen/qwen3.8-27b" ? 3600 : 1800;
const DIRECTOR_OUTPUT_BUDGET = 600;
const CALL_GAP_MS = 65_000;
const apiKey = PROVIDER === "groq" ? process.env.GROQ_API_KEY
  : PROVIDER === "cloudflare" ? process.env.CLOUDFLARE_API_TOKEN
    : process.env.OPENROUTER_API_KEY;
const ENDPOINT = PROVIDER === "groq" ? "https://api.groq.com/openai/v1/chat/completions"
  : PROVIDER === "cloudflare" ? "https://api.cloudflare.com/client/v4/accounts/" + (process.env.CLOUDFLARE_ACCOUNT_ID || "") + "/ai/v1/chat/completions"
    : "https://openrouter.ai/api/v1/chat/completions";
const campaign = JSON.parse(fs.readFileSync(CAMPAIGN_PATH, "utf8"));
const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8"));
const selectedCases = (process.env.SONGSMITH_TWO_SMITHS_CASES || "A,B,C")
  .split(",").map((x) => x.trim().toUpperCase()).filter((x) => ["A", "B", "C"].includes(x));
const phase = process.env.SONGSMITH_TWO_SMITHS_PHASE || "bard";
let records = [];
let haltReason = null;
let lastCallAt = 0;
let completed = false;

const BARD_SYSTEM = [
  "Du bist The Bard, ein professioneller Songwriter. Du erhältst ausschließlich einen Kundenauftrag oder ein knappes Songbriefing. Schreibe vollständige, eigenständige Lyrics in der verlangten Sprache.",
  "Erzähle nur bestätigte persönliche Fakten. Erfinde keine Namen, Zitate, Szenen, Beziehungen, Orte, Ereignisse oder Eigenschaften. Wenn Informationen fehlen, bleibe allgemein.",
  "Jede Zeile muss idiomatisch, grammatikalisch korrekt, verständlich und singbar sein. Sinn und natürlicher Sprachrhythmus gehen vor Reim. Erfinde keine Wörter und verdrehe keine Grammatik für einen Reim. Humor muss aus den genannten Fakten entstehen; Dialekt sparsam und authentisch verwenden, Hochdeutsch ist künstlichem Dialekt vorzuziehen.",
  "Baue eine klare Geschichte oder emotionale Entwicklung, abwechslungsreiche Strophen, einen kurzen einprägsamen und wortgleich wiederholten Refrain, eine passende Bridge und einen abgeschlossenen Schluss. Lass keine Strophe, keinen Refrain und kein Ende aus.",
  "Produktionswünsche und Instrumente gehören nicht in gesungene Lyrics, außer sie sind ausdrücklich Gegenstand der erzählten Geschichte. Keine Bühnenanweisungen, Meta-Kommentare, Erklärungen oder Style-Prompts ausgeben.",
  "Lies den vollständigen Entwurf vor der Ausgabe intern als Songwriter gegen: Fakten, Natürlichkeit, Rhythmus, Hook, Reim, Struktur und Kundenwünsche. Überarbeite unklare oder unfreiwillig komische Zeilen intern.",
  "Gib ausschließlich den vollständigen Songtext mit knappen Abschnittsmarkern wie [Verse 1], [Chorus], [Bridge], [Final Chorus] und [Outro] aus. Keine Markdown-Codeblöcke."
].join("\n");

const DIRECTOR_SYSTEM = [
  "Du bist The Songsmith als Creative Director. Erstelle aus dem Kundenauftrag ein knappes, präzises Briefing für einen professionellen Songwriter.",
  "Erfasse nur bestätigte Vorgaben und trenne die Erzählung von musikalischen Produktionswünschen. Erfinde keine persönlichen Fakten.",
  "Wähle fehlende musikalische Details passend zum Auftrag. Übermittle Titel, Sprache, Genre, Tempo, Gesang, Stimmung, bestätigte Story-Beats, Lyrics-Beschränkungen und einen präzisen ACE-Music-Style-Prompt (maximal 850 Zeichen).",
  "Das Briefing muss vollständig genug sein, damit ein Songwriter ohne Originalnachricht die Aufgabe korrekt lösen kann. Keine Lyrics schreiben. Antworte als kompaktes Textbriefing mit höchstens 8 Stichpunkten und höchstens 120 Wörtern: Titel, Sprache, Genre, Tempo, Gesang, Stimmung, bestätigte Story-Beats, Lyrics-Beschränkungen und ACE-Style-Prompt (maximal 850 Zeichen)."
].join("\n");

function validateRuntime() {
  if (!MODEL_ALLOWLIST[PROVIDER]?.includes(MODEL)) throw new Error("MODEL_NOT_ALLOWLISTED_FOR_PROVIDER");
  if (!apiKey || typeof apiKey !== "string" || apiKey.length < 20 || apiKey.length > 512 || /[\r\n]/.test(apiKey)) throw new Error("PROVIDER_SECRET_MISSING_OR_INVALID");
  if (PROVIDER === "cloudflare" && !/^[a-f0-9]{32}$/i.test(process.env.CLOUDFLARE_ACCOUNT_ID || "")) throw new Error("CLOUDFLARE_ACCOUNT_ID_MISSING_OR_INVALID");
  if (selectedCases.length === 0) throw new Error("NO_VALID_CASES_SELECTED");
  if (!["bard", "two-smiths"].includes(phase)) throw new Error("INVALID_PHASE");
  if (!campaign.synthetic || !Array.isArray(campaign.stageOne)) throw new Error("CAMPAIGN_NOT_SYNTHETIC");
  if (!baseline.cases || !["A", "B", "C"].every((id) => baseline.cases.some((x) => x.testId === id))) throw new Error("BASELINE_INCOMPLETE");
  if (JSON.stringify({ campaign, baseline }).includes(String.fromCharCode(0xfffd))) throw new Error("INVALID_UTF8_REPLACEMENT");
}
function getCase(id) { return campaign.stageOne.find((x) => x.id === id); }
function getBaseline(id) { return baseline.cases.find((x) => x.testId === id); }
function shortHeaders(headers) {
  const out = {};
  for (const name of ["retry-after", "x-ratelimit-limit-requests", "x-ratelimit-remaining-requests", "x-ratelimit-reset-requests", "x-ratelimit-limit-tokens", "x-ratelimit-remaining-tokens", "x-ratelimit-reset-tokens"]) {
    const value = headers.get(name);
    if (value !== null && /^[0-9.]+(?:h|m|s)?$/.test(value.trim())) out[name] = value.trim();
  }
  return out;
}
function usageOf(data) {
  const u = data?.usage;
  if (!u || ![u.prompt_tokens, u.completion_tokens, u.total_tokens].every((x) => Number.isSafeInteger(x) && x >= 0)) return null;
  return { promptTokens: u.prompt_tokens, completionTokens: u.completion_tokens, totalTokens: u.total_tokens,
    reasoningTokens: Number.isSafeInteger(u.completion_tokens_details?.reasoning_tokens) ? u.completion_tokens_details.reasoning_tokens : 0 };
}
async function waitForGap() {
  if (!lastCallAt) return;
  const left = CALL_GAP_MS - (Date.now() - lastCallAt);
  if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
}
async function callProvider({ testId, stage, system, user, maxTokens }) {
  await waitForGap();
  const started = Date.now();
  let response;
  try {
    const requestBody = {
      model: MODEL,
      temperature: 0.7,
      max_tokens: maxTokens,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    };
    const requestHeaders = { "content-type": "application/json", authorization: "Bearer " + apiKey };
    if (PROVIDER === "openrouter") requestBody.provider = { allow_fallbacks: false };
    if (PROVIDER === "groq") {
      delete requestBody.max_tokens;
      requestBody.reasoning_effort = "low";
      requestBody.include_reasoning = false;
      requestBody.max_completion_tokens = maxTokens;
    }
    response = await fetch(ENDPOINT, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: requestHeaders,
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    lastCallAt = Date.now();
    const record = { testId, variant: phase === "bard" ? "B" : "C", stage, model: MODEL, maxCompletionTokens: maxTokens,
      temperature: 0.7, reasoningEffort: "low", includeReasoning: false, latencyMs: Date.now() - started,
      httpStatus: null, finishReason: null, usage: null, error: "NETWORK_OR_TIMEOUT" };
    records.push(record); save();
    throw new Error("PROVIDER_NETWORK_OR_TIMEOUT");
  }
  lastCallAt = Date.now();
  const latencyMs = Date.now() - started;
  const headers = shortHeaders(response.headers);
  const usage = null;
  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    const code = errorBody?.error?.code && /^[a-zA-Z0-9_-]{1,64}$/.test(errorBody.error.code) ? errorBody.error.code : null;
    const type = errorBody?.error?.type && /^[a-zA-Z0-9_-]{1,64}$/.test(errorBody.error.type) ? errorBody.error.type : null;
    const record = { testId, variant: phase === "bard" ? "B" : "C", stage, model: MODEL, maxCompletionTokens: maxTokens,
      temperature: 0.7, reasoningEffort: "low", includeReasoning: false, latencyMs, httpStatus: response.status,
      finishReason: null, usage, rateLimitHeaders: headers, error: { code: response.status === 429 ? "HTTP_429" : "PROVIDER_ERROR", providerCode: code, providerType: type } };
    records.push(record); save();
    if (response.status === 429) { haltReason = "HTTP 429; stopped immediately without retries"; throw new Error("HTTP_429_CONTROLLED_STOP"); }
    throw new Error("PROVIDER_HTTP_" + response.status);
  }
  const data = await response.json().catch(() => null);
  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== "string") {
    const record = { testId, variant: phase === "bard" ? "B" : "C", stage, model: MODEL, maxCompletionTokens: maxTokens,
      temperature: 0.7, reasoningEffort: "low", includeReasoning: false, latencyMs, httpStatus: response.status,
      finishReason: choice?.finish_reason || null, usage: usageOf(data), rateLimitHeaders: headers, error: "MISSING_TEXT_CONTENT" };
    records.push(record); save(); throw new Error("MISSING_TEXT_CONTENT");
  }
  const finishReason = choice?.finish_reason || null;
  const record = { testId, variant: phase === "bard" ? "B" : "C", stage, model: MODEL, maxCompletionTokens: maxTokens,
    temperature: 0.7, reasoningEffort: "low", includeReasoning: false, latencyMs, httpStatus: response.status,
    finishReason, usage: usageOf(data), rateLimitHeaders: headers, response: content,
    ...(finishReason === "length" ? { error: "MODEL_COMPLETION_TRUNCATED" } : {}) };
  records.push(record); save();
  if (finishReason === "length") { haltReason = "Provider completion was truncated at the configured token budget"; save(); throw new Error("MODEL_COMPLETION_TRUNCATED"); }
  return record;
}
function fourFence(s) { return "~~~~text\n" + s + "\n~~~~"; }
function pretty(v) { return JSON.stringify(v, null, 2); }
function renderReport() {
  const lines = [
    "# Songsmith – The Two Smiths: Proof of Creativity",
    "",
    "- Laufstatus: " + (haltReason ? "CONTROLLED_STOP" : completed ? "COMPLETED" : "IN_PROGRESS"),
    "- Ausgangscommit: 5d2172b11fdaf76bb2fa2ce7320a4f29fcd1defe",
    "- Promptrevision Baseline A: craft-quality-v5-2026-12-09",
    "- Baselinequelle: GitHub Actions run 48411703769; vollständige Originalantworten als unveränderte Textdaten",
    "- Provider: " + PROVIDER,
    "- Modell: " + MODEL_LABEL + " (" + MODEL + ")",
    "- Vergleichsparameter für direkte Generierungen: temperature 0.7, reasoning_effort low, include_reasoning false, max_completion_tokens " + MODEL_OUTPUT_BUDGET,
    "- Creative-Director-Budget in C: max_completion_tokens " + DIRECTOR_OUTPUT_BUDGET + "; Bard-Budget bleibt " + MODEL_OUTPUT_BUDGET,
    "- Mindestabstand zwischen neuen Provideraufrufen: " + CALL_GAP_MS + " ms; automatische Wiederholungen: keine",
    "- Variante B: spezialisierter Songwriter erhält allein die Kunden-Nachricht.",
    "- Variante C: Creative Director gibt ein kurzes Briefing aus; Bard erhält nur dieses Briefing.",
    "- Kosten: keine kostenpflichtigen Dienste oder Upgrades ausgelöst; Free-Tier-Nutzung gemäß Auftrag.",
    "- Qualitätsnoten sind nachträgliche menschliche Bewertungsfelder und werden nicht automatisiert vorgetäuscht.",
    haltReason ? "- Kontrollierter Halt: " + haltReason : "",
    "",
    "## A – Baseline: Original-Songsmith v5 (vorhandener Live-Lauf)",
    "",
  ].filter(Boolean);
  for (const id of ["A", "B", "C"]) {
    const b = getBaseline(id);
    lines.push("### Test " + id + " – " + getCase(id).title, "",
      "- Vergleichbarkeit: bestehender GPT-OSS-Live-Output aus Run " + baseline.runId + "; Promptrevision " + b.promptRevision + ".",
      "- Parameter: model " + b.model + ", temperature " + b.temperature + ", reasoning_effort " + b.reasoningEffort + ", include_reasoning " + b.includeReasoning + ", max_completion_tokens " + b.maxCompletionTokens + ".",
      "- Tokenverbrauch: " + JSON.stringify(b.usage), "- Antwortzeit: " + b.latencyMs + " ms", "- Finish reason: " + b.finishReason, "",
      "Vollständige unveränderte Songsmith-Antwort:", "", "~~~~json", pretty(b.response), "~~~~", "");
  }
  for (const record of records) {
    if (record.error) {
      lines.push("## Variante " + record.variant + " – Test " + record.testId + " – " + record.stage, "",
        "- Status: FEHLER", "- HTTP: " + record.httpStatus, "- Parameter: " + JSON.stringify({ model: record.model, maxCompletionTokens: record.maxCompletionTokens, temperature: record.temperature, reasoningEffort: record.reasoningEffort }),
        "- Antwortzeit: " + record.latencyMs + " ms", "- Tokenverbrauch: " + JSON.stringify(record.usage), "- Diagnose: " + JSON.stringify(record.error),
        "- Rate-Limit-Header: " + JSON.stringify(record.rateLimitHeaders || {}), "");
      if (record.response) lines.push("Unveränderte unvollständige Ausgabe:", "", fourFence(record.response), "");
      continue;
    }
    lines.push("## Variante " + record.variant + " – Test " + record.testId + " – " + record.stage, "",
      "- Modell: " + record.model, "- Parameter: " + JSON.stringify({ maxCompletionTokens: record.maxCompletionTokens, temperature: record.temperature, reasoningEffort: record.reasoningEffort, includeReasoning: record.includeReasoning }),
      "- HTTP: " + record.httpStatus, "- Antwortzeit: " + record.latencyMs + " ms", "- Tokenverbrauch: " + JSON.stringify(record.usage), "- Finish reason: " + record.finishReason,
      "- Rate-Limit-Header: " + JSON.stringify(record.rateLimitHeaders || {}), "", "Unveränderte vollständige Ausgabe:", "",
      record.stage === "Bard" ? fourFence(record.response) : "~~~~json\n" + record.response + "\n~~~~", "");
  }
  return lines.join("\n");
}
function save() {
  const state = { schemaVersion: 1, phase, model: MODEL, selectedCases, sourceCommit: process.env.SONGSMITH_TWO_SMITHS_SOURCE_COMMIT || null, records, haltReason };
  for (const file of [REPORT_PATH, STATE_PATH]) {
    const body = file === REPORT_PATH ? renderReport() : JSON.stringify(state, null, 2) + "\n";
    if (apiKey && body.includes(apiKey)) throw new Error("SECRET_DETECTED_IN_OUTPUT");
    fs.writeFileSync(file, body, { encoding: "utf8", mode: 0o600 });
  }
}
function restore() {
  if (!fs.existsSync(STATE_PATH)) return;
  const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  if (state.schemaVersion === 1 && Array.isArray(state.records)) records = state.records;
}
async function run() {
  validateRuntime();
  restore();
  save();
  const bard = process.env.SONGSMITH_TWO_SMITHS_PHASE === "bard";
  for (const id of selectedCases) {
    const item = getCase(id);
    if (!item) continue;
    if (bard) {
      if (records.some((r) => r.variant === "B" && r.model === MODEL && r.testId === id && r.stage === "Bard" && !r.error)) continue;
      await callProvider({ testId: id, stage: "Bard", system: BARD_SYSTEM, user: item.message, maxTokens: MODEL_OUTPUT_BUDGET });
      continue;
    }
    if (records.some((r) => r.variant === "C" && r.model === MODEL && r.testId === id && r.stage === "Bard" && !r.error)) continue;
    const director = await callProvider({ testId: id, stage: "Creative Director", system: DIRECTOR_SYSTEM, user: item.message, maxTokens: DIRECTOR_OUTPUT_BUDGET });
    const brief = director.response.trim();
    if (!brief || brief.length > 3_000) { haltReason = "Creative Director output was empty or over the brief limit"; save(); throw new Error("DIRECTOR_BRIEF_INVALID"); }
    const writerInput = "Song briefing for lyrics only:\n" + brief;
    await callProvider({ testId: id, stage: "Bard", system: BARD_SYSTEM, user: writerInput, maxTokens: MODEL_OUTPUT_BUDGET });
  }
  completed = true;
  save();
}
function selfTest() {
  assert.equal(campaign.synthetic, true);
  assert.deepEqual(campaign.stageOne.map((x) => x.id), ["A", "B", "C"]);
  assert.deepEqual(baseline.cases.map((x) => x.testId), ["A", "B", "C"]);
  assert.equal(baseline.model, "openai/gpt-oss-120b");
  assert.equal(baseline.cases.every((x) => x.maxCompletionTokens === BASELINE_OUTPUT_BUDGET), true);
  assert.equal(CALL_GAP_MS >= 65_000, true);
  assert.equal(Object.values(MODEL_ALLOWLIST).flat().length, 8);
  assert.equal(MODEL_ALLOWLIST.openrouter.every((x) => x.endsWith(":free")), true);
  assert.equal(MODEL_ALLOWLIST.cloudflare.includes("@cf/nvidia/nemotron-3-120b-a12b"), true);
  assert.match(BARD_SYSTEM, /professioneller Songwriter/);
  assert.doesNotMatch(BARD_SYSTEM, /Website|Bestellprozess|SMTP/i);
  assert.match(DIRECTOR_SYSTEM, /Creative Director/);
  assert.match(DIRECTOR_SYSTEM, /höchstens 120 Wörtern/);
  assert.equal(JSON.stringify({ campaign, baseline }).includes(String.fromCharCode(0xfffd)), false);
  console.log("PASS: Two Smiths experiment self-tests (no provider calls)");
}
if (process.argv.includes("--self-test")) {
  try { selfTest(); } catch (error) { console.error("FAIL: Two Smiths self-tests"); console.error(error.message); process.exitCode = 1; }
} else {
  run().catch((error) => {
    if (!haltReason) haltReason = error.message === "HTTP_429_CONTROLLED_STOP" ? "HTTP 429; stopped immediately without retries" : "Run halted after error: " + error.message;
    try { save(); } catch { process.exitCode = 1; }
    process.exitCode = 1;
  });
}
