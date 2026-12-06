import nodemailer from "nodemailer";

export const MODEL_INQUIRY_RECIPIENT = "hello@lngr-forge.de";
export const MODEL_INQUIRY_SMTP_HOST = "mx.polpomail.com";

export class MailConfigurationError extends Error {
  constructor() {
    super("SMTP configuration is incomplete or invalid.");
    this.name = "MailConfigurationError";
  }
}

export class MailDeliveryError extends Error {
  constructor() {
    super("The recipient mail server did not accept the inquiry.");
    this.name = "MailDeliveryError";
  }
}

const smtpErrorCategories = new Map([
  ["EAUTH", "authentication"], ["EENVELOPE", "envelope"], ["EMESSAGE", "message_rejected"],
  ["ECONNECTION", "connection"], ["ESOCKET", "socket_or_tls"], ["ETIMEDOUT", "timeout"],
  ["ECONNREFUSED", "connection_refused"], ["ECONNRESET", "connection_reset"],
  ["ENOTFOUND", "host_lookup"], ["EHOSTUNREACH", "host_unreachable"], ["ENETUNREACH", "network_unreachable"],
  ["ETLS", "tls"], ["EPROTOCOL", "protocol"], ["ERR_TLS_CERT_ALTNAME_INVALID", "tls_certificate"],
]);
const dnsErrorCategories = new Map([
  ["EAI_AGAIN", "dns_temporary_failure"], ["ENOTFOUND", "dns_host_not_found"],
  ["ENODATA", "dns_no_address_record"], ["ETIMEOUT", "dns_timeout"],
  ["SERVFAIL", "dns_server_failure"], ["ECONNREFUSED", "dns_resolver_refused"],
  ["EBADRESP", "dns_invalid_response"],
]);

export function classifyMailFailure(error) {
  if (error instanceof MailConfigurationError) return { category: "configuration", smtpCode: null, smtpStatusCode: null };
  if (error instanceof MailDeliveryError) return { category: "recipient_not_accepted", smtpCode: null, smtpStatusCode: null };
  const rawCode = typeof error?.code === "string" && /^[A-Z0-9_-]{1,40}$/.test(error.code) ? error.code : null;
  const rawOriginalCode = typeof error?.originalCode === "string" && /^[A-Z0-9_-]{1,40}$/.test(error.originalCode) ? error.originalCode : null;
  const rawStatus = Number.isInteger(error?.responseCode) && error.responseCode >= 100 && error.responseCode <= 599 ? error.responseCode : null;
  const category = dnsErrorCategories.get(rawOriginalCode) ?? smtpErrorCategories.get(rawCode) ?? (rawStatus ? (rawStatus >= 500 ? "smtp_permanent_rejection" : "smtp_temporary_rejection") : rawCode === "EDNS" ? "dns_resolution_failed" : "transport_or_internal");
  return { category, smtpCode: rawCode, underlyingCode: rawOriginalCode, smtpStatusCode: rawStatus };
}

export function logMailDeliveryFailure(channel, error, logger = console) {
  const safeChannel = channel === "song" ? "song" : "model";
  const host = String(process.env.SMTP_HOST ?? "").trim().toLowerCase();
  const port = Number(process.env.SMTP_PORT || 465);
  logger.error("Inquiry mail delivery failed", {
    channel: safeChannel,
    smtpHostConfigured: Boolean(host),
    smtpHostMatchesPolpoMail: host === "mx.polpomail.com",
    smtpPortAllowed: [465, 587].includes(port),
    ...classifyMailFailure(error),
  });
}

