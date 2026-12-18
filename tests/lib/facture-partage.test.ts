import { describe, it, expect } from "vitest";
import { lireLienFacture, lienPartageFacture } from "@/lib/facture-partage";

const UID = "d506c94e-40c7-4bcd-a48c-97e86f4ea7c0";
describe("lien de partage de facture", () => {
  it("construit puis relit le lien", () => {
    const lien = lienPartageFacture("https://elektron-electricite.fr/", `${UID}/factures/FAC-2026-001-a1b2c3d4e5f60718.pdf`);
    expect(lien).toBe(`https://elektron-electricite.fr/facture/${UID}/FAC-2026-001-a1b2c3d4e5f60718`);
    const r = lireLienFacture(UID, "FAC-2026-001-a1b2c3d4e5f60718");
    expect(r?.chemin).toBe(`${UID}/factures/FAC-2026-001-a1b2c3d4e5f60718.pdf`);
    expect(r?.numero).toBe("FAC-2026-001");
  });
  it("accepte l'extension .pdf éventuelle", () => {
    expect(lireLienFacture(UID, "FAC-1-a1b2c3d4e5f60718.pdf")?.chemin).toBe(`${UID}/factures/FAC-1-a1b2c3d4e5f60718.pdf`);
  });
  it("refuse tout ce qui sort du dossier des factures", () => {
    expect(lireLienFacture("pas-un-uuid", "FAC-1-a1b2c3d4e5f60718")).toBeNull();
    expect(lireLienFacture(UID, "../secret")).toBeNull();
    expect(lireLienFacture(UID, "a..b-a1b2c3d4")).toBeNull();
    expect(lireLienFacture(UID, "a/b")).toBeNull();
    expect(lireLienFacture(UID, "x")).toBeNull();
  });
  it("pas de lien si le chemin est inattendu", () => {
    expect(lienPartageFacture("https://x", "autre/chemin.pdf")).toBeNull();
    expect(lienPartageFacture("https://x", `${UID}/devis/D-1.pdf`)).toBeNull();
  });
});
