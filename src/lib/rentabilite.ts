// src/lib/rentabilite.ts
//
// Rentabilité GLOBALE (tous les devis signés), calculée avec exactement les mêmes formules que la page de rentabilité
// d'un devis (src/app/devis/[id]/rentabilite) : net = CA − cotisations − impôt − coût d'achat des matériaux.
// Pur (sans réseau) : la page charge les données et appelle ces fonctions.
//
// Type de chantier = catégorie du catalogue qui pèse le plus lourd dans le devis (en euros). Aucun champ « type de
// chantier » n'existe en base : on ne l'invente pas, on le déduit des lignes ; sans catégorie exploitable → « Autre ».
// Temps réel = minutes saisies dans le suivi de chantier des projets liés au devis (chantier.devis_id).
// Temps estimé = heures vendues sur le devis (lignes de service facturées à l'heure).
import { lireSuivi } from "@/lib/suivi-persistance";
import { minutesDuSuivi } from "@/lib/suivi-devis";

export interface TauxRentabilite { cotisService: number; cotisMateriau: number; irService: number; irMateriau: number }
export const TAUX_PAR_DEFAUT: TauxRentabilite = { cotisService: 21.2, cotisMateriau: 12.3, irService: 0, irMateriau: 0 };

export function tauxDepuisProfil(p: { taux_cotisations_service?: number | null; taux_cotisations_materiau?: number | null; taux_ir_service?: number | null; taux_ir_materiau?: number | null } | null | undefined): TauxRentabilite {
  return {
    cotisService: p?.taux_cotisations_service ?? TAUX_PAR_DEFAUT.cotisService,
    cotisMateriau: p?.taux_cotisations_materiau ?? TAUX_PAR_DEFAUT.cotisMateriau,
    irService: p?.taux_ir_service ?? TAUX_PAR_DEFAUT.irService,
    irMateriau: p?.taux_ir_materiau ?? TAUX_PAR_DEFAUT.irMateriau,
  };
}

export const TYPE_AUTRE = "Autre";
const arrondi = (n: number, d = 2) => { const f = 10 ** d; return Math.round((n + Number.EPSILON) * f) / f; };
const nombre = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

// ─── Prix d'achat maximum acceptable (liste de courses, vue PRIVÉE) ──────────────────────────────────────
// Même formule que la rentabilité d'un devis : net matériaux = ventes − cotisations − IR − coût d'achat.
// Le net d'une ligne est ≥ 0 tant que : achat ≤ vente × (1 − (cotisations + IR) / 100). C'est ce plafond (prix d'achat unitaire
// à ne pas dépasser pour ne pas vendre à perte), arrondi au centime INFÉRIEUR pour ne jamais l'afficher trop haut.
// `facteurRemise` : part du prix affiché réellement encaissée quand le devis porte une remise matériaux (1 = pas de remise).

/** Prix d'achat unitaire maximum pour ne pas vendre à perte (cotisations et IR de la branche matériau déduits). */
export function prixAchatMax(venteUnitaire: number, taux: TauxRentabilite, facteurRemise = 1): number {
  const vente = nombre(venteUnitaire) * Math.min(1, Math.max(0, nombre(facteurRemise)));
  const part = 1 - (nombre(taux.cotisMateriau) + nombre(taux.irMateriau)) / 100;
  const max = vente * Math.max(0, part);
  return Math.floor(max * 100 + 1e-9) / 100;
}

/**
 * Part du prix matériaux affiché qui est réellement encaissée : totalMateriau (après remise, stocké sur le devis) ÷ brut matériaux
 * des lignes (kits ventilés par kit_ratio_service, comme la page du devis). 1 si le devis n'a pas de remise (même condition que la
 * page du devis : remise_valeur > 0,01) ou si les chiffres ne sont pas exploitables.
 */
