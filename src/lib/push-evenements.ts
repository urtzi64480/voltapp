// Textes des notifications « temps réel » envoyées à l'électricien quand un visiteur de la page publique laisse une demande de devis ou réserve un rendez-vous.
export interface NotifPush { titre: string; corps: string; url: string; tag: string; badge?: number }

const coupe = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
const nettoie = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").trim();

export function notifDemandeDevis(nom: string, typesTravaux: string[], description?: string | null): Omit<NotifPush, "badge"> {
  const travaux = typesTravaux.map(nettoie).filter(Boolean).join(", ");
  const msg = nettoie(description);
  return {
    titre: "Nouvelle demande de devis",
    corps: [nettoie(nom), travaux && coupe(travaux, 80), msg && `« ${coupe(msg, 100)} »`].filter(Boolean).join("\n"),
    url: "/leads",
    tag: `demande-${Date.now()}`,
  };
}

export function notifRdv(nom: string, dateYMD: string, periode: "matin" | "aprem", description?: string | null): Omit<NotifPush, "badge"> {
  const [y, m, d] = dateYMD.split("-");
  const msg = nettoie(description);
  return {
    titre: "Nouveau rendez-vous",
    corps: [`${nettoie(nom)} — ${d}/${m}/${y}, ${periode === "matin" ? "matin" : "après-midi"}`, msg && `« ${coupe(msg, 100)} »`].filter(Boolean).join("\n"),
    url: "/rdv",
    tag: `rdv-${Date.now()}`,
  };
}
