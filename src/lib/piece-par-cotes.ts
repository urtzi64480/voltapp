// src/lib/piece-par-cotes.ts
//
// Création d'une pièce à partir de ses COTES INTÉRIEURES — celles que l'on relève sur place (face finie à face finie).
// Fonctions pures, sans état : le formulaire (components/plan/editeur/PieceParCotes.tsx) les appelle à chaque saisie pour
// l'aperçu, puis une dernière fois pour créer la pièce.
//
// Principe : on construit d'abord la face intérieure FINIE (polygone d'équerre issu des cotes), puis on la décale vers
// l'extérieur de l'épaisseur totale du mur (structure + doublage + finition) pour obtenir le tracé HORS-TOUT que le plan
// attend (voir l'en-tête de lib/murs.ts). Les dimensions utiles de la pièce créée sont donc EXACTEMENT les cotes saisies ;
// c'est vérifié avant de rendre la pièce (garde-fou), pas supposé.
//
// Numérotation des murs : repère du plan (y vers le bas), contour parcouru dans le sens horaire à l'écran en partant du coin
// en haut à gauche — « Mur 1 » = le mur du haut pour un rectangle, puis la droite, le bas, la gauche. Les distances des
// ouvertures se mesurent le long du mur, depuis son DÉBUT (angle intérieur au début du mur), jusqu'au bord de l'ouverture.

import {
  MurSpec, Ouverture, OuvertureType, Piece, PieceType, Point, UsagePorte, nouvelleOuverture, nouvellePiece, positionSurSegment,
} from "./maison-types";
import { decalerContour, geometrieMurs, longueursUtilesCm, surfaceUtile } from "./murs";

export type FormePieceCotes = "rectangle" | "L";
/** Coin de l'enveloppe rectangulaire où manque l'angle d'une pièce en L. */
export type CoinEntaille = "haut-gauche" | "haut-droite" | "bas-droite" | "bas-gauche";

export const LABEL_COIN: Record<CoinEntaille, string> = {
  "haut-gauche": "Haut gauche", "haut-droite": "Haut droite", "bas-droite": "Bas droite", "bas-gauche": "Bas gauche",
};

export interface CotesPiece {
  forme: FormePieceCotes;
  /** Largeur (cm) de l'enveloppe rectangulaire, de face finie à face finie. */
  largeurCm: number;
  /** Longueur (cm) de l'enveloppe rectangulaire. */
  longueurCm: number;
  /** Pièce en L : largeur (cm, sens horizontal) du rectangle qui manque dans le coin. */
  entailleLargeurCm?: number;
  /** Pièce en L : longueur (cm, sens vertical) du rectangle qui manque dans le coin. */
  entailleLongueurCm?: number;
  coin?: CoinEntaille;
}

export interface OuvertureSaisie {
  type: OuvertureType;
  usage?: UsagePorte;
  /** Index (0-based) du mur ; « Mur 1 » = 0. */
  mur: number;
  /** Du début du mur (face intérieure finie) au bord de l'ouverture le plus proche de ce début, en cm. */
  distanceCm: number;
  largeurCm: number;
  hauteurCm: number;
  /** Hauteur du bas de l'ouverture depuis le sol (fenêtre, ouverture) ; ignorée pour une porte ou une baie (au ras du sol). */
  allegeCm: number;
}

export interface ParamsPieceParCotes {
  nom: string;
  type: PieceType;
  /** Mètres ; absent = hauteur du niveau. */
  hauteurPlafondM?: number;
  cotes: CotesPiece;
  mur: MurSpec;
  ouvertures: OuvertureSaisie[];
  /** Coin haut-gauche du tracé hors-tout de la nouvelle pièce, en mètres. */
  origine: Point;
}

export type ResultatPieceParCotes =
  | { ok: true; piece: Piece; surfaceUtileM2: number; longueursUtilesCm: number[] }
  | { ok: false; erreur: string };

const MIN_COTE_CM = 30;
const MAX_COTE_CM = 5000;
const arrondi4 = (v: number) => Math.round(v * 1e4) / 1e4;
const entier = (v: number) => Number.isFinite(v) && Math.abs(v - Math.round(v)) < 1e-9;

/** Types d'ouverture dont le bas est au-dessus du sol. */
const AVEC_ALLEGE: OuvertureType[] = ["fenetre", "ouverture"];

/**
 * Polygone de la face intérieure finie, en mètres, origine au coin haut-gauche de l'enveloppe, sens horaire à l'écran.
 * Chaîne de texte = message d'erreur lisible (cotes incohérentes).
 */
