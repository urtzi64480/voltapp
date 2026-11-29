import { describe, expect, it } from "vitest";
import { calculerBaisseService, ligneServiceModifiable } from "@/lib/facture-quantites";

const mo = { id: "mo", nom: "Main-d'œuvre", quantite: 4, prix_unitaire: 55, type_branche: "service", unite: "h" };
const prises = { id: "p", nom: "Prises", quantite: 6, prix_unitaire: 10, type_branche: "materiau", unite: "u" };
const base = { total_service: 220, total_materiau: 60 };

describe("baisse des quantités de service sur une facture", () => {
  it("4 h → 3 h sans remise : −55 €", () => {
    const r = calculerBaisseService(base, [mo, prises], { mo: 3 });
    expect(r.ok).toBe(true);
    expect(r.totalService).toBe(165);
    expect(r.totalTtc).toBe(225);
    expect(r.lignes).toEqual([{ id: "mo", nom: "Main-d'œuvre", unite: "h", ancienne: 4, nouvelle: 3 }]);
  });
  it("refuse toute hausse, 0 ou négatif, matériaux et kits", () => {
    expect(calculerBaisseService(base, [mo, prises], { mo: 5 }).ok).toBe(false);
    expect(calculerBaisseService(base, [mo, prises], { mo: 0 }).ok).toBe(false);
    expect(calculerBaisseService(base, [mo, prises], { mo: -1 }).ok).toBe(false);
    expect(calculerBaisseService(base, [mo, prises], { p: 2 }).ok).toBe(false);
    expect(calculerBaisseService(base, [mo, { ...prises, kit_description: "kit" }], { mo: 3 }).ok).toBe(true);   // kit_description = simple description de catalogue
  });
  it("aucune baisse = refus (rien à enregistrer)", () => {
    expect(calculerBaisseService(base, [mo], { mo: 4 }).ok).toBe(false);
  });
  it("remise du devis sur le service : proportionnelle (net 198 pour 220 brut = 10 %)", () => {
    const r = calculerBaisseService({ total_service: 198, total_materiau: 60 }, [mo, prises], { mo: 3 });
    expect(r.totalService).toBe(148.5);   // 198 − 55 × 0,9
    expect(r.totalTtc).toBe(208.5);
  });
  it("remise exceptionnelle de la facture recalculée sur la nouvelle base (10 %)", () => {
    const f = { ...base, remise_facture_type: "pct" as const, remise_facture_valeur: 10, remise_facture_montant: 28 };
    const r = calculerBaisseService(f, [mo, prises], { mo: 3 });
    expect(r.remise).toEqual({ type: "pct", valeur: 10, montant: 22.5 });
    expect(r.totalTtc).toBe(202.5);
  });
  it("décimales : 2,5 h → 1,75 h", () => {
    const r = calculerBaisseService({ total_service: 137.5, total_materiau: 0 }, [{ ...mo, quantite: 2.5 }], { mo: 1.75 });
    expect(r.totalService).toBe(96.25);
  });
});

describe("factures avec kits", () => {
  const kit = { id: "k", nom: "Kit prise", quantite: 2, prix_unitaire: 50, type_branche: "service", unite: "u", kit_description: "kit", kit_ratio_service: 0.4 };
  it("un kit à part service connue n'est pas modifiable mais ne bloque plus la main-d'œuvre", () => {
    // service = 4×55 + 2×50×0,4 = 260 ; matériaux = 2×50×0,6 = 60
    const r = calculerBaisseService({ total_service: 260, total_materiau: 60 }, [mo, kit], { mo: 3 });
    expect(r.ok).toBe(true);
    expect(r.totalService).toBe(205);
    expect(r.totalTtc).toBe(265);
  });
  it("devis d'origine illisible (kit_inconnu) : refus", () => {
    expect(calculerBaisseService({ total_service: 260, total_materiau: 60 }, [mo, { ...kit, kit_ratio_service: null, kit_inconnu: true }], { mo: 3 }).ok).toBe(false);
  });
  it("la remise du devis reste proportionnelle avec un kit (net 234 pour 260 brut)", () => {
    const r = calculerBaisseService({ total_service: 234, total_materiau: 60 }, [mo, kit], { mo: 3 });
    expect(r.totalService).toBe(184.5);   // 234 − 55 × 0,9
  });
});

describe("ligne de catalogue avec description", () => {
  it("la main-d'œuvre du catalogue (kit_description = description) reste modifiable", () => {
    const l = { ...mo, kit_description: "Pose et raccordement" };
    expect(ligneServiceModifiable(l)).toBe(true);
    expect(calculerBaisseService(base, [l, prises], { mo: 3 }).totalService).toBe(165);
  });
  it("un kit (kit_ratio_service) ou une ligne inconnue ne l'est pas", () => {
    expect(ligneServiceModifiable({ ...mo, kit_ratio_service: 0.5 })).toBe(false);
    expect(ligneServiceModifiable({ ...mo, kit_inconnu: true })).toBe(false);
  });
});
