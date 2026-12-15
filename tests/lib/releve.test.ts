import { describe, expect, it } from "vitest";
import { MUR_DEFAUT, Niveau, Piece, nouveauNiveau, reamorcerCompteurId } from "@/lib/maison-types";
import { longueursUtilesCm } from "@/lib/murs";
import { OuvertureAvecOrigine, construirePieceParCotes, distanceOuverture } from "@/lib/piece-par-cotes";
import { ModifsPiece, OpReleve, appliquerModifsPiece, appliquerOps } from "@/lib/releve";

const cree = (nom: string, w = 400, d = 300, ouvertures: OuvertureAvecOrigine[] = []): Piece => {
  const r = construirePieceParCotes({ nom, type: "sejour", cotes: { forme: "rectangle", largeurCm: w, longueurCm: d }, mur: { ...MUR_DEFAUT }, ouvertures, origine: { x: 1, y: 1 } });
  if (!r.ok) throw new Error(r.erreur);
  return r.piece;
};
const niveau = (pieces: Piece[]): Niveau => ({ ...nouveauNiveau("rdc", 0), nom: "RDC", pieces });
const porte = (mur: number, distanceCm: number, largeurCm = 90): OuvertureAvecOrigine =>
  ({ type: "porte", usage: "interieure", mur, distanceCm, largeurCm, hauteurCm: 204, allegeCm: 0 });
const idsDe = (ns: Niveau[]) => ns.flatMap(n => [n.id, ...n.pieces.flatMap(p => [p.id, ...(p.ouvertures ?? []).map(o => o.id)])]);
const modifs = (p: Piece, extra: Partial<ModifsPiece> = {}): ModifsPiece => ({
  nom: p.nom, type: p.type, hauteurPlafond: "", utiles: {},
  ouvertures: (p.ouvertures ?? []).map(o => ({ type: o.type, usage: o.usage, mur: o.segIndex, distanceCm: distanceOuverture(p, o), largeurCm: o.largeur, hauteurCm: o.hauteur ?? 0, allegeCm: o.allege ?? 0, existante: o })),
  ...extra,
});

describe("appliquerOps", () => {
  it("ajoute une pièce à droite des existantes, sans modifier l'état d'origine", () => {
    const n = niveau([cree("A")]);
    const avant = JSON.stringify([n]);
    const res = appliquerOps([n], [{ t: "ajouterPiece", niveauId: n.id, piece: cree("B") }]);
    expect(JSON.stringify([n])).toBe(avant);
    const [a, b] = res[0].pieces;
    expect(Math.min(...b.contour.map(p => p.x))).toBeGreaterThan(Math.max(...a.contour.map(p => p.x)));
    expect(Math.min(...b.contour.map(p => p.y))).toBeCloseTo(Math.min(...a.contour.map(p => p.y)), 6);
  });

  it("rejouer sur un état plus récent place la pièce selon cet état (pièce ajoutée ailleurs entre-temps)", () => {
    const n1 = niveau([cree("A")]);
    const piece = cree("B");
    const surMaj = { ...n1, pieces: [...n1.pieces, { ...cree("C", 600, 300), contour: cree("C", 600, 300).contour.map(p => ({ x: p.x + 10, y: p.y })) }] };
    const res = appliquerOps([surMaj], [{ t: "ajouterPiece", niveauId: n1.id, piece }]);
    const xMaxAutres = Math.max(...res[0].pieces.slice(0, 2).flatMap(p => p.contour.map(q => q.x)));
    expect(Math.min(...res[0].pieces[2].contour.map(q => q.x))).toBeGreaterThan(xMaxAutres);
  });

  it("aucune collision d'identifiants, même si la pièce neuve porte un id déjà pris en base", () => {
    const neuve = cree("Neuve", 300, 300, [porte(0, 20)]);
    const base = niveau([{ ...cree("X"), id: neuve.id }]);   // collision volontaire
    reamorcerCompteurId([base]);
    const res = appliquerOps([base], [{ t: "ajouterPiece", niveauId: base.id, piece: neuve }]);
    const ids = idsDe(res);
    expect(new Set(ids).size).toBe(ids.length);
    expect(res[0].pieces).toHaveLength(2);
  });

  it("plan vide en base : le niveau est créé avec la pièce ; sans niveauSiAbsent, un niveau supprimé ailleurs ignore l'ajout", () => {
    const lv = niveau([]);
    const piece = cree("A");
    expect(appliquerOps([], [{ t: "ajouterPiece", niveauId: lv.id, piece, niveauSiAbsent: lv }])[0].pieces).toHaveLength(1);
    expect(appliquerOps([], [{ t: "ajouterPiece", niveauId: lv.id, piece }])).toEqual([]);
  });

  it("rejouer deux fois la même opération n'ajoute pas la pièce en double", () => {
    const n = niveau([]);
    const op: OpReleve = { t: "ajouterPiece", niveauId: n.id, piece: cree("A") };
    expect(appliquerOps(appliquerOps([n], [op]), [op])[0].pieces).toHaveLength(1);
  });

  it("modifier remplace la pièce ; supprimer l'enlève ; une pièce disparue ailleurs est ignorée", () => {
    const a = cree("A"), b = cree("B");
    const n = niveau([a, b]);
    const modifiee = { ...a, nom: "A bis" };
    const r1 = appliquerOps([n], [{ t: "modifierPiece", niveauId: n.id, piece: modifiee }, { t: "supprimerPiece", niveauId: n.id, pieceId: b.id }]);
    expect(r1[0].pieces.map(p => p.nom)).toEqual(["A bis"]);
    const r2 = appliquerOps(r1, [{ t: "modifierPiece", niveauId: n.id, piece: { ...b, nom: "B bis" } }]);
    expect(r2[0].pieces.map(p => p.nom)).toEqual(["A bis"]);
  });

  it("ajoute un niveau une seule fois et conserve les autres niveaux intacts", () => {
    const n = niveau([cree("A")]);
    const etage = { ...nouveauNiveau("etage", 1), nom: "Étage" };
    const r = appliquerOps([n], [{ t: "ajouterNiveau", niveau: etage }, { t: "ajouterNiveau", niveau: etage }]);
    expect(r.map(x => x.nom)).toEqual(["RDC", "Étage"]);
    expect(r[0]).toEqual(n);
  });
});

