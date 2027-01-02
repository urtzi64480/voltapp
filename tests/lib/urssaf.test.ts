import { describe, it, expect } from "vitest";
import { construireLivre } from "@/lib/export-comptable";
import { dateLimite, declarationAnnuelle, moisADeclarer, parTrimestre } from "@/lib/urssaf";

const T = { cotisService: 21.2, cotisMateriau: 12.3 };
const f = (numero: string, paye_le: string, s: number, m: number, ttc = s + m) => ({ numero, paye_le, total_service: s, total_materiau: m, total_ttc: ttc });
const livre = construireLivre([
  f("F1", "2026-11-10T10:00:00", 1000, 500),
  f("F2", "2026-11-28T10:00:00", 200, 0),
  f("F3", "2026-12-05T10:00:00", 0, 300),
  f("F4", "2025-12-31T10:00:00", 999, 1),
]);

describe("declarationAnnuelle", () => {
  const d = declarationAnnuelle(livre, 2026, T);
  it("12 mois, mois vides à zéro, autre année ignorée", () => {
    expect(d.mois).toHaveLength(12);
    expect(d.mois[0].total).toBe(0);
    expect(d.total.nb).toBe(3);
  });
  it("sépare services et marchandises par mois d'encaissement", () => {
    const nov = d.mois[10];
    expect(nov.nb).toBe(2);
    expect(nov.service).toBe(1200);
    expect(nov.marchandises).toBe(500);
    expect(nov.total).toBe(1700);
    expect(d.mois[11].marchandises).toBe(300);
  });
  it("cotisations estimées aux taux du profil", () => {
    const nov = d.mois[10];
    expect(nov.cotisService).toBe(254.4);
    expect(nov.cotisMarchandises).toBe(61.5);
    expect(nov.cotisations).toBe(315.9);
    expect(d.total.cotisations).toBeCloseTo(352.8, 2);
  });
  it("le total annuel = somme des mois", () => {
    expect(d.total.total).toBe(2000);
    expect(d.total.service + d.total.marchandises).toBe(d.total.total);
  });
  it("taux invalides : cotisations nulles, jamais NaN", () => {
    const z = declarationAnnuelle(livre, 2026, { cotisService: NaN, cotisMateriau: -5 });
    expect(z.total.cotisations).toBe(0);
  });
});

describe("parTrimestre / dateLimite / moisADeclarer", () => {
  const d = declarationAnnuelle(livre, 2026, T);
  it("T4 regroupe novembre et décembre", () => {
    const t4 = parTrimestre(d.mois)[3];
    expect(t4.total).toBe(2000);
    expect(t4.nb).toBe(3);
  });
  it("date limite : fin du mois suivant (mensuel) ou du trimestre suivant", () => {
    expect(dateLimite(2026, 11, "mensuel")).toBe("2026-12-31");
    expect(dateLimite(2026, 12, "mensuel")).toBe("2027-01-31");
    expect(dateLimite(2026, 1, "mensuel")).toBe("2026-02-28");
    expect(dateLimite(2026, 11, "trimestriel")).toBe("2027-01-31");
    expect(dateLimite(2026, 2, "trimestriel")).toBe("2026-04-30");
  });
  it("mois à déclarer : dernier mois écoulé avec encaissements", () => {
    expect(moisADeclarer(d, new Date(2027, 0, 2))?.cle).toBe("2026-12");
    expect(moisADeclarer(d, new Date(2026, 11, 15))?.cle).toBe("2026-11");
    expect(moisADeclarer(d, new Date(2026, 0, 15))).toBeNull();
    expect(moisADeclarer(declarationAnnuelle([], 2026, T), new Date(2027, 0, 2))).toBeNull();
  });
});
