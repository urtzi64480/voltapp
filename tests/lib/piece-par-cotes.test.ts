import { describe, expect, it } from "vitest";
import { MUR_DEFAUT, Piece } from "@/lib/maison-types";
import { geometrieMurs, longueursUtilesCm, surfaceUtile } from "@/lib/murs";
import {
  CoinEntaille, CotesPiece, OuvertureSaisie, ParamsPieceParCotes, construirePieceParCotes, longueursInterieuresCm, origineLibre, polygoneInterieurM,
} from "@/lib/piece-par-cotes";

const rect = (largeurCm: number, longueurCm: number): CotesPiece => ({ forme: "rectangle", largeurCm, longueurCm });
const base = (cotes: CotesPiece, extra: Partial<ParamsPieceParCotes> = {}): ParamsPieceParCotes => ({
  nom: "Salon", type: "sejour", cotes, mur: { ...MUR_DEFAUT }, ouvertures: [], origine: { x: 1, y: 1 }, ...extra,
});
const porte = (mur: number, distanceCm: number, largeurCm = 83): OuvertureSaisie =>
  ({ type: "porte", usage: "interieure", mur, distanceCm, largeurCm, hauteurCm: 204, allegeCm: 0 });

function ok(p: ParamsPieceParCotes): Piece {
  const r = construirePieceParCotes(p);
  if (!r.ok) throw new Error(r.erreur);
  return r.piece;
}

describe("pièce rectangulaire par cotes", () => {
  it("les dimensions utiles sont EXACTEMENT les cotes saisies, tracé hors-tout = cotes + murs", () => {
    const piece = ok(base(rect(400, 300)));
    expect(longueursUtilesCm(piece)).toEqual([400, 300, 400, 300]);
    expect(surfaceUtile(piece)).toBeCloseTo(12, 6);
    const xs = piece.contour.map(p => p.x), ys = piece.contour.map(p => p.y);
    expect(Math.round((Math.max(...xs) - Math.min(...xs)) * 100)).toBe(420);   // 400 + 2 × 10
    expect(Math.round((Math.max(...ys) - Math.min(...ys)) * 100)).toBe(320);
    expect(piece.modeleMurs).toBe(2);
  });

  it("même résultat avec doublage et finition : l'intérieur reste celui relevé", () => {
    const piece = ok(base(rect(352, 287), { mur: { epaisseur: 20, doublage: 10, finition: 1.3 } }));
    expect(longueursUtilesCm(piece)).toEqual([352, 287, 352, 287]);
    expect(piece.murs).toHaveLength(4);
  });

  it("mur d'épaisseur 0 (pas de mur) : tracé = intérieur", () => {
    const piece = ok(base(rect(250, 200), { mur: { epaisseur: 0, doublage: 0, finition: 0 } }));
    expect(longueursUtilesCm(piece)).toEqual([250, 200, 250, 200]);
  });

  it("origine : le coin haut-gauche du tracé hors-tout est posé à l'endroit demandé", () => {
    const piece = ok(base(rect(300, 300), { origine: { x: 6.25, y: 2 } }));
    expect(Math.min(...piece.contour.map(p => p.x))).toBeCloseTo(6.25, 6);
    expect(Math.min(...piece.contour.map(p => p.y))).toBeCloseTo(2, 6);
  });

  it("nom nettoyé, type conservé, hauteur sous plafond optionnelle", () => {
    const piece = ok(base(rect(300, 300), { nom: "  Chambre 1 ", type: "chambre", hauteurPlafondM: 2.4 }));
    expect(piece.nom).toBe("Chambre 1");
    expect(piece.type).toBe("chambre");
    expect(piece.hauteurPlafond).toBe(2.4);
    expect(ok(base(rect(300, 300))).hauteurPlafond).toBeUndefined();
  });
});

