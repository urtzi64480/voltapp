// src/lib/facture-quantites.ts
//
// Baisse des quantités de la branche SERVICE d'une facture « à envoyer » (ex. 4 h prévues au devis, 3 h réellement faites).
// Règles :
//  · uniquement les lignes de service, uniquement à la BAISSE (jamais au-dessus de la quantité facturée), quantité > 0 ;
//  · les lignes de kit (kit_ratio_service, relu sur le devis d'origine) ne sont pas modifiables mais comptent dans le service brut ;
//  · total_service est ajusté proportionnellement : si le devis avait une remise ou une fidélité sur le service, elle s'applique
//    au même taux sur les heures retirées (ratio = total_service net / somme brute des lignes de service) ; sans remise le ratio vaut 1 ;
//  · la remise exceptionnelle de la facture (remise_facture_*) est recalculée sur la nouvelle base, comme dans enregistrerRemise.
import { calculerRemiseFacture, type TypeRemiseFacture } from "./remise-facture";

const arrondi2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface LigneFacturePourBaisse {
  id: string; nom: string; quantite: number; prix_unitaire: number; type_branche: string; unite?: string | null; kit_description?: string | null;
  /** Part service d'un kit (reprise du devis d'origine) ; null/absent hors kit. */
  kit_ratio_service?: number | null;
  /** Posé par la page quand le devis d'origine n'a pas pu être relu : on ne sait pas si la ligne est un kit → non modifiable. */
  kit_inconnu?: boolean;
}
export interface FacturePourBaisse {
  total_service: number; total_materiau: number;
  remise_facture_type?: TypeRemiseFacture | null; remise_facture_valeur?: number | null; remise_facture_montant?: number | null;
}

/** Une ligne est modifiable si c'est du service hors kit. */
// NB : `kit_description` n'est PAS un marqueur de kit (une ligne du catalogue y met sa simple description, main-d'œuvre comprise) ;
// seul `kit_ratio_service` (repris du devis d'origine) identifie un kit.
export const ligneServiceModifiable = (l: Pick<LigneFacturePourBaisse, "type_branche" | "kit_ratio_service" | "kit_inconnu">) =>
  l.type_branche === "service" && l.kit_ratio_service == null && !l.kit_inconnu;

/** Vrai si on ne peut pas savoir si une ligne est un kit (devis d'origine illisible) : le calcul exact est alors impossible. */
export const factureAvecKit = (lignes: Pick<LigneFacturePourBaisse, "kit_inconnu">[]) => lignes.some(l => !!l.kit_inconnu);

export interface ResultatBaisse {
  ok: boolean;
  erreur?: string;
  lignes: { id: string; nom: string; unite: string; ancienne: number; nouvelle: number }[];
  totalService: number; totalTtc: number;
  remise: { type: TypeRemiseFacture | null; valeur: number; montant: number };
}

export function calculerBaisseService(facture: FacturePourBaisse, lignes: LigneFacturePourBaisse[], nouvellesQuantites: Record<string, number>): ResultatBaisse {
  const vide = (erreur: string): ResultatBaisse => ({ ok: false, erreur, lignes: [], totalService: facture.total_service, totalTtc: arrondi2(facture.total_service + facture.total_materiau), remise: { type: null, valeur: 0, montant: 0 } });
  if (factureAvecKit(lignes)) return vide("Impossible de vérifier les kits du devis d'origine : réessaie, ou modifie le devis.");
  const modifs: ResultatBaisse["lignes"] = [];
  let baisseBrute = 0;
  for (const l of lignes) {
    if (!(l.id in nouvellesQuantites)) continue;
    if (!ligneServiceModifiable(l)) return vide(`« ${l.nom} » n'est pas une ligne de service : seule la main-d'œuvre peut baisser.`);
    const n = arrondi2(Number(nouvellesQuantites[l.id]));
    if (!Number.isFinite(n) || n <= 0) return vide(`« ${l.nom} » : la quantité doit être supérieure à 0.`);
    if (n > l.quantite + 1e-9) return vide(`« ${l.nom} » : la quantité ne peut qu'être diminuée (maximum ${l.quantite}).`);
    if (Math.abs(n - l.quantite) < 1e-9) continue;
    modifs.push({ id: l.id, nom: l.nom, unite: l.unite ?? "", ancienne: l.quantite, nouvelle: n });
    baisseBrute += (l.quantite - n) * l.prix_unitaire;
  }
  if (modifs.length === 0) return vide("Aucune quantité n'a été diminuée.");
  // Service brut du devis : lignes de service + part service des kits (même règle que le calcul des totaux du devis).
  const serviceBrut = lignes.reduce((a, l) => {
    const total = l.prix_unitaire * l.quantite;
    if (l.kit_ratio_service != null) return a + total * l.kit_ratio_service;
    return l.type_branche === "service" ? a + total : a;
  }, 0);
  const ratio = serviceBrut > 0 ? facture.total_service / serviceBrut : 1;
  const totalService = Math.max(0, arrondi2(facture.total_service - baisseBrute * ratio));
  const base = arrondi2(totalService + facture.total_materiau);
  const avaitRemise = (Number(facture.remise_facture_montant) || 0) > 0.004 && !!facture.remise_facture_type;
  const r = avaitRemise ? calculerRemiseFacture(base, facture.remise_facture_type as TypeRemiseFacture, Number(facture.remise_facture_valeur) || 0) : null;
  return {
    ok: true, lignes: modifs, totalService, totalTtc: r ? r.totalTtc : base,
    remise: r ? { type: facture.remise_facture_type as TypeRemiseFacture, valeur: r.valeurRetenue, montant: r.montant } : { type: null, valeur: 0, montant: 0 },
  };
}
