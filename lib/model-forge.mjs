export const MAX_REFERENCE_IMAGES = 5;
export const MAX_REFERENCE_BYTES = 5 * 1024 * 1024;
export const MAX_REFERENCE_UPLOAD_BYTES = 3 * 1024 * 1024;

export const ORDER_STATUSES = Object.freeze([
  "draft",
  "inquiry_received",
  "under_review",
  "quote_prepared",
  "quote_accepted",
  "in_production",
  "quality_check",
  "ready_for_delivery",
  "completed",
  "cancelled",
]);

// Price inputs are deliberately configurable but have no invented values.
export const PRICING_FACTORS = Object.freeze([
  "deliveryType",
  "complexity",
  "modelDimensions",
  "material",
  "printTime",
  "finishing",
  "quantity",
  "shipping",
]);

export function createEmptyBriefing() {
  return {
    projectTitle: "",
    description: "",
    category: "",
    style: "",
    usage: "",
    delivery: "",
    formats: [],
    dimensions: "",
    detailLevel: "",
    pose: "",
    colors: "",
    material: "",
    quantity: "1",
    commercialUse: "undecided",
    notes: "",
    referenceImages: [],
  };
}

export function analyzeDescription(text = "") {
  const value = text.trim();
  const lower = value.toLocaleLowerCase("de-DE");
  const categories = [
    ["Büste", /büste|kopfportrait|kopfporträt/],
    ["Figur", /figur|charakter|person|held|heldin/],
    ["Miniatur", /miniatur|tabletop|rollenspiel/],
    ["Dekoration", /dekoration|dekoobjekt|vase|ornament/],
    ["Geschenk", /geschenk|erinnerungsstück|andenken/],
  ];
  const category = categories.find(([, pattern]) => pattern.test(lower))?.[0] ?? "";
  const sizeMatch = value.match(/\b(\d+(?:[,.]\d+)?)\s*(mm|cm|m|zoll|inch)\b/i);
  const asksForSize = Boolean(sizeMatch);
  const asksForPose = /pose|sitzend|stehend|knieend|liegend|ausrichtung/i.test(lower);
  const prompts = [];
  if (!category) prompts.push("Welche Art Modell stellst du dir vor – etwa Figur, Büste, Miniatur oder Dekoration?");
  if (!asksForSize) prompts.push("Welche ungefähre Größe wäre passend? Eine grobe Angabe reicht.");
  if (!asksForPose) prompts.push("Gibt es eine bestimmte Pose oder Ausrichtung?");
  return { category, inferredDimensions: sizeMatch ? `${sizeMatch[1]} ${sizeMatch[2]}` : "", prompts, hasUsefulDescription: value.length >= 12 };
}

export function validateBriefing(briefing, rightsConfirmed = false) {
  const errors = [];
  if (!briefing.description?.trim()) errors.push("Beschreibe kurz, welches Modell entstehen soll.");
  if (!["digital", "physical", "both", "consultation"].includes(briefing.delivery)) errors.push("Wähle eine gültige Lieferform.");
  if ((briefing.formats ?? []).some((format) => !["STL", "OBJ", "GLB"].includes(format))) errors.push("Das Briefing enthält ein nicht unterstütztes Dateiformat.");
  if (briefing.quantity && (!/^\d{1,4}$/.test(briefing.quantity) || Number(briefing.quantity) < 1)) errors.push("Die Stückzahl muss zwischen 1 und 9999 liegen.");
  if (!rightsConfirmed) errors.push("Bestätige die erforderlichen Rechte an deinen Referenzinhalten.");
  return errors;
}

export function detectImageType(bytes) {
  if (!(bytes instanceof Uint8Array)) return "";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return "";
}

export function validateReferenceImage({ name = "", size = 0, bytes } = {}) {
  if (size <= 0 || size > MAX_REFERENCE_BYTES) return { ok: false, error: "Jedes Bild darf höchstens 5 MB groß sein." };
  const detected = detectImageType(bytes);
  if (!detected) return { ok: false, error: "Bitte ein gültiges JPG-, PNG- oder WebP-Bild auswählen." };
  const extension = name.split(".").pop()?.toLowerCase();
  const allowedExtensions = { "image/jpeg": ["jpg", "jpeg"], "image/png": ["png"], "image/webp": ["webp"] };
  if (!allowedExtensions[detected].includes(extension)) return { ok: false, error: "Dateiendung und tatsächlicher Bildtyp stimmen nicht überein." };
  return { ok: true, mimeType: detected };
}

export function buildInquiryExport(briefing, rightsConfirmed, now = new Date(), reference = "") {
  const errors = validateBriefing(briefing, rightsConfirmed);
  if (errors.length) throw new Error(errors.join(" "));
  const stamp = now.toISOString().slice(0, 10).replaceAll("-", "");
  return {
    schemaVersion: "1.0",
    inquiryReference: reference || `LFG-3D-${stamp}`,
    createdAt: now.toISOString(),
    status: "draft",
    delivery: briefing.delivery,
    customerBriefing: {
      ...briefing,
      referenceImages: briefing.referenceImages.map(({ name, size, type }) => ({ name, size, type })),
      rightsConfirmed,
    },
    operatorWorkflow: ["under_review", "quote_prepared", "quote_accepted", "in_production", "quality_check", "ready_for_delivery", "completed"],
    pricing: { mode: "individual_quote", factors: [...PRICING_FACTORS], publishedPrice: null },
    transfer: { sent: false, method: "local_download", note: "This file has not been sent to LNGR-Forge." },
    referenceHandling: "Images are previewed locally in this browser session and are not included in this JSON file.",
  };
}