describe("pièce en L par cotes", () => {
  const coins: CoinEntaille[] = ["haut-gauche", "haut-droite", "bas-droite", "bas-gauche"];
  for (const coin of coins) {
    it(`angle manquant ${coin} : 6 murs, surface = enveloppe − angle, cotes utiles exactes`, () => {
      const cotes: CotesPiece = { forme: "L", largeurCm: 600, longueurCm: 400, entailleLargeurCm: 200, entailleLongueurCm: 150, coin };
      const piece = ok(base(cotes, { mur: { epaisseur: 15, doublage: 8, finition: 1 } }));
      expect(piece.contour).toHaveLength(6);
      expect(surfaceUtile(piece)).toBeCloseTo(6 * 4 - 2 * 1.5, 6);
      const voulues = longueursInterieuresCm(polygoneInterieurM(cotes) as never);
      expect(longueursUtilesCm(piece)).toEqual(voulues);
      expect([...voulues].sort((a, b) => a - b)).toEqual([150, 200, 250, 400, 400, 600].sort((a, b) => a - b));
    });
  }

  it("refuse un angle manquant qui avale la pièce ou qui est vide", () => {
    const L = (a: number, b: number): CotesPiece => ({ forme: "L", largeurCm: 600, longueurCm: 400, entailleLargeurCm: a, entailleLongueurCm: b, coin: "haut-droite" });
    expect(construirePieceParCotes(base(L(580, 100))).ok).toBe(false);
    expect(construirePieceParCotes(base(L(100, 380))).ok).toBe(false);
    expect(construirePieceParCotes(base(L(0, 100))).ok).toBe(false);
    expect(construirePieceParCotes(base({ forme: "L", largeurCm: 600, longueurCm: 400 })).ok).toBe(false);
  });
});

describe("cotes invalides", () => {
  it("refuse zéro, négatif, trop grand, décimal et NaN", () => {
    for (const [w, d] of [[0, 300], [-5, 300], [300, 9999], [300.5, 300], [NaN, 300]]) {
      expect(construirePieceParCotes(base(rect(w, d))).ok, `${w}×${d}`).toBe(false);
    }
  });
  it("refuse une épaisseur négative et une hauteur sous plafond absurde", () => {
    expect(construirePieceParCotes(base(rect(300, 300), { mur: { epaisseur: -1, doublage: 0, finition: 0 } })).ok).toBe(false);
    expect(construirePieceParCotes(base(rect(300, 300), { hauteurPlafondM: 25 })).ok).toBe(false);
  });
});

