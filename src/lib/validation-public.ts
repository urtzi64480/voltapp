// Validation des champs envoyés par les visiteurs (formulaires publics, sans connexion).
// Les écritures se font avec la clé serveur : rien de non vérifié ne doit atteindre la base.

export const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

/** Photos d'une demande : uniquement des fichiers du bucket « demande-photos » de NOTRE projet (https). Refuse javascript:, data:, sites tiers… */
export function photosValides(photos: unknown, urlSupabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""): photos is string[] {
  if (!Array.isArray(photos)) return false;
  const prefixe = `${urlSupabase.replace(/\/$/, "")}/storage/v1/object/public/demande-photos/`;
  return urlSupabase.startsWith("https://") && photos.every(p => typeof p === "string" && p.length <= 2000 && p.startsWith(prefixe) && !/[\s"'<>\\]/.test(p.slice(prefixe.length)) && !p.includes(".."));
}
