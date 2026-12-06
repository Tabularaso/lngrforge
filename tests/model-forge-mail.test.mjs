import test from "node:test";
import assert from "node:assert/strict";
import {
  buildInquiryMessage,
  classifyMailFailure,
  createInquiryRateLimiter,
  createInquiryTransport,
  MODEL_INQUIRY_SMTP_HOST,
  MailConfigurationError,
  MailDeliveryError,
  logMailDeliveryFailure,
  sendInquiryWithTransport,
  sendSongInquiryWithTransport,
} from "../lib/model-forge-mail.mjs";

const inquiry = {
  requestId: "87a3ef56-041c-4c8f-a189-5c0ca8a7f2ab",
  reference: "LFG-3D-20261204-87A3EF",
  createdAt: "2026-12-04T12:00:00.000Z",
  name: "Testkunde",
  email: "kunde@example.test",
  description: "Eine kleine Büste als synthetischer Testfall.",
  delivery: "both",
  dimensions: "15 cm",
  references: [{ name: "portrait.jpg", mimeType: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0]) }],
  from: "hello@lngr-forge.de",
};

test("mail message contains the briefing, reply address and image attachment", () => {
  const message = buildInquiryMessage(inquiry);
  assert.equal(message.to, "hello@lngr-forge.de");
  assert.equal(message.replyTo, inquiry.email);
  assert.match(message.text, /Eine kleine Büste/);
  assert.match(message.text, /Digitales Modell und physischer 3D-Druck/);
  assert.equal(message.attachments[0].filename, "portrait.jpg");
  assert.deepEqual([...message.attachments[0].content], [...inquiry.references[0].bytes]);
});

test("success is returned only when the recipient is accepted by the transport", async () => {
  const transport = { sendMail: async (message) => ({ accepted: [message.to] }) };
  const result = await sendInquiryWithTransport(inquiry, transport);
  assert.deepEqual(result, { reference: inquiry.reference, accepted: true });
});

test("SMTP rejection and missing configuration are errors", async () => {
  await assert.rejects(() => sendInquiryWithTransport(inquiry, { sendMail: async () => ({ accepted: [], rejected: [inquiry.to] }) }), MailDeliveryError);
  assert.throws(() => createInquiryTransport({}), MailConfigurationError);
});

test("SMTP configuration only accepts the documented PolpoMail server host", () => {
  const env = { SMTP_HOST: MODEL_INQUIRY_SMTP_HOST, SMTP_PORT: "465", SMTP_USER: "hello@lngr-forge.de", SMTP_PASS: "synthetic-token" };
  const transport = createInquiryTransport(env);
  transport.close();
  assert.throws(() => createInquiryTransport({ ...env, SMTP_HOST: "token-or-wrong-host" }), MailConfigurationError);
});

test("the basic limiter allows three attempts and then applies its window", () => {
  const allow = createInquiryRateLimiter({ limit: 3, windowMs: 1000 });
  assert.equal(allow("client", 100), true);
  assert.equal(allow("client", 200), true);
  assert.equal(allow("client", 300), true);
  assert.equal(allow("client", 400), false);
  assert.equal(allow("client", 1200), true);
});

test("music inquiry mail contains the complete reviewed brief and generated drafts", async () => {
  const inquiry = {
    requestId: "87a3ef56-041c-4c8f-a189-5c0ca8a7f2ab",
    reference: "LFG-MUSIC-20261205-87A3EF",
    createdAt: "2026-12-05T12:00:00.000Z",
    name: "Synthetischer Testkunde", email: "kunde@example.test",
    briefingLines: ["occasion: Geburtstag", "story: Kaffeepannen"],
    lyrics: "[Refrain] Ein Funke wird zum Lied.", style: "Rock, warm, deutsche Stimme.",
  };
  let message;
  const result = await sendSongInquiryWithTransport(inquiry, {
    sendMail: async (outgoing) => { message = outgoing; return { accepted: [outgoing.to] }; },
  }, { SMTP_USER: "hello@lngr-forge.de" });
  assert.equal(message.to, "hello@lngr-forge.de");
  assert.equal(message.replyTo, inquiry.email);
  assert.match(message.text, /Kaffeepannen/);
  assert.match(message.text, /Ein Funke wird zum Lied/);
  assert.match(message.text, /Rock, warm, deutsche Stimme/);
  assert.deepEqual(result, { reference: inquiry.reference, accepted: true });
});

test("music inquiry is not reported successful when SMTP rejects it", async () => {
  const inquiry = { requestId: "87a3ef56-041c-4c8f-a189-5c0ca8a7f2ab", reference: "LFG-MUSIC-TEST", createdAt: "2026-12-05T12:00:00.000Z", name: "Test", email: "test@example.test", briefingLines: [], lyrics: "", style: "" };
  await assert.rejects(() => sendSongInquiryWithTransport(inquiry, { sendMail: async () => ({ accepted: [], rejected: ["hello@lngr-forge.de"] }) }, { SMTP_USER: "hello@lngr-forge.de" }), MailDeliveryError);
});

test("mail failure logging exposes only a safe category and SMTP codes", () => {
  const captured = [];
  const logger = { error: (...args) => captured.push(args) };
  const error = Object.assign(new Error("customer text and credential must never be logged"), { code: "EAUTH", responseCode: 535 });
  assert.deepEqual(classifyMailFailure(error), { category: "authentication", smtpCode: "EAUTH", underlyingCode: null, smtpStatusCode: 535 });
  const dnsError = Object.assign(new Error("private hostname details"), { code: "EDNS", originalCode: "EAI_AGAIN" });
  assert.deepEqual(classifyMailFailure(dnsError), { category: "dns_temporary_failure", smtpCode: "EDNS", underlyingCode: "EAI_AGAIN", smtpStatusCode: null });
  assert.deepEqual(classifyMailFailure(Object.assign(new Error("secret"), { code: "bad\nvalue", responseCode: 999 })), { category: "transport_or_internal", smtpCode: null, underlyingCode: null, smtpStatusCode: null });
  logMailDeliveryFailure("song", error, logger);
  assert.equal(captured.length, 1);
  const output = JSON.stringify(captured);
  assert.equal(output.includes("customer text"), false);
  assert.equal(output.includes("credential"), false);
  assert.equal(output.includes("SMTP_PASS"), false);
  assert.equal(output.includes("mx.polpomail.com"), false);
});