export function polygoneInterieurM(c: CotesPiece): Point[] | string {
  const { largeurCm: W, longueurCm: D } = c;
  for (const [nom, v] of [["La largeur", W], ["La longueur", D]] as const) {
    if (!Number.isFinite(v) || v < MIN_COTE_CM || v > MAX_COTE_CM) return `${nom} doit être comprise entre ${MIN_COTE_CM} et ${MAX_COTE_CM} cm.`;
    if (!entier(v)) return `${nom} se saisit en centimètres entiers.`;
  }
  if (c.forme === "rectangle") {
    return [{ x: 0, y: 0 }, { x: W / 100, y: 0 }, { x: W / 100, y: D / 100 }, { x: 0, y: D / 100 }];
  }
  const a = c.entailleLargeurCm ?? NaN, b = c.entailleLongueurCm ?? NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 10 || b < 10) return "Renseigne la taille de l'angle qui manque (10 cm minimum de chaque côté).";
  if (!entier(a) || !entier(b)) return "L'angle qui manque se saisit en centimètres entiers.";
  if (a > W - MIN_COTE_CM || b > D - MIN_COTE_CM) return `L'angle qui manque doit laisser au moins ${MIN_COTE_CM} cm de pièce de chaque côté.`;
  const w = W / 100, d = D / 100, x = a / 100, y = b / 100;
  switch (c.coin ?? "haut-droite") {
    case "haut-droite": return [{ x: 0, y: 0 }, { x: w - x, y: 0 }, { x: w - x, y }, { x: w, y }, { x: w, y: d }, { x: 0, y: d }];
    case "bas-droite": return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d - y }, { x: w - x, y: d - y }, { x: w - x, y: d }, { x: 0, y: d }];
    case "bas-gauche": return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x, y: d }, { x, y: d - y }, { x: 0, y: d - y }];
    case "haut-gauche": return [{ x, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }, { x: 0, y }, { x, y }];
  }
}

/** Longueurs (cm) des murs de la face intérieure finie, dans l'ordre des murs. */
export function longueursInterieuresCm(poly: Point[]): number[] {
  return poly.map((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.round(Math.hypot(q.x - p.x, q.y - p.y) * 100); });
}

/** Coin haut-gauche libre pour une nouvelle pièce : à droite de toutes les pièces du niveau, aligné sur leur bord haut. */
export function origineLibre(pieces: Piece[]): Point {
  const pts = pieces.flatMap(p => p.contour);
  if (pts.length === 0) return { x: 1, y: 1 };   // même marge que la reprise du plan client : place pour les cotes
  const x = Math.max(...pts.map(p => p.x)) + 0.5, y = Math.min(...pts.map(p => p.y));
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}

function num(v: number, nom: string, min: number, max: number): string | null {
  if (!Number.isFinite(v) || v < min || v > max) return `${nom} : entre ${min} et ${max} cm.`;
  return null;
}

/** Ouverture saisie ; `existante` = l'ouverture déjà posée qu'on met à jour (ses autres réglages : sens, battants… sont conservés). */
export interface OuvertureAvecOrigine extends OuvertureSaisie { existante?: Ouverture }

function positionDepuis(piece: Piece, g: ReturnType<typeof geometrieMurs>, mur: number, distanceCm: number, largeurCm: number): number {
  const a = g.utile[mur], b = g.utileFin[mur];
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
  const d = (distanceCm + largeurCm / 2) / 100;   // centre de l'ouverture, le long de la face intérieure finie
  const centre = { x: a.x + ux * d, y: a.y + uy * d };
  return positionSurSegment(centre, piece.contour[mur], piece.contour[(mur + 1) % piece.contour.length]);
}

/** Position (0..1 le long du tracé) d'une ouverture dont le bord proche est à `distanceCm` du début du mur, mesurée sur la face intérieure finie. */
export function positionOuverture(piece: Piece, mur: number, distanceCm: number, largeurCm: number): number {
  return positionDepuis(piece, geometrieMurs(piece), mur, distanceCm, largeurCm);
}

/** Distance (cm, au dixième) du début de la face intérieure finie du mur au bord de l'ouverture le plus proche de ce début. */
export function distanceOuverture(piece: Piece, o: Ouverture): number {
  const g = geometrieMurs(piece);
  const a = g.utile[o.segIndex], b = g.utileFin[o.segIndex];
  const c0 = piece.contour[o.segIndex], c1 = piece.contour[(o.segIndex + 1) % piece.contour.length];
  if (!a || !b || !c0 || !c1) return 0;
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const centre = { x: c0.x + (c1.x - c0.x) * o.position, y: c0.y + (c1.y - c0.y) * o.position };
  const proj = ((centre.x - a.x) * (b.x - a.x) + (centre.y - a.y) * (b.y - a.y)) / L;   // m, le long du mur
  return Math.round((proj * 100 - o.largeur / 2) * 10) / 10;
}

/** Longueur (cm) de la face intérieure finie du mur `mur`. */
export function longueurMurUtileCm(piece: Piece, mur: number): number {
  const g = geometrieMurs(piece);
  const a = g.utile[mur], b = g.utileFin[mur];
  return a && b ? Math.hypot(b.x - a.x, b.y - a.y) * 100 : 0;
}

