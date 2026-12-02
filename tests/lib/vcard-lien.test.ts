import { describe, it, expect } from "vitest";
import { signerLienVcard, verifierLienVcard, DUREE_LIEN_VCARD_MS } from "@/lib/vcard-lien";

const ID = "d506c94e-40c7-4bcd-a48c-97e86f4ea7c0", T = 1_700_000_000_000;
describe("lien vCard signé", () => {
  it("valide pendant 10 minutes", () => {
    const { exp, sig } = signerLienVcard("secret", ID, T);
    expect(verifierLienVcard("secret", ID, exp, sig, T + 1000)).toBe(true);
    expect(verifierLienVcard("secret", ID, exp, sig, T + DUREE_LIEN_VCARD_MS + 1)).toBe(false);
  });
  it("refuse un autre client, une autre clé, une signature modifiée ou une expiration repoussée", () => {
    const { exp, sig } = signerLienVcard("secret", ID, T);
    expect(verifierLienVcard("secret", "00000000-0000-4000-8000-000000000000", exp, sig, T)).toBe(false);
    expect(verifierLienVcard("autre", ID, exp, sig, T)).toBe(false);
    expect(verifierLienVcard("secret", ID, exp, sig.slice(0, -1) + (sig.endsWith("a") ? "b" : "a"), T)).toBe(false);
    expect(verifierLienVcard("secret", ID, exp + 3_600_000, sig, T)).toBe(false);
    expect(verifierLienVcard("", ID, exp, sig, T)).toBe(false);
  });
});