describe("appliquerModifsPiece", () => {
  it("renomme, change le type, fixe puis retire la hauteur sous plafond", () => {
    const p = cree("A");
    const r = appliquerModifsPiece(p, modifs(p, { nom: " Salon ", type: "cuisine", hauteurPlafond: "2,5" }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.piece).toMatchObject({ nom: "Salon", type: "cuisine", hauteurPlafond: 2.5 });
    const r2 = appliquerModifsPiece(r.piece, modifs(r.piece, { hauteurPlafond: "" }));
    if (!r2.ok) throw new Error(r2.erreur);
    expect(r2.piece.hauteurPlafond).toBeUndefined();
  });

  it("changer une dimension : les cotes utiles suivent, le reste de la pièce est conservé", () => {
    const p = { ...cree("A"), verrouillee: false };
    const r = appliquerModifsPiece(p, modifs(p, { utiles: { 0: 450 } }));
    if (!r.ok) throw new Error(r.erreur);
    expect(longueursUtilesCm(r.piece)).toEqual([450, 300, 450, 300]);
    expect(r.piece.id).toBe(p.id);
    expect(r.piece.murs).toEqual(p.murs);
  });

  it("les portes gardent leur distance depuis l'angle quand la pièce change de taille", () => {
    const p = cree("A", 400, 300, [porte(0, 50, 90), porte(1, 100, 80)]);
    const r = appliquerModifsPiece(p, modifs(p, { utiles: { 0: 520, 1: 350 } }));
    if (!r.ok) throw new Error(r.erreur);
    expect(r.piece.ouvertures!.map(o => distanceOuverture(r.piece, o))).toEqual([50, 100]);
    expect(r.piece.ouvertures!.map(o => o.id)).toEqual(p.ouvertures!.map(o => o.id));   // mêmes ouvertures, réglages conservés
  });

  it("refuse de réduire un mur sous une porte ; l'originale n'est pas modifiée", () => {
    const p = cree("A", 400, 300, [porte(0, 250, 90)]);
    const avant = JSON.stringify(p);
    const r = appliquerModifsPiece(p, modifs(p, { utiles: { 0: 300 } }));
    expect(r.ok).toBe(false);
    expect(JSON.stringify(p)).toBe(avant);
  });

  it("déplace, ajoute et retire des ouvertures ; garde les réglages propres à l'ouverture existante", () => {
    const p = cree("A", 400, 300, [porte(0, 50, 90)]);
    const existante = { ...p.ouvertures![0], charniere: "droite" as const };
    const m = modifs({ ...p, ouvertures: [existante] }, {});
    m.ouvertures[0] = { ...m.ouvertures[0], distanceCm: 120 };
    m.ouvertures.push({ type: "fenetre", mur: 2, distanceCm: 30, largeurCm: 100, hauteurCm: 120, allegeCm: 90 });
    const r = appliquerModifsPiece({ ...p, ouvertures: [existante] }, m);
    if (!r.ok) throw new Error(r.erreur);
    expect(r.piece.ouvertures).toHaveLength(2);
    expect(r.piece.ouvertures![0].charniere).toBe("droite");
    expect(distanceOuverture(r.piece, r.piece.ouvertures![0])).toBe(120);
    expect(r.piece.ouvertures![1]).toMatchObject({ type: "fenetre", segIndex: 2, allege: 90 });
    const sans = appliquerModifsPiece(r.piece, { ...modifs(r.piece), ouvertures: [] });
    if (!sans.ok) throw new Error(sans.erreur);
    expect(sans.piece.ouvertures).toBeUndefined();
  });

  it("refuse des valeurs absurdes", () => {
    const p = cree("A");
    expect(appliquerModifsPiece(p, modifs(p, { hauteurPlafond: "99" })).ok).toBe(false);
    expect(appliquerModifsPiece(p, modifs(p, { utiles: { 0: 10 } })).ok).toBe(false);
    expect(appliquerModifsPiece(p, modifs(p, { utiles: { 0: 300.5 } })).ok).toBe(false);
    expect(appliquerModifsPiece(p, modifs(p, { utiles: { 0: NaN } })).ok).toBe(false);
  });
});
