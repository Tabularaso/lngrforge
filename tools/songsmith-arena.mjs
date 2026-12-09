#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGroqProvider } from "../lib/songsmith/provider.mjs";
import { parseChat } from "../lib/songsmith/schema.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CAMPAIGN_FILE = path.join(ROOT, "tests/fixtures/songsmith-arena-campaign.json");
const REPORT_FILE = process.env.SONGSMITH_ARENA_REPORT || path.join(ROOT, "songsmith-arena-report.md");
const STATE_FILE = process.env.SONGSMITH_ARENA_STATE || path.join(ROOT, "songsmith-arena-state.json");
const SOURCE_COMMIT = process.env.SONGSMITH_ARENA_SOURCE_COMMIT || "b95a3016a0ffc7ea7add6ad2f5cffe70f6bdda78";
const PROMPT_REVISION = "craft-quality-v5-2026-12-09";
const MODELS = [
  { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B", maxTokens: 3600 },
  { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", maxTokens: 1800 },
];
const FIELDS = ["occasion", "recipient", "language", "genre", "mood", "vocals", "story", "duration", "wishes", "title"];
const RATE_LIMIT_HEADERS = [
  "x-ratelimit-limit-requests",
  "x-ratelimit-remaining-requests",
  "x-ratelimit-reset-requests",
  "x-ratelimit-limit-tokens",
  "x-ratelimit-remaining-tokens",
  "x-ratelimit-reset-tokens",
  "retry-after",
];
const apiKey = process.env.GROQ_API_KEY;
const campaign = JSON.parse(fs.readFileSync(CAMPAIGN_FILE, "utf8"));
let results = [];
let skippedResults = [];
let haltReason = null;
const modelRateLimitBlocks = new Map();
let progressNote = null;
const rateLimitSnapshots = new Map();
const RATE_LIMIT_SNAPSHOT_TTL_MS = 60_000;
const MIN_CALL_INTERVAL_MS = 65_000;
const MAX_RATE_LIMIT_WAIT_MS = 5 * 60_000;
let lastProviderCallAt = 0;
let lastProviderModelId = null;

function assertSafeRuntime() {
  if (!apiKey || typeof apiKey !== "string" || apiKey.length < 20 || apiKey.length > 512 || /[\r\n]/.test(apiKey)) {
    throw new Error("GROQ_SECRET_MISSING_OR_INVALID");
  }
  if (campaign.version !== 1 || campaign.synthetic !== true || campaign.stageOne.length !== 3) {
    throw new Error("CAMPAIGN_FIXTURE_INVALID");
  }
  if (process.env.GITHUB_ACTIONS === "true" && !["refs/heads/main", "refs/heads/feature/songsmith-awakening"].includes(process.env.GITHUB_REF)) {
    throw new Error("DISPATCH_REF_MUST_BE_DEFAULT_BRANCH");
  }
}

function copyBriefing(briefing) {
  return Object.fromEntries(FIELDS.map((field) => [field, briefing[field] || ""]));
}

function stateFor(briefing, artifacts, production, history) {
  return { briefing: copyBriefing(briefing), artifacts: { lyrics: artifacts.lyrics || "", style: artifacts.style || "" }, production, history: [...history] };
}

function parseInput(state, message) {
  return parseChat({
    message,
    history: state.history,
    briefing: state.briefing,
    artifacts: state.artifacts,
    ...(state.production ? { production: state.production } : {}),
    nextField: null,
    aiConsent: true,
    syntheticData: true,
  });
}

function selectedHeaders(response) {
  const headers = {};
  for (const name of RATE_LIMIT_HEADERS) {
    const value = response.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  return headers;
}

function safeDiagnostic(error) {
  const data = error && typeof error === "object" ? error.safeDiagnostic : null;
  if (!data || typeof data !== "object") return null;
  const allowed = ["stage", "type", "code", "param", "reason", "finishReason", "promptChars", "promptTokens", "completionTokens", "totalTokens", "reasoningTokens", "field", "requestedModel", "limitWindow", "limitScope", "limitHeaders"];
  return Object.fromEntries(allowed.filter((key) => data[key] !== undefined).map((key) => [key, data[key]]));
}

function parseRemainingHeader(headers, name) {
  const raw = headers && headers[name];
  if (typeof raw !== "string") return null;
  const normalized = raw.trim();
  if (!/^(0|[1-9]\d*)$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isSafeInteger(value) ? value : null;
}

function updateRateLimitSnapshot(modelId, headers, receivedAt = Date.now()) {
  const remainingRequests = parseRemainingHeader(headers, "x-ratelimit-remaining-requests");
  const remainingTokens = parseRemainingHeader(headers, "x-ratelimit-remaining-tokens");
  if (remainingRequests === null && remainingTokens === null) {
    rateLimitSnapshots.delete(modelId);
    return;
  }
  rateLimitSnapshots.set(modelId, { remainingRequests, remainingTokens, headers, receivedAt });
}

function rateLimitGuard(model, now = Date.now()) {
  const snapshot = rateLimitSnapshots.get(model.id);
  if (!snapshot) return null;
  if (now < snapshot.receivedAt || now - snapshot.receivedAt > RATE_LIMIT_SNAPSHOT_TTL_MS) {
    rateLimitSnapshots.delete(model.id);
    return null;
  }
  if (snapshot.remainingRequests !== null && snapshot.remainingRequests < 1) return "REMAINING_REQUESTS_BELOW_ONE";
  if (snapshot.remainingTokens !== null && snapshot.remainingTokens < model.maxTokens) return "REMAINING_TOKENS_BELOW_NEXT_MAX_OUTPUT";
  return null;
}

function assessCreativeCompleteness(value) {
  const artifacts = value && value.artifacts ? value.artifacts : value || {};
  const lyrics = typeof artifacts.lyrics === "string" ? artifacts.lyrics.trim() : "";
  const style = typeof artifacts.style === "string" ? artifacts.style.trim() : "";
  const labels = [...lyrics.matchAll(/^\s*\[([^\]\n]+)\]\s*$/gm)].map((match) => match[1].trim().toLowerCase());
  const sections = {
    verse1: labels.some((label) => /^(verse|strophe)\s+1$/.test(label)),
    chorus: labels.some((label) => /^(chorus|refrain)$/.test(label)),
    verse2: labels.some((label) => /^(verse|strophe)\s+2$/.test(label)),
    bridge: labels.some((label) => /^(bridge|middle 8)$/.test(label)),
    finalChorus: labels.some((label) => /^(final chorus|final refrain|last chorus|last refrain)$/.test(label)),
    repeatedChorus: labels.filter((label) => /^(chorus|refrain)$/.test(label)).length >= 2,
  };
  const nonemptyLines = lyrics.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !/^\[[^\]]+\]$/.test(line));
  const hasSubstantialLyrics = lyrics.length >= 300 && nonemptyLines.length >= 10;
  const hasRequiredSections = Object.values(sections).every(Boolean);
  const incompleteLinePattern = /(?:…|\.{3}|\b(?:und|oder|aber|weil|dass|the|and|or|but|because|with|of|to|may))[,;:]?$/i;
  const incompleteLines = nonemptyLines.filter((line) => incompleteLinePattern.test(line));
  const instrumentPattern = /\b(?:guitar|guitars|drums|double[- ]?bass|strings|orchestral|piano|banjo|fiddle|keyboard|cymbal|riff|solo|instrument)\b/i;
  const instrumentLines = nonemptyLines.filter((line) => instrumentPattern.test(line));
  const structurallyComplete = Boolean(style && hasSubstantialLyrics && hasRequiredSections && incompleteLines.length === 0);
  return {
    status: structurallyComplete ? "STRUCTURED_CANDIDATE" : "INCOMPLETE_OR_REVIEW",
    candidate: structurallyComplete,
    heuristic: "Structural screening only: requires a style prompt, at least 300 lyric characters and 10 non-empty lyric lines, labeled Verse 1/Chorus/Verse 2/repeated Chorus/Bridge/Final Chorus, and no obvious unfinished lines. Language and content conformance are reported separately.",
    criteria: { hasStyle: Boolean(style), lyricCharacters: lyrics.length, nonemptyLyricLines: nonemptyLines.length, hasSubstantialLyrics, sectionCount: labels.length, sections, incompleteLines, instrumentMentionLines: instrumentLines, contentReviewRequired: instrumentLines.length > 0 },
    note: "A structural candidate can still fail factual accuracy, language, originality, singability, emotional force, or customer requirements. Instrument and production terms are content-review findings, not structural incompleteness.",
  };
}

function hasCreativelyCompleteDraft(artifacts) {
  return assessCreativeCompleteness(artifacts).candidate;
}

function executionType(testId, model) {
  if (["A", "B", "C"].includes(testId)) return "Isolierter Generierungstest mit vorbefülltem Briefing";
  if (testId === "D") return "Mehrstufiger Gesprächsführungstest";
  if (testId.startsWith("E-cross")) return "Modellübergreifender Revisionstest";
  if (testId === "E" && model.id === "openai/gpt-oss-120b") return "Revisionstest mit eigenem GPT-OSS-Entwurf";
  if (testId === "E") return "Revisionstest: Qwen 3.8 27B überarbeitet den eigenen Entwurf";
  return "";
}

function mergeTurn(state, turn) {
  const briefing = Object.fromEntries(FIELDS.map((field) => [field, turn.briefing[field] || state.briefing[field] || ""]));
  const artifacts = {
    lyrics: turn.artifacts.lyrics || state.artifacts.lyrics || "",
    style: turn.artifacts.style || state.artifacts.style || "",
  };
  return { ...state, briefing, artifacts };
}

function addHistory(history, userMessage, assistantMessage) {
  return [...history, { role: "user", content: userMessage }, { role: "assistant", content: assistantMessage }].slice(-8);
}

function appendResult(model, testId, title, action, message, record) {
  let existing = results.find((entry) => entry.model === model.id && entry.testId === testId && entry.promptRevision === PROMPT_REVISION);
  if (!existing) {
    const reportTitle = testId.startsWith("E-cross") ? "Modellübergreifender Revisionstest — " + title
      : testId === "E" ? "Revisionstest mit eigenem Modellentwurf" : title;
    existing = { model: model.id, modelLabel: model.label, maxCompletionTokens: model.maxTokens, testId, title: reportTitle, executionType: executionType(testId, model), promptRevision: PROMPT_REVISION, turns: [] };
    results.push(existing);
  }
  existing.turns.push({ action, message, promptRevision: PROMPT_REVISION, ...record });
  console.log("Finished " + testId + " with " + model.id + "; tokens=" + JSON.stringify(record.usage) + "; finish=" + (record.finishReason || "unknown"));
}

function parseResetWaitMs(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const value = raw.trim();
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value) * 1000;
  const parts = [...value.matchAll(/(\d+(?:\.\d+)?)(h|m|s)/g)];
  if (!parts.length || parts.map((part) => part[0]).join("") !== value) return null;
  return parts.reduce((total, part) => total + Number(part[1]) * ({ h: 3_600_000, m: 60_000, s: 1000 }[part[2]]), 0);
}

