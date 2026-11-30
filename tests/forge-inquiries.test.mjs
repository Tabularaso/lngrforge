import test from "node:test";
import assert from "node:assert/strict";
import { createLocalAcceptance, validateInquirySubmission } from "../lib/forge-inquiries.mjs";

const valid = () => ({
  clientSubmissionId: "f9c5e212-4a56-4efb-8eb9-dbc22275b902",
  contactName: "Mara Muster",
  contactEmail: "Mara@example.de",
  rightsConfirmed: true,
  privacyAcknowledged: true,
  briefing: { description: "Eine Büste meines Hundes, 20 cm hoch", delivery: "both", formats: ["STL"], quantity: "1", referenceImages: [] },
});

test("requires contact, rights, privacy acknowledgment and a complete brief", () => {
  assert.equal(validateInquirySubmission(valid()).ok, true);
  const value = valid(); value.rightsConfirmed = false;
  assert.ok(validateInquirySubmission(value).errors.includes("Bitte bestätige die Rechte an deinen Referenzinhalten."));
});

test("both delivery also requires a desired file format", () => {
  const value = valid(); value.briefing.formats = [];
  assert.ok(validateInquirySubmission(value).errors.some((error) => error.includes("Dateiformat")));
});

test("rejects malformed email, quantity and file counts", () => {
  const value = valid(); value.contactEmail = "not-an-email"; value.briefing.quantity = "0";
  value.briefing.referenceImages = Array(6).fill({ name: "x.png", type: "image/png", size: 12 });
  assert.equal(validateInquirySubmission(value).ok, false);
});

test("local adapter returns stable reference on duplicate without retaining customer data", () => {
  const value = valid();
  const first = createLocalAcceptance(value);
  const retry = createLocalAcceptance(value);
  assert.equal(first.mode, "local_test_only");
  assert.equal(first.inquiryReference, retry.inquiryReference);
  assert.equal(retry.duplicate, true);
  assert.equal(JSON.stringify(first).includes(value.contactEmail), false);
});
