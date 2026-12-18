// Lien de partage d'une facture envoyée par SMS : une page publique /facture/<uid>/<fichier> qui affiche le logo de l'artisan
// (aperçu du lien dans Messages / WhatsApp, comme pour le lien de signature d'un devis) et le bouton de téléchargement du PDF.
// Aucune donnée en base : tout se déduit du chemin du PDF (bucket public « documents », <uid>/factures/<numero>-<suffixe>.pdf).
export const BUCKET_FACTURES = "documents";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FICHIER = /^[A-Za-z0-9._-]{3,120}$/;

export interface FacturePartagee { uid: string; fichier: string; chemin: string; numero: string; }

/** Valide les segments d'URL (jamais de « / », de « .. » ni d'identifiant inattendu) et en déduit le chemin du PDF. */
export function lireLienFacture(uid: string, fichier: string): FacturePartagee | null {
  if (!UUID.test(uid) || !FICHIER.test(fichier) || fichier.includes("..")) return null;
  const nom = fichier.replace(/\.pdf$/i, "");
  const m = /^(.+)-[a-z0-9]{8,16}$/i.exec(nom);
  return { uid: uid.toLowerCase(), fichier: nom, chemin: `${uid}/factures/${nom}.pdf`, numero: m ? m[1] : nom };
}

/** Lien à envoyer : depuis le chemin du PDF envoyé dans le stockage ; null si le chemin n'a pas la forme attendue. */
export function lienPartageFacture(origine: string, cheminPdf: string): string | null {
  const m = /^([^/]+)\/factures\/([^/]+)\.pdf$/.exec(cheminPdf);
  if (!m || !lireLienFacture(m[1], m[2])) return null;
  return `${origine.replace(/\/$/, "")}/facture/${m[1]}/${m[2]}`;
}
