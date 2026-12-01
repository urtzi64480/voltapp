import { describe, it, expect } from "vitest";
import { decouperAdresse, candidatsGeocodage } from "@/lib/adresse";

describe("decouperAdresse", () => {
  it("rue + code postal + ville", () => {
    expect(decouperAdresse("12 rue des Lilas 64100 Bayonne")).toEqual({ adresse: "12 rue des Lilas", code_postal: "64100", ville: "Bayonne" });
  });
  it("avec virgules et pays", () => {
    expect(decouperAdresse("3 chemin Ithurria, 64210 Bidart, France")).toEqual({ adresse: "3 chemin Ithurria", code_postal: "64210", ville: "Bidart" });
  });
  it("code postal avec espace, ville composée", () => {
    expect(decouperAdresse("Quartier Arrauntz 64 250 Saint-Jean-de-Luz")).toEqual({ adresse: "Quartier Arrauntz", code_postal: "64250", ville: "Saint-Jean-de-Luz" });
  });
  it("sans rue", () => {
    expect(decouperAdresse("64100 Bayonne")).toEqual({ adresse: null, code_postal: "64100", ville: "Bayonne" });
  });
  it("ville avant le code postal absent : « rue, Ville »", () => {
    expect(decouperAdresse("12 rue X, Bayonne")).toEqual({ adresse: "12 rue X", code_postal: null, ville: "Bayonne" });
  });
  it("rien de reconnaissable : tout reste dans l'adresse", () => {
    expect(decouperAdresse("maison bleue près de l'église")).toEqual({ adresse: "maison bleue près de l'église", code_postal: null, ville: null });
  });
  it("vide", () => {
    expect(decouperAdresse("  ")).toEqual({ adresse: null, code_postal: null, ville: null });
    expect(decouperAdresse(null)).toEqual({ adresse: null, code_postal: null, ville: null });
  });
  it("un numéro de rue à 5 chiffres n'est pas pris pour le code postal", () => {
    expect(decouperAdresse("64100 rue des Fleurs 64600 Anglet")).toEqual({ adresse: "64100 rue des Fleurs", code_postal: "64600", ville: "Anglet" });
  });
  it("complément et retour à la ligne", () => {
    expect(decouperAdresse("Villa Etxea\n5 allée des Pins\n40130 Capbreton")).toEqual({ adresse: "Villa Etxea 5 allée des Pins", code_postal: "40130", ville: "Capbreton" });
  });
});

describe("candidatsGeocodage", () => {
  it("de la plus précise au centre de la commune", () => {
    const c = candidatsGeocodage("12 rue des Lilas 64100 Bayonne");
    expect(c[0].approx).toBe(false);
    expect(c[c.length - 1]).toEqual({ texte: "64100 Bayonne, France", approx: true });
  });
  it("pas de doublon", () => {
    expect(candidatsGeocodage("64100 Bayonne").map(c => c.texte)).toEqual(["64100 Bayonne", "64100 Bayonne, France"]);
  });
});
