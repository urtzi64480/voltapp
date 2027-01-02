"use client";
// Déclaration URSSAF : pour chaque mois, ce qu'il faut déclarer en prestations de services et en vente de marchandises (achat-revente).
// Mêmes montants que le Livre des recettes (factures encaissées, à leur date de paiement). Calculs : src/lib/urssaf.ts (testé).
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Landmark, ChevronDown, ChevronUp, Copy, Check } from "lucide-react";
import Shell from "@/components/layout/Shell";
import { supabase } from "@/lib/supabase";
import { cn, fmt } from "@/lib/utils";
import { bornesPeriode, construireLivre, type FactureExport } from "@/lib/export-comptable";
import { tauxDepuisProfil, type TauxRentabilite, TAUX_PAR_DEFAUT } from "@/lib/rentabilite";
import { dateLimite, declarationAnnuelle, moisADeclarer, parTrimestre, type Rythme } from "@/lib/urssaf";

const frDate = (iso: string) => iso.split("-").reverse().join("/");
const virgule = (n: number) => n.toFixed(2).replace(".", ",");

function Copier({ valeur }: { valeur: number }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" aria-label={`Copier ${virgule(valeur)}`} className="ml-1.5 text-ink-400 hover:text-ink-700 align-middle"
      onClick={async () => { try { await navigator.clipboard.writeText(virgule(valeur)); setOk(true); window.setTimeout(() => setOk(false), 1500); } catch { /* presse-papiers indisponible */ } }}>
      {ok ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
    </button>
  );
}

