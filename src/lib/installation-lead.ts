// src/lib/installation-lead.ts
// Mise en forme de la demande envoyée par l'outil « Préparez votre installation » (public/mon-installation/index.html).
// Fonctions pures (testées dans tests/lib/installation-lead.test.ts) : la route API ne fait que valider puis enregistrer.

export const MAX_PIECES = 12;
export const MAX_LIGNES_PAR_PIECE = 20;
export const MAX_QTE = 30;

export interface LigneInstallation { l: string; s?: string; q: number }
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
        if (l && q >= 1) items.push({ l, ...(sg ? { s: sg } : {}), q: Math.min(q, MAX_QTE) });
      }
    }
    out.push({ nom, taille: txt(o.taille, 20), items });
  }
  return out;
}

/** Texte de la demande telle qu'elle apparaît dans /leads. */
export function descriptionInstallation(projet: string, pieces: PieceInstallation[], email: string, message: string): string {
  const lignes: string[] = [`Outil 3D « Préparez votre installation »${projet ? ` — projet : ${projet}` : ""}`];
  for (const p of pieces) {
    const detail = p.items.length ? p.items.map((i) => `${i.q} × ${lcFirst(i.q === 1 && i.s ? i.s : i.l)}`).join(", ") : "rien de particulier";
    lignes.push(`• ${p.nom}${p.taille ? ` (${p.taille.toLowerCase()})` : ""} : ${detail}`);
  }
  const total = new Map<string, { q: number; s?: string }>();
  for (const p of pieces) for (const i of p.items) { const t = total.get(i.l); total.set(i.l, { q: (t?.q ?? 0) + i.q, s: t?.s ?? i.s }); }
  if (total.size) lignes.push(`Total : ${Array.from(total, ([l, t]) => `${t.q} × ${lcFirst(t.q === 1 && t.s ? t.s : l)}`).join(", ")}`);
  if (message) lignes.push(`Précision du client : ${message}`);
  if (email) lignes.push(`Email : ${email}`);
  return lignes.join("\n");
}
