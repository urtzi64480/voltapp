import { beforeEach, describe, expect, it, vi } from "vitest";
import { Niveau, Piece, nouveauNiveau } from "@/lib/maison-types";
import { construirePieceParCotes } from "@/lib/piece-par-cotes";

// Faux client Supabase : une seule ligne « projets », mise à jour conditionnelle sur updated_at (comme la vraie base).
const base = vi.hoisted(() => ({
  ligne: { maison_config: null as string | null, updated_at: null as string | null },
  avantEcriture: null as null | (() => void),   // simule une modification faite ailleurs entre la lecture et l'écriture
  erreurLecture: false, erreurEcriture: false, ecritures: 0,
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => (base.erreurLecture ? { data: null, error: { message: "x" } } : { data: { ...base.ligne }, error: null }) }) }),
      update: (patch: { maison_config: string; updated_at: string }) => {
        const filtres: { col: string; val: string | null }[] = [];
        const q = {
          eq: (col: string, val: string) => { filtres.push({ col, val }); return q; },
          is: (col: string, val: null) => { filtres.push({ col, val }); return q; },
          select: async () => {
            if (base.erreurEcriture) return { data: null, error: { message: "x" } };
            const hook = base.avantEcriture; base.avantEcriture = null; hook?.();
            const f = filtres.find(x => x.col === "updated_at");
            if (f && f.val !== base.ligne.updated_at) return { data: [], error: null };
            base.ligne = { maison_config: patch.maison_config, updated_at: patch.updated_at }; base.ecritures++;
            return { data: [{ id: "p" }], error: null };
          },
        };
        return q;
      },
    }),
  },
}));

import { enregistrerOps } from "@/lib/releve-sauvegarde";

const piece = (nom: string): Piece => {
  const r = construirePieceParCotes({ nom, type: "autre", cotes: { forme: "rectangle", largeurCm: 300, longueurCm: 300 }, mur: { epaisseur: 10, doublage: 0, finition: 0 }, ouvertures: [], origine: { x: 1, y: 1 } });
  if (!r.ok) throw new Error(r.erreur);
  return r.piece;
};
const lv = (): Niveau => ({ ...nouveauNiveau("rdc", 0), nom: "RDC" });
const lu = () => JSON.parse(base.ligne.maison_config!) as { niveaux: Niveau[]; circuitsGeneres?: unknown };

beforeEach(() => { base.ligne = { maison_config: null, updated_at: null }; base.avantEcriture = null; base.erreurLecture = false; base.erreurEcriture = false; base.ecritures = 0; });

describe("enregistrerOps", () => {
  it("plan vide : crée le niveau et la pièce", async () => {
    const n = lv();
    const r = await enregistrerOps("p", [{ t: "ajouterPiece", niveauId: n.id, piece: piece("A"), niveauSiAbsent: n }]);
    expect(r.ok).toBe(true);
    expect(lu().niveaux[0].pieces.map(p => p.nom)).toEqual(["A"]);
    expect(base.ligne.updated_at).not.toBeNull();
  });

  it("conserve les autres données du plan (circuits générés…) et les pièces existantes", async () => {
    const n = { ...lv(), pieces: [piece("Existante")] };
    base.ligne = { maison_config: JSON.stringify({ niveaux: [n], circuitsGeneres: { breakers: [{ id: 1 }], alertes: [] } }), updated_at: "2026-12-15T10:00:00+00:00" };
    const r = await enregistrerOps("p", [{ t: "ajouterPiece", niveauId: n.id, piece: piece("Neuve") }]);
    expect(r.ok).toBe(true);
    const d = lu();
    expect(d.circuitsGeneres).toEqual({ breakers: [{ id: 1 }], alertes: [] });
    expect(d.niveaux[0].pieces.map(p => p.nom)).toEqual(["Existante", "Neuve"]);
  });

  it("modification faite ailleurs pendant l'enregistrement : on rejoue sur la version récente, rien n'est perdu", async () => {
    const n = { ...lv(), pieces: [piece("A")] };
    base.ligne = { maison_config: JSON.stringify({ niveaux: [n] }), updated_at: "t1" };
    base.avantEcriture = () => {   // le PC ajoute une pièce juste avant notre écriture
      base.ligne = { maison_config: JSON.stringify({ niveaux: [{ ...n, pieces: [...n.pieces, piece("Ajoutée sur PC")] }] }), updated_at: "t2" };
    };
    const r = await enregistrerOps("p", [{ t: "ajouterPiece", niveauId: n.id, piece: piece("Relevé") }]);
    expect(r.ok).toBe(true);
    expect(lu().niveaux[0].pieces.map(p => p.nom)).toEqual(["A", "Ajoutée sur PC", "Relevé"]);
    expect(base.ecritures).toBe(1);
  });

  it("plan illisible : refus, rien n'est écrasé", async () => {
    base.ligne = { maison_config: "{pas du json", updated_at: "t1" };
    const r = await enregistrerOps("p", [{ t: "supprimerPiece", niveauId: 1, pieceId: 1 }]);
    expect(r).toMatchObject({ ok: false, reseau: false });
    expect(base.ligne.maison_config).toBe("{pas du json");
  });

  it("erreur réseau en lecture ou en écriture : échec signalé comme réseau, opérations à garder pour réessayer", async () => {
    const n = lv();
    const ops = [{ t: "ajouterPiece" as const, niveauId: n.id, piece: piece("A"), niveauSiAbsent: n }];
    base.erreurLecture = true;
    expect(await enregistrerOps("p", ops)).toMatchObject({ ok: false, reseau: true });
    base.erreurLecture = false; base.erreurEcriture = true;
    expect(await enregistrerOps("p", ops)).toMatchObject({ ok: false, reseau: true });
    expect(base.ecritures).toBe(0);
  });

  it("conflit permanent : abandon propre après quelques essais", async () => {
    const n = lv();
    base.ligne = { maison_config: JSON.stringify({ niveaux: [n] }), updated_at: "t0" };
    let k = 0;
    const brouille = () => { base.ligne = { ...base.ligne, updated_at: `t${++k}` }; base.avantEcriture = brouille; };
    base.avantEcriture = brouille;
    const r = await enregistrerOps("p", [{ t: "ajouterPiece", niveauId: n.id, piece: piece("A") }]);
    expect(r).toMatchObject({ ok: false, reseau: false });
  });
});
