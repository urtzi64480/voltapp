// src/lib/export-clients.ts
// Export CSV de la base clients (coordonnées) pour les campagnes de mailing.
// Séparateur « ; » + BOM UTF-8 : s'ouvre directement dans Excel/LibreOffice en français, et s'importe
// sans souci dans les outils d'emailing. Les champs internes (code d'accès, notes, plans, pré-devis) sont exclus.
import type { Client } from "@/types";

const COLONNES: { titre: string; valeur: (c: Client) => string }[] = [
  { titre: "Prénom", valeur: (c) => c.prenom ?? "" },
  { titre: "Nom", valeur: (c) => c.nom ?? "" },
  { titre: "Email", valeur: (c) => c.email ?? "" },
  { titre: "Téléphone", valeur: (c) => c.telephone ?? "" },
  { titre: "Adresse", valeur: (c) => c.adresse ?? "" },
  { titre: "Code postal", valeur: (c) => c.code_postal ?? "" },
  { titre: "Ville", valeur: (c) => c.ville ?? "" },
  { titre: "Type", valeur: (c) => (c.type_client === "professionnel" ? "Professionnel" : "Particulier") },
  { titre: "SIRET", valeur: (c) => c.siret_client ?? "" },
  { titre: "Statut", valeur: (c) => c.statut ?? "" },
  { titre: "Source", valeur: (c) => c.source ?? "" },
  { titre: "Tags", valeur: (c) => (c.tags ?? []).join(", ") },
  { titre: "Date de création", valeur: (c) => (c.created_at ?? "").slice(0, 10) },
];

/** Échappe une cellule CSV (séparateur « ; ») et neutralise l'injection de formule dans Excel (= + - @). */
export function cellule(v: string): string {
  let s = String(v ?? "").replace(/\r?\n/g, " ").trim();
  if (/^[=+\-@\t]/.test(s) && !/^\+?[\d\s.()-]+$/.test(s)) s = `'${s}`; // un numéro « +33 6 … » reste tel quel
  return /[";]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function genererCsvClients(clients: Client[]): string {
  const entete = COLONNES.map((c) => cellule(c.titre)).join(";");
  const lignes = clients.map((cl) => COLONNES.map((c) => cellule(c.valeur(cl))).join(";"));
  return [entete, ...lignes].join("\r\n") + "\r\n";
}

export function nomFichierClients(date: Date = new Date()): string {
  return `clients-elektron-${date.toISOString().slice(0, 10)}.csv`;
}
