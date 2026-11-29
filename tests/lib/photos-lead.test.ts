import { describe, expect, it } from "vitest";
import { cheminPhotoLead, extensionPhoto, messageBilanPhotos } from "@/lib/photos-lead";

describe("photos d'une demande → fiche client", () => {
  it("extension : depuis l'URL, sinon depuis le type, sinon jpg", () => {
    expect(extensionPhoto("https://x.supabase.co/storage/v1/object/public/demande-photos/u/abc.PNG?t=1")).toBe("png");
    expect(extensionPhoto("https://x/abc", "image/webp")).toBe("webp");
    expect(extensionPhoto("https://x/abc.exe", "text/html")).toBe("jpg");
  });
  it("chemin déterministe : même demande, même rang → même fichier (pas de doublon)", () => {
    expect(cheminPhotoLead("u1", "d1", 0, "jpg")).toBe("u1/lead-d1-1.jpg");
    expect(cheminPhotoLead("u1", "d1", 0, "jpg")).toBe(cheminPhotoLead("u1", "d1", 0, "jpg"));
    expect(cheminPhotoLead("u1", "d1", 2, "png")).toBe("u1/lead-d1-3.png");
  });
  it("message de bilan", () => {
    expect(messageBilanPhotos({ ajoutees: 3, dejaPresentes: 0, echecs: 0 })).toBe("3 photos enregistrées dans la fiche client");
    expect(messageBilanPhotos({ ajoutees: 1, dejaPresentes: 2, echecs: 1 })).toBe("1 photo enregistrée dans la fiche client · 2 déjà présentes · 1 échec : réessaie");
    expect(messageBilanPhotos({ ajoutees: 0, dejaPresentes: 0, echecs: 0 })).toBe("Aucune photo à enregistrer.");
  });
});