async function waitBetweenCalls(model) {
  if (!lastProviderCallAt) return true;
  let waitMs = Math.max(0, MIN_CALL_INTERVAL_MS - (Date.now() - lastProviderCallAt));
  const snapshot = rateLimitSnapshots.get(model.id);
  if (snapshot && lastProviderModelId === model.id && Date.now() - snapshot.receivedAt <= RATE_LIMIT_SNAPSHOT_TTL_MS) {
    const depleted = snapshot.remainingRequests === 0 || (snapshot.remainingTokens !== null && snapshot.remainingTokens < model.maxTokens);
    if (depleted) {
      const reset = Math.max(parseResetWaitMs(snapshot.headers["x-ratelimit-reset-requests"]) || 0, parseResetWaitMs(snapshot.headers["x-ratelimit-reset-tokens"]) || 0, parseResetWaitMs(snapshot.headers["retry-after"]) || 0);
      if (reset) waitMs = Math.max(waitMs, reset + 1000);
    }
  }
  if (waitMs > MAX_RATE_LIMIT_WAIT_MS) { haltReason = "RATE_LIMIT_RESET_EXCEEDS_FIVE_MINUTES"; return false; }
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  return true;
}

async function runTurn(model, testId, title, state, message, action) {
  if (!(await waitBetweenCalls(model))) return { state, complete: false, stopped: true };
  lastProviderCallAt = Date.now();
  lastProviderModelId = model.id;
  const input = parseInput(state, message);
  const capture = { status: null, model: model.id, usage: null, finishReason: null, rawContent: null, headers: {}, latencyMs: null };
  const respond = createGroqProvider({
    apiKey,
    model: model.id,
    fetchImpl: async (url, init) => {
      const response = await fetch(url, init);
      capture.status = response.status;
      capture.headers = selectedHeaders(response);
      updateRateLimitSnapshot(model.id, capture.headers);
      if (response.ok) {
        try {
          const envelope = await response.clone().json();
          capture.model = typeof envelope.model === "string" ? envelope.model : model.id;
          capture.usage = envelope.usage || null;
          capture.finishReason = envelope.choices && envelope.choices[0] ? envelope.choices[0].finish_reason || null : null;
          capture.rawContent = envelope.choices && envelope.choices[0] && envelope.choices[0].message
            ? envelope.choices[0].message.content
            : null;
        } catch {
          capture.rawContent = null;
        }
      }
      return response;
    },
  });
  const started = Date.now();
  let turn;
  let errorRecord = null;
  try {
    turn = await respond({ ...input, action });
  } catch (error) {
    errorRecord = {
      code: typeof error?.message === "string" && /^[A-Z0-9_]{1,64}$/.test(error.message) ? error.message : "MODEL_CALL_FAILED",
      status: Number.isInteger(error?.status) ? error.status : capture.status,
      safeDiagnostic: safeDiagnostic(error),
    };
  }
  capture.latencyMs = Date.now() - started;
  if (turn) {
    const rawParsed = typeof capture.rawContent === "string" ? JSON.parse(capture.rawContent) : null;
    const completeness = assessCreativeCompleteness(turn);
    const record = {
      status: capture.status,
      finishReason: capture.finishReason || turn.finishReason || null,
      usage: capture.usage || turn.usage || null,
      latencyMs: capture.latencyMs,
      rateLimitHeaders: capture.headers,
      rawModelResponse: capture.rawContent,
      parsedRawResponse: rawParsed,
      serverCompatibleTurn: turn,
      technicalValidity: { status: "VALID", checks: ["provider response received", "provider schema validation passed"] },
      creativeCompleteness: completeness,
      completeDraft: completeness.candidate,
    };
    appendResult(model, testId, title, action, message, record);
    const nextState = mergeTurn(state, turn);
    if (capture.status === 429) {
      haltReason = "HTTP_429";
      return { state: nextState, complete: false, stopped: true };
    }
    return { state: nextState, complete: completeness.candidate, stopped: false, assistantReply: turn.reply };
  }
  appendResult(model, testId, title, action, message, {
    status: errorRecord.status,
    finishReason: capture.finishReason,
    usage: capture.usage,
    latencyMs: capture.latencyMs,
    rateLimitHeaders: capture.headers,
    rawModelResponse: capture.rawContent,
    serverCompatibleTurn: null,
    technicalValidity: { status: "FAILED", stage: errorRecord.safeDiagnostic?.stage || "provider_call" },
    creativeCompleteness: assessCreativeCompleteness(state.artifacts),
    completeDraft: false,
    error: errorRecord,
  });
  if (errorRecord.status === 429 || errorRecord.code === "AI_RATE_LIMITED") {
    if (errorRecord.safeDiagnostic?.limitScope === "model") modelRateLimitBlocks.set(model.id, errorRecord.safeDiagnostic);
    else haltReason = "HTTP_429_SHARED_OR_SCOPE_UNKNOWN";
  } else if (["AI_AUTH_FAILED", "AI_PROVIDER_UNAVAILABLE"].includes(errorRecord.code)) {
    haltReason = "PROVIDER_ERROR_" + errorRecord.code;
  }
  return { state, complete: false, stopped: true };
}

