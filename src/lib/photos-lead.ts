// Copie des photos d'une demande reçue par la page publique (bucket « demande-photos ») vers la fiche d'un client (bucket « client-photos »).
// Les chemins sont déterministes (demande + rang de la photo) : recopier la même demande ne crée jamais de doublon.
import type { SupabaseClient } from "@supabase/supabase-js";

const EXT_OK = new Set(["jpg", "jpeg", "png", "webp", "heic", "heif", "gif"]);

export function extensionPhoto(url: string, typeMime?: string): string {
  const m = url.split("?")[0].match(/\.([a-zA-Z0-9]{2,5})$/);
  const e = m?.[1].toLowerCase();
  if (e && EXT_OK.has(e)) return e;
  const t = (typeMime ?? "").toLowerCase().replace("image/", "");
  return EXT_OK.has(t) ? t : "jpg";
}

export function cheminPhotoLead(userId: string, demandeId: string, rang: number, ext: string): string {
  return `${userId}/lead-${demandeId}-${rang + 1}.${ext}`;
}

export interface BilanCopiePhotos { ajoutees: number; dejaPresentes: number; echecs: number }

/** Copie `urls` dans le stockage du client et les ajoute à `clients.photos` (relu en base juste avant, pour ne rien écraser). */
export async function copierPhotosVersClient(
  supabase: SupabaseClient, userId: string, clientId: string, demandeId: string, urls: string[],
): Promise<BilanCopiePhotos> {
  const bilan: BilanCopiePhotos = { ajoutees: 0, dejaPresentes: 0, echecs: 0 };
  const nouvelles: string[] = [];
  for (let i = 0; i < urls.length; i++) {
    try {
      const rep = await fetch(urls[i]);
      if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
      const blob = await rep.blob();
      const chemin = cheminPhotoLead(userId, demandeId, i, extensionPhoto(urls[i], blob.type));
      const { error } = await supabase.storage.from("client-photos").upload(chemin, blob, { contentType: blob.type || undefined, upsert: false });
      // « already exists » : cette photo a déjà été copiée lors d'un passage précédent, on garde le fichier.
      if (error && !/already exists|duplicate|resource already/i.test(error.message)) throw error;
      nouvelles.push(supabase.storage.from("client-photos").getPublicUrl(chemin).data.publicUrl);
    } catch (e) {
      console.error("Copie d'une photo de demande :", e);
      bilan.echecs++;
    }
  }
  if (nouvelles.length === 0) return bilan;
  const { data: fiche, error: errLecture } = await supabase.from("clients").select("photos").eq("id", clientId).single();
  if (errLecture || !fiche) { bilan.echecs += nouvelles.length; return bilan; }
  const actuelles: string[] = (fiche as { photos?: string[] | null }).photos ?? [];
  const aAjouter = nouvelles.filter(u => !actuelles.includes(u));
  bilan.dejaPresentes = nouvelles.length - aAjouter.length;
  if (aAjouter.length > 0) {
    const { error } = await supabase.from("clients").update({ photos: [...actuelles, ...aAjouter] }).eq("id", clientId);
    if (error) { bilan.echecs += aAjouter.length; return bilan; }
  }
  bilan.ajoutees = aAjouter.length;
  return bilan;
}

export function messageBilanPhotos(b: BilanCopiePhotos): string {
  const s = (n: number) => (n > 1 ? "s" : "");
  const morceaux: string[] = [];
  if (b.ajoutees > 0) morceaux.push(`${b.ajoutees} photo${s(b.ajoutees)} enregistrée${s(b.ajoutees)} dans la fiche client`);
  if (b.dejaPresentes > 0) morceaux.push(`${b.dejaPresentes} déjà présente${s(b.dejaPresentes)}`);
  if (b.echecs > 0) morceaux.push(`${b.echecs} échec${s(b.echecs)} : réessaie`);
  return morceaux.join(" · ") || "Aucune photo à enregistrer.";
}
