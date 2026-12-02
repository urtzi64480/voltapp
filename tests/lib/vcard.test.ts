import { describe, it, expect } from "vitest";
import { construireVcard, nomFichierVcard, plier } from "@/lib/vcard";

describe("construireVcard", () => {
  const c = { nom: "Etcheverry", prenom: "Jean", telephone: "06 12 34 56 78", email: "jean@ex.fr", adresse: "12 rue des Lilas", code_postal: "64100", ville: "Bayonne", notes: "Chien dans le jardin, sonner 2 fois;\nportail vert", disponibilites: "Le matin" };
  it("contient les champs attendus", () => {
    const v = construireVcard(c);
    expect(v.startsWith("BEGIN:VCARD\r\nVERSION:3.0\r\n")).toBe(true);
    expect(v).toContain("N:Etcheverry;Jean;;;");
    expect(v).toContain("FN:Jean Etcheverry");
    expect(v).toContain("TEL;TYPE=CELL,VOICE:06 12 34 56 78");
    expect(v).toContain("EMAIL;TYPE=INTERNET:jean@ex.fr");
    expect(v).toContain("ADR;TYPE=WORK:;;12 rue des Lilas;Bayonne;;64100;France");
    expect(v.endsWith("END:VCARD\r\n")).toBe(true);
  });
  it("échappe virgules, points-virgules et retours à la ligne dans les notes", () => {
    const v = construireVcard(c).replace(/\r\n /g, "");
    expect(v).toContain("NOTE:Chien dans le jardin\\, sonner 2 fois\;\\nportail vert\\n\\nDisponibilités : Le matin");
  });
  it("omet les champs vides", () => {
    const v = construireVcard({ nom: "Dupont" });
    expect(v).not.toMatch(/TEL|EMAIL|ADR|NOTE/);
    expect(v).toContain("FN:Dupont");
  });
  it("professionnel : le nom devient aussi l'organisation", () => {
    expect(construireVcard({ nom: "SARL Lumière", type_client: "professionnel" })).toContain("ORG:SARL Lumière");
  });
  it("aucune ligne ne dépasse 75 octets, accents compris", () => {
    const longues = construireVcard({ nom: "X", notes: "é".repeat(200) }).split("\r\n");
    for (const l of longues) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(construireVcard({ nom: "X", notes: "é".repeat(200) }).replace(/\r\n /g, "")).toContain("é".repeat(200));
  });
});
describe("plier / nom de fichier", () => {
  it("ligne courte inchangée", () => expect(plier("FN:A")).toBe("FN:A"));
  it("nom de fichier ASCII", () => {
    expect(nomFichierVcard({ nom: "Étcheverry", prenom: "Jean-Luc" })).toBe("Jean-Luc-Etcheverry.vcf");
    expect(nomFichierVcard({ nom: "" })).toBe("client.vcf");
  });
});
