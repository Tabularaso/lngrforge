"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import {
  analyzeDescription,
  buildInquiryExport,
  createEmptyBriefing,
  MAX_REFERENCE_BYTES,
  MAX_REFERENCE_IMAGES,
  validateBriefing,
  validateReferenceImage,
} from "@/lib/model-forge.mjs";
import type { ModelBriefing, ReferenceImage } from "@/lib/model-forge.mjs";
import styles from "./modelsmith.module.css";

const steps = ["Deine Idee", "Modell-Details", "Referenzen", "Prüfen"];
const formatOptions = ["STL", "OBJ", "GLB"];

function saveTextFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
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
  const temporaryUrl = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      const image = new window.Image();
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("invalid_image"));
      image.src = temporaryUrl;
    });
  } finally {
    URL.revokeObjectURL(temporaryUrl);
  }
}

export default function Modelsmith() {
  const [step, setStep] = useState(0);
  const [briefing, setBriefing] = useState<ModelBriefing>(createEmptyBriefing);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const inquiryReference = useRef("");
  const clientSubmissionId = useRef("");
  const pendingFileCount = useRef(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const previewUrls = useRef(new Set<string>());
  const analysis = useMemo(() => analyzeDescription(briefing.description), [briefing.description]);

  useEffect(() => () => previewUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  function update<K extends keyof ModelBriefing>(key: K, value: ModelBriefing[K]) {
    setBriefing((current) => ({ ...current, [key]: value }));
    inquiryReference.current = "";
    clientSubmissionId.current = "";
    if (key === "description" || key === "referenceImages") setRightsConfirmed(false);
    setError("");
    setNotice("");
  }

  function ensureInquiryReference() {
    if (!inquiryReference.current) inquiryReference.current = `LFG-3D-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    return inquiryReference.current;
  }

  function toggleFormat(format: string) {
    const formats = briefing.formats.includes(format)
      ? briefing.formats.filter((item) => item !== format)
      : [...briefing.formats, format];
    update("formats", formats);
  }

  async function addFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length) return;
    const remaining = MAX_REFERENCE_IMAGES - briefing.referenceImages.length - pendingFileCount.current;
    if (files.length > remaining) {
      setError(`Du kannst insgesamt höchstens ${MAX_REFERENCE_IMAGES} Bilder auswählen.`);
      return;
    }
    pendingFileCount.current += files.length;
    const additions: ReferenceImage[] = [];
    for (const file of files) {
      if (file.size > MAX_REFERENCE_BYTES) {
        setError(`${file.name}: maximal 5 MB pro Bild.`);
        continue;
      }
      try {
        const validation = validateReferenceImage({ name: file.name, size: file.size, bytes: new Uint8Array(await file.arrayBuffer()) });
        if (!validation.ok) {
          setError(`${file.name}: ${validation.error}`);
          continue;
        }
        await verifyImageFile(file);
        const previewUrl = URL.createObjectURL(file);
        previewUrls.current.add(previewUrl);
        additions.push({ name: file.name.replace(/[\\/\0-\x1f]/g, "_").slice(0, 120), size: file.size, type: validation.mimeType ?? "", previewUrl });
      } catch {
        setError(`${file.name}: Das Bild konnte nicht geprüft werden.`);
      }
    }
    pendingFileCount.current = Math.max(0, pendingFileCount.current - files.length);
    if (additions.length) {
      setBriefing((current) => ({ ...current, referenceImages: [...current.referenceImages, ...additions] }));
      inquiryReference.current = "";
      clientSubmissionId.current = "";
      setRightsConfirmed(false);
      setNotice(`${additions.length} ${additions.length === 1 ? "Bild wird" : "Bilder werden"} nur in dieser Sitzung lokal angezeigt.`);
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.currentTarget.files) void addFiles(event.currentTarget.files);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void addFiles(event.dataTransfer.files);
  }

  function removeImage(index: number) {
    const selected = briefing.referenceImages[index];
    if (selected.previewUrl) {
      URL.revokeObjectURL(selected.previewUrl);
      previewUrls.current.delete(selected.previewUrl);
    }
    update("referenceImages", briefing.referenceImages.filter((_, position) => position !== index));
  }

  function next() {
    if (step === 0) {
      if (!briefing.description.trim()) { setError("Erzähl dem Modelsmith kurz, was du dir vorstellst."); return; }
      if (!briefing.delivery) { setError("Wähle zuerst, in welcher Form du dein Modell anfragen möchtest."); return; }
      if ((briefing.delivery === "digital" || briefing.delivery === "both") && !briefing.formats.length) { setError("Wähle mindestens ein gewünschtes Dateiformat."); return; }
    }
    setError("");
    setStep((current) => Math.min(current + 1, steps.length - 1));
  }

  async function submitInquiry() {
    const errors = validateBriefing(briefing, rightsConfirmed);
    if (errors.length) { setError(errors.join(" ")); return; }
    if (contactName.trim().length < 2) { setError("Bitte gib deinen Namen an."); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) { setError("Bitte gib eine gültige E-Mail-Adresse an."); return; }
    if (!privacyAcknowledged) { setError("Bitte bestätige die Kenntnisnahme der Datenschutzhinweise."); return; }
    if (!clientSubmissionId.current) clientSubmissionId.current = crypto.randomUUID();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/3d-forge/inquiries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientSubmissionId: clientSubmissionId.current,
          contactName,
          contactEmail,
          rightsConfirmed,
          privacyAcknowledged,
          briefing: { ...briefing, referenceImages: briefing.referenceImages.map(({ name, size, type }) => ({ name, size, type })) },
        }),
      });
      const result = await response.json();
      if (!response.ok || result.mode !== "local_test_only" || result.accepted !== true) {
        setError(result.message || "Der lokale Testeingang ist nicht verfügbar. Es wurde nichts übermittelt.");
        return;
      }
      setNotice(`Testlauf ${result.inquiryReference}: lokal geprüft. Das ist keine echte Anfrage; es wurde nichts an LNGR-FORGE gesendet und nichts gespeichert.`);
      inquiryReference.current = "";
      clientSubmissionId.current = "";
    } catch {
      setError("Der Testeingang ist nicht erreichbar. Es wurde nichts übermittelt.");
    } finally {
      setSubmitting(false);
    }
  }

  function download(kind: "json" | "summary") {
    const errors = validateBriefing(briefing, rightsConfirmed);
    if (errors.length) { setError(errors.join(" ")); return; }
    const reference = ensureInquiryReference();
    const payload = buildInquiryExport(briefing, rightsConfirmed, new Date(), reference);
    if (kind === "json") {
      saveTextFile(`${reference.toLowerCase()}-briefing.json`, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    } else {
      const lines = [
        "LNGR-FORGE · 3D FORGE — AUFTRAGSBRIEFING",
        `Referenz: ${reference}`,
        `Erstellt: ${new Date().toLocaleString("de-DE")}`,
        "Status: Entwurf auf diesem Gerät — nicht übermittelt",
        "",
        `Projekttitel: ${briefing.projectTitle || "Noch offen"}`,
        `Beschreibung: ${briefing.description}`,
        `Kategorie: ${briefing.category || "Noch offen"}`,
        `Stil: ${briefing.style || "Noch offen"}`,
        `Verwendung: ${briefing.usage || "Noch offen"}`,
        `Lieferform: ${briefing.delivery}`,
        `Gewünschte Formate: ${briefing.formats.join(", ") || "Keine Auswahl"}`,
        `Größe: ${briefing.dimensions || "Noch offen"}`,
        `Detailgrad: ${briefing.detailLevel || "Noch offen"}`,
        `Pose/Ausrichtung: ${briefing.pose || "Noch offen"}`,
        `Farben/Textur: ${briefing.colors || "Noch offen"}`,
        `Material: ${briefing.material || "Noch offen"}`,
        `Stückzahl: ${briefing.quantity || "Noch offen"}`,
        `Kommerzielle Nutzung: ${briefing.commercialUse}`,
        `Referenzbilder: ${briefing.referenceImages.map((image) => image.name).join(", ") || "Keine"}`,
        `Zusätzliche Hinweise: ${briefing.notes || "Keine"}`,
        "",
        "Es wurde nichts an LNGR-FORGE gesendet. Die Preise und technische Machbarkeit werden erst nach Prüfung individuell geklärt.",
      ];
      saveTextFile(`${reference.toLowerCase()}-zusammenfassung.txt`, lines.join("\n"), "text/plain;charset=utf-8");
    }
    setNotice("Der Entwurf wurde lokal heruntergeladen. Er ist noch keine eingegangene Anfrage.");
    setError("");
  }

  const deliveryLabel = briefing.delivery === "digital" ? "Digitales Modell" : briefing.delivery === "physical" ? "Physisches Produkt" : briefing.delivery === "both" ? "Digital und physisch" : "Noch offen";

  return (
    <section className={styles.workbench} aria-labelledby="modelsmith-title">
      <div className={styles.workbenchTop}>
        <div className={styles.masterBadge}><span aria-hidden="true">✦</span> DER MODELLSCHMIED</div>
        <p className={styles.sessionLabel}>BRIEFING <span>·</span> LOKAL IN DEINEM BROWSER</p>
      </div>
      <div className={styles.workbenchGrid}>
        <aside className={styles.masterPanel} aria-label="Der Modelsmith begrüßt dich">
          <div className={styles.emblem} aria-hidden="true">
            <svg viewBox="0 0 220 260" role="img"><path d="M65 70 35 48l-8 8 24 40m104-26 30-22 8 8-24 40M63 104c0-36 20-60 47-60s47 24 47 60l17 76H46l17-76Z"/><path d="M75 110h26m18 0h26M91 145c11 9 27 9 38 0m-53-37 16 6m48-6-16 6M82 187l-7 39m63-39 7 39M91 62l19-20 19 20"/><path className={styles.emblemGlow} d="M85 114h7m37 0h7m-42 34c8 7 18 7 26 0"/></svg>
            <span className={styles.sparkOne} /><span className={styles.sparkTwo} />
          </div>
          <p className={styles.masterKicker}>MEISTER DER FORM</p>
          <h2 id="modelsmith-title">Eine Idee.<br /><span>Dein Modell.</span></h2>
          <p className={styles.masterIntro}>„Erzähl mir, was du erschaffen willst. Ich helfe dir, die wichtigen Details für eine unverbindliche Anfrage zusammenzutragen.“</p>
          <div className={styles.masterRule}><span /> KURATIERTES BRIEFING <span /></div>
          <p className={styles.ruleNote}>Der Modelsmith arbeitet mit klaren Regeln und Formularfeldern. Er ist kein KI-Chat und versendet keine Daten.</p>
        </aside>

        <div className={styles.dialogPanel}>
          <div className={styles.progressHead}>
            <div><p className={styles.kicker}>DEIN AUFTRAG</p><h3>{steps[step]}</h3></div>
            <span className={styles.stepCount}>0{step + 1} <i>/</i> 0{steps.length}</span>
          </div>
          <div className={styles.progressTrack} role="progressbar" aria-label="Briefing-Fortschritt" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1}>
            <span style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
          </div>
          <ol className={styles.stepLabels} aria-label="Briefing-Schritte">
            {steps.map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined} className={index === step ? styles.activeStep : index < step ? styles.doneStep : ""}><span>{index < step ? "✓" : `0${index + 1}`}</span>{label}</li>)}
          </ol>

          <div className={styles.dialogBody}>
            {step === 0 && <div className={styles.stepContent}>
              <p className={styles.dialogLine}><span className={styles.speaker}>MODELLSCHMIED</span> Was soll unter meinen Händen Form annehmen?</p>
              <label className={styles.fieldLabel} htmlFor="model-description">Beschreib deine Idee <span>Pflichtfeld</span></label>
              <textarea id="model-description" className={styles.textarea} rows={5} maxLength={3000} placeholder="Zum Beispiel: Eine etwa 15 cm große Fantasy-Büste mit verwitterter Rüstung …" value={briefing.description} onChange={(event) => { const text = event.target.value; update("description", text); const found = analyzeDescription(text); if (!briefing.category && found.category) update("category", found.category === "Dekoration" ? "Dekorationsobjekt" : found.category); if (!briefing.dimensions && found.inferredDimensions) update("dimensions", found.inferredDimensions); }} />
              <div className={styles.fieldMeta}><span>Freitext · bis 3.000 Zeichen</span><span>{briefing.description.length}/3000</span></div>
              {briefing.description.trim().length > 0 && <div className={styles.promptBox} aria-live="polite">
                <span className={styles.promptIcon} aria-hidden="true">✦</span>
                <div><strong>{analysis.category ? `Das klingt nach: ${analysis.category}` : analysis.hasUsefulDescription ? "Gute Grundlage" : "Ein wenig mehr Detail hilft"}</strong>
                  {analysis.prompts.length > 0 ? <ul>{analysis.prompts.slice(0, 2).map((prompt) => <li key={prompt}>{prompt}</li>)}</ul> : <p>Die gewünschte Art des Modells ist erkennbar. Details kannst du im nächsten Schritt ergänzen.</p>}
                </div>
              </div>}
              <fieldset className={styles.choiceFieldset}><legend>Welche Lieferform möchtest du anfragen? <span>Pflichtfeld</span></legend>
                <div className={styles.choiceGrid}>
                  {[ ["digital", "Digitales Modell", "STL, OBJ oder GLB"], ["physical", "3D-Druckprodukt", "Individuell gefertigt"], ["both", "Beides", "Datei und Druckobjekt"] ].map(([value, title, copy]) => <label key={value} className={`${styles.choiceCard} ${briefing.delivery === value ? styles.choiceSelected : ""}`}><input type="radio" name="delivery" value={value} checked={briefing.delivery === value} onChange={() => update("delivery", value as ModelBriefing["delivery"])} /><span className={styles.radioMark} /><span><strong>{title}</strong><small>{copy}</small></span></label>)}
                </div>
              </fieldset>
              {(briefing.delivery === "digital" || briefing.delivery === "both") && <fieldset className={styles.choiceFieldset}><legend>Gewünschte Dateiformate {briefing.delivery === "digital" && <span>mindestens eins</span>}</legend>
                <div className={styles.formatChoices}>{formatOptions.map((format) => <label key={format} className={`${styles.formatChoice} ${briefing.formats.includes(format) ? styles.formatSelected : ""}`}><input type="checkbox" checked={briefing.formats.includes(format)} onChange={() => toggleFormat(format)} /><span>{format}</span></label>)}</div>
                <p className={styles.smallNote}>Deine Auswahl ist ein Wunsch. Welche Formate sich zuverlässig liefern lassen, wird nach Prüfung bestätigt.</p>
              </fieldset>}
            </div>}

            {step === 1 && <div className={styles.stepContent}>
              <p className={styles.dialogLine}><span className={styles.speaker}>MODELLSCHMIED</span> Ein paar zusätzliche Hinweise machen die Machbarkeitsprüfung leichter. Du kannst alles offen lassen.</p>
              <div className={styles.formGrid}>
                <label className={styles.fieldLabel}>Projekttitel <span>optional</span><input className={styles.input} maxLength={120} placeholder="z. B. Wächter der alten Schmiede" value={briefing.projectTitle} onChange={(event) => update("projectTitle", event.target.value)} /></label>
                <label className={styles.fieldLabel}>Modellkategorie <span>optional</span><select className={styles.input} value={briefing.category} onChange={(event) => update("category", event.target.value)}><option value="">Bitte auswählen</option>{["Figur", "Charakter", "Büste", "Miniatur", "Fantasy / Gaming", "Dekorationsobjekt", "Geschenk", "Konzeptmodell", "Hobbyprojekt", "Sonstiges"].map((item) => <option key={item}>{item}</option>)}</select></label>
                <label className={styles.fieldLabel}>Stil / Look <span>optional</span><input className={styles.input} maxLength={180} placeholder="z. B. handwerklich, stilisiert, realistisch" value={briefing.style} onChange={(event) => update("style", event.target.value)} /></label>
                <label className={styles.fieldLabel}>Verwendungszweck <span>optional</span><input className={styles.input} maxLength={240} placeholder="z. B. Sammlerstück, Tabletop, Geschenk" value={briefing.usage} onChange={(event) => update("usage", event.target.value)} /></label>
                <label className={styles.fieldLabel}>Ungefähre Abmessungen <span>optional</span><input className={styles.input} maxLength={120} placeholder="z. B. 15 cm hoch, Sockel 8 cm" value={briefing.dimensions} onChange={(event) => update("dimensions", event.target.value)} /></label>
                <label className={styles.fieldLabel}>Detailgrad <span>optional</span><select className={styles.input} value={briefing.detailLevel} onChange={(event) => update("detailLevel", event.target.value)}><option value="">Bitte auswählen</option>{["Einfach / klar", "Mittel", "Sehr detailliert", "Noch offen"].map((item) => <option key={item}>{item}</option>)}</select></label>
                <label className={styles.fieldLabel}>Pose / Ausrichtung <span>optional</span><input className={styles.input} maxLength={180} placeholder="z. B. stehend, leicht nach links gedreht" value={briefing.pose} onChange={(event) => update("pose", event.target.value)} /></label>
                <label className={styles.fieldLabel}>Farbe / Oberfläche <span>optional</span><input className={styles.input} maxLength={180} placeholder="z. B. matt, metallisch, unbemalt" value={briefing.colors} onChange={(event) => update("colors", event.target.value)} /></label>
                <label className={styles.fieldLabel}>Materialwunsch <span>optional</span><input className={styles.input} maxLength={180} placeholder="Wenn du etwas Bestimmtes im Sinn hast" value={briefing.material} onChange={(event) => update("material", event.target.value)} /></label>
                <label className={styles.fieldLabel}>Stückzahl <span>optional</span><input className={styles.input} inputMode="numeric" maxLength={20} placeholder="z. B. 1" value={briefing.quantity} onChange={(event) => update("quantity", event.target.value.replace(/[^0-9]/g, "").slice(0, 4))} /></label>
                <label className={styles.fieldLabel}>Kommerzielle Nutzung <span>optional</span><select className={styles.input} value={briefing.commercialUse} onChange={(event) => update("commercialUse", event.target.value as ModelBriefing["commercialUse"])}><option value="undecided">Noch offen</option><option value="no">Private / nicht kommerzielle Nutzung</option><option value="yes">Kommerzielle Nutzung vorgesehen</option></select></label>
                <label className={`${styles.fieldLabel} ${styles.fullWidth}`}>Weitere Hinweise <span>optional</span><textarea className={styles.textarea} rows={3} maxLength={2000} placeholder="Was sollte der Modelsmith noch wissen?" value={briefing.notes} onChange={(event) => update("notes", event.target.value)} /></label>
              </div>
              <p className={styles.smallNote}>Größe, Material, Stabilität und Druckbarkeit werden nicht automatisch zugesagt. Der Betreiber prüft die technische Machbarkeit individuell.</p>
            </div>}

            {step === 2 && <div className={styles.stepContent}>
              <p className={styles.dialogLine}><span className={styles.speaker}>MODELLSCHMIED</span> Eine Skizze oder ein paar Ansichten können die Idee verständlicher machen. Deine Bilder bleiben während dieses Briefings auf deinem Gerät.</p>
              <div className={`${styles.dropzone} ${dragging ? styles.dropzoneActive : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
                <div className={styles.uploadMark} aria-hidden="true"><svg viewBox="0 0 36 36"><path d="M18 24V8m0 0-6 6m6-6 6 6M8 22v7h20v-7" /></svg></div>
                <strong>Referenzbilder hinzufügen</strong>
                <p>JPG, PNG oder WebP · maximal 5 Bilder · je 5 MB</p>
                <button type="button" className={styles.secondaryButton} onClick={() => fileInput.current?.click()} disabled={briefing.referenceImages.length >= MAX_REFERENCE_IMAGES}>Dateien auswählen</button>
                <input ref={fileInput} className={styles.visuallyHidden} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple onChange={onFileChange} aria-label="Referenzbilder auswählen" />
                <span className={styles.dragHint}>oder hier ablegen</span>
              </div>
              <p className={styles.privacyCallout}><strong>Nur Vorschau, kein Upload.</strong> Es gibt noch keinen sicheren Upload- oder Auftragseingang. Die Bilder werden nicht gespeichert oder übertragen und verschwinden beim Verlassen der Seite.</p>
              {briefing.referenceImages.length > 0 && <ul className={styles.imageGrid} aria-label="Ausgewählte Referenzbilder">{briefing.referenceImages.map((image, index) => <li className={styles.imageCard} key={`${image.name}-${index}`}><div className={styles.imagePreview}>{image.previewUrl && <Image src={image.previewUrl} alt={`Vorschau: ${image.name}`} fill sizes="(max-width: 640px) 50vw, 220px" unoptimized />}</div><div className={styles.imageDetails}><span title={image.name}>{image.name}</span><small>{(image.size / 1024).toFixed(0)} KB · {image.type.split("/")[1]?.toUpperCase()}</small></div><button type="button" className={styles.removeImage} onClick={() => removeImage(index)} aria-label={`${image.name} entfernen`}>×</button></li>)}</ul>}
            </div>}

            {step === 3 && <div className={styles.stepContent}>
              <p className={styles.dialogLine}><span className={styles.speaker}>MODELLSCHMIED</span> Schau alles in Ruhe durch. Du kannst jederzeit zurückgehen und etwas ändern.</p>
              <div className={styles.reviewCard}>
                <div className={styles.reviewHeading}><div><span className={styles.kicker}>DEIN ENTWURF</span><h4>{briefing.projectTitle || "Individuelle 3D-Anfrage"}</h4></div><button type="button" className={styles.editLink} onClick={() => setStep(0)}>Ändern</button></div>
                <ReviewRow label="Deine Idee" value={briefing.description} onEdit={() => setStep(0)} />
                <ReviewRow label="Kategorie / Stil" value={[briefing.category, briefing.style].filter(Boolean).join(" · ") || "Noch offen"} onEdit={() => setStep(1)} />
                <ReviewRow label="Lieferform" value={`${deliveryLabel}${briefing.formats.length ? ` · ${briefing.formats.join(", ")}` : ""}`} onEdit={() => setStep(0)} />
                <ReviewRow label="Details" value={[briefing.dimensions, briefing.detailLevel, briefing.pose, briefing.colors, briefing.material].filter(Boolean).join(" · ") || "Noch offen"} onEdit={() => setStep(1)} />
                <ReviewRow label="Verwendung / Stückzahl" value={[briefing.usage, briefing.quantity ? `${briefing.quantity} Stück` : "", briefing.commercialUse === "undecided" ? "Nutzung noch offen" : briefing.commercialUse === "yes" ? "Kommerzielle Nutzung" : "Private Nutzung"].filter(Boolean).join(" · ")} onEdit={() => setStep(1)} />
                <ReviewRow label="Referenzen" value={briefing.referenceImages.length ? `${briefing.referenceImages.length} Bild${briefing.referenceImages.length === 1 ? "" : "er"}: ${briefing.referenceImages.map((image) => image.name).join(", ")}` : "Keine Bilder ausgewählt"} onEdit={() => setStep(2)} />
                {briefing.notes && <ReviewRow label="Weitere Hinweise" value={briefing.notes} onEdit={() => setStep(1)} />}
              </div>
              <div className={styles.contactFields}>
                <span className={styles.kicker}>UNVERBINDLICHE ANFRAGE</span>
                <label className={styles.fieldLabel} htmlFor="contact-name">Dein Name<input id="contact-name" autoComplete="name" className={styles.input} maxLength={120} value={contactName} onChange={(event) => { setContactName(event.target.value); inquiryReference.current = ""; clientSubmissionId.current = ""; }} /></label>
                <label className={styles.fieldLabel} htmlFor="contact-email">E-Mail-Adresse<input id="contact-email" type="email" autoComplete="email" className={styles.input} maxLength={254} value={contactEmail} onChange={(event) => { setContactEmail(event.target.value); inquiryReference.current = ""; clientSubmissionId.current = ""; }} /></label>
                <label className={styles.privacyCheck}><input type="checkbox" checked={privacyAcknowledged} onChange={(event) => setPrivacyAcknowledged(event.target.checked)} /><span>Ich habe die <a href="/datenschutz" target="_blank" rel="noreferrer">Datenschutzhinweise</a> zur Kenntnis genommen. Dieser lokale Test versendet keine Anfrage.</span></label>
                <p>Referenzbilder bleiben auf deinem Gerät. Der lokale Test prüft nur das Briefing und Bild-Metadaten. Eine echte, sichere Übermittlung ist noch nicht eingerichtet.</p>
              </div>
              <div className={styles.rightsCheck}><label><input type="checkbox" checked={rightsConfirmed} onChange={(event) => { setRightsConfirmed(event.target.checked); setError(""); }} /><span className={styles.checkVisual} /><span>Ich bestätige, dass ich die erforderlichen Rechte an meinen Referenzbildern und Designs besitze und notwendige Einwilligungen eingeholt habe. <strong>Pflicht für den Briefing-Export.</strong></span></label>
                <p>Eine spätere Auftragsbearbeitung kann die manuelle Verarbeitung ausgewählter Inhalte über externe Modelldienste wie Tripo umfassen. Das geschieht hier noch nicht. Vor einer verbindlichen Übermittlung müssen Datenschutz und Auftrag separat geklärt werden.</p>
              </div>
              <div className={styles.nextSteps}><span className={styles.kicker}>WIE ES WEITERGEHT</span><p>Entwurf herunterladen → Machbarkeit und Aufwand prüfen → individuelles Angebot → nach Annahme manuelle Produktion → Qualitätsprüfung und vereinbarte Lieferung.</p><strong>Keine Preise oder Lieferzeiten werden hier zugesagt.</strong></div>
            </div>}
          </div>

          {error && <p className={styles.errorMessage} role="alert">{error}</p>}
          {notice && <p className={styles.noticeMessage} role="status">{notice}</p>}
          <div className={styles.dialogFooter}>
            <button type="button" className={styles.backButton} onClick={() => { setError(""); setNotice(""); setStep((current) => Math.max(current - 1, 0)); }} disabled={step === 0}><span aria-hidden="true">←</span> Zurück</button>
            {step < steps.length - 1 ? <button type="button" className={styles.primaryButton} onClick={next}>Weiter <span aria-hidden="true">→</span></button> : <div className={styles.exportActions}><button type="button" className={styles.secondaryButton} onClick={() => download("summary")} disabled={!rightsConfirmed}>Zusammenfassung .txt</button><button type="button" className={styles.secondaryButton} onClick={() => download("json")} disabled={!rightsConfirmed}>Briefing .json <span aria-hidden="true">↓</span></button><button type="button" className={styles.primaryButton} onClick={() => void submitInquiry()} disabled={!rightsConfirmed || !privacyAcknowledged || submitting}>{submitting ? "Prüfe lokal …" : "Lokal testen"}</button></div>}
          </div>
          {step === 3 && <p className={styles.footerStatus}>LOKALER ENTWURF <span>·</span> KEIN VERSAND <span>·</span> KEIN ANGEBOT</p>}
        </div>
      </div>
    </section>
  );
}

function ReviewRow({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return <div className={styles.reviewRow}><span className={styles.reviewLabel}>{label}</span><span className={styles.reviewValue}>{value}</span><button type="button" className={styles.editLink} onClick={onEdit} aria-label={`${label} ändern`}>Ändern</button></div>;
}
