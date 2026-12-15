// Documents d'une fiche client (PDF, devis de concurrents, plans d'architecte, tableurs, photos…).
// Stockage : bucket PRIVÉ « documents-pro » déjà créé par la migration 020, dossier de l'utilisateur (règle d'accès existante :
// premier segment du chemin = identifiant de l'utilisateur). Aucune migration, aucune colonne : la liste = le contenu du dossier.
//   <uid>/clients/<clientId>/<horodatage>-<nom_nettoyé>
export const BUCKET_DOCUMENTS_CLIENT = "documents-pro";
export const TAILLE_MAX_DOCUMENT = 25 * 1024 * 1024;

export const dossierClient = (uid: string, clientId: string) => `${uid}/clients/${clientId}`;

/** Nom de fichier sûr pour le stockage (sans accents ni caractères spéciaux), extension conservée, longueur bornée. */
export function nomSur(nom: string): string {
  const net = nom.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^[._]+/, "");
  const point = net.lastIndexOf(".");
  const ext = point > 0 && net.length - point <= 10 ? net.slice(point) : "";
  const base = (ext ? net.slice(0, point) : net).slice(0, 80);
  return `${base || "document"}${ext}`;
}

export const cheminDocument = (uid: string, clientId: string, nom: string, maintenant = Date.now()) =>
  `${dossierClient(uid, clientId)}/${maintenant}-${nomSur(nom)}`;

/** Nom à afficher : celui du stockage sans l'horodatage de tête (les « _ » redeviennent des espaces). */
export function nomAffiche(nomStocke: string): string {
  return nomStocke.replace(/^\d{10,}-/, "").replace(/_+/g, " ").trim() || nomStocke;
}

export function horodatageDe(nomStocke: string): number | null {
  const m = /^(\d{10,})-/.exec(nomStocke);
  return m ? Number(m[1]) : null;
}

export type GenreDocument = "pdf" | "image" | "tableur" | "texte" | "plan" | "archive" | "autre";

export function genreDocument(nom: string, mime?: string | null): GenreDocument {
  const ext = (/\.([a-z0-9]+)$/i.exec(nom)?.[1] ?? "").toLowerCase();
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (mime?.startsWith("image/") || ["jpg", "jpeg", "png", "heic", "heif", "webp", "gif"].includes(ext)) return "image";
  if (["xls", "xlsx", "csv", "ods", "numbers"].includes(ext)) return "tableur";
  if (["doc", "docx", "odt", "txt", "rtf", "pages", "md"].includes(ext)) return "texte";
  if (["dwg", "dxf", "skp", "rvt", "ifc", "plan"].includes(ext)) return "plan";
  if (["zip", "rar", "7z"].includes(ext)) return "archive";
  return "autre";
}

export const LABEL_GENRE: Record<GenreDocument, string> = {
  pdf: "PDF", image: "Image", tableur: "Tableur", texte: "Texte", plan: "Plan / CAO", archive: "Archive", autre: "Document",
};

export function tailleLisible(octets: number | null | undefined): string {
  if (octets == null || !Number.isFinite(octets) || octets < 0) return "";
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${(octets / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}

/** Contrôle d'un fichier avant envoi : message d'erreur, ou null s'il est accepté. */
export function refuserFichier(f: { name: string; size: number }): string | null {
  if (f.size <= 0) return `« ${f.name} » est vide.`;
  if (f.size > TAILLE_MAX_DOCUMENT) return `« ${f.name} » dépasse ${TAILLE_MAX_DOCUMENT / 1024 / 1024} Mo (${tailleLisible(f.size)}).`;
  return null;
}
