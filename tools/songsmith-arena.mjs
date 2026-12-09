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
const rateLimitSnapshots = new Map();
const RATE_LIMIT_SNAPSHOT_TTL_MS = 60_000;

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
  rateLimitSnapshots.set(modelId, { remainingRequests, remainingTokens, receivedAt });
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
  const sectionLabels = [...lyrics.matchAll(/^\s*\[([^\]\n]+)\]\s*$/gm)].map((match) => match[1].trim().toLowerCase());
  const hasVerse = sectionLabels.some((label) => /^(verse|strophe)(\s+\d+)?$/.test(label));
  const hasChorus = sectionLabels.some((label) => /^(chorus|refrain)(\s+\d+)?$/.test(label));
  const hasEnoughSections = sectionLabels.length >= 3;
  const hasSubstantialLyrics = lyrics.length >= 120;
  const candidate = Boolean(style && hasVerse && hasChorus && hasEnoughSections && hasSubstantialLyrics);
  return {
    status: candidate ? "STRUCTURED_CANDIDATE" : "INCOMPLETE",
    candidate,
    heuristic: "Non-empty style, at least 120 lyric characters, and at least three labeled sections including a verse and chorus/refrain.",
    criteria: { hasStyle: Boolean(style), lyricCharacters: lyrics.length, hasSubstantialLyrics, sectionCount: sectionLabels.length, hasVerse, hasChorus, hasEnoughSections },
    note: "This is a structural heuristic, not a judgment of artistic quality or guaranteed creative completeness.",
  };
}

function hasCreativelyCompleteDraft(artifacts) {
  return assessCreativeCompleteness(artifacts).candidate;
}

function executionType(testId, model) {
  if (["A", "B", "C"].includes(testId)) return "Isolierter Generierungstest mit vorbefülltem Briefing";
  if (testId === "D") return "Mehrstufiger Gesprächsführungstest";
  if (testId === "E" && model.id === "openai/gpt-oss-120b") return "Modellübergreifender Revisionstest: GPT-OSS 120B überarbeitet den Qwen 3.8 27B-Entwurf";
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
  let existing = results.find((entry) => entry.model === model.id && entry.testId === testId);
  if (!existing) {
    const reportTitle = testId === "E" && model.id === "openai/gpt-oss-120b"
      ? "Modellübergreifender Revisionstest: GPT-OSS 120B überarbeitet Qwen 3.8 27B"
      : testId === "E" ? "Revisionstest: Qwen 3.8 27B überarbeitet eigenen Entwurf" : title;
    existing = { model: model.id, modelLabel: model.label, maxCompletionTokens: model.maxTokens, testId, title: reportTitle, executionType: executionType(testId, model), turns: [] };
    results.push(existing);
  }
  existing.turns.push({ action, message, ...record });
  console.log("Finished " + testId + " with " + model.id + "; tokens=" + JSON.stringify(record.usage) + "; finish=" + (record.finishReason || "unknown"));
}

