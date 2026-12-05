import test from "node:test";
import assert from "node:assert/strict";
import { analyzeDescription, buildInquiryExport, createEmptyBriefing, detectImageType, validateBriefing, validateReferenceImage } from "../lib/model-forge.mjs";

test("briefing requires a description, delivery and rights confirmation", () => {
  const briefing = createEmptyBriefing();
  assert.equal(validateBriefing(briefing, false).length, 3);
  briefing.description = "Eine kleine Fantasyfigur mit Schild";
  briefing.delivery = "physical";
  assert.equal(validateBriefing(briefing, true).length, 0);
});

test("digital delivery does not require the customer to know a file format", () => {
  const briefing = { ...createEmptyBriefing(), description: "Eine Büste mit feinem Mantel", delivery: "digital" };
  assert.equal(validateBriefing(briefing, true).length, 0);
  briefing.formats = ["STL"];
  assert.equal(validateBriefing(briefing, true).length, 0);
});

test("description helper recognizes a category and asks only for missing context", () => {
  const result = analyzeDescription("Eine Fantasyfigur, ungefähr 18 cm groß");
  assert.equal(result.category, "Figur");
  assert.equal(result.prompts.length, 1);
  assert.match(result.prompts[0], /Pose/);
});

test("reference validation checks binary signatures and extension", () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]);
  assert.equal(detectImageType(png), "image/png");
  assert.deepEqual(validateReferenceImage({ name: "skizze.png", size: png.length, bytes: png }), { ok: true, mimeType: "image/png" });
  assert.equal(validateReferenceImage({ name: "skizze.jpg", size: png.length, bytes: png }).ok, false);
});

test("owner export marks itself as a local draft and excludes image bytes", () => {
  const briefing = { ...createEmptyBriefing(), description: "Eine Fantasyminiatur mit Axt", delivery: "physical", referenceImages: [{ name: "idee.webp", size: 20, type: "image/webp" }] };
  const result = buildInquiryExport(briefing, true, new Date("2026-11-30T12:00:00.000Z"), "LFG-TEST");
  assert.equal(result.status, "draft");
  assert.equal(result.inquiryReference, "LFG-TEST");
  assert.equal(result.transfer.sent, false);
  assert.equal(result.customerBriefing.referenceImages[0].name, "idee.webp");
  assert.equal("bytes" in result.customerBriefing.referenceImages[0], false);
});


test("both delivery needs no format selection and quantity stays within range", () => {
  const briefing = { ...createEmptyBriefing(), description: "Hundebüste ungefähr 20 cm hoch", delivery: "both", formats: [], quantity: "1" };
  assert.equal(validateBriefing(briefing, true).length, 0);
  briefing.formats = ["GLB"];
  assert.equal(validateBriefing(briefing, true).length, 0);
  briefing.quantity = "0";
  assert.ok(validateBriefing(briefing, true).some((error) => error.includes("Stückzahl")));
});

test("description extracts size to prefill the editable brief", () => {
  const result = analyzeDescription("Eine Hundebüste, 20 cm hoch");
  assert.equal(result.inferredDimensions, "20 cm");
});