/** Valide et construit TOUTES les ouvertures d'une pièce (même contrôle que la création : dans le mur, sans chevauchement). */
export function construireOuvertures(piece: Piece, saisies: OuvertureAvecOrigine[]): { ok: true; ouvertures: Ouverture[] } | { ok: false; erreur: string } {
  const g = geometrieMurs(piece);
  const n = piece.contour.length;
  const ouvertures: Ouverture[] = [];
  const occupe = new Map<number, { debut: number; fin: number }[]>();
  for (let k = 0; k < saisies.length; k++) {
    const s = saisies[k];
    const nom = `Ouverture ${k + 1}`;
    if (!Number.isInteger(s.mur) || s.mur < 0 || s.mur >= n) return { ok: false, erreur: `${nom} : mur inexistant.` };
    const e = num(s.largeurCm, `${nom}, largeur`, 10, 1000) ?? num(s.hauteurCm, `${nom}, hauteur`, 10, 500)
      ?? num(s.distanceCm, `${nom}, distance depuis l'angle`, 0, MAX_COTE_CM)
      ?? (AVEC_ALLEGE.includes(s.type) ? num(s.allegeCm, `${nom}, allège`, 0, 400) : null);
    if (e) return { ok: false, erreur: e };

    const L = longueurMurUtileCm(piece, s.mur);
    if (s.distanceCm + s.largeurCm > L + 0.5) {
      return { ok: false, erreur: `${nom} : mur ${s.mur + 1} trop court (${Math.round(L)} cm) pour ${Math.round(s.distanceCm)} cm + ${Math.round(s.largeurCm)} cm d'ouverture.` };
    }
    const deja = occupe.get(s.mur) ?? [];
    const debut = s.distanceCm, fin = s.distanceCm + s.largeurCm;
    if (deja.some(d => debut < d.fin - 0.5 && fin > d.debut + 0.5)) return { ok: false, erreur: `${nom} : chevauche une autre ouverture du mur ${s.mur + 1}.` };
    deja.push({ debut, fin });
    occupe.set(s.mur, deja);

    const t = positionDepuis(piece, g, s.mur, s.distanceCm, s.largeurCm);
    const base = s.existante ?? nouvelleOuverture(s.type, s.mur, t, s.usage ?? "interieure");
    ouvertures.push({
      ...base,
      segIndex: s.mur,
      position: t,
      largeur: Math.round(s.largeurCm * 10) / 10,
      hauteur: Math.round(s.hauteurCm * 10) / 10,
      allege: AVEC_ALLEGE.includes(s.type) ? Math.round(s.allegeCm * 10) / 10 : 0,
    });
  }
  return { ok: true, ouvertures };
}

/** Construit la pièce (ou explique pourquoi les cotes ne tiennent pas). Aucune pièce n'est créée en cas d'erreur. */
export function construirePieceParCotes(p: ParamsPieceParCotes): ResultatPieceParCotes {
  const poly = polygoneInterieurM(p.cotes);
  if (typeof poly === "string") return { ok: false, erreur: poly };
  if (!(p.mur.epaisseur >= 0 && p.mur.doublage >= 0 && (p.mur.finition ?? 0) >= 0)) return { ok: false, erreur: "Épaisseurs de mur invalides." };
  if (p.hauteurPlafondM != null && !(p.hauteurPlafondM >= 1.5 && p.hauteurPlafondM <= 10)) return { ok: false, erreur: "Hauteur sous plafond : entre 1,5 et 10 m." };
  if (!Number.isFinite(p.origine.x) || !Number.isFinite(p.origine.y)) return { ok: false, erreur: "Position de la pièce invalide." };

  // Face finie → tracé hors-tout : chaque côté recule de l'épaisseur totale de SON mur (positif = vers l'intérieur → négatif ici).
  const totalM = (p.mur.epaisseur + p.mur.doublage + (p.mur.finition ?? 0)) / 100;
  const horsTout = decalerContour(poly, poly.map(() => -totalM));
  const minX = Math.min(...horsTout.map(q => q.x)), minY = Math.min(...horsTout.map(q => q.y));
  const contour = horsTout.map(q => ({ x: arrondi4(q.x - minX + p.origine.x), y: arrondi4(q.y - minY + p.origine.y) }));

  const piece: Piece = {
    ...nouvellePiece(contour, p.nom.trim(), p.type),
    murs: contour.map(() => ({ epaisseur: p.mur.epaisseur, doublage: p.mur.doublage, finition: p.mur.finition ?? 0 })),
    ...(p.hauteurPlafondM != null ? { hauteurPlafond: p.hauteurPlafondM } : {}),
  };

  // Garde-fou : les dimensions utiles de la pièce construite DOIVENT être les cotes saisies (au cm près).
  const voulues = longueursInterieuresCm(poly), reelles = longueursUtilesCm(piece);
  const surface = surfaceUtile(piece);
  if (surface == null || voulues.some((v, i) => Math.abs(v - reelles[i]) > 1)) {
    return { ok: false, erreur: "Ces cotes ne tiennent pas avec ces épaisseurs de mur. Vérifie les valeurs saisies." };
  }

  const res = construireOuvertures(piece, p.ouvertures);
  if (!res.ok) return res;
  if (res.ouvertures.length > 0) piece.ouvertures = res.ouvertures;

  return { ok: true, piece, surfaceUtileM2: surface, longueursUtilesCm: reelles };
}
