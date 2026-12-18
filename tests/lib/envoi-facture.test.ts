import { describe, it, expect } from "vitest";
import { telephoneSms, messageSms, messageMail, lienSms, lienMailto, estMobile, estIos } from "@/lib/envoi-facture";

describe("envoi facture", () => {
  it("nettoie le téléphone", () => {
    expect(telephoneSms("06 12 34 56 78")).toBe("0612345678");
    expect(telephoneSms("+33 6.12.34.56.78")).toBe("+33612345678");
    expect(telephoneSms("(05) 59-00-00-00")).toBe("0559000000");
    expect(telephoneSms("")).toBe("");
    expect(telephoneSms(null)).toBe("");
    expect(telephoneSms("12")).toBe("");
  });
  it("message SMS court avec lien et montant en virgule", () => {
    const m = messageSms({ prenom: "Anne", numero: "FAC-001", totalTtc: 1234.5, url: "https://x/y.pdf" });
    expect(m).toBe("Bonjour Anne, voici votre facture FAC-001 (1234,50 €) : https://x/y.pdf");
    expect(messageSms({ numero: "F", totalTtc: 1, url: "u" })).toMatch(/^Bonjour, /);
  });
  it("mail identique à l'ancien texte", () => {
    const { objet, corps } = messageMail({ prenom: "Anne", numero: "FAC-001", totalTtc: 10, url: "https://x" });
    expect(objet).toBe("Votre facture FAC-001");
    expect(corps).toContain("d'un montant de 10,00 €");
    expect(corps).toContain("👉 Télécharger la facture : https://x");
  });
  it("liens", () => {
    expect(lienSms("0612345678", "a b&c", true)).toBe("sms:0612345678&body=a%20b%26c");
    expect(lienSms("0612345678", "x", false)).toBe("sms:0612345678?body=x");
    expect(lienMailto("a@b.fr", "Obj é", "c\nd")).toBe("mailto:a@b.fr?subject=Obj%20%C3%A9&body=c%0Ad");
  });
  it("détecte mobile / iOS", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
    const win = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120";
    expect(estMobile(iphone)).toBe(true);
    expect(estIos(iphone)).toBe(true);
    expect(estMobile(mac, 5)).toBe(true);
    expect(estMobile(mac, 0)).toBe(false);
    expect(estMobile(win)).toBe(false);
    expect(estMobile("Mozilla/5.0 (Linux; Android 14) Mobile Safari")).toBe(true);
  });
});
