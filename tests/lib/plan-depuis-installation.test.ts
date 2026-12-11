import { describe, it, expect } from "vitest";
import { niveauxDepuisPlanInstallation } from "@/lib/plan-depuis-installation";
import { migrerModeleMurs } from "@/lib/murs";

const plan = JSON.stringify({ v: 1, pieces: [
  { nom: "Séjour", type: "sejour", x: 4, z: 2, w: 4.5, d: 4.5 },
  { nom: "Entrée", type: "entree", x: 0, z: 2, w: 2.5, d: 3 },
  { nom: "Atelier", type: "autre", x: 4, z: 6.5, w: 3, d: 3 },
] });

describe("niveauxDepuisPlanInstallation", () => {
  it("crée un niveau RDC avec un rectangle par pièce, origine ramenée à 1 m", () => {
    const n = niveauxDepuisPlanInstallation(plan)!;
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ id: 1, type: "rdc", ordre: 0 });
    const [sejour, entree, atelier] = n[0].pieces;
    expect(sejour.contour).toEqual([{ x: 5, y: 1 }, { x: 9.5, y: 1 }, { x: 9.5, y: 5.5 }, { x: 5, y: 5.5 }]);
    expect(entree.contour[0]).toEqual({ x: 1, y: 1 });
    expect(atelier.nom).toBe("Atelier");
  });
  it("convertit les types et laisse les ids uniques, sans appareillage ni modeleMurs", () => {
    const p = niveauxDepuisPlanInstallation(plan)![0].pieces;
    expect(p.map(x => x.type)).toEqual(["sejour", "circulation", "autre"]);
    expect(new Set(p.map(x => x.id)).size).toBe(3);
    expect(p.every(x => x.appareillages.length === 0 && x.modeleMurs === undefined)).toBe(true);
  });
  it("se charge dans le plan VoltApp : la migration des murs accepte le résultat", () => {
    const n = niveauxDepuisPlanInstallation(plan)!;
    const { niveaux, migrees } = migrerModeleMurs(JSON.parse(JSON.stringify(n)));
    expect(migrees).toBe(3);
    expect(niveaux[0].pieces).toHaveLength(3);
    expect(niveaux[0].pieces.every(p => p.modeleMurs === 2 && p.contour.length === 4)).toBe(true);
  });
  it("renvoie null pour une valeur absente, illisible ou sans pièce valide", () => {
    expect(niveauxDepuisPlanInstallation(null)).toBeNull();
    expect(niveauxDepuisPlanInstallation("pas du json")).toBeNull();
    expect(niveauxDepuisPlanInstallation(JSON.stringify({ v: 2, pieces: [] }))).toBeNull();
    expect(niveauxDepuisPlanInstallation(JSON.stringify({ v: 1, pieces: [{ nom: "X", type: "cave", x: 0, z: 0, w: 3, d: 3 }] }))).toBeNull();
  });
});
