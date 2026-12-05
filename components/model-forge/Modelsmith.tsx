"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import { createEmptyBriefing, MAX_REFERENCE_BYTES, MAX_REFERENCE_IMAGES, MAX_REFERENCE_UPLOAD_BYTES, validateBriefing, validateReferenceImage } from "@/lib/model-forge.mjs";
import type { ModelBriefing, ReferenceImage } from "@/lib/model-forge.mjs";
import styles from "./modelsmith.module.css";

function saveTextFile(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function verifyImageFile(file: File) {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      const image = new window.Image();
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("invalid_image"));
      image.src = url;
    });
  } finally { URL.revokeObjectURL(url); }
}

export default function Modelsmith() {
  const [briefing, setBriefing] = useState<ModelBriefing>(createEmptyBriefing);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [rights, setRights] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dragging, setDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const honeypot = useRef<HTMLInputElement>(null);
  const previews = useRef(new Set<string>());
  const pendingFiles = useRef(0);
  const requestId = useRef("");

  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  function update<K extends keyof ModelBriefing>(key: K, value: ModelBriefing[K]) {
    setBriefing((current) => ({ ...current, [key]: value }));
    requestId.current = "";
    setError("");
    setNotice("");
  }

  async function addFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    const remaining = MAX_REFERENCE_IMAGES - briefing.referenceImages.length - pendingFiles.current;
    if (files.length > remaining) { setError(`Bitte wähle höchstens ${MAX_REFERENCE_IMAGES} Bilder aus.`); return; }
    pendingFiles.current += files.length;
    const accepted: ReferenceImage[] = [];
    for (const file of files) {
      if (file.size > MAX_REFERENCE_BYTES) { setError(`${file.name}: maximal 5 MB pro Bild.`); continue; }
      try {
        const checked = validateReferenceImage({ name: file.name, size: file.size, bytes: new Uint8Array(await file.arrayBuffer()) });
        if (!checked.ok) { setError(`${file.name}: ${checked.error}`); continue; }
        await verifyImageFile(file);
        const previewUrl = URL.createObjectURL(file);
        previews.current.add(previewUrl);
        accepted.push({ name: file.name.replace(/[\\/\0-\x1f]/g, "_").slice(0, 120), size: file.size, type: checked.mimeType ?? "", previewUrl, file });
      } catch { setError(`${file.name}: Das Bild konnte nicht geprüft werden.`); }
    }
    pendingFiles.current = Math.max(0, pendingFiles.current - files.length);
    if (accepted.length) {
      setBriefing((current) => ({ ...current, referenceImages: [...current.referenceImages, ...accepted] }));
      setRights(false);
      setNotice("Die Bilder werden erst beim Absenden zusammen mit deiner Anfrage an LNGR-FORGE übermittelt.");
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) { if (event.currentTarget.files) void addFiles(event.currentTarget.files); }
  function onDrop(event: DragEvent<HTMLDivElement>) { event.preventDefault(); setDragging(false); void addFiles(event.dataTransfer.files); }

  function removeImage(index: number) {
    const image = briefing.referenceImages[index];
    if (image.previewUrl) { URL.revokeObjectURL(image.previewUrl); previews.current.delete(image.previewUrl); }
    update("referenceImages", briefing.referenceImages.filter((_, position) => position !== index));
  }

  function validateContact() {
    const errors = validateBriefing(briefing, rights);
    if (errors.length) return errors.join(" ");
    if (name.trim().length < 2) return "Bitte gib deinen Namen an.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Bitte gib eine gültige E-Mail-Adresse an.";
    if (!privacy) return "Bitte bestätige die Datenschutzhinweise.";
    return "";
  }

  function createBody(reference: string) {
    const delivery = briefing.delivery === "digital" ? "Digitales 3D-Modell" : briefing.delivery === "physical" ? "Physisches 3D-Druckprodukt" : briefing.delivery === "both" ? "Digitales Modell und physischer 3D-Druck" : "Unverbindliche Beratung zur passenden Lieferform";
    return [
      "Hallo LNGR-FORGE,", "", "ich möchte unverbindlich ein individuelles Modell anfragen.",
      `Anfragereferenz: ${reference}`, `Name: ${name.trim()}`, `Antwort-E-Mail: ${email.trim()}`,
      `Gewünschte Lieferform: ${delivery}`, `Größenwunsch: ${briefing.dimensions.trim() || "Noch offen"}`,
      "", "Meine Idee:", briefing.description.trim(), "",
      `Ausgewählte Referenzbilder: ${briefing.referenceImages.map((image) => image.name).join(", ") || "Keine"}`,
      "Die ausgewählten Referenzbilder werden mit dieser Anfrage übermittelt.",
      "", "Bitte prüft die Machbarkeit und meldet euch mit Rückfragen und einem individuellen Angebot. Mir ist bewusst, dass Fotoähnlichkeit, technische Maßhaltigkeit und Umsetzbarkeit erst nach Prüfung beurteilt werden können.",
      "Diese Anfrage ist unverbindlich und noch keine Bestellung.",
    ].join("\n");
  }

  async function compressImage(image: ReferenceImage, maxBytes: number): Promise<File> {
    if (!image.file) throw new Error("missing_image");
    const bitmap = await createImageBitmap(image.file);
    try {
      let scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
      for (let attempt = 0; attempt < 9; attempt += 1) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("canvas_unavailable");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("image_compression_failed")), "image/jpeg", Math.max(0.52, 0.86 - attempt * 0.05)));
        if (blob.size <= maxBytes) return new File([blob], `${image.name.replace(/\.[^.]+$/, "") || "referenz"}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
        if (attempt >= 3) scale *= 0.82;
      }
      throw new Error("image_too_large");
    } finally { bitmap.close(); }
  }

  async function prepareInquiry() {
    const issue = validateContact();
    if (issue) { setError(issue); return; }
    if (honeypot.current?.value) { setError("Das Formular konnte nicht verarbeitet werden."); return; }
    setIsSubmitting(true);
    setError("");
    setNotice("");
    try {
      const id = requestId.current || crypto.randomUUID();
      requestId.current = id;
      const form = new FormData();
      form.set("requestId", id);
      form.set("description", briefing.description.trim());
      form.set("delivery", briefing.delivery);
      form.set("dimensions", briefing.dimensions.trim());
      form.set("name", name.trim());
      form.set("email", email.trim());
      form.set("rightsConfirmed", String(rights));
      form.set("privacyConfirmed", String(privacy));
      form.set("website", "");
      const images = briefing.referenceImages;
      const compressed = await Promise.all(images.map((image) => compressImage(image, Math.floor(MAX_REFERENCE_UPLOAD_BYTES / Math.max(1, images.length)))));
      compressed.forEach((file) => form.append("references", file, file.name));
      const response = await fetch("/api/model-inquiry", { method: "POST", body: form, headers: { Accept: "application/json" }, cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.reference !== "string") throw new Error(typeof result.message === "string" ? result.message : "Deine Anfrage konnte gerade nicht übermittelt werden. Bitte versuche es erneut.");
      setNotice(`Deine unverbindliche Anfrage wurde an LNGR-FORGE übermittelt. Referenz: ${result.reference}. Wir prüfen sie persönlich und melden uns bei dir.`);
      setBriefing(createEmptyBriefing());
      setName(""); setEmail(""); setRights(false); setPrivacy(false); requestId.current = "";
      previews.current.forEach((url) => URL.revokeObjectURL(url)); previews.current.clear();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Die Anfrage konnte gerade nicht übermittelt werden. Deine Eingaben bleiben erhalten.");
    } finally { setIsSubmitting(false); }
  }

  function downloadBriefing() {
    const issue = validateContact();
    if (issue) { setError(issue); return; }
    const reference = requestId.current || `LFG-3D-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;
    const body = createBody(reference);
    saveTextFile(`${reference.toLowerCase()}-briefing.txt`, `LNGR-FORGE – MODELLANFRAGE\nStatus: lokaler Entwurf – nicht übermittelt\n\n${body}`);
    setNotice("Briefing heruntergeladen. Es wurde nichts an LNGR-FORGE gesendet. Füge Referenzbilder bei und sende die Datei an hello@lngr-forge.de.");
    setError("");
  }

  return (
    <form className={styles.requestForm} onSubmit={(event) => { event.preventDefault(); void prepareInquiry(); }} aria-label="Unverbindliche Modellanfrage">
      <label className={styles.visuallyHidden} aria-hidden="true">Website<input ref={honeypot} tabIndex={-1} autoComplete="off" /></label>
      <div className={styles.formIntro}><span>DEIN PROJEKT</span><p>Beschreibe deinen Wunsch einfach in deinen Worten. Wir klären technische Details später gemeinsam.</p></div>

      <div className={styles.field}>
        <label htmlFor="model-description">Was möchtest du anfertigen lassen?</label>
        <textarea id="model-description" rows={4} maxLength={3000} placeholder="Zum Beispiel: Eine kleine Büste meines Mannes als Geschenk zum Hochzeitstag. Ich habe ein Porträtfoto und eine Seitenansicht." value={briefing.description} onChange={(event) => update("description", event.target.value)} />
        <span className={styles.helper}>Freie Beschreibung · {briefing.description.length}/3000</span>
      </div>

      <fieldset className={styles.deliveryField}>
        <legend>Welche Lieferform stellst du dir vor?</legend>
        <div className={styles.deliveryChoices}>{[["digital", "Digitales 3D-Modell"], ["physical", "Physisches 3D-Druckprodukt"], ["both", "Beides"], ["consultation", "Ich möchte mich beraten lassen"]].map(([value, label]) => <label key={value} className={briefing.delivery === value ? styles.deliverySelected : ""}><input type="radio" name="delivery" value={value} checked={briefing.delivery === value} onChange={() => update("delivery", value as ModelBriefing["delivery"])} /><span>{label}</span></label>)}</div>
      </fieldset>

      <label className={styles.field} htmlFor="model-size">Größenwunsch <span className={styles.optional}>Optional</span><input id="model-size" maxLength={120} placeholder="z. B. ungefähr 15 cm hoch" value={briefing.dimensions} onChange={(event) => update("dimensions", event.target.value)} /></label>

      <section className={styles.uploadSection} aria-labelledby="reference-upload-title">
        <div className={styles.uploadTitle}><div><span>DEINE VORLAGEN</span><h3 id="reference-upload-title">Hast du ein Bild oder eine Skizze?</h3></div><p>Fotos helfen uns, deinen Wunsch besser einzuschätzen. Du kannst bis zu fünf Bilder direkt mitsenden.</p></div>
        <div className={`${styles.dropzone} ${dragging ? styles.dropzoneActive : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
          <strong>Referenzbilder hier ablegen</strong><span>oder vom Gerät auswählen · JPG, PNG oder WebP · bis zu 5 Bilder · je 5 MB</span>
          <button type="button" onClick={() => fileInput.current?.click()} disabled={briefing.referenceImages.length >= MAX_REFERENCE_IMAGES}>Bilder auswählen</button>
          <input ref={fileInput} className={styles.visuallyHidden} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple onChange={onFileChange} aria-label="Referenzbilder auswählen" />
        </div>
        <p className={styles.uploadNote}>JPG, PNG und WebP. Die Bilder werden beim Absenden verkleinert und als E-Mail-Anhang übermittelt (zusammen bis zu 3 MB).</p>
        {briefing.referenceImages.length > 0 && <ul className={styles.imageGrid} aria-label="Ausgewählte Referenzbilder">{briefing.referenceImages.map((image, index) => <li key={`${image.name}-${index}`}><div className={styles.previewImage}>{image.previewUrl && <Image src={image.previewUrl} alt={`Vorschau: ${image.name}`} fill sizes="160px" unoptimized />}</div><span title={image.name}>{image.name}</span><button type="button" onClick={() => removeImage(index)} aria-label={`${image.name} entfernen`}>Entfernen</button></li>)}</ul>}
      </section>

      <div className={styles.contactFields}>
        <h3>Wohin dürfen wir uns bei dir melden?</h3>
        <div className={styles.contactGrid}><label className={styles.field} htmlFor="contact-name">Name<input id="contact-name" autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label><label className={styles.field} htmlFor="contact-email">E-Mail-Adresse<input id="contact-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label></div>
      </div>

      <div className={styles.consents}>
        <label><input type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)} /><span>Ich darf die beigefügten Bilder und Vorlagen für diese Anfrage verwenden und habe nötige Einwilligungen eingeholt.</span></label>
        <label><input type="checkbox" checked={privacy} onChange={(event) => setPrivacy(event.target.checked)} /><span>Ich habe die <a href="/datenschutz" target="_blank" rel="noreferrer">Datenschutzhinweise</a> zur Kenntnis genommen und bin einverstanden, dass meine Angaben und ausgewählten Bilder zur Bearbeitung der Anfrage per E-Mail an LNGR-FORGE übermittelt werden.</span></label>
      </div>

      <div className={styles.formFootnote}><strong>Wie es weitergeht:</strong> Wir prüfen deine Anfrage persönlich. Wenn das Vorhaben machbar ist, erhältst du ein individuelles Angebot. Es gibt keine Garantie für Fotoähnlichkeit, Maßhaltigkeit oder uneingeschränkte Umsetzbarkeit.</div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      <div className={styles.actions}><button type="button" className={styles.downloadButton} onClick={downloadBriefing} disabled={isSubmitting}>Briefing herunterladen</button><button type="submit" className={styles.submitButton} disabled={isSubmitting}>{isSubmitting ? "Anfrage wird übermittelt …" : <>Unverbindlich anfragen <span aria-hidden="true">↗</span></>}</button></div>
      <p className={styles.localNotice}>Deine Anfrage wird direkt über die Website übermittelt. Bei einem Versandfehler bleiben deine Angaben erhalten.</p>
    </form>
  );
}
