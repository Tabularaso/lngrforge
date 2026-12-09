#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGroqProvider } from "../lib/songsmith/provider.mjs";
import { parseChat } from "../lib/songsmith/schema.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CAMPAIGN_FILE = path.join(ROOT, "tests/fixtures/songsmith-arena-campaign.json");
const REPORT_FILE = process.env.SONGSMITH_ARENA_REPORT || path.join(ROOT, "songsmith-arena-report.md");
const SOURCE_COMMIT = process.env.SONGSMITH_ARENA_SOURCE_COMMIT || "b95a3016a0ffc7ea7add6ad2f5cffe70f6bdda78";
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
const results = [];
let haltReason = null;
let lastRateLimitHeaders = {};

function assertSafeRuntime() {
  if (!apiKey || typeof apiKey !== "string" || apiKey.length < 20 || apiKey.length > 512 || /[\r\n]/.test(apiKey)) {
    throw new Error("GROQ_SECRET_MISSING_OR_INVALID");
  }
  if (campaign.version !== 1 || campaign.synthetic !== true || campaign.stageOne.length !== 3) {
    throw new Error("CAMPAIGN_FIXTURE_INVALID");
  }
  if (process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_REF !== "refs/heads/main") {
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
  const allowed = ["stage", "type", "code", "param", "reason", "finishReason", "promptChars", "promptTokens", "completionTokens", "totalTokens", "reasoningTokens"];
  return Object.fromEntries(allowed.filter((key) => data[key] !== undefined).map((key) => [key, data[key]]));
}

function isComplete(turn) {
  return Boolean(turn && turn.artifacts && turn.artifacts.lyrics.trim() && turn.artifacts.style.trim());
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
  let existing = results.find((entry) => entry.model === model.id && entry.testId === testId);
  if (!existing) {
    existing = { model: model.id, modelLabel: model.label, maxCompletionTokens: model.maxTokens, testId, title, turns: [] };
    results.push(existing);
  }
  existing.turns.push({ action, message, ...record });
  console.log("Finished " + testId + " with " + model.id + "; tokens=" + JSON.stringify(record.usage) + "; finish=" + (record.finishReason || "unknown"));
}

async function waitBetweenCalls() {
  await new Promise((resolve) => setTimeout(resolve, 35_000));
}

function rateLimitGuard(model) {
  const requests = Number(lastRateLimitHeaders["x-ratelimit-remaining-requests"]);
  const tokens = Number(lastRateLimitHeaders["x-ratelimit-remaining-tokens"]);
  if (Number.isFinite(requests) && requests < 1) return "REMAINING_REQUESTS_BELOW_ONE";
  if (Number.isFinite(tokens) && tokens < model.maxTokens) return "REMAINING_TOKENS_BELOW_NEXT_MAX_OUTPUT";
  return null;
}

async function runTurn(model, testId, title, state, message, action) {
  const guard = rateLimitGuard(model);
  if (guard) {
    haltReason = "RATE_LIMIT_GUARD_" + guard;
    return { state, complete: false, stopped: true };
  }
  const input = parseInput(state, message);
  const capture = { status: null, model: model.id, usage: null, finishReason: null, rawContent: null, headers: {}, latencyMs: null };
  const respond = createGroqProvider({
    apiKey,
    model: model.id,
    fetchImpl: async (url, init) => {
      const response = await fetch(url, init);
      capture.status = response.status;
      capture.headers = selectedHeaders(response);
      lastRateLimitHeaders = capture.headers;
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
    const record = {
      status: capture.status,
      finishReason: capture.finishReason || turn.finishReason || null,
      usage: capture.usage || turn.usage || null,
      latencyMs: capture.latencyMs,
      rateLimitHeaders: capture.headers,
      rawModelResponse: capture.rawContent,
      parsedRawResponse: rawParsed,
      serverCompatibleTurn: turn,
      completeDraft: isComplete(turn),
    };
    appendResult(model, testId, title, action, message, record);
    const nextState = mergeTurn(state, turn);
    if (capture.status === 429) {
      haltReason = "HTTP_429";
      return { state: nextState, complete: false, stopped: true };
    }
    return { state: nextState, complete: isComplete(turn), stopped: false, assistantReply: turn.reply };
  }
  appendResult(model, testId, title, action, message, {
    status: errorRecord.status,
    finishReason: capture.finishReason,
    usage: capture.usage,
    latencyMs: capture.latencyMs,
    rateLimitHeaders: capture.headers,
    rawModelResponse: capture.rawContent,
    serverCompatibleTurn: null,
    completeDraft: false,
    error: errorRecord,
  });
  if (errorRecord.status === 429 || errorRecord.code === "AI_RATE_LIMITED") {
    haltReason = "HTTP_429";
    return { state, complete: false, stopped: true };
  }
  return { state, complete: false, stopped: false };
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
    "- Durchgef�hrt: " + new Date().toISOString(),
    "- Modelle: Qwen 3.8 27B (max. 3.600 Ausgabetokens), GPT-OSS 120B (max. 1.800 Ausgabetokens)",
    "- Modellauswahl: isolierte Runner-Konfiguration �ber Originalfunktion createGroqProvider",
    "- Produktivlogik: keine App-, Deployment-, Mail-, Datenbank- oder Zahlungsaktionen; kein Systemprompt ge�ndert",
    "- Retry-Regel: keine Wiederholungen; bei HTTP 429 sofortiger Halt",
    "- Technischer Lauf: " + (process.env.GITHUB_RUN_ID ? "GitHub Actions Run " + process.env.GITHUB_RUN_ID : "lokaler Runner"),
    "",
  ];
  if (haltReason) lines.push("- Haltgrund: " + haltReason, "");
  if (errorMessage) lines.push("- Sicherer Fehlercode: " + errorMessage, "");
  if (results.length === 0) lines.push("Es wurde kein Modellaufruf gestartet.", "");
  for (const result of results) {
    lines.push("## Test " + result.testId + " - " + result.title + " � " + result.modelLabel, "");
    lines.push("- Modell-ID: " + result.model, "- Max. Ausgabetokens: " + result.maxCompletionTokens, "");
    for (let index = 0; index < result.turns.length; index += 1) {
      const turn = result.turns[index];
      lines.push("### Gespr�chsschritt " + (index + 1), "", "**DU**", "", fence(turn.message, "text"), "");
      if (turn.error) {
        lines.push("**THE SONGSMITH - technischer Ausgang**", "", fence(turn.error, "json"), "");
      } else {
        lines.push("**THE SONGSMITH - unver�nderte vollst�ndige Modellantwort**", "", fence(turn.rawModelResponse, "json"), "");
        lines.push("**Antwort des serverseitigen Songsmith-Adapters**", "", fence(turn.serverCompatibleTurn, "json"), "");
        const raw = turn.parsedRawResponse;
        if (raw && raw.artifacts) {
          lines.push("**Lyrics (unver�ndert)**", "", fence(raw.artifacts.lyrics, "text"), "");
          lines.push("**Style-Prompt (unver�ndert)**", "", fence(raw.artifacts.style, "text"), "");
        }
      }
      lines.push(
        "- HTTP-Status: " + turn.status,
        "- Tokenverbrauch: " + (turn.usage ? JSON.stringify(turn.usage) : "nicht verf�gbar"),
        "- Antwortzeit: " + turn.latencyMs + " ms",
        "- Finish reason: " + (turn.finishReason || "nicht verf�gbar"),
        "- Rate-Limit-Header: " + JSON.stringify(turn.rateLimitHeaders || {}),
        "- Technische Auff�lligkeit: " + (turn.error ? JSON.stringify(turn.error) : "keine"),
        ""
      );
    }
  }
  return lines.join("\n");
}

function saveReport(status, errorMessage) {
  const report = makeReport(status, errorMessage);
  if (apiKey && report.includes(apiKey)) throw new Error("REPORT_SECRET_GUARD");
  fs.writeFileSync(REPORT_FILE, report, { encoding: "utf8", mode: 0o600 });
}

function freshState() {
  return stateFor(Object.fromEntries(FIELDS.map((field) => [field, ""])), { lyrics: "", style: "" }, null, []);
}

async function run() {
  let status = "RUNNING";
  let safeError = null;
  let stageOneComplete = true;
  try {
    assertSafeRuntime();
    const qwen = MODELS[0];
    let cState = null;
    for (const index in campaign.stageOne) {
      if (haltReason) break;
      const test = campaign.stageOne[index];
      const initialState = stateFor(test.briefing, test.artifacts, test.production || null, []);
      const result = await runTurn(qwen, test.id, test.title, initialState, test.message, test.action);
      if (test.id === "C") cState = { state: result.state, userMessage: test.message, assistantReply: result.assistantReply || "" };
      if (!result.complete) stageOneComplete = false;
      saveReport(haltReason || "RUNNING");
      if (haltReason) break;
      if (Number(index) < campaign.stageOne.length - 1) await waitBetweenCalls();
    }
    if (!haltReason && stageOneComplete && cState && isComplete({ artifacts: cState.state.artifacts })) {
      for (const model of MODELS) {
        if (haltReason) break;
        let current = freshState();
        let history = [];
        for (const step of campaign.D.turns) {
          if (haltReason) break;
          if (step.conditional && current.artifacts.lyrics.trim() && current.artifacts.style.trim()) break;
          const response = await runTurn(model, "D", campaign.D.title, current, step.message, step.action);
          if (response.stopped || haltReason) break;
          current = response.state;
          if (response.assistantReply !== undefined) history = addHistory(history, step.message, response.assistantReply);
          current = { ...current, history };
          saveReport(haltReason || "RUNNING");
          const nextStep = campaign.D.turns[campaign.D.turns.indexOf(step) + 1];
          const nextWillBeSkipped = nextStep && nextStep.conditional && current.artifacts.lyrics.trim() && current.artifacts.style.trim();
          if (nextStep && !nextWillBeSkipped) await waitBetweenCalls();
        }
        if (haltReason) break;
        const eHistory = [
          { role: "user", content: campaign.stageOne[2].message },
          { role: "assistant", content: cState.assistantReply || "A complete draft is available in artifacts." },
        ];
        const eState = stateFor(cState.state.briefing, cState.state.artifacts, cState.state.production, eHistory);
        const eResponse = await runTurn(model, "E", campaign.E.title, eState, campaign.E.message, campaign.E.action);
        if (haltReason) break;
        saveReport(haltReason || "RUNNING");
        if (model !== MODELS[MODELS.length - 1]) await waitBetweenCalls();
      }
    } else if (!haltReason) {
      haltReason = "STAGE_A_TO_C_NOT_ALL_COMPLETE; D_AND_E_SKIPPED";
    }
    const hadErrors = results.some((result) => result.turns.some((turn) => turn.error));
    status = haltReason === "HTTP_429" ? "HALTED_RATE_LIMIT" : haltReason ? "HALTED_OR_SKIPPED" : hadErrors ? "COMPLETED_WITH_ERRORS" : "COMPLETED";
  } catch (error) {
    safeError = typeof error?.message === "string" && /^[A-Z0-9_]{1,64}$/.test(error.message) ? error.message : "ARENA_FAILED_CLOSED";
    status = "FAILED_CLOSED";
  } finally {
    saveReport(status, safeError);
  }
  if (status !== "COMPLETED") process.exitCode = 1;
}

run().catch(() => {
  try { saveReport("FAILED_CLOSED", "ARENA_FAILED_CLOSED"); } catch { /* fail closed without printing secrets */ }
  process.exitCode = 1;
});