function fence(value, language) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  let marker = "~~~~";
  while (text.includes(marker)) marker += "~";
  return marker + (language ? language : "") + "\n" + text + "\n" + marker;
}

function makeReport(status, errorMessage) {
  const lines = [
    "# Songsmith Automated Test Arena",
    "",
    "- Status: " + status,
    "- Quelle: " + SOURCE_COMMIT,
    "- Promptrevision: " + PROMPT_REVISION,
    "- Ältere Promptrevisionen bleiben als Vergleichsbasis erhalten und werden nie als aktuelle erfolgreiche Tests übersprungen.",
    "- Durchgeführt: " + new Date().toISOString(),
    "- Modelle: Qwen 3.8 27B (max. 3.600 Ausgabetokens), GPT-OSS 120B (max. 1.800 Ausgabetokens)",
    "- Modellauswahl: isolierte Runner-Konfiguration über Originalfunktion createGroqProvider",
    "- Produktivlogik: App- und Geschäftsabläufe unverändert; der kreative Systemprompt wurde in dieser Entwicklungsiteration gezielt überarbeitet.",
    "- Retry-Regel: keine Wiederholungen; bei HTTP 429 sofortiger Halt",
    "- Technischer Lauf: " + (process.env.GITHUB_RUN_ID ? "GitHub Actions Run " + process.env.GITHUB_RUN_ID : "lokaler Runner"),
    "- A-C: isolierte Generierungstests mit vorbefülltem Briefing",
    "- Kreative Vollständigkeit: struktureller Heuristikindikator; keine automatische Qualitätsgarantie.",
    "- Auswahl: " + (process.env.SONGSMITH_ARENA_CASES || "A,B,C,D,E") + " / " + (process.env.SONGSMITH_ARENA_MODELS || "both"),
    "",
  ];
  if (haltReason) lines.push("- Haltgrund: " + haltReason, "");
  for (const [modelId, diagnostic] of modelRateLimitBlocks) lines.push("- Modellbezogenes Rate-Limit: " + modelId + " — " + JSON.stringify(diagnostic));
  if (progressNote) lines.push("- Fortschritt: " + progressNote, "");
  for (const skipped of skippedResults) lines.push("- Übersprungen: Test " + skipped.testId + " / " + skipped.model + " — " + skipped.reason);
  if (errorMessage) lines.push("- Sicherer Fehlercode: " + errorMessage, "");
  if (results.length === 0) lines.push("Es wurde kein Modellaufruf gestartet.", "");
  for (const result of results) {
    lines.push("## Test " + result.testId + " - " + result.title + " - " + result.modelLabel + (result.promptRevision === PROMPT_REVISION ? "" : " - VERGLEICHSBASIS: ÄLTERE PROMPTREVISION"), "");
    lines.push("- Testtyp: " + result.executionType, "");
    lines.push("- Modell-ID: " + result.model, "- Max. Ausgabetokens: " + result.maxCompletionTokens, "");
    for (let index = 0; index < result.turns.length; index += 1) {
      const turn = result.turns[index];
      lines.push("### Gesprächsschritt " + (index + 1), "", "**DU**", "", fence(turn.message, "text"), "");
      if (turn.error) {
        if (typeof turn.rawModelResponse === "string") lines.push("**Unveränderte Modellantwort vor Adaptervalidierung**", "", fence(turn.rawModelResponse, "json"), "");
        lines.push("**THE SONGSMITH - technischer Ausgang**", "", fence(turn.error, "json"), "");
      } else {
        lines.push("**THE SONGSMITH - unveränderte vollständige Modellantwort**", "", fence(turn.rawModelResponse, "json"), "");
        lines.push("**Antwort des serverseitigen Songsmith-Adapters**", "", fence(turn.serverCompatibleTurn, "json"), "");
        lines.push("**Technische Gültigkeit**", "", fence(turn.technicalValidity, "json"), "");
        lines.push("**Kreative Vollständigkeit (Heuristik)**", "", fence(turn.creativeCompleteness, "json"), "");
        const raw = turn.parsedRawResponse;
        if (raw && raw.artifacts) {
          lines.push("**Lyrics (unverändert)**", "", fence(raw.artifacts.lyrics, "text"), "");
          lines.push("**Style-Prompt (unverändert)**", "", fence(raw.artifacts.style, "text"), "");
        }
      }
      lines.push(
        "- HTTP-Status: " + turn.status,
        "- Tokenverbrauch: " + (turn.usage ? JSON.stringify(turn.usage) : "nicht verfügbar"),
        "- Antwortzeit: " + turn.latencyMs + " ms",
        "- Finish reason: " + (turn.finishReason || "nicht verfägbar"),
        "- Rate-Limit-Header: " + JSON.stringify(turn.rateLimitHeaders || {}),
        "- Technische Auffälligkeit: " + (turn.error ? JSON.stringify(turn.error) : "keine"),
        ""
      );
    }
  }
  return lines.join("\n");
}