export function facteurRemiseMateriau(
  lignes: { prix_unitaire?: number | null; quantite?: number | null; type_branche?: string | null; kit_ratio_service?: number | null }[],
  totalMateriau: number | null | undefined,
  remiseValeur: number | null | undefined,
): number {
  if (!(nombre(remiseValeur) > 0.01) || totalMateriau == null) return 1;
  const brut = (lignes ?? []).reduce((a, l) => {
    const total = nombre(l.prix_unitaire) * (l.quantite == null ? 1 : nombre(l.quantite));
    if (l.kit_ratio_service != null) return a + total * (1 - nombre(l.kit_ratio_service));
    return l.type_branche === "materiau" ? a + total : a;
  }, 0);
  if (!(brut > 0)) return 1;
  return Math.min(1, Math.max(0, nombre(totalMateriau) / brut));
}

export interface LigneRentab {
  prestation_id?: string | null;
  quantite?: number | null;
  prix_unitaire?: number | null;
  type_branche?: string | null;
  unite?: string | null;
  fournisseur_id?: string | null;
  prix_achat?: number | null;
}
export interface DevisRentab { id: string; numero?: string; objet?: string | null; total_service?: number | null; total_materiau?: number | null; total_ttc?: number | null }
export interface InfoPrestation { categorie?: string | null; prix_achat?: number | null; est_kit?: boolean | null }

/** Coût d'achat unitaire par prestation : article = prix_achat ; kit = Σ quantité × prix d'achat du composant. */
export function construirePrixAchatMap(
  prestations: ({ id: string } & InfoPrestation)[],
  composants: { kit_id: string; composant_id: string; quantite?: number | null }[],
): Record<string, number> {
  const map: Record<string, number> = {};
  const parId = new Map(prestations.map(p => [p.id, p]));
  prestations.forEach(p => { if (!p.est_kit) map[p.id] = nombre(p.prix_achat); });
  composants.forEach(c => {
    const kit = parId.get(c.kit_id);
    if (!kit?.est_kit) return;
    map[c.kit_id] = (map[c.kit_id] ?? 0) + nombre(c.quantite) * nombre(parId.get(c.composant_id)?.prix_achat);
  });
  return map;
}

/** Heures vendues : somme des quantités des lignes de SERVICE à l'heure. */
export function heuresEstimees(lignes: LigneRentab[]): number {
  const h = lignes
    .filter(l => l.type_branche === "service" && /^(h|heure|heures)$/i.test((l.unite ?? "").trim()))
    .reduce((a, l) => a + nombre(l.quantite), 0);
  return arrondi(h, 2);
}

/**
 * Minutes saisies sur le chantier : suivi propre au devis (page « Suivi » du devis) + suivi des projets (plans) qui lui sont
 * rattachés (circuits + postes). Un temps noté à la fois à deux endroits serait compté deux fois : on en saisit un seul.
 */
export function minutesReelles(devisId: string, projets: { suivi_realisation?: string | null }[], suiviDevis?: string | null): number {
  let total = minutesDuSuivi(suiviDevis);
  for (const p of projets) {
    const s = lireSuivi(p.suivi_realisation);
    if (s.chantier.devis_id !== devisId) continue;
    total += Object.values(s.temps).reduce((a, m) => a + m, 0) + Object.values(s.tempsPostes).reduce((a, m) => a + m, 0);
  }
  return total;
}

/** Catégorie du catalogue la plus lourde (en euros) du devis, « Autre » si aucune ligne ne peut être rattachée. */
export function typeChantier(lignes: LigneRentab[], prestations: Record<string, InfoPrestation>): string {
  const poids = new Map<string, number>();
  for (const l of lignes) {
    const cat = l.prestation_id ? (prestations[l.prestation_id]?.categorie ?? "").trim() : "";
    if (!cat) continue;
    poids.set(cat, (poids.get(cat) ?? 0) + Math.abs(nombre(l.prix_unitaire) * nombre(l.quantite)));
  }
  let best = TYPE_AUTRE, max = 0;
  poids.forEach((v, k) => { if (v > max || (v === max && max > 0 && k.localeCompare(best, "fr") < 0)) { best = k; max = v; } });
  return best;
}