async function waitBetweenCalls() {
  await new Promise((resolve) => setTimeout(resolve, 35_000));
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
    haltReason = "HTTP_429";
    return { state, complete: false, stopped: true };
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
    "- Durchgeführt: " + new Date().toISOString(),
    "- Modelle: Qwen 3.8 27B (max. 3.600 Ausgabetokens), GPT-OSS 120B (max. 1.800 Ausgabetokens)",
    "- Modellauswahl: isolierte Runner-Konfiguration über Originalfunktion createGroqProvider",
    "- Produktivlogik: keine App-, Deployment-, Mail-, Datenbank- oder Zahlungsaktionen; kein Systemprompt geändert",
    "- Retry-Regel: keine Wiederholungen; bei HTTP 429 sofortiger Halt",
    "- Technischer Lauf: " + (process.env.GITHUB_RUN_ID ? "GitHub Actions Run " + process.env.GITHUB_RUN_ID : "lokaler Runner"),
    "- A-C: isolierte Generierungstests mit vorbefülltem Briefing",
    "- Kreative Vollständigkeit: struktureller Heuristikindikator; keine automatische Qualitätsgarantie",
    "",
  ];
  if (haltReason) lines.push("- Haltgrund: " + haltReason, "");
  if (errorMessage) lines.push("- Sicherer Fehlercode: " + errorMessage, "");
  if (results.length === 0) lines.push("Es wurde kein Modellaufruf gestartet.", "");
  for (const result of results) {
    lines.push("## Test " + result.testId + " - " + result.title + " - " + result.modelLabel, "");
    lines.push("- Testtyp: " + result.executionType, "");
    lines.push("- Modell-ID: " + result.model, "- Max. Ausgabetokens: " + result.maxCompletionTokens, "");
    for (let index = 0; index < result.turns.length; index += 1) {
      const turn = result.turns[index];
      lines.push("### Gesprächsschritt " + (index + 1), "", "**DU**", "", fence(turn.message, "text"), "");
      if (turn.error) {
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
        "- Tokenverbrauch: " + (turn.usage ? JSON.stringify(turn.usage) : "nicht verfägbar"),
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
    if (!haltReason && stageOneComplete && cState && hasCreativelyCompleteDraft(cState.state.artifacts)) {
      for (const model of MODELS) {
        if (haltReason) break;
        let current = freshState();
        let history = [];
        for (const step of campaign.D.turns) {
          if (haltReason) break;
          if (step.conditional && hasCreativelyCompleteDraft(current.artifacts)) break;
          const response = await runTurn(model, "D", campaign.D.title, current, step.message, step.action);
          if (response.stopped || haltReason) break;
          current = response.state;
          if (response.assistantReply !== undefined) history = addHistory(history, step.message, response.assistantReply);
          current = { ...current, history };
          saveReport(haltReason || "RUNNING");
          const nextStep = campaign.D.turns[campaign.D.turns.indexOf(step) + 1];
          const nextWillBeSkipped = nextStep && nextStep.conditional && hasCreativelyCompleteDraft(current.artifacts);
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

function runPureRegressionTests() {
  const qwen = MODELS[0];
  const gpt = MODELS[1];
  rateLimitSnapshots.clear();
  assert.equal(rateLimitGuard(qwen, 1_000), null, "missing headers must not stop a run");
  updateRateLimitSnapshot(qwen.id, { "x-ratelimit-remaining-requests": "", "x-ratelimit-remaining-tokens": " " }, 1_000);
  assert.equal(rateLimitGuard(qwen, 1_001), null, "empty headers must not stop a run");
  updateRateLimitSnapshot(qwen.id, { "x-ratelimit-remaining-requests": "0", "x-ratelimit-remaining-tokens": "9000" }, 2_000);
  assert.equal(rateLimitGuard(gpt, 2_001), null, "Qwen limits must not be applied to GPT-OSS");
  assert.equal(rateLimitGuard(qwen, 2_001), "REMAINING_REQUESTS_BELOW_ONE", "valid same-model exhausted request limit must stop");
  assert.equal(rateLimitGuard(qwen, 63_000), null, "expired rate-limit snapshots must not stop a run");
  assert.equal(campaign.D.turns[2].action, "chat", "the final D message must remain a chat turn");
  assert.equal(executionType("A", qwen), "Isolierter Generierungstest mit vorbefülltem Briefing");
  const emptyDraft = assessCreativeCompleteness({ lyrics: "some lyrics", style: "some style" });
  assert.equal(emptyDraft.candidate, false, "non-empty artifacts alone must not count as complete");
  const structuredDraft = assessCreativeCompleteness({ lyrics: "[Verse 1]\n" + "A lyric line with enough story.\n".repeat(4) + "[Chorus]\n" + "A singable chorus line.\n".repeat(3) + "[Bridge]\nA final story line.", style: "Power metal" });
  assert.equal(structuredDraft.candidate, true, "structured lyric plus style should pass the completeness heuristic");
  assert.equal(structuredDraft.status, "STRUCTURED_CANDIDATE");
  assert.match(executionType("E", gpt), /Modellübergreifender Revisionstest/);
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