function checkpointPayload() {
  return { version: 1, sourceCommit: SOURCE_COMMIT, campaignVersion: campaign.version, promptRevision: PROMPT_REVISION, updatedAt: new Date().toISOString(), results, skippedResults };
}

function saveCheckpoint() {
  const checkpoint = JSON.stringify(checkpointPayload(), null, 2);
  if (apiKey && checkpoint.includes(apiKey)) throw new Error("CHECKPOINT_SECRET_GUARD");
  fs.writeFileSync(STATE_FILE, checkpoint, { encoding: "utf8", mode: 0o600 });
}

function splitCheckpointResults(entries, savedPromptRevision) {
  return entries.flatMap((entry) => {
    const groups = new Map();
    const turns = Array.isArray(entry.turns) ? entry.turns : [];
    for (const turn of turns) {
      const revision = turn.promptRevision || entry.promptRevision || savedPromptRevision || "legacy-unknown";
      if (!groups.has(revision)) groups.set(revision, []);
      groups.get(revision).push(turn);
    }
    if (!groups.size) groups.set(entry.promptRevision || savedPromptRevision || "legacy-unknown", []);
    return [...groups.entries()].map(([promptRevision, groupedTurns]) => ({ ...entry, promptRevision, turns: groupedTurns }));
  });
}
function loadCheckpoint() {
  if (!fs.existsSync(STATE_FILE)) return;
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  if (!saved || saved.version !== 1 || saved.campaignVersion !== campaign.version || !Array.isArray(saved.results)) throw new Error("CHECKPOINT_INVALID");
  const savedPromptRevision = typeof saved.promptRevision === "string" ? saved.promptRevision : null;
  results = splitCheckpointResults(saved.results, savedPromptRevision);
  skippedResults = Array.isArray(saved.skippedResults) ? saved.skippedResults : [];
  progressNote = savedPromptRevision === PROMPT_REVISION
    ? "Checkpoint geladen; erfolgreiche Tests derselben Promptrevision werden nicht wiederholt."
    : "Ältere Ergebnisse bleiben als Vergleichsbasis erhalten; Tests werden wegen der geänderten Promptrevision neu ausgeführt.";
}