export interface ResultatDevis {
  id: string; numero: string; objet: string; type: string;
  /** coutAchat = achat RÉEL (TTC) s'il est saisi sur le devis, sinon l'estimation d'après les prix d'achat (TTC). */
  coutAchatEstime?: number; coutAchatReel?: number | null;
  ca: number; coutAchat: number; cotisations: number; impots: number; net: number; margePct: number | null;
  lignesSansCout: number; heuresEstimees: number; heuresReelles: number | null;
}

/** Coût d'achat ESTIMÉ des lignes d'un devis (prix d'achat de la ligne ou du catalogue, kits inclus) + nombre de lignes matériau sans prix d'achat. */
export function coutAchatLignes(lignes: LigneRentab[], prixAchatMap: Record<string, number>): { coutAchat: number; lignesSansCout: number } {
  let coutAchat = 0, lignesSansCout = 0;
  for (const l of lignes) {
    const aFournisseur = !!l.fournisseur_id || l.prix_achat != null;
    const unit = aFournisseur ? (l.prix_achat ?? null) : (l.prestation_id ? (prixAchatMap[l.prestation_id] ?? null) : null);
    const cout = unit && unit > 0 ? unit * nombre(l.quantite) : 0;
    coutAchat += cout;
    if (l.type_branche === "materiau" && cout === 0) lignesSansCout++;
  }
  return { coutAchat, lignesSansCout };
}

export function analyserDevis(
  devis: DevisRentab, lignes: LigneRentab[], prixAchatMap: Record<string, number>,
  prestations: Record<string, InfoPrestation>, taux: TauxRentabilite, minutesReellesChantier: number,
  /** Matériel réellement dépensé pour ce devis, TTC (TVA non récupérable en franchise : c'est la vraie dépense). Saisi sur le devis ; null = pas saisi. */
  achatReelTtc: number | null = null,
): ResultatDevis {
  const estim = coutAchatLignes(lignes, prixAchatMap);
  const reel = achatReelTtc != null && Number.isFinite(achatReelTtc) && achatReelTtc >= 0 ? achatReelTtc : null;
  // Achat saisi : il remplace l'estimation (et plus aucune ligne n'a besoin d'un prix d'achat pour que la marge soit juste).
  const coutAchat = reel ?? estim.coutAchat;
  const lignesSansCout = reel != null ? 0 : estim.lignesSansCout;
  const ts = nombre(devis.total_service), tm = nombre(devis.total_materiau), ttc = nombre(devis.total_ttc);
  const cotisations = ts * taux.cotisService / 100 + tm * taux.cotisMateriau / 100;
  const impots = ts * taux.irService / 100 + tm * taux.irMateriau / 100;
  // Identique à la page d'un devis : net = CA − cotisations − impôt − coût d'achat ; marge rapportée au total TTC du devis.
  const net = ts + tm - cotisations - impots - coutAchat;
  return {
    id: devis.id, numero: devis.numero ?? "", objet: devis.objet ?? "", type: typeChantier(lignes, prestations),
    coutAchatEstime: arrondi(estim.coutAchat), coutAchatReel: reel != null ? arrondi(reel) : null,
    ca: arrondi(ttc), coutAchat: arrondi(coutAchat), cotisations: arrondi(cotisations), impots: arrondi(impots),
    net: arrondi(net), margePct: ttc > 0 ? arrondi((net / ttc) * 100, 1) : null,
    lignesSansCout, heuresEstimees: heuresEstimees(lignes),
    heuresReelles: minutesReellesChantier > 0 ? arrondi(minutesReellesChantier / 60, 2) : null,
  };
}

