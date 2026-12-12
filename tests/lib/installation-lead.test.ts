import { describe, it, expect } from "vitest";
import { descriptionInstallation, nettoyerPieces, nettoyerPlan, MAX_PIECES, MAX_QTE } from "@/lib/installation-lead";

describe("nettoyerPieces", () => {
  it("refuse tout ce qui n'est pas un tableau", () => {
    expect(nettoyerPieces(null)).toEqual([]);
    expect(nettoyerPieces("x")).toEqual([]);
    expect(nettoyerPieces({})).toEqual([]);
  });
  it("garde les quantités entières entre 1 et le maximum, ignore le reste", () => {
    const r = nettoyerPieces([{ nom: "Cuisine", taille: "Moyenne", niv: 0, items: [{ l: "Prises", q: 4.9 }, { l: "Four", q: 0 }, { l: "Plaque", q: -2 }, { l: "Lave", q: 999 }, { l: "", q: 2 }, { l: "Texte", q: "3" }] }]);
    expect(r).toEqual([{ nom: "Cuisine", taille: "Moyenne", niv: 0, items: [{ l: "Prises", q: 4 }, { l: "Lave", q: MAX_QTE }] }]);
  });
  it("garde le « déjà en place » (e) même sans quantité à ajouter", () => {
    const r = nettoyerPieces([{ nom: "Salon", items: [{ l: "Prises", s: "Prise", q: 0, e: 3 }, { l: "Four", q: 2, e: -1 }, { l: "Rien", q: 0, e: 0 }, { l: "Max", q: 1, e: 999 }] }]);
    expect(r[0].items).toEqual([{ l: "Prises", s: "Prise", q: 0, e: 3 }, { l: "Four", q: 2 }, { l: "Max", q: 1, e: MAX_QTE }]);
  });
  it("borne le nombre de pièces et ignore une pièce sans nom", () => {
    const beaucoup = Array.from({ length: 40 }, (_, i) => ({ nom: `P${i}`, items: [] }));
    expect(nettoyerPieces(beaucoup)).toHaveLength(MAX_PIECES);
    expect(nettoyerPieces([{ nom: "  ", items: [] }, null, 3])).toEqual([]);
  });
  it("retire les retours à la ligne des noms (pas d'injection de lignes dans la description)", () => {
    expect(nettoyerPieces([{ nom: "Salon\nCode : X", items: [] }])[0].nom).toBe("Salon Code : X");
  });
});

describe("descriptionInstallation", () => {
  const pieces = [
    { nom: "Cuisine", taille: "Moyenne", niv: 0, items: [{ l: "Prises 16 A", s: "Prise 16 A", q: 2 }, { l: "Four", s: "Four", q: 1 }, { l: "Interrupteurs", s: "Interrupteur", q: 1 }] },
    { nom: "Chambre 1", taille: "", niv: 0, items: [{ l: "Prises 16 A", s: "Prise 16 A", q: 3 }] },
    { nom: "WC", taille: "", niv: 0, items: [] },
  ];
  it("liste chaque pièce, le total, la précision et l'email", () => {
    const d = descriptionInstallation("Je rénove", pieces, "a@b.fr", "Maison de 1975");
    expect(d).toContain("projet : Je rénove");
    expect(d).toContain("• Cuisine (moyenne) : 2 × prises 16 A, 1 × four, 1 × interrupteur");
    expect(d).toContain("• Chambre 1 : 3 × prises 16 A");
    expect(d).toContain("• WC : rien de particulier");
    expect(d).toContain("Total : 5 × prises 16 A, 1 × four, 1 × interrupteur");
    expect(d).toContain("Précision du client : Maison de 1975");
    expect(d).toContain("Email : a@b.fr");
  });
  it("sépare « déjà en place » et « à ajouter » quand le client indique de l'existant", () => {
    const d = descriptionInstallation("Je rénove", [
      { nom: "Cuisine", taille: "Moyenne", niv: 0, items: [{ l: "Prises 16 A", s: "Prise 16 A", q: 2, e: 3 }, { l: "Four", s: "Four", q: 0, e: 1 }] },
      { nom: "WC", taille: "", niv: 0, items: [{ l: "Points lumineux", s: "Point lumineux", q: 1 }] },
    ], "", "");
    expect(d).toContain("• Cuisine (moyenne) — déjà en place : 3 × prises 16 A, 1 × four ; à ajouter : 2 × prises 16 A");
    expect(d).toContain("• WC — déjà en place : rien ; à ajouter : 1 × point lumineux");
    expect(d).toContain("Total déjà en place : 3 × prises 16 A, 1 × four");
    expect(d).toContain("Total à ajouter : 2 × prises 16 A, 1 × point lumineux");
  });
  it("omet les lignes vides", () => {
    const d = descriptionInstallation("", pieces, "", "");
    expect(d).not.toContain("Email");
    expect(d).not.toContain("Précision");
    expect(d.split("\n")[0]).toBe("Outil 3D « Préparez votre installation »");
  });
});

