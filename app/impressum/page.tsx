import type { Metadata } from "next";
import LegalPage from "@/components/layout/LegalPage";

export const metadata: Metadata = {
  title: "Impressum – Vorabversion",
  description: "Anbieterangaben sind vor dem Produktivstart zu vervollständigen.",
  robots: { index: false, follow: false },
};

export default function Impressum() {
  return (
    <LegalPage title="Impressum – Vorabversion">
      <h2>Anbieterangaben fehlen noch.</h2>
      <p>Vor der öffentlichen Freigabe müssen die rechtlich erforderlichen Anbieterangaben vollständig und geprüft eingetragen werden. Sie werden hier nicht geraten oder erfunden.</p>
      <p><strong>Diese Vorschau ist noch nicht für echte Kundenanfragen freigegeben.</strong></p>
    </LegalPage>
  );
}