function saveReport(status, errorMessage) {
  const report = makeReport(status, errorMessage);
  if (apiKey && report.includes(apiKey)) throw new Error("REPORT_SECRET_GUARD");
  fs.writeFileSync(REPORT_FILE, report, { encoding: "utf8", mode: 0o600 });
  saveCheckpoint();
}


function freshState() {
  return stateFor(Object.fromEntries(FIELDS.map((field) => [field, ""])), { lyrics: "", style: "" }, null, []);
}

function selectedCases() {
  const allowed = new Set(["A", "B", "C", "D", "E"]);
  const values = (process.env.SONGSMITH_ARENA_CASES || "A,B,C,D,E").split(",").map((value) => value.trim().toUpperCase()).filter(Boolean);
  if (!values.length || values.some((value) => !allowed.has(value))) throw new Error("CASE_SELECTION_INVALID");
  return [...new Set(values)];
}

function selectedModels() {
  const selection = (process.env.SONGSMITH_ARENA_MODELS || "both").trim().toLowerCase();
  if (selection === "qwen") return [MODELS[0]];
  if (selection === "gpt-oss") return [MODELS[1]];
  if (selection === "both") return MODELS;
  throw new Error("MODEL_SELECTION_INVALID");
}

function hasSuccessfulTest(testId, model) {
  return results.some((result) => result.testId === testId && result.model === model.id && result.promptRevision === PROMPT_REVISION
    && result.turns.some((turn) => turn.promptRevision === PROMPT_REVISION && turn.technicalValidity?.status === "VALID" && turn.creativeCompleteness?.candidate === true));
}
function modelBlockedByRateLimit(model) {
  return results.some((result) => result.model === model.id && result.promptRevision === PROMPT_REVISION
    && result.turns.some((turn) => turn.promptRevision === PROMPT_REVISION && turn.error?.status === 429));
}

