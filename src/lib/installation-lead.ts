// src/lib/installation-lead.ts
// Mise en forme de la demande envoyée par l'outil « Préparez votre installation » (public/mon-installation/index.html).
// Fonctions pures (testées dans tests/lib/installation-lead.test.ts) : la route API ne fait que valider puis enregistrer.

export const MAX_PIECES = 30;
export const MAX_LIGNES_PAR_PIECE = 40;
export const MAX_QTE = 30;

/** q = à ajouter, e = déjà en place (au moins l'un des deux ≥ 1). */
export interface LigneInstallation { l: string; s?: string; q: number; e?: number }
/** niv = étage : -1 sous-sol, 0 rez-de-chaussée, 1.. étages. */
export const NIV_MIN = -1;
export const NIV_MAX = 3;
export interface PieceInstallation { nom: string; taille: string; niv: number; items: LigneInstallation[] }
export const nomNiveau = (n: number): string => (n < 0 ? "Sous-sol" : n === 0 ? "Rez-de-chaussée" : `Étage ${n}`);
const niveau = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(NIV_MIN, Math.min(NIV_MAX, Math.trunc(v))) : 0);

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
    out.push({ nom, taille: txt(o.taille, 20), niv: niveau(o.niv), items });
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
  const niveaux = Array.from(new Set(pieces.map((p) => p.niv))).sort((x, y) => x - y);
  for (const n of niveaux) {
    if (niveaux.length > 1) lignes.push(`— ${nomNiveau(n)} —`);
    for (const p of pieces.filter((x) => x.niv === n)) {
      const tete = `${p.nom}${p.taille ? ` (${p.taille.toLowerCase()})` : ""}`;
      const ajout = liste(p.items, "q");
      if (!avecExistant) lignes.push(`• ${tete} : ${ajout || "rien de particulier"}`);
      else lignes.push(`• ${tete} — déjà en place : ${liste(p.items, "e") || "rien"} ; à ajouter : ${ajout || "rien"}`);
    }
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

// ─── Plan (disposition des pièces) ───────────────────────────────────────────────────────────────
// Le client organise ses pièces sur un plan (mètres, coin haut-gauche de chaque rectangle). Ce plan est enregistré avec
// la demande (colonne demandes_client.plan_installation, JSON) puis repris dans le plan VoltApp à la conversion en client
// (voir lib/plan-depuis-installation.ts).
export const TYPES_PIECE_PLAN = ["entree", "couloir", "sejour", "cuisine", "chambre", "sdb", "wc", "bureau", "buanderie", "garage", "ext", "autre"] as const;
export type TypePiecePlan = (typeof TYPES_PIECE_PLAN)[number];
export interface PiecePlanClient { nom: string; type: TypePiecePlan; x: number; z: number; w: number; d: number; niv?: number }
export interface PlanClient { v: 1; pieces: PiecePlanClient[] }

const nb = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 100) / 100 : null;

/** Plan reçu du navigateur → plan propre (bornes, types connus), ou null s'il n'y a rien d'exploitable. */
export function nettoyerPlan(brut: unknown): PlanClient | null {
  if (!Array.isArray(brut)) return null;
  const pieces: PiecePlanClient[] = [];
  for (const p of brut.slice(0, MAX_PIECES)) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    const nom = txt(o.nom, 40);
    const type = (TYPES_PIECE_PLAN as readonly string[]).includes(o.type as string) ? (o.type as TypePiecePlan) : null;
    const x = nb(o.x, -500, 500), z = nb(o.z, -500, 500), w = nb(o.w, 0.5, 30), d = nb(o.d, 0.5, 30);
    if (!nom || !type || x === null || z === null || w === null || d === null) continue;
    pieces.push({ nom, type, x, z, w, d, niv: niveau(o.niv) });
  }
  return pieces.length ? { v: 1, pieces } : null;
}