describe("étages", () => {
  it("borne le niveau d'une pièce (-1..3, 0 par défaut)", () => {
    const r = nettoyerPieces([{ nom: "A", niv: 7 }, { nom: "B", niv: -5 }, { nom: "C" }, { nom: "D", niv: 1.9 }, { nom: "E", niv: "x" }]);
    expect(r.map(p => p.niv)).toEqual([3, -1, 0, 1, 0]);
  });
  it("regroupe la demande par étage seulement s'il y en a plusieurs", () => {
    const un = descriptionInstallation("", [{ nom: "Séjour", taille: "", niv: 0, items: [] }], "", "");
    expect(un).not.toContain("Rez-de-chaussée");
    const deux = descriptionInstallation("", [
      { nom: "Chambre", taille: "", niv: 1, items: [{ l: "Prises", s: "Prise", q: 3 }] },
      { nom: "Séjour", taille: "", niv: 0, items: [{ l: "Prises", s: "Prise", q: 5 }] },
    ], "", "");
    expect(deux.indexOf("— Rez-de-chaussée —")).toBeLessThan(deux.indexOf("• Séjour"));
    expect(deux.indexOf("• Séjour")).toBeLessThan(deux.indexOf("— Étage 1 —"));
    expect(deux.indexOf("— Étage 1 —")).toBeLessThan(deux.indexOf("• Chambre"));
  });
  it("garde le niveau dans le plan", () => {
    expect(nettoyerPlan([{ nom: "Chambre", type: "chambre", x: 0, z: 0, w: 3, d: 3, niv: 1 }])?.pieces[0].niv).toBe(1);
  });
});

describe("nettoyerPlan", () => {
  it("garde les pièces valides, arrondit à 2 décimales", () => {
    const r = nettoyerPlan([{ nom: "Séjour", type: "sejour", x: 0, z: 0.004, w: 4.5, d: 4.555 }]);
    expect(r).toEqual({ v: 1, pieces: [{ nom: "Séjour", type: "sejour", x: 0, z: 0, w: 4.5, d: 4.56, niv: 0 }] });
  });
  it("écarte type inconnu, mesures hors bornes, valeurs non numériques et pièces sans nom", () => {
    expect(nettoyerPlan([
      { nom: "A", type: "cave", x: 0, z: 0, w: 3, d: 3 },
      { nom: "B", type: "autre", x: 0, z: 0, w: 0.1, d: 3 },
      { nom: "C", type: "autre", x: "0", z: 0, w: 3, d: 3 },
      { nom: "", type: "autre", x: 0, z: 0, w: 3, d: 3 },
      { nom: "D", type: "autre", x: 0, z: 0, w: 3, d: 99 },
      null,
    ])).toBeNull();
  });
  it("renvoie null si ce n'est pas un tableau", () => {
    expect(nettoyerPlan({})).toBeNull();
    expect(nettoyerPlan(undefined)).toBeNull();
  });
  it("retire les retours à la ligne du nom d'une pièce « Autre »", () => {
    expect(nettoyerPlan([{ nom: "Atelier\nX", type: "autre", x: 1, z: 1, w: 3, d: 3 }])?.pieces[0].nom).toBe("Atelier X");
  });
});
