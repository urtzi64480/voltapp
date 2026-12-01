// src/lib/adresse.ts — découpe une adresse saisie en une seule ligne (formulaire public) en rue / code postal / ville,
// pour remplir les bonnes cases de la fiche client (le calcul de déplacement s'appuie dessus).
export interface AdresseDecoupee { adresse: string | null; code_postal: string | null; ville: string | null }

const nettoyer = (t: string) => t.replace(/\s+/g, " ").replace(/^[\s,;:\-–—/]+|[\s,;:\-–—/]+$/g, "").trim();
const sansPays = (t: string) => t.replace(/[\s,;-]*\b(france|fr)\b\.?\s*$/i, "");

/**
 * Exemples : « 12 rue des Lilas 64100 Bayonne » → { 12 rue des Lilas, 64100, Bayonne } ;
 * « 3 chemin Ithurria, 64210 Bidart, France » ; « 64100 Bayonne » (sans rue) ; « 12 rue X, Bayonne » (sans code postal).
 * Texte sans code postal ni virgule : tout reste dans « adresse » (on ne devine jamais une ville).
 */
export function decouperAdresse(texte: string | null | undefined): AdresseDecoupee {
  const brut = sansPays(nettoyer(String(texte ?? "")));
  if (!brut) return { adresse: null, code_postal: null, ville: null };

  // Code postal français : 5 chiffres (01000–98999), éventuellement « 64 100 ». On retient le DERNIER qui est suivi d'un nom de ville
  // (un numéro de rue à 5 chiffres reste ainsi dans la rue).
  const re = /(?<!\d)((?:0[1-9]|[1-8]\d|9[0-8])\s?\d{3})(?!\d)/g;
  let choix: { index: number; cp: string; fin: number } | null = null;
  for (const m of brut.matchAll(re)) {
    const fin = (m.index ?? 0) + m[0].length;
    const apres = nettoyer(brut.slice(fin));
    if (/^[A-Za-zÀ-ÿ]/.test(apres) || apres === "") choix = { index: m.index ?? 0, cp: m[1].replace(/\s/g, ""), fin };
  }
  if (choix) {
    const ville = nettoyer(brut.slice(choix.fin).replace(/\(.*$/, "")) || null;
    const rue = nettoyer(brut.slice(0, choix.index)) || null;
    return { adresse: rue, code_postal: choix.cp, ville };
  }

  // Pas de code postal : « rue, Ville » (dernier segment sans chiffre) → ville ; sinon tout dans l'adresse.
  const morceaux = brut.split(/\s*[,;]\s*/).filter(Boolean);
  if (morceaux.length >= 2) {
    const dernier = morceaux[morceaux.length - 1];
    if (!/\d/.test(dernier) && dernier.length >= 2) return { adresse: nettoyer(morceaux.slice(0, -1).join(", ")) || null, code_postal: null, ville: dernier };
  }
  return { adresse: brut, code_postal: null, ville: null };
}

/** Adresses à essayer, de la plus précise à la plus large (centre de la commune en dernier recours). */
export function candidatsGeocodage(adresse: string): { texte: string; approx: boolean }[] {
  const d = decouperAdresse(adresse);
  const liste: { texte: string; approx: boolean }[] = [{ texte: nettoyer(adresse), approx: false }];
  const rue = [d.adresse, d.code_postal, d.ville].filter(Boolean).join(" ");
  if (rue) liste.push({ texte: `${rue}, France`, approx: false });
  const commune = [d.code_postal, d.ville].filter(Boolean).join(" ");
  if (commune && d.adresse) liste.push({ texte: `${commune}, France`, approx: true });
  const vus = new Set<string>();
  return liste.filter(c => c.texte && !vus.has(c.texte.toLowerCase()) && vus.add(c.texte.toLowerCase()));
}
