// Envoi d'une facture au client : par e-mail ou par SMS (le lien de téléchargement du PDF est dans le message).
export type CanalEnvoi = "mail" | "sms";

/** Téléphone nettoyé pour un lien sms: (chiffres et « + » de tête seulement) ; « » si inutilisable. */
export function telephoneSms(tel: string | null | undefined): string {
  const brut = (tel ?? "").trim();
  const plus = brut.startsWith("+") ? "+" : "";
  const chiffres = brut.replace(/\D/g, "");
  return chiffres.length >= 6 ? plus + chiffres : "";
}

export const montantFr = (v: number) => v.toFixed(2).replace(".", ",");

export function messageMail(p: { prenom?: string | null; numero: string; totalTtc: number; url: string }) {
  return {
    objet: `Votre facture ${p.numero}`,
    corps: `Bonjour ${p.prenom ?? ""},\n\nVeuillez trouver ci-dessous le lien vers votre facture ${p.numero} d'un montant de ${montantFr(p.totalTtc)} €.\n\n👉 Télécharger la facture : ${p.url}\n\nCordialement`,
  };
}

export function messageSms(p: { prenom?: string | null; numero: string; totalTtc: number; url: string }) {
  const salut = p.prenom ? `Bonjour ${p.prenom}` : "Bonjour";
  return `${salut}, voici votre facture ${p.numero} (${montantFr(p.totalTtc)} €) : ${p.url}`;
}

export const lienMailto = (email: string, objet: string, corps: string) =>
  `mailto:${email}?subject=${encodeURIComponent(objet)}&body=${encodeURIComponent(corps)}`;

/** iOS sépare le corps par « & », les autres systèmes par « ? ». */
export const lienSms = (tel: string, message: string, ios: boolean) => `sms:${tel}${ios ? "&" : "?"}body=${encodeURIComponent(message)}`;

export const estIos = (ua: string) => /iPad|iPhone|iPod/.test(ua);

/** Téléphone ou tablette tactile (iPadOS se présente comme un Mac : on regarde aussi le tactile). */
export function estMobile(ua: string, pointsTactiles = 0): boolean {
  return /iPhone|iPad|iPod|Android|Mobile/i.test(ua) || (/Macintosh/.test(ua) && pointsTactiles > 1);
}