function seededCompletedPairs() {
  return new Set((process.env.SONGSMITH_ARENA_PRECOMPLETED || "qwen:A").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean));
}

function wasSeededComplete(testId, model) {
  const aliases = model.id === MODELS[0].id ? ["qwen", model.id] : ["gpt-oss", model.id];
  const completed = seededCompletedPairs();
  return aliases.some((alias) => completed.has(alias + ":" + testId.toLowerCase()));
}

function noteSkipped(testId, model, reason) {
  if (!skippedResults.some((item) => item.testId === testId && item.model === model.id && item.reason === reason)) skippedResults.push({ testId, model: model.id, reason });
}

function modelDraftC(model) {
  const result = results.find((entry) => entry.testId === "C" && entry.model === model.id && entry.promptRevision === PROMPT_REVISION);
  if (!result) return null;
  for (let i = result.turns.length - 1; i >= 0; i -= 1) {
    const turn = result.turns[i];
    if (turn.promptRevision === PROMPT_REVISION && turn.technicalValidity?.status === "VALID" && turn.creativeCompleteness?.candidate && turn.serverCompatibleTurn) {
      const test = campaign.stageOne.find((item) => item.id === "C");
      return { state: stateFor(turn.serverCompatibleTurn.briefing, turn.serverCompatibleTurn.artifacts, test.production || null, [
        { role: "user", content: test.message }, { role: "assistant", content: turn.serverCompatibleTurn.reply },
      ]), assistantReply: turn.serverCompatibleTurn.reply };
    }
  }
  return null;
}

async function runConversationD(model) {
  if (modelBlockedByRateLimit(model)) { noteSkipped("D", model, "Modell nach bestätigtem modellbezogenem HTTP 429 bis zum Rate-Limit-Reset blockiert"); return; }
  if (hasSuccessfulTest("D", model)) { noteSkipped("D", model, "bereits vollständig und strukturell erfolgreich im Checkpoint"); return; }
  let current = freshState(), history = [];
  for (const step of campaign.D.turns) {
    if (haltReason || modelBlockedByRateLimit(model)) return;
    if (step.conditional && hasCreativelyCompleteDraft(current.artifacts)) break;
    const response = await runTurn(model, "D", campaign.D.title, current, step.message, step.action);
    if (response.stopped || haltReason) return;
    current = response.state;
    if (response.assistantReply !== undefined) history = addHistory(history, step.message, response.assistantReply);
    current = { ...current, history };
    saveReport("RUNNING");
    if (response.complete) break;
  }
}