describe("ouvertures par cotes", () => {
  // Distance du centre de l'ouverture au début de la face intérieure finie du mur, relue depuis la pièce construite.
  const distanceCentreCm = (piece: Piece, mur: number, ouvertureIndex = 0) => {
    const o = piece.ouvertures![ouvertureIndex];
    const g = geometrieMurs(piece);
    const a = piece.contour[mur], b = piece.contour[(mur + 1) % piece.contour.length];
    const c = { x: a.x + (b.x - a.x) * o.position, y: a.y + (b.y - a.y) * o.position };
    // Projection le long du mur (le centre est sur le tracé hors-tout, décalé de l'épaisseur du mur par rapport à la face finie).
    const ux = g.utileFin[mur].x - g.utile[mur].x, uy = g.utileFin[mur].y - g.utile[mur].y, l = Math.hypot(ux, uy);
    return Math.round(((c.x - g.utile[mur].x) * ux + (c.y - g.utile[mur].y) * uy) / l * 100);
  };

  it("la distance saisie est comptée sur la face intérieure finie, depuis le début du mur", () => {
    const piece = ok(base(rect(400, 300), { mur: { epaisseur: 20, doublage: 10, finition: 1 }, ouvertures: [porte(0, 50, 90)] }));
    expect(piece.ouvertures).toHaveLength(1);
    expect(piece.ouvertures![0].segIndex).toBe(0);
    expect(piece.ouvertures![0].largeur).toBe(90);
    expect(distanceCentreCm(piece, 0)).toBe(95);   // 50 + 90 / 2
  });

  it("fonctionne sur chaque mur, y compris dans une pièce en L", () => {
    const cotes: CotesPiece = { forme: "L", largeurCm: 600, longueurCm: 400, entailleLargeurCm: 200, entailleLongueurCm: 150, coin: "haut-droite" };
    const ouvertures = [0, 1, 2, 3, 4, 5].map(m => porte(m, 20, 60));
    const piece = ok(base(cotes, { ouvertures, mur: { epaisseur: 15, doublage: 5, finition: 0 } }));
    expect(piece.ouvertures).toHaveLength(6);
    for (let m = 0; m < 6; m++) expect(distanceCentreCm(piece, m, m)).toBe(50);
  });

  it("fenêtre : allège et hauteur conservées ; porte : au ras du sol même si une allège est fournie", () => {
    const fen: OuvertureSaisie = { type: "fenetre", mur: 1, distanceCm: 40, largeurCm: 120, hauteurCm: 135, allegeCm: 95 };
    const p = { ...porte(0, 10), allegeCm: 50 };
    const piece = ok(base(rect(400, 300), { ouvertures: [fen, p] }));
    expect(piece.ouvertures![0]).toMatchObject({ type: "fenetre", hauteur: 135, allege: 95, largeur: 120 });
    expect(piece.ouvertures![1]).toMatchObject({ type: "porte", allege: 0, hauteur: 204 });
  });

  it("l'ouverture peut toucher l'angle (distance 0) et la fin du mur", () => {
    expect(construirePieceParCotes(base(rect(400, 300), { ouvertures: [porte(0, 0, 90), porte(2, 310, 90)] })).ok).toBe(true);
  });

  it("refuse une ouverture qui dépasse du mur, qui en chevauche une autre, ou sur un mur inexistant", () => {
    expect(construirePieceParCotes(base(rect(400, 300), { ouvertures: [porte(0, 330, 90)] })).ok).toBe(false);
    expect(construirePieceParCotes(base(rect(400, 300), { ouvertures: [porte(0, 50, 90), porte(0, 100, 90)] })).ok).toBe(false);
    expect(construirePieceParCotes(base(rect(400, 300), { ouvertures: [porte(4, 10, 90)] })).ok).toBe(false);
    expect(construirePieceParCotes(base(rect(400, 300), { ouvertures: [porte(-1, 10, 90)] })).ok).toBe(false);
    expect(construirePieceParCotes(base(rect(400, 300), { ouvertures: [porte(0, -5, 90)] })).ok).toBe(false);
    expect(construirePieceParCotes(base(rect(400, 300), { ouvertures: [porte(0, 10, 0)] })).ok).toBe(false);
  });

  it("deux ouvertures côte à côte (bord à bord) sont acceptées", () => {
    expect(construirePieceParCotes(base(rect(400, 300), { ouvertures: [porte(0, 50, 90), porte(0, 140, 90)] })).ok).toBe(true);
  });

  it("identifiants uniques entre la pièce et ses ouvertures", () => {
    const piece = ok(base(rect(400, 300), { ouvertures: [porte(0, 10, 80), porte(1, 10, 80), porte(2, 10, 80)] }));
    const ids = [piece.id, ...piece.ouvertures!.map(o => o.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("origineLibre", () => {
  const pieceEn = (x0: number, y0: number, x1: number, y1: number): Piece => ({
    id: 1, nom: "", type: "autre", appareillages: [], contour: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
  });
  it("niveau vide : 1 m de marge", () => expect(origineLibre([])).toEqual({ x: 1, y: 1 }));
  it("à droite de la dernière pièce, alignée sur le bord haut", () => {
    expect(origineLibre([pieceEn(1, 2, 5.234, 6), pieceEn(5, 1.5, 8.456, 4)])).toEqual({ x: 8.96, y: 1.5 });
  });
  it("la pièce créée à cette origine ne chevauche pas les existantes", () => {
    const existante = pieceEn(1, 1, 5, 4);
    const o = origineLibre([existante]);
    const piece = ok(base(rect(300, 300), { origine: o }));
    expect(Math.min(...piece.contour.map(p => p.x))).toBeGreaterThan(Math.max(...existante.contour.map(p => p.x)));
  });
});
