// src/lib/installation-lead.ts
// Mise en forme de la demande envoyée par l'outil « Préparez votre installation » (public/mon-installation/index.html).
// Fonctions pures (testées dans tests/lib/installation-lead.test.ts) : la route API ne fait que valider puis enregistrer.

export const MAX_PIECES = 30;
export const MAX_LIGNES_PAR_PIECE = 40;
export const MAX_QTE = 30;

/** q = à ajouter, e = déjà en place (au moins l'un des deux ≥ 1). */
export interface LigneInstallation { l: string; s?: string; q: number; e?: number }
export interface PieceInstallation { nom: string; taille: string; items: LigneInstallation[] }

const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const txt = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\r\n\t]+/g, " ").trim().slice(0, max) : "");

/** Nettoie les pièces reçues du navigateur (rien n'est de confiance) : bornes de taille, quantités entières 1..MAX_QTE. */
export function nettoyerPieces(brut: unknown): PieceInstallation[] {
  if (!Array.isArray(brut)) return [];
  const out: PieceInstallation[] = [];
  for (const p of brut.slice(0, MAX_PIECES)) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    const nom = txt(o.nom, 40);
    if (!nom) continue;
    const items: LigneInstallation[] = [];
    if (Array.isArray(o.items)) {
      for (const it of o.items.slice(0, MAX_LIGNES_PAR_PIECE)) {
        if (!it || typeof it !== "object") continue;
        const i = it as Record<string, unknown>;
        const l = txt(i.l, 60);
        const sg = txt(i.s, 60);
        const q = typeof i.q === "number" && Number.isFinite(i.q) ? Math.floor(i.q) : 0;
        const e = typeof i.e === "number" && Number.isFinite(i.e) ? Math.floor(i.e) : 0;
        if (l && (q >= 1 || e >= 1)) {
          items.push({ l, ...(sg ? { s: sg } : {}), q: Math.max(0, Math.min(q, MAX_QTE)), ...(e >= 1 ? { e: Math.min(e, MAX_QTE) } : {}) });
        }
      }
    }
    out.push({ nom, taille: txt(o.taille, 20), items });
  }
  return out;
}

/** Texte de la demande telle qu'elle apparaît dans /leads. */
export function descriptionInstallation(projet: string, pieces: PieceInstallation[], email: string, message: string): string {
  const lignes: string[] = [`Outil 3D « Préparez votre installation »${projet ? ` — projet : ${projet}` : ""}`];
  const fmt = (i: LigneInstallation, n: number) => `${n} × ${lcFirst(n === 1 && i.s ? i.s : i.l)}`;
  const liste = (items: LigneInstallation[], cle: "q" | "e") =>
    items.filter((i) => (i[cle] ?? 0) >= 1).map((i) => fmt(i, i[cle] as number)).join(", ");
  const avecExistant = pieces.some((p) => p.items.some((i) => (i.e ?? 0) >= 1));
  for (const p of pieces) {
    const tete = `${p.nom}${p.taille ? ` (${p.taille.toLowerCase()})` : ""}`;
    const ajout = liste(p.items, "q");
    if (!avecExistant) lignes.push(`• ${tete} : ${ajout || "rien de particulier"}`);
    else lignes.push(`• ${tete} — déjà en place : ${liste(p.items, "e") || "rien"} ; à ajouter : ${ajout || "rien"}`);
  }
  const somme = (cle: "q" | "e") => {
    const t = new Map<string, { n: number; i: LigneInstallation }>();
    for (const p of pieces) for (const i of p.items) {
      const n = i[cle] ?? 0;
      if (n >= 1) t.set(i.l, { n: (t.get(i.l)?.n ?? 0) + n, i: t.get(i.l)?.i ?? i });
    }
    return Array.from(t.values(), ({ n, i }) => fmt(i, n)).join(", ");
  };
  const totQ = somme("q");
  if (avecExistant) {
    lignes.push(`Total déjà en place : ${somme("e")}`);
    lignes.push(`Total à ajouter : ${totQ || "rien"}`);
  } else if (totQ) lignes.push(`Total : ${totQ}`);
  if (message) lignes.push(`Précision du client : ${message}`);
  if (email) lignes.push(`Email : ${email}`);
  return lignes.join("\n");
}
