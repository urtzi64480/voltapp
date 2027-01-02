// src/lib/urssaf.ts
//
// Déclaration de chiffre d'affaires URSSAF (micro-entrepreneur), mois par mois. Module pur : aucune requête, testable.
// Base : le Livre des recettes (factures ENCAISSÉES, classées par date de paiement), donc exactement les mêmes montants que
// « Livre des recettes ». Deux montants à déclarer : prestations de services (main d'œuvre) et vente de marchandises (achat-revente).
// Les cotisations sont une ESTIMATION (taux du profil) : le montant exact est calculé par l'URSSAF.
import { arrondi2 } from "./utils";
import { MOIS, type LigneLivre } from "./export-comptable";
import type { TauxRentabilite } from "./rentabilite";

export type Rythme = "mensuel" | "trimestriel";

export interface MoisUrssaf {
  /** « AAAA-MM » */
  cle: string; mois: number; libelle: string;
  nb: number;
  /** À déclarer en « prestations de services » */
  service: number;
  /** À déclarer en « vente de marchandises » (achat-revente) */
  marchandises: number;
  total: number;
  cotisService: number; cotisMarchandises: number; cotisations: number;
  /** Factures encaissées ce mois-là. */
  lignes: LigneLivre[];
}

export interface DeclarationAnnuelle {
  annee: number;
  mois: MoisUrssaf[];
  total: Omit<MoisUrssaf, "cle" | "mois" | "libelle" | "lignes">;
}

const taux = (t: number) => (Number.isFinite(t) && t > 0 ? t : 0) / 100;

/** Les 12 mois de l'année (mois vides compris), avec cotisations estimées. Les lignes d'une autre année sont ignorées. */
export function declarationAnnuelle(lignes: LigneLivre[], annee: number, t: Pick<TauxRentabilite, "cotisService" | "cotisMateriau">): DeclarationAnnuelle {
  const mois: MoisUrssaf[] = MOIS.map((nom, i) => ({
    cle: `${annee}-${String(i + 1).padStart(2, "0")}`, mois: i + 1, libelle: `${nom} ${annee}`,
    nb: 0, service: 0, marchandises: 0, total: 0, cotisService: 0, cotisMarchandises: 0, cotisations: 0, lignes: [],
  }));
  lignes.forEach(l => {
    const m = mois.find(x => x.cle === l.cle);
    if (!m) return;
    m.nb += 1; m.service = arrondi2(m.service + l.service); m.marchandises = arrondi2(m.marchandises + l.materiau); m.lignes.push(l);
  });
  mois.forEach(m => {
    m.total = arrondi2(m.service + m.marchandises);
    m.cotisService = arrondi2(m.service * taux(t.cotisService));
    m.cotisMarchandises = arrondi2(m.marchandises * taux(t.cotisMateriau));
    m.cotisations = arrondi2(m.cotisService + m.cotisMarchandises);
  });
  const somme = (f: (m: MoisUrssaf) => number) => arrondi2(mois.reduce((a, m) => a + f(m), 0));
  return {
    annee, mois,
    total: {
      nb: mois.reduce((a, m) => a + m.nb, 0), service: somme(m => m.service), marchandises: somme(m => m.marchandises), total: somme(m => m.total),
      cotisService: somme(m => m.cotisService), cotisMarchandises: somme(m => m.cotisMarchandises), cotisations: somme(m => m.cotisations),
    },
  };
}

/** Regroupe les mois par trimestre (T1 à T4) pour une déclaration trimestrielle. */
export function parTrimestre(mois: MoisUrssaf[]): { trimestre: 1 | 2 | 3 | 4; libelle: string; nb: number; service: number; marchandises: number; total: number; cotisations: number }[] {
  return ([1, 2, 3, 4] as const).map(n => {
    const ms = mois.filter(m => Math.ceil(m.mois / 3) === n);
    const s = (f: (m: MoisUrssaf) => number) => arrondi2(ms.reduce((a, m) => a + f(m), 0));
    return { trimestre: n, libelle: `T${n} ${ms[0]?.cle.slice(0, 4) ?? ""}`.trim(), nb: ms.reduce((a, m) => a + m.nb, 0), service: s(m => m.service), marchandises: s(m => m.marchandises), total: s(m => m.total), cotisations: s(m => m.cotisations) };
  });
}

/**
 * Dernier jour pour déclarer la période : fin du mois qui suit le mois (déclaration mensuelle) ou le trimestre (déclaration trimestrielle).
 * Renvoie une date « AAAA-MM-JJ ». À confirmer sur autoentrepreneur.urssaf.fr (le calendrier peut évoluer).
 */
export function dateLimite(annee: number, mois: number, rythme: Rythme): string {
  const moisFin = rythme === "trimestriel" ? Math.ceil(mois / 3) * 3 : mois;
  const d = new Date(Date.UTC(annee, moisFin + 1, 0)); // dernier jour du mois suivant (mois JS 0-11 : moisFin + 1 = mois d'après, jour 0 = veille)
  return d.toISOString().slice(0, 10);
}

/** Mois à déclarer en priorité : le dernier mois entièrement écoulé qui a des encaissements, sinon null. */
export function moisADeclarer(d: DeclarationAnnuelle, aujourdhui: Date = new Date()): MoisUrssaf | null {
  const courant = d.annee === aujourdhui.getFullYear() ? aujourdhui.getMonth() + 1 : d.annee < aujourdhui.getFullYear() ? 13 : 0;
  const passes = d.mois.filter(m => m.mois < courant && m.nb > 0);
  return passes.length ? passes[passes.length - 1] : null;
}
