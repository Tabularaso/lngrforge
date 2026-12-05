export const site = {
  name: "LNGR-Forge",
  url: "https://www.lngr-forge.de",
  title: "LNGR-Forge - Individuelle 3D-Modelle",
  description:
    "Individuelle digitale 3D-Modelle und Druckideen. Entwickle dein Briefing mit dem Modelsmith und frage unverbindlich an.",
  // Only add independently verified business contact details here.
  contact: { email: "hello@lngr-forge.de" } as { email: string } | null,
};

export const navigation = [
  { href: "/#services", label: "Leistungen" },
  { href: "/music-forge", label: "Music Forge" },
  { href: "/3d-forge", label: "3D Forge" },
  { href: "/#projects", label: "Einblicke" },
  { href: "/#about", label: "Das Studio" },
];

export type MusicSample = {
  id: string;
  title: string;
  genre: string;
  description: string;
  src: string;
  rightsCleared: boolean;
};

// Intentionally empty. Never publish invented audio or unapproved samples.
export const musicSamples: readonly MusicSample[] = [];
