import { describe, it, expect } from "vitest";
import { nomSur, cheminDocument, nomAffiche, horodatageDe, genreDocument, tailleLisible, refuserFichier, TAILLE_MAX_DOCUMENT } from "@/lib/documents-client";

describe("documents client", () => {
  it("nettoie le nom en gardant l'extension", () => {
    expect(nomSur("Devis Électricité n°3 (concurrent).pdf")).toBe("Devis_Electricite_n_3_concurrent_.pdf");
    expect(nomSur("../../etc/passwd")).toBe("etc_passwd");
    expect(nomSur("...pdf")).toBe("pdf");
    expect(nomSur("é.pdf")).toBe("e.pdf");
    expect(nomSur("")).toBe("document");
  });
  it("borne la longueur sans perdre l'extension", () => {
    const n = nomSur("a".repeat(300) + ".pdf");
    expect(n.endsWith(".pdf")).toBe(true);
    expect(n.length).toBeLessThanOrEqual(84);
  });
  it("le chemin reste dans le dossier de l'utilisateur et du client", () => {
    const c = cheminDocument("u1", "c1", "Plan architecte.pdf", 1700000000000);
    expect(c).toBe("u1/clients/c1/1700000000000-Plan_architecte.pdf");
    expect(c.split("/")[0]).toBe("u1");
  });
  it("nom affiché et date retrouvés depuis le nom stocké", () => {
    expect(nomAffiche("1700000000000-Plan_architecte.pdf")).toBe("Plan architecte.pdf");
    expect(horodatageDe("1700000000000-x.pdf")).toBe(1700000000000);
    expect(horodatageDe("x.pdf")).toBeNull();
  });
  it("devine le genre", () => {
    expect(genreDocument("a.PDF")).toBe("pdf");
    expect(genreDocument("a.heic")).toBe("image");
    expect(genreDocument("a", "image/png")).toBe("image");
    expect(genreDocument("a.xlsx")).toBe("tableur");
    expect(genreDocument("a.dwg")).toBe("plan");
    expect(genreDocument("a.bin")).toBe("autre");
  });
  it("taille lisible", () => {
    expect(tailleLisible(500)).toBe("500 o");
    expect(tailleLisible(2048)).toBe("2 Ko");
    expect(tailleLisible(5 * 1024 * 1024)).toBe("5,0 Mo");
    expect(tailleLisible(null)).toBe("");
  });
  it("refuse vide et trop gros", () => {
    expect(refuserFichier({ name: "a.pdf", size: 0 })).toMatch(/vide/);
    expect(refuserFichier({ name: "a.pdf", size: TAILLE_MAX_DOCUMENT + 1 })).toMatch(/dépasse/);
    expect(refuserFichier({ name: "a.pdf", size: 1000 })).toBeNull();
  });
});
