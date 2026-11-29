import { describe, expect, it } from "vitest";
import { notifDemandeDevis, notifRdv } from "@/lib/push-evenements";

describe("notifications immédiates", () => {
  it("demande de devis : nom, travaux et message, vers /leads", () => {
    const n = notifDemandeDevis("  Marie  Dupont ", ["Tableau électrique", "Prises"], "Bonjour,\n  je veux refaire\nma cuisine");
    expect(n.titre).toBe("Nouvelle demande de devis");
    expect(n.corps).toBe("Marie Dupont\nTableau électrique, Prises\n« Bonjour, je veux refaire ma cuisine »");
    expect(n.url).toBe("/leads");
  });
  it("demande sans message : pas de ligne vide, message long tronqué", () => {
    expect(notifDemandeDevis("A", ["B"], null).corps).toBe("A\nB");
    expect(notifDemandeDevis("A", ["B"], "x".repeat(300)).corps.split("\n")[2].length).toBeLessThanOrEqual(104);
  });
  it("rendez-vous : date française et période, vers /rdv", () => {
    expect(notifRdv("Paul", "2026-12-03", "aprem").corps).toBe("Paul — 03/12/2026, après-midi");
    expect(notifRdv("Paul", "2026-12-03", "matin", "Panne").corps).toBe("Paul — 03/12/2026, matin\n« Panne »");
    expect(notifRdv("Paul", "2026-12-03", "matin").url).toBe("/rdv");
  });
  it("les tags changent d'un événement à l'autre (une notification chacun)", async () => {
    const a = notifRdv("P", "2026-12-03", "matin").tag;
    await new Promise(r => setTimeout(r, 3));
    expect(notifRdv("P", "2026-12-03", "matin").tag).not.toBe(a);
  });
});
