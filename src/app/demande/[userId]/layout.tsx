// src/app/demande/[userId]/layout.tsx
import type { Metadata } from "next";

const title = "Elektron — Devis, RDV et urgence électricien au Pays Basque et Sud Landes";
const description = "Demande de devis gratuit, prise de rendez-vous ou urgence électrique avec Elektron, électricien indépendant. Intervention à Bayonne, Anglet, Biarritz, Cambo-les-Bains, Hasparren, Saint-Jean-de-Luz et dans tout le Pays Basque et le Sud Landes.";

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "https://elektron-electricite.fr/",
  },
  openGraph: {
    title,
    description,
    url: "https://elektron-electricite.fr/",
    siteName: "Elektron",
    locale: "fr_FR",
    type: "website",
  },
};

export default function DemandeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
