import { describe, it, expect } from "vitest";
import { genererCsvClients, cellule } from "@/lib/export-clients";
import type { Client } from "@/types";

const base = { id: "1", user_id: "u", type_client: "particulier", created_at: "2026-12-06T10:00:00Z" } as Client;

describe("export clients CSV", () => {
  it("en-tête + une ligne par client, séparateur « ; »", () => {
    const csv = genererCsvClients([{ ...base, nom: "Etcheverry", prenom: "Marie", email: "m@x.fr", telephone: "06 12 34 56 78", ville: "Cambo", tags: ["jeu", "vip"] }]);
    const [h, l] = csv.trim().split("\r\n");
    expect(h.startsWith("Prénom;Nom;Email;Téléphone")).toBe(true);
    expect(l).toBe('Marie;Etcheverry;m@x.fr;06 12 34 56 78;;;Cambo;Particulier;;;;"jeu, vip";2026-12-06'.replace('"jeu, vip"', "jeu, vip"));
  });
  it("échappe guillemets et point-virgule", () => {
    expect(cellule('A "B"; C')).toBe('"A ""B""; C"');
  });
  it("neutralise l'injection de formule mais garde les numéros +33", () => {
    expect(cellule("=SOMME(A1)")).toBe("'=SOMME(A1)");
    expect(cellule("+33 6 12 34 56 78")).toBe("+33 6 12 34 56 78");
  });
  it("n'exporte aucun champ interne", () => {
    const csv = genererCsvClients([{ ...base, nom: "X", code_acces: "1234", notes: "secret" } as Client]);
    expect(csv).not.toContain("1234");
    expect(csv).not.toContain("secret");
  });
});