export default function UrssafPage() {
  const now = new Date();
  const [annee, setAnnee] = useState(now.getFullYear());
  const [rythme, setRythme] = useState<Rythme>("mensuel");
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [factures, setFactures] = useState<FactureExport[] | null>(null);
  const [taux, setTaux] = useState<TauxRentabilite>(TAUX_PAR_DEFAUT);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    try { const r = localStorage.getItem("voltapp_urssaf_rythme"); if (r === "mensuel" || r === "trimestriel") setRythme(r); } catch { /* vue par défaut */ }
  }, []);
  const choisirRythme = (r: Rythme) => { setRythme(r); try { localStorage.setItem("voltapp_urssaf_rythme", r); } catch { /* facultatif */ } };

  useEffect(() => {
    let annule = false;
    setFactures(null); setErreur(null); setOuvert(null);
    const { debut, fin } = bornesPeriode({ type: "annee", annee });
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const [fR, pR] = await Promise.all([
        supabase.from("factures")
          .select("numero, objet, paye_le, total_service, total_materiau, total_ttc, client:clients(nom, prenom)")
          .eq("statut", "payee").gte("paye_le", debut).lt("paye_le", fin).order("paye_le"),
        user ? supabase.from("profil").select("*").eq("id", user.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      ]);
      if (annule) return;
      if (fR.error) { setErreur(fR.error.message); setFactures([]); return; }
      setFactures((fR.data ?? []) as unknown as FactureExport[]);
      setTaux(tauxDepuisProfil(pR.data as Record<string, number | null> | null));
    })().catch(e => { if (!annule) { setErreur(e instanceof Error ? e.message : "Chargement impossible"); setFactures([]); } });
    return () => { annule = true; };
  }, [annee]);

  const decl = useMemo(() => declarationAnnuelle(construireLivre(factures ?? []), annee, taux), [factures, annee, taux]);
  const prioritaire = useMemo(() => moisADeclarer(decl, new Date()), [decl]);
  const trimestres = useMemo(() => parTrimestre(decl.mois), [decl]);
  const annees = Array.from({ length: 6 }, (_, i) => now.getFullYear() - i);

  const Ligne = ({ libelle, nb, service, marchandises, total, cotisations, limite, cle, lignes }: {
    libelle: string; nb: number; service: number; marchandises: number; total: number; cotisations: number; limite: string; cle: string;
    lignes?: { numero: string; client: string; date: string; service: number; materiau: number; total: number }[];
  }) => {
    const vide = nb === 0, ouv = ouvert === cle;
    return (
      <div className={cn("card card-inner", vide && "opacity-60")}>
        <button type="button" className="w-full flex items-center justify-between gap-2 text-left" disabled={vide || !lignes} onClick={() => setOuvert(ouv ? null : cle)} aria-expanded={ouv}>
          <div>
            <div className="font-semibold text-ink-900">{libelle}</div>
            <div className="text-[11px] text-ink-500">{vide ? "Rien d'encaissé : déclare 0 €" : `${nb} facture${nb > 1 ? "s" : ""} encaissée${nb > 1 ? "s" : ""}`} · à déclarer avant le {frDate(limite)}</div>
          </div>
          {!vide && lignes && (ouv ? <ChevronUp size={16} className="text-ink-400" /> : <ChevronDown size={16} className="text-ink-400" />)}
        </button>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 mt-3 text-sm">
          <dt className="text-ink-600">Prestations de services</dt><dd className="text-right font-semibold">{fmt(service)}<Copier valeur={service} /></dd>
          <dt className="text-ink-600">Vente de marchandises</dt><dd className="text-right font-semibold">{fmt(marchandises)}<Copier valeur={marchandises} /></dd>
          <dt className="text-ink-900 font-semibold border-t border-ink-100 pt-1">Total</dt><dd className="text-right font-bold border-t border-ink-100 pt-1">{fmt(total)}</dd>
          <dt className="text-ink-500 text-xs">Cotisations estimées</dt><dd className="text-right text-xs text-ink-500">{fmt(cotisations)}</dd>
        </dl>
        {ouv && lignes && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-ink-500"><th className="py-1 pr-2">Facture</th><th className="pr-2">Payée le</th><th className="pr-2 text-right">Services</th><th className="pr-2 text-right">Marchandises</th><th className="text-right">Total</th></tr></thead>
              <tbody>{lignes.map(l => (
                <tr key={l.numero} className="border-t border-ink-100">
                  <td className="py-1 pr-2">{l.numero}{l.client ? <span className="text-ink-400"> · {l.client}</span> : null}</td>
                  <td className="pr-2">{frDate(l.date)}</td><td className="pr-2 text-right">{fmt(l.service)}</td><td className="pr-2 text-right">{fmt(l.materiau)}</td><td className="text-right font-medium">{fmt(l.total)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <Shell>
      <div className="max-w-3xl mx-auto p-4 md:p-8">
        <h1 className="font-display text-3xl text-ink-900 flex items-center gap-2"><Landmark size={26} /> Déclaration URSSAF</h1>
        <p className="text-ink-500 text-sm mt-1">Ce que tu dois déclarer chaque mois : services (main d&apos;œuvre) et achat-revente (matériel), d&apos;après tes factures encaissées.</p>

        <div className="card card-inner mt-5 flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="ur-an">Année</label>
            <select id="ur-an" className="input" value={annee} onChange={e => setAnnee(Number(e.target.value))}>{annees.map(a => <option key={a} value={a}>{a}</option>)}</select></div>
          <div><label className="label" htmlFor="ur-ry">Je déclare</label>
            <select id="ur-ry" className="input" value={rythme} onChange={e => choisirRythme(e.target.value as Rythme)}>
              <option value="mensuel">Chaque mois</option><option value="trimestriel">Chaque trimestre</option></select></div>
          <Link href="/export-comptable" className="btn-ghost text-sm ml-auto">Livre des recettes (CSV)</Link>
        </div>

        {erreur && <div className="card card-inner border-red-300 bg-red-50 mt-4 text-sm text-red-800" role="alert">Chargement impossible : {erreur}</div>}

        {factures === null ? <p className="text-sm text-ink-400 mt-5">Chargement…</p> : <>
          {prioritaire && rythme === "mensuel" && (
            <div className="card card-inner mt-4 border-ink-900 bg-ink-50">
              <div className="text-xs uppercase tracking-wide text-ink-500">À déclarer en priorité</div>
              <div className="font-semibold text-ink-900 mt-0.5">{prioritaire.libelle} · avant le {frDate(dateLimite(annee, prioritaire.mois, "mensuel"))}</div>
              <div className="text-sm text-ink-700 mt-1">Services <b>{fmt(prioritaire.service)}</b> · Marchandises <b>{fmt(prioritaire.marchandises)}</b></div>
            </div>
          )}

          <div className="grid gap-3 mt-4">
            {rythme === "mensuel"
              ? decl.mois.slice().reverse().map(m => (
                <Ligne key={m.cle} cle={m.cle} libelle={m.libelle} nb={m.nb} service={m.service} marchandises={m.marchandises} total={m.total} cotisations={m.cotisations}
                  limite={dateLimite(annee, m.mois, "mensuel")} lignes={m.lignes} />))
              : trimestres.slice().reverse().map(t => (
                <Ligne key={t.trimestre} cle={`T${t.trimestre}`} libelle={t.libelle} nb={t.nb} service={t.service} marchandises={t.marchandises} total={t.total} cotisations={t.cotisations}
                  limite={dateLimite(annee, t.trimestre * 3, "trimestriel")}
                  lignes={decl.mois.filter(m => Math.ceil(m.mois / 3) === t.trimestre).flatMap(m => m.lignes)} />))}
          </div>

          <div className="card card-inner mt-4 bg-ink-900 text-white">
            <div className="text-xs uppercase tracking-wide text-ink-300">Total {annee}</div>
            <div className="grid grid-cols-2 gap-x-4 text-sm mt-1">
              <span>Services</span><span className="text-right font-semibold">{fmt(decl.total.service)}</span>
              <span>Marchandises</span><span className="text-right font-semibold">{fmt(decl.total.marchandises)}</span>
              <span className="font-semibold">Chiffre d&apos;affaires</span><span className="text-right font-bold">{fmt(decl.total.total)}</span>
              <span className="text-ink-300 text-xs">Cotisations estimées</span><span className="text-right text-xs text-ink-300">{fmt(decl.total.cotisations)}</span>
            </div>
          </div>
        </>}

        <p className="text-[11px] text-ink-400 mt-3">
          Seules les factures « payées » comptent, à leur date de paiement (chiffre d&apos;affaires encaissé). Une remise est répartie au prorata entre services et marchandises.
          Les cotisations sont une estimation avec les taux de ton profil (Paramètres) : le montant exact est calculé par l&apos;URSSAF. Les dates limites sont indicatives : vérifie ton calendrier sur autoentrepreneur.urssaf.fr.
        </p>
      </div>
    </Shell>
  );
}