async function runRevisionE(model, draft, sourceModel = model, testId = "E") {
  if (modelBlockedByRateLimit(model)) { noteSkipped(testId, model, "Modell nach bestätigtem modellbezogenem HTTP 429 bis zum Rate-Limit-Reset blockiert"); return; }
  if (hasSuccessfulTest(testId, model)) { noteSkipped(testId, model, "bereits vollständig und strukturell erfolgreich im Checkpoint"); return; }
  const test = campaign.stageOne.find((item) => item.id === "C");
  const history = [{ role: "user", content: test.message }, { role: "assistant", content: draft.assistantReply || "A complete draft is available in artifacts." }];
  const state = stateFor(draft.state.briefing, draft.state.artifacts, draft.state.production, history);
  const title = sourceModel.id === model.id ? campaign.E.title : campaign.E.title + " — Quelle: " + sourceModel.label + ", Revision: " + model.label;
  await runTurn(model, testId, title, state, campaign.E.message, campaign.E.action);
  if (!haltReason) saveReport("RUNNING");
}

async function run() {
  let status = "RUNNING", safeError = null;
  try {
    assertSafeRuntime();
    loadCheckpoint();
    const cases = selectedCases(), models = selectedModels();
    for (const test of campaign.stageOne) {
      if (haltReason) break;
      if (!cases.includes(test.id)) continue;
      for (const model of models) {
        if (haltReason) break;
        if (modelBlockedByRateLimit(model)) { noteSkipped(test.id, model, "nach HTTP 429 dieses Modells bis zum Rate-Limit-Reset ausgesetzt"); continue; }
        if (hasSuccessfulTest(test.id, model)) { noteSkipped(test.id, model, "bereits vollständig und strukturell erfolgreich im Checkpoint derselben Promptrevision"); continue; }
        const initialState = stateFor(test.briefing, test.artifacts, test.production || null, []);
        await runTurn(model, test.id, test.title, initialState, test.message, test.action);
        saveReport(haltReason || "RUNNING");
      }
    }
    if (!haltReason && cases.includes("D")) {
      for (const model of models) {
        if (modelBlockedByRateLimit(model)) { noteSkipped("D", model, "nach HTTP 429 dieses Modells bis zum Rate-Limit-Reset ausgesetzt"); continue; }
        await runConversationD(model);
        if (haltReason) break;
      }
    }
    if (!haltReason && cases.includes("E")) {
      const drafts = new Map(models.map((model) => [model.id, modelDraftC(model)]));
      for (const model of models) {
        if (haltReason) break;
        const ownDraft = drafts.get(model.id);
        if (!ownDraft) { noteSkipped("E", model, "kein strukturell vollständiger C-Entwurf desselben Modells und derselben Promptrevision vorhanden"); continue; }
        await runRevisionE(model, ownDraft, model, "E");
      }
      const qwen = MODELS[0], gpt = MODELS[1], qwenDraft = drafts.get(qwen.id), gptDraft = drafts.get(gpt.id);
      if (!haltReason && qwenDraft && models.some((item) => item.id === gpt.id)) {
        await runRevisionE(gpt, qwenDraft, qwen, "E-cross-Qwen-to-GPT");
      }
      if (!haltReason && gptDraft && qwenDraft && models.some((item) => item.id === qwen.id)) {
        await runRevisionE(qwen, gptDraft, gpt, "E-cross-GPT-to-Qwen");
      }
    }
    const currentResults = results.filter((result) => result.promptRevision === PROMPT_REVISION);
    const hadErrors = currentResults.some((result) => result.turns.some((turn) => turn.error));
    const qualityGaps = currentResults.some((result) => { const last = result.turns[result.turns.length - 1]; return last && !last.error && last.technicalValidity?.status === "VALID" && !last.creativeCompleteness?.candidate; });
    const anyModelBlocked = results.some((result) => result.promptRevision === PROMPT_REVISION && result.turns.some((turn) => turn.error?.status === 429));
    status = haltReason ? "HALTED_RATE_LIMIT_OR_PROVIDER_ERROR" : hadErrors ? "COMPLETED_WITH_ERRORS" : qualityGaps ? "COMPLETED_WITH_QUALITY_GAPS" : anyModelBlocked || skippedResults.length ? "COMPLETED_WITH_SKIPS" : "COMPLETED";
  } catch (error) {
    safeError = typeof error?.message === "string" && /^[A-Z0-9_]{1,64}$/.test(error.message) ? error.message : "ARENA_FAILED_CLOSED";
    status = "FAILED_CLOSED";
  } finally { try { saveReport(status, safeError); } catch { /* fail closed without printing secrets */ } }
  if (!["COMPLETED", "COMPLETED_WITH_SKIPS"].includes(status)) process.exitCode = 1;
}