export function createInquiryTransport(env = process.env) {
  const host = env.SMTP_HOST?.trim().toLowerCase();
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS;
  const port = Number(env.SMTP_PORT || 465);

  if (
    host !== MODEL_INQUIRY_SMTP_HOST || host.length > 255 || /[\s\r\n]/.test(host) ||
    !user || user.length > 254 || /[\r\n]/.test(user) ||
    typeof pass !== "string" || pass.length === 0 || pass.length > 1024 || /[\r\n]/.test(pass) ||
    ![465, 587].includes(port)
  ) {
    throw new MailConfigurationError();
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: { user, pass },
    tls: { minVersion: "TLSv1.2" },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

function safeFilename(filename) {
  const safe = String(filename || "referenz.jpg")
    .replace(/[\\/\r\n\0-\x1f\x7f]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return safe || "referenz.jpg";
}

function deliveryLabel(delivery) {
  return {
    digital: "Digitales 3D-Modell",
    physical: "Physisches 3D-Druckprodukt",
    both: "Digitales Modell und physischer 3D-Druck",
    consultation: "Unverbindliche Beratung zur passenden Lieferform",
  }[delivery];
}

export function buildInquiryMessage(inquiry) {
  const attachments = inquiry.references.map((image) => ({
    filename: safeFilename(image.name),
    content: Buffer.from(image.bytes),
    contentType: image.mimeType,
    contentDisposition: "attachment",
  }));

  const text = [
    "Neue unverbindliche Modellanfrage über lngr-forge.de",
    `Anfragereferenz: ${inquiry.reference}`,
    `Eingegangen: ${inquiry.createdAt}`,
    "",
    `Name: ${inquiry.name}`,
    `Antwort-E-Mail: ${inquiry.email}`,
    `Gewünschte Lieferform: ${deliveryLabel(inquiry.delivery)}`,
    `Größenwunsch: ${inquiry.dimensions || "Nicht angegeben"}`,
    "",
    "Projektbeschreibung:",
    inquiry.description,
    "",
    `Referenzbilder: ${attachments.length ? attachments.map(({ filename }) => filename).join(", ") : "Keine beigefügt"}`,
    "Rechtebestätigung: erteilt",
    "Datenschutzhinweis: bestätigt",
    "",
    "Die Anfrage ist unverbindlich. Machbarkeit, Ähnlichkeit und technische Eigenschaften sind noch nicht geprüft.",
  ].join("\r\n");

  return {
    from: inquiry.from,
    to: MODEL_INQUIRY_RECIPIENT,
    replyTo: inquiry.email,
    subject: `Neue Modellanfrage ${inquiry.reference}`,
    text,
    attachments,
    disableFileAccess: true,
    disableUrlAccess: true,
    messageId: `<${inquiry.requestId}@lngr-forge.de>`,
  };
}

async function sendAcceptedMail(message, transport, reference) {
  const result = await transport.sendMail(message);
  const accepted = Array.isArray(result.accepted)
    ? result.accepted.some((address) => String(address).toLowerCase() === MODEL_INQUIRY_RECIPIENT)
    : false;
  if (!accepted) throw new MailDeliveryError();
  return { reference, accepted: true };
}

export async function sendInquiryWithTransport(inquiry, transport) {
  return sendAcceptedMail(buildInquiryMessage(inquiry), transport, inquiry.reference);
}

export async function sendModelInquiry(inquiry, env = process.env) {
  const transport = createInquiryTransport(env);
  try {
    return await sendInquiryWithTransport({ ...inquiry, from: env.SMTP_USER.trim() }, transport);
  } finally {
    transport.close();
  }
}

export async function sendSongInquiryWithTransport(inquiry, transport, env = process.env) {
  const lines = [
    "Neue unverbindliche Music-Forge-Anfrage",
    `Anfragereferenz: ${inquiry.reference}`,
    `Eingegangen: ${inquiry.createdAt}`,
    "",
    `Name: ${inquiry.name}`,
    `Antwort-E-Mail: ${inquiry.email}`,
    "",
    "SONGBRIEFING",
    ...inquiry.briefingLines,
    "",
    "LYRICS-ENTWURF (regelbasiert; vor Produktion prüfen)",
    inquiry.lyrics || "Nicht erstellt",
    "",
    "STYLE-ENTWURF (manuell; kein ACE-API-Aufruf)",
    inquiry.style || "Nicht erstellt",
    "",
    "Rechtebestätigung: erteilt",
    "Datenschutzhinweis: bestätigt",
    "Die Anfrage ist unverbindlich. Preis, Machbarkeit und Produktionsumfang sind noch nicht bestätigt.",
  ].join("\r\n");
  return sendAcceptedMail({
    from: env.SMTP_USER.trim(), to: MODEL_INQUIRY_RECIPIENT, replyTo: inquiry.email,
    subject: `Neue Music-Forge-Anfrage ${inquiry.reference}`, text: lines,
    disableFileAccess: true, disableUrlAccess: true,
    messageId: `<${inquiry.requestId}@lngr-forge.de>`,
  }, transport, inquiry.reference);
}

export async function sendSongInquiry(inquiry, env = process.env) {
  const transport = createInquiryTransport(env);
  try { return await sendSongInquiryWithTransport(inquiry, transport, env); }
  finally { transport.close(); }
}

export function createInquiryRateLimiter({ limit = 3, windowMs = 15 * 60_000, maxKeys = 10_000 } = {}) {
  const attempts = new Map();

  return function allowInquiry(key, now = Date.now()) {
    for (const [storedKey, timestamps] of attempts) {
      const recent = timestamps.filter((timestamp) => now - timestamp < windowMs);
      if (recent.length) attempts.set(storedKey, recent);
      else attempts.delete(storedKey);
    }

    if (attempts.size >= maxKeys && !attempts.has(key)) {
      const oldest = attempts.keys().next().value;
      if (oldest) attempts.delete(oldest);
    }

    const recent = attempts.get(key) ?? [];
    if (recent.length >= limit) return false;
    attempts.set(key, [...recent, now]);
    return true;
  };
}
