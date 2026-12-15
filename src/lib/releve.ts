// src/lib/releve.ts
//
// Logique PURE du « Relevé » (page téléphone /plan/[clientId]/releve) : ce que l'on peut faire d'un plan depuis le terrain
// — ajouter / modifier / supprimer une pièce, ajouter un niveau — exprimé sous forme d'OPÉRATIONS. Une opération se rejoue à
// l'identique sur n'importe quel état du plan : la page l'applique tout de suite à l'écran, puis la même opération est rejouée
// sur la version la plus récente de la base au moment d'enregistrer (voir releve-sauvegarde.ts). Les modifications faites ailleurs
// entre-temps (le plan sur PC) ne sont donc jamais écrasées, hors pièce modifiée elle-même.
import {
  Niveau, Ouverture, Piece, PieceType, Point, dedupliquerIds, reamorcerCompteurId,
} from "./maison-types";
import { redimensionnerMurUtile, reporterAppareillages } from "./dimensions-piece";
import { surfaceUtile } from "./murs";
import { OuvertureAvecOrigine, construireOuvertures, origineLibre } from "./piece-par-cotes";

export type OpReleve =
  | { t: "ajouterNiveau"; niveau: Niveau }
  /** `niveauSiAbsent` : plan encore vide en base → le niveau est créé avec la pièce. */
  | { t: "ajouterPiece"; niveauId: number; piece: Piece; niveauSiAbsent?: Niveau }
  | { t: "modifierPiece"; niveauId: number; piece: Piece }
  | { t: "supprimerPiece"; niveauId: number; pieceId: number };

function deplacerPiece(piece: Piece, dx: number, dy: number): Piece {
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return { ...piece, contour: piece.contour.map((p: Point) => ({ x: r(p.x + dx), y: r(p.y + dy) })) };
}

// Même pièce que celle de l'opération (ajout déjà enregistré, dont la réponse s'est perdue) : même id ET même nom ET même taille.
// Un simple id identique ne suffit pas : ce serait une collision avec une AUTRE pièce, que dedupliquerIds corrige.
function memePiece(a: Piece, b: Piece): boolean {
  if (a.id !== b.id || a.nom !== b.nom || a.contour.length !== b.contour.length) return false;
  const taille = (p: Piece) => {
    const xs = p.contour.map(q => q.x), ys = p.contour.map(q => q.y);
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  };
  const [wa, ha] = taille(a), [wb, hb] = taille(b);
  return Math.abs(wa - wb) < 0.001 && Math.abs(ha - hb) < 0.001;
}

function appliquerOp(niveaux: Niveau[], op: OpReleve): Niveau[] {
  switch (op.t) {
    case "ajouterNiveau":
      return niveaux.some(n => n.id === op.niveau.id) ? niveaux : [...niveaux, op.niveau];
    case "ajouterPiece": {
      let base = niveaux;
      if (!base.some(n => n.id === op.niveauId)) {
        if (!op.niveauSiAbsent) return niveaux;   // niveau supprimé entre-temps : rien à faire
        base = [...base, op.niveauSiAbsent];
      }
      return base.map(n => {
        if (n.id !== op.niveauId || n.pieces.some(p => memePiece(p, op.piece))) return n;   // déjà ajoutée (réponse perdue puis nouvel essai)
        // Posée à droite des pièces du niveau, comme elles sont à CE moment-là (pas celles de l'écran).
        const o = origineLibre(n.pieces);
        const minX = Math.min(...op.piece.contour.map(p => p.x)), minY = Math.min(...op.piece.contour.map(p => p.y));
        return { ...n, pieces: [...n.pieces, deplacerPiece(op.piece, o.x - minX, o.y - minY)] };
      });
    }
    case "modifierPiece":
      return niveaux.map(n => n.id !== op.niveauId ? n : { ...n, pieces: n.pieces.map(p => p.id === op.piece.id ? op.piece : p) });
    case "supprimerPiece":
      return niveaux.map(n => n.id !== op.niveauId ? n : { ...n, pieces: n.pieces.filter(p => p.id !== op.pieceId) });
  }
}

/** Rejoue des opérations sur un état du plan. Les identifiants neufs ne peuvent pas entrer en collision avec ceux déjà enregistrés. */
export function appliquerOps(niveaux: Niveau[], ops: OpReleve[]): Niveau[] {
  reamorcerCompteurId(niveaux);
  const res = ops.reduce(appliquerOp, niveaux);
  return dedupliquerIds(res).niveaux;
}

// ─── Fiche d'une pièce : modification ─────────────────────────────────────────────────────────────────────────

export interface ModifsPiece {
  nom: string;
  type: PieceType;
  /** Texte saisi, en mètres ; vide = hauteur du niveau. */
  hauteurPlafond: string;
  /** Nouvelles longueurs UTILES (cm) par index de mur ; seuls les murs réellement modifiés. */
  utiles: Record<number, number>;
  ouvertures: OuvertureAvecOrigine[];
}

export type ResultatModifs = { ok: true; piece: Piece } | { ok: false; erreur: string };

/** Longueur utile (face finie à face finie) du mur, ajustée comme dans le formulaire « Pièce » du plan : les murs d'équerre restent d'équerre. */
export function redimensionnerPieceUtile(piece: Piece, mur: number, utileCm: number): Piece {
  const contour = redimensionnerMurUtile(piece, mur, utileCm);
  if (contour === piece.contour) return piece;
  return { ...piece, contour, appareillages: reporterAppareillages(piece.contour, contour, piece.appareillages) };
}

export function appliquerModifsPiece(piece: Piece, m: ModifsPiece): ResultatModifs {
  const h = m.hauteurPlafond.trim() === "" ? undefined : parseFloat(m.hauteurPlafond.replace(",", "."));
  if (h !== undefined && !(h >= 1.5 && h <= 10)) return { ok: false, erreur: "Hauteur sous plafond : entre 1,5 et 10 m." };

  let p: Piece = piece;
  for (const [k, v] of Object.entries(m.utiles)) {
    if (!Number.isFinite(v) || v < 30 || v > 5000 || Math.abs(v - Math.round(v)) > 1e-9) return { ok: false, erreur: `Mur ${Number(k) + 1} : entre 30 et 5000 cm, en centimètres entiers.` };
    p = redimensionnerPieceUtile(p, Number(k), v);
  }
  if (p !== piece && surfaceUtile(p) == null) return { ok: false, erreur: "Ces dimensions ne tiennent pas avec les épaisseurs de mur de cette pièce." };

  const o = construireOuvertures(p, m.ouvertures);
  if (!o.ok) return o;

  const { hauteurPlafond: _h, ouvertures: _o, ...reste } = p;
  void _h; void _o;
  const piece2: Piece = { ...reste, nom: m.nom.trim(), type: m.type, ...(h !== undefined ? { hauteurPlafond: h } : {}), ...(o.ouvertures.length > 0 ? { ouvertures: o.ouvertures as Ouverture[] } : {}) };
  return { ok: true, piece: piece2 };
}
