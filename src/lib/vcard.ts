// src/lib/vcard.ts — fiche contact (vCard 3.0, lue par Contacts sur iPhone, Android et ordinateur) à partir d'une fiche client.
export interface ClientPourVcard {
  nom: string; prenom?: string | null; telephone?: string | null; email?: string | null;
  adresse?: string | null; code_postal?: string | null; ville?: string | null;
  notes?: string | null; disponibilites?: string | null; type_client?: string | null;
}

/** Échappement des valeurs texte (RFC 6350 §3.4) : \ , ; et retours à la ligne. */
const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\;");
const propre = (v?: string | null) => (v ?? "").replace(/\s+$/g, "").trim();

/** Pliage des lignes à 75 octets maximum (continuation = espace en début de ligne), sans couper un caractère multi-octets. */
export function plier(ligne: string): string {
  const enc = new TextEncoder();
  const morceaux: string[] = [];
  let cur = "", octets = 0, limite = 75;
  for (const ch of ligne) {
    const n = enc.encode(ch).length;
    if (octets + n > limite) { morceaux.push(cur); cur = ""; octets = 1; limite = 75; }   // 1 octet pour l'espace de continuation
    cur += ch; octets += n;
  }
  morceaux.push(cur);
  return morceaux.join("\r\n ");
}

export function construireVcard(c: ClientPourVcard): string {
  const nom = propre(c.nom), prenom = propre(c.prenom);
  const complet = [prenom, nom].filter(Boolean).join(" ") || "Client";
  const lignes = ["BEGIN:VCARD", "VERSION:3.0", `N:${esc(nom)};${esc(prenom)};;;`, `FN:${esc(complet)}`];
  if (c.type_client === "professionnel" && nom) lignes.push(`ORG:${esc(nom)}`);
  const tel = propre(c.telephone); if (tel) lignes.push(`TEL;TYPE=CELL,VOICE:${esc(tel)}`);
  const mail = propre(c.email); if (mail) lignes.push(`EMAIL;TYPE=INTERNET:${esc(mail)}`);
  const rue = propre(c.adresse), cp = propre(c.code_postal), ville = propre(c.ville);
  if (rue || cp || ville) lignes.push(`ADR;TYPE=WORK:;;${esc(rue)};${esc(ville)};;${esc(cp)};France`);   // pas de case/ligne « HOME » : c'est l'adresse du chantier
  const notes = [propre(c.notes), propre(c.disponibilites) ? `Disponibilités : ${propre(c.disponibilites)}` : ""].filter(Boolean).join("\n\n");
  if (notes) lignes.push(`NOTE:${esc(notes)}`);
  lignes.push("END:VCARD");
  return lignes.map(plier).join("\r\n") + "\r\n";
}

/** Nom de fichier sûr (ASCII) pour le téléchargement. */
export function nomFichierVcard(c: Pick<ClientPourVcard, "nom" | "prenom">): string {
  const base = [c.prenom, c.nom].filter(Boolean).join("-").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "client"}.vcf`;
}
