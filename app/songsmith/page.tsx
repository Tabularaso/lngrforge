import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import Songsmith from "@/components/songsmith/Songsmith";
import { SONGSMITH_PREVIEW_MODELS } from "@/lib/songsmith/models";
import "./songsmith.css";

export const metadata: Metadata = {
  title: "The Songsmith – Music Forge",
  description: "Bereite mit dem Songsmith dein persönliches Songbriefing für die manuelle Produktion durch LNGR-FORGE vor.",
  alternates: { canonical: "/songsmith" },
  robots: { index: false, follow: true },
};

export default function SongsmithPage() {
  const previewModels = process.env.VERCEL_ENV === "preview" && process.env.SONGSMITH_AI_ENABLED === "true"
    ? SONGSMITH_PREVIEW_MODELS.map(({ id, label }) => ({ id, label }))
    : [];
  return <><Navbar/><main id="main" tabIndex={-1}><Songsmith previewModels={previewModels}/></main><Footer/></>;
}