export interface GroupeType {
  type: string; nbDevis: number; ca: number; net: number; cotisations: number; margePct: number | null;
  heuresEstimees: number; heuresReelles: number; nbAvecTempsReel: number;
  /** (réel − estimé) / estimé, sur les seuls devis qui ont un temps réel saisi — null si non comparable. */
  ecartHeuresPct: number | null;
  /** Net par heure réellement passée (sur les devis chronométrés) — null si aucune heure saisie. */
  netParHeure: number | null;
  incomplet: boolean; // au moins une ligne matériau sans prix d'achat : la marge est surestimée
}

export function grouperParType(resultats: ResultatDevis[]): GroupeType[] {
  // Un devis facturé ou encaissé sur plusieurs mois apparaît une fois par mois : on le compte une seule fois dans nbDevis.
  const map = new Map<string, ResultatDevis[]>();
  resultats.forEach(r => map.set(r.type, [...(map.get(r.type) ?? []), r]));
  const groupes: GroupeType[] = [];
  map.forEach((rs, type) => {
    const ca = rs.reduce((a, r) => a + r.ca, 0), net = rs.reduce((a, r) => a + r.net, 0);
    const chrono = rs.filter(r => r.heuresReelles != null);
    const hReel = chrono.reduce((a, r) => a + (r.heuresReelles ?? 0), 0);
    const hEstChrono = chrono.reduce((a, r) => a + r.heuresEstimees, 0);
    const netChrono = chrono.reduce((a, r) => a + r.net, 0);
    groupes.push({
      type, nbDevis: new Set(rs.map(r => r.id)).size, ca: arrondi(ca), net: arrondi(net), cotisations: arrondi(rs.reduce((a, r) => a + r.cotisations, 0)), margePct: ca > 0 ? arrondi((net / ca) * 100, 1) : null,
      heuresEstimees: arrondi(rs.reduce((a, r) => a + r.heuresEstimees, 0), 2), heuresReelles: arrondi(hReel, 2), nbAvecTempsReel: chrono.length,
      ecartHeuresPct: hEstChrono > 0 && chrono.length > 0 ? arrondi(((hReel - hEstChrono) / hEstChrono) * 100, 1) : null,
      netParHeure: hReel > 0 ? arrondi(netChrono / hReel, 2) : null,
      incomplet: rs.some(r => r.lignesSansCout > 0),
    });
  });
  return groupes.sort((a, b) => b.net - a.net || a.type.localeCompare(b.type, "fr"));
}

// ─── Source de l'analyse : devis signés, factures émises ou factures payées ─────────────────────────────────
export type SourceRentab = "devis" | "emises" | "payees";
export interface FactureRentab { devis_id?: string | null; statut: string; total_ttc?: number | null; date_emission?: string | null; paye_le?: string | null }

/** Une facture « à envoyer » n'est pas encore émise. */
export const STATUTS_EMIS = ["envoyee", "relance", "impayee", "payee"];

/** Part du devis couverte par les factures de la source choisie (0 à 1) ; null = devis hors de la source. */
export function partCouverte(source: SourceRentab, statutDevis: string, ttcDevis: number, factures: FactureRentab[]): number | null {
  if (source === "devis") return statutDevis === "signe" ? 1 : null;
  const retenues = factures.filter(f => source === "payees" ? f.statut === "payee" : STATUTS_EMIS.includes(f.statut));
  if (retenues.length === 0) return null;
  if (!(ttcDevis > 0)) return 1;
  const somme = retenues.reduce((a, f) => a + nombre(f.total_ttc), 0);
  return Math.max(0, Math.min(1, somme / ttcDevis));
}

/** « AAAA-MM » d'une date (AAAA-MM-JJ ou horodatage ISO) ; null si la date est absente ou illisible. */
export function moisDeDate(d?: string | null): string | null {
  const m = typeof d === "string" ? /^(\d{4}-(?:0[1-9]|1[0-2]))/.exec(d) : null;
  return m ? m[1] : null;
}

