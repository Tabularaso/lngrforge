export const MAX_INQUIRY_BODY_BYTES = 24 * 1024;
const idempotency = new Map();
const MAX_RECENT_IDS = 500;
const FORMATS = new Set(["STL", "OBJ", "GLB"]);
const DELIVERIES = new Set(["digital", "physical", "both"]);

function clean(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function validateInquirySubmission(input) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, errors: ["Ungültige Anfrage."] };
  const clientSubmissionId = clean(input.clientSubmissionId, 80);
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(clientSubmissionId)) errors.push("Ungültige Anfragekennung.");
  const name = clean(input.contactName, 120);
  if (name.length < 2) errors.push("Bitte gib deinen Namen an.");
  const email = clean(input.contactEmail, 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push("Bitte gib eine gültige E-Mail-Adresse an.");
  if (input.rightsConfirmed !== true) errors.push("Bitte bestätige die Rechte an deinen Referenzinhalten.");
  if (input.privacyAcknowledged !== true) errors.push("Bitte bestätige die Kenntnisnahme der Datenschutzhinweise.");
  const briefing = input.briefing;
  if (!briefing || typeof briefing !== "object" || Array.isArray(briefing)) errors.push("Das Modellbriefing fehlt.");
  else {
    if (clean(briefing.description, 3000).length < 10) errors.push("Bitte beschreibe dein Modell genauer.");
    if (!DELIVERIES.has(briefing.delivery)) errors.push("Die Lieferform ist ungültig.");
    const formats = Array.isArray(briefing.formats) ? briefing.formats : [];
    if (formats.some((format) => !FORMATS.has(format))) errors.push("Ein gewünschtes Dateiformat ist ungültig.");
    if ((briefing.delivery === "digital" || briefing.delivery === "both") && formats.length === 0) errors.push("Bitte wähle mindestens ein gewünschtes Dateiformat.");
    const quantity = clean(briefing.quantity, 8);
    if (quantity && (!/^\d{1,4}$/.test(quantity) || Number(quantity) < 1)) errors.push("Die Stückzahl muss zwischen 1 und 9999 liegen.");
    if (Array.isArray(briefing.referenceImages) && briefing.referenceImages.length > 5) errors.push("Es sind höchstens fünf Referenzbilder erlaubt.");
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      clientSubmissionId,
      contactName: name,
      contactEmail: email.toLowerCase(),
      rightsConfirmed: true,
      privacyAcknowledged: true,
      briefing: {
        projectTitle: clean(briefing.projectTitle, 120),
        description: clean(briefing.description, 3000),
        category: clean(briefing.category, 80),
        style: clean(briefing.style, 180),
        usage: clean(briefing.usage, 240),
        delivery: briefing.delivery,
        formats: [...new Set(briefing.formats ?? [])],
        dimensions: clean(briefing.dimensions, 120),
        detailLevel: clean(briefing.detailLevel, 80),
        pose: clean(briefing.pose, 180),
        colors: clean(briefing.colors, 180),
        material: clean(briefing.material, 180),
        quantity: clean(briefing.quantity, 8),
        commercialUse: ["yes", "no", "undecided"].includes(briefing.commercialUse) ? briefing.commercialUse : "undecided",
        notes: clean(briefing.notes, 2000),
        referenceImages: Array.isArray(briefing.referenceImages) ? briefing.referenceImages.slice(0, 5).map((image) => ({
          name: clean(image?.name, 120), size: Number.isFinite(image?.size) ? Math.min(Math.max(image.size, 0), 5 * 1024 * 1024) : 0,
          type: ["image/jpeg", "image/png", "image/webp"].includes(image?.type) ? image.type : "",
        })) : [],
      },
    },
  };
}

export function createLocalAcceptance(submission) {
  const checked = validateInquirySubmission(submission);
  if (!checked.ok) return checked;
  const known = idempotency.get(checked.value.clientSubmissionId);
  if (known) return { ok: true, duplicate: true, inquiryReference: known };
  const inquiryReference = `LFG-3D-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  idempotency.set(checked.value.clientSubmissionId, inquiryReference);
  while (idempotency.size > MAX_RECENT_IDS) idempotency.delete(idempotency.keys().next().value);
  return { ok: true, duplicate: false, inquiryReference, mode: "local_test_only" };
}