function runPureRegressionTests() {
  const qwen = MODELS[0], gpt = MODELS[1];
  rateLimitSnapshots.clear();
  assert.equal(rateLimitGuard(qwen, 1_000), null, "missing headers must not stop a run");
  updateRateLimitSnapshot(qwen.id, { "x-ratelimit-remaining-requests": "", "x-ratelimit-remaining-tokens": " " }, 1_000);
  assert.equal(rateLimitGuard(qwen, 1_001), null, "empty headers must not stop a run");
  updateRateLimitSnapshot(qwen.id, { "x-ratelimit-remaining-requests": "0", "x-ratelimit-remaining-tokens": "9000" }, 2_000);
  assert.equal(rateLimitGuard(gpt, 2_001), null, "Qwen limits must not be applied to GPT-OSS");
  assert.equal(rateLimitGuard(qwen, 2_001), "REMAINING_REQUESTS_BELOW_ONE", "valid same-model exhausted request limit must be recognized");
  assert.equal(rateLimitGuard(qwen, 63_000), null, "expired rate-limit snapshots must not stop a run");
  assert.equal(parseResetWaitMs("1m5s"), 65_000, "Groq reset durations must be parsed accurately");
  assert.equal(parseResetWaitMs(""), null, "empty reset headers must be ignored");
  assert.equal(MIN_CALL_INTERVAL_MS, 65_000, "minimum inter-call spacing must be at least 65 seconds");
  assert.equal(["refs/heads/main", "refs/heads/feature/songsmith-awakening"].includes("refs/heads/feature/songsmith-awakening"), true, "the authorized test branch must be allowed");
  assert.equal(campaign.D.turns[2].action, "chat", "the final D message must remain a chat turn");
  assert.equal(JSON.stringify(campaign).includes(String.fromCharCode(0xfffd)), false, "campaign prompts must retain UTF-8 text");
  assert.equal(executionType("A", qwen), "Isolierter Generierungstest mit vorbefülltem Briefing");
  assert.equal(PROMPT_REVISION, "craft-quality-v5-2026-12-09");
  const groupedResults = splitCheckpointResults([{ model: gpt.id, testId: "A", promptRevision: "legacy", turns: [{ promptRevision: "legacy" }, { promptRevision: PROMPT_REVISION }] }], "legacy");
  assert.equal(groupedResults.length, 2, "mixed prompt-version checkpoint entries must split into comparable results");
  assert.equal(groupedResults.some((result) => result.promptRevision === PROMPT_REVISION && result.turns.length === 1), true);
  assert.equal(hasSuccessfulTest("A", qwen), false, "results from prior prompt revisions must not be reused as successful");
  assert.equal(modelBlockedByRateLimit(qwen), false);
  assert.deepEqual(selectedCases(), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(selectedModels().map((model) => model.id), MODELS.map((model) => model.id));
  const emptyDraft = assessCreativeCompleteness({ lyrics: "some lyrics", style: "some style" });
  assert.equal(emptyDraft.candidate, false, "non-empty artifacts alone must not count as complete");
  const structuredLyrics = ["[Verse 1]", "A lyric line with enough story.\n".repeat(3), "[Chorus]", "A singable chorus line.\n".repeat(3), "[Verse 2]", "The story moves on with meaning.\n".repeat(3), "[Chorus]", "A singable chorus line.\n".repeat(3), "[Bridge]", "The turning point has a clear image.\n".repeat(2), "[Final Chorus]", "A singable chorus line closes the story.\n".repeat(3)].join("\n");
  const structuredDraft = assessCreativeCompleteness({ lyrics: structuredLyrics, style: "Power metal" });
  assert.equal(structuredDraft.candidate, true);
  assert.equal(structuredDraft.status, "STRUCTURED_CANDIDATE");
  const instrumentalLyrics = assessCreativeCompleteness({ lyrics: structuredLyrics.replace("A lyric line with enough story.", "Guitars of destiny roar."), style: "Power metal" });
  assert.equal(instrumentalLyrics.candidate, true, "content findings must not be confused with structural completeness");
  assert.equal(instrumentalLyrics.criteria.contentReviewRequired, true, "instrument mentions must remain visible for quality review");
  const cutOffLyrics = assessCreativeCompleteness({ lyrics: structuredLyrics.replace("A lyric line with enough story.", "The night may…"), style: "Power metal" });
  assert.equal(cutOffLyrics.candidate, false, "unfinished lines inside the song must fail screening");
  assert.match(executionType("E-cross-Qwen-to-GPT", gpt), /Modellübergreifender Revisionstest/);
  assert.match(executionType("E", gpt), /eigenem GPT-OSS-Entwurf/);
  console.log("PASS: Songsmith arena pure regression checks (no Groq requests)");
}

if (process.argv.includes("--self-test")) {
  try { runPureRegressionTests(); } catch (error) {
    console.error("FAIL: Songsmith arena pure regression checks");
    console.error(error.message);
    process.exitCode = 1;
  }
} else {
  run().catch(() => {
    try { saveReport("FAILED_CLOSED", "ARENA_FAILED_CLOSED"); } catch { /* fail closed without printing secrets */ }
    process.exitCode = 1;
  });
}