/**
 * Répartition par mois d'un devis dans la source choisie, du plus ancien au plus récent.
 * - Devis signés : un seul mois, celui du devis, part entière.
 * - Factures payées : chaque facture compte dans le mois de sa DATE DE PAIEMENT (paye_le ; à défaut, date d'émission).
 * - Factures émises : chaque facture compte dans le mois de sa date d'émission.
 * Une date illisible retombe sur le mois du devis. La somme des parts égale la part totale de partCouverte.
 */
export function partsParMois(source: SourceRentab, statutDevis: string, ttcDevis: number, factures: FactureRentab[], moisDevis: string): { mois: string; part: number }[] {
  const total = partCouverte(source, statutDevis, ttcDevis, factures);
  if (total == null) return [];
  if (source === "devis") return [{ mois: moisDevis, part: 1 }];
  const retenues = factures.filter(f => source === "payees" ? f.statut === "payee" : STATUTS_EMIS.includes(f.statut));
  const parMois = new Map<string, number>();
  retenues.forEach(f => {
    const mois = (source === "payees" ? moisDeDate(f.paye_le) ?? moisDeDate(f.date_emission) : moisDeDate(f.date_emission)) ?? moisDevis;
    parMois.set(mois, (parMois.get(mois) ?? 0) + nombre(f.total_ttc));
  });
  const somme = Array.from(parMois.values()).reduce((a, v) => a + v, 0);
  const mois = Array.from(parMois.keys()).sort();
  if (!(somme > 0)) return [{ mois: mois[0] ?? moisDevis, part: total }];
  return mois.map(m => ({ mois: m, part: total * (parMois.get(m) ?? 0) / somme }));
}

/** Ramène un résultat à la part facturée (chiffre d'affaires, achats, charges, net) ; les heures ne sont pas proratisées. */
export function proratiser(r: ResultatDevis, part: number): ResultatDevis {
  if (part >= 1) return r;
  return { ...r, ca: arrondi(r.ca * part), coutAchat: arrondi(r.coutAchat * part), coutAchatEstime: r.coutAchatEstime != null ? arrondi(r.coutAchatEstime * part) : undefined, coutAchatReel: r.coutAchatReel != null ? arrondi(r.coutAchatReel * part) : r.coutAchatReel, cotisations: arrondi(r.cotisations * part), impots: arrondi(r.impots * part), net: arrondi(r.net * part) };
}

// ─── Achat réel vs estimé ───────────────────────────────────────────────────────────────────────────────────
// Les deux montants sont en TTC : les prix d'achat du catalogue sont stockés TTC et, en franchise en base de TVA, la TVA payée au fournisseur
// n'est jamais récupérable (c'est la vraie dépense). Le chiffre d'affaires du devis n'a pas de TVA (art. 293 B), donc rien d'autre à convertir.
export interface ComparaisonAchat {
  estimeTtc: number; reelTtc: number;
  /** réel − estimé : positif = dépensé de plus que prévu. */
  ecart: number;
  /** écart rapporté à l'estimé, en % ; null si aucune estimation. */
  ecartPct: number | null;
  /** Effet sur la marge nette (€) : estimé − réel (négatif = marge plus faible que prévu). */
  effetMarge: number;
  /** Effet sur la marge en points du TTC du devis ; null si TTC inconnu. */
  effetMargePts: number | null;
}
export function comparerAchat(estimeTtc: number, reelTtc: number, ttcDevis: number): ComparaisonAchat {
  const est = arrondi(nombre(estimeTtc)), reel = arrondi(nombre(reelTtc));
  const ecart = arrondi(reel - est);
  return {
    estimeTtc: est, reelTtc: reel, ecart,
    ecartPct: est > 0 ? arrondi((ecart / est) * 100, 1) : null,
    effetMarge: arrondi(-ecart),
    effetMargePts: nombre(ttcDevis) > 0 ? arrondi((-ecart / nombre(ttcDevis)) * 100, 1) : null,
  };
}

export interface TarifHoraire { heures: number; brut: number; net: number }

