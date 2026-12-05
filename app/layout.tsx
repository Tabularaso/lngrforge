import type { Metadata, Viewport } from "next";
import { site } from "@/lib/site";
import "./globals.css";
export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: site.title, template: "%s | LNGR-Forge" },
  description: site.description,
  alternates: { canonical: "/" },
  openGraph: { type: "website", locale: "de_DE", siteName: site.name, url: "/", title: site.title, description: site.description },
  twitter: { card: "summary_large_image", title: site.title, description: site.description },
  icons: { icon: "/icon.svg" },
};
export const viewport: Viewport = { themeColor: "#090909" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="de"><body><a href="#main" className="skip-link">Zum Inhalt springen</a>{children}</body></html>;
}