/**
 * Ce que rapporte une heure de travail sur un devis.
 *   brut = (CA − matériel acheté) / heures      → avant cotisations et impôt
 *   net  = (CA − matériel − cotisations − IR) / heures → ce qui reste dans la poche
 * Le matériel est déduit dans les deux cas : c'est une avance de trésorerie, pas un revenu. Heures absentes ou nulles : null (jamais de division par 0).
 */
export function tarifHoraire(p: { ca: number; coutAchat: number; cotisations: number; impots: number; heures: number | null | undefined }): TarifHoraire | null {
  const h = Number(p.heures);
  if (!Number.isFinite(h) || h <= 0) return null;
  const apresMateriel = nombre(p.ca) - nombre(p.coutAchat);
  return { heures: arrondi(h, 2), brut: arrondi(apresMateriel / h), net: arrondi((apresMateriel - nombre(p.cotisations) - nombre(p.impots)) / h) };
}

const NOMS_MOIS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
/** « 2026-12 » → « Décembre 2026 ». Une valeur qui n'est pas de la forme AAAA-MM est renvoyée telle quelle. */
export function libelleMois(cle: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(cle);
  return m ? `${NOMS_MOIS[Number(m[2]) - 1]} ${m[1]}` : cle;
}


// ─── Détail des cotisations par facture (main d'œuvre / matériel) ───────────────────────────────────────────
export interface FactureDetail extends FactureRentab { id?: string | null; numero?: string | null }
export interface InfoDevisCotis { id: string; numero: string; objet: string; statut: string; ttc: number; ts: number; tm: number; mois: string }
export interface LigneCotisation {
  cle: string; mois: string; devisId: string; devisNumero: string; objet: string; factureNumero: string | null;
  /** Part TTC du devis couverte par cette facture (ou le devis entier pour la source « devis signés »). */
  montant: number;
  /** Main d'œuvre (service) et matériel, hors taxes, ramenés à la part couverte. */
  service: number; materiel: number;
  cotisService: number; cotisMateriau: number; cotisations: number;
}

/**
 * Cotisations sociales facture par facture : chaque facture retenue (selon la source) porte sa part du devis, qui se répartit entre
 * main d'œuvre (taux « service ») et matériel (taux « matériau »). Mêmes parts et mêmes taux que `partsParMois` + `analyserDevis` :
 * la somme des lignes d'un mois égale les cotisations affichées en carte.
 */
export function detailCotisations(source: SourceRentab, d: InfoDevisCotis, factures: FactureDetail[], taux: TauxRentabilite): LigneCotisation[] {
  const total = partCouverte(source, d.statut, d.ttc, factures);
  if (total == null) return [];
  const ligne = (cle: string, mois: string, factureNumero: string | null, part: number): LigneCotisation => {
    const service = d.ts * part, materiel = d.tm * part;
    const cs = service * taux.cotisService / 100, cm = materiel * taux.cotisMateriau / 100;
    return {
      cle, mois, devisId: d.id, devisNumero: d.numero, objet: d.objet, factureNumero, montant: arrondi(d.ttc * part),
      service: arrondi(service), materiel: arrondi(materiel), cotisService: arrondi(cs), cotisMateriau: arrondi(cm), cotisations: arrondi(cs + cm),
    };
  };
  if (source === "devis") return [ligne(`${d.id}-devis`, d.mois, null, 1)];
  const retenues = factures.filter(f => source === "payees" ? f.statut === "payee" : STATUTS_EMIS.includes(f.statut));
  const somme = retenues.reduce((a, f) => a + nombre(f.total_ttc), 0);
  return retenues.map((f, i) => {
    const mois = (source === "payees" ? moisDeDate(f.paye_le) ?? moisDeDate(f.date_emission) : moisDeDate(f.date_emission)) ?? d.mois;
    const part = somme > 0 ? total * nombre(f.total_ttc) / somme : total / retenues.length;
    return ligne(`${d.id}-${f.id ?? i}`, mois, f.numero ?? null, part);
  }).sort((a, b) => a.mois.localeCompare(b.mois));
}
