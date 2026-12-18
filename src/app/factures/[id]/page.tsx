"use client";
import { Fragment, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { suffixeAleatoire } from "@/lib/stockage-chemin";
import { Facture, Profil } from "@/types";
import { verifierConformiteFacture } from "@/lib/facturx";
import { fmt, fmtDate, STATUT_LABELS, STATUT_COLORS, cn, dateLocale, echecSupabase } from "@/lib/utils";
import Shell from "@/components/layout/Shell";
import LigneImage from "@/components/devis/LigneImage";
import { supprimerAvecDependances } from "@/lib/suppression";
import { grouperParPoste, totalItems, trierParOrdre } from "@/lib/postes";
import { calculerRemiseFacture, libelleRemiseFacture, montantRemiseFacture, motifRemiseFacture, MOTIF_REMISE_MAX, nettoyerMotifRemise, totalAvantRemiseFacture, type TypeRemiseFacture } from "@/lib/remise-facture";
import { calculerBaisseService, factureAvecKit, ligneServiceModifiable, type LigneFacturePourBaisse } from "@/lib/facture-quantites";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, CheckCircle, Clock, Trash2, Plus, Save, X, AlertTriangle, Mail, FileCode, ShieldCheck, MessageSquare } from "lucide-react";
import { lienPartageFacture } from "@/lib/facture-partage";
import { CanalEnvoi, estIos, estMobile, lienMailto, lienSms, messageMail, messageSms, telephoneSms } from "@/lib/envoi-facture";

interface Apporteur {
  id: string;
  nom: string;
  entreprise?: string;
}

interface Acompte {
  id: string;
  facture_id: string;
  montant: number;
  date_versement: string;
  notes?: string;
  created_at: string;
}

type AcompteInputMode = "eur" | "pct";

function joursRetard(dateEcheance: string): number {
  const ech = new Date(dateEcheance);
  const now = new Date();
  const diff = Math.floor((now.getTime() - ech.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export default function FactureDetailPage({ params }: { params: { id: string } }) {
  const { id } = params;
  const router = useRouter();
  const [facture, setFacture] = useState<Facture | null>(null);
  const [apporteurs, setApporteurs] = useState<Apporteur[]>([]);
  const [apporteurId, setApporteurId] = useState("");
  const [savingApporteur, setSavingApporteur] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [acomptes, setAcomptes] = useState<Acompte[]>([]);
  const [showAcompteForm, setShowAcompteForm] = useState(false);
  const [acompteMode, setAcompteMode] = useState<AcompteInputMode>("eur");
  const [acompteValeur, setAcompteValeur] = useState("");
  const [acompteDate, setAcompteDate] = useState(dateLocale());
  const [acompteNotes, setAcompteNotes] = useState("");
  const [savingAcompte, setSavingAcompte] = useState(false);
  const [confirmDeleteAcompte, setConfirmDeleteAcompte] = useState<string | null>(null);
  const [devisAssocie, setDevisAssocie] = useState<{ id: string; numero: string; statut: string } | null>(null);
  const [sendingRelance, setSendingRelance] = useState(false);
  const [choixEnvoi, setChoixEnvoi] = useState(false);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const [profil, setProfil] = useState<Profil | null>(null);
  const [remiseType, setRemiseType] = useState<TypeRemiseFacture>("pct");
  const [remiseValeur, setRemiseValeur] = useState("");
  const [remiseMotif, setRemiseMotif] = useState("");
  const [savingRemise, setSavingRemise] = useState(false);
  // Baisse des quantités de service (ex. 4 h prévues, 3 h facturées) : saisie, puis confirmation.
  const [baisse, setBaisse] = useState<{ etape: "saisie" | "confirmation"; saisies: Record<string, string> } | null>(null);
  const [savingBaisse, setSavingBaisse] = useState(false);

  useEffect(() => {
    supabase.from("factures").select("devis_id").eq("id", id).single()
      .then(({ data: f }) => {
        if ((f as any)?.devis_id) {
          supabase.from("devis").select("id, numero, statut").eq("id", (f as any).devis_id).single()
            .then(({ data: d }) => { if (d) setDevisAssocie(d as any); });
        }
      });

    Promise.all([
      supabase.from("factures").select("*, client:clients(*), lignes:facture_lignes(*)").eq("id", id).single()
        .then(async (res) => {
          // Les lignes de facture ne gardent pas la part service des kits : on la relit sur le devis d'origine.
          // (si la lecture échoue : les lignes sont marquées « kit inconnu » et restent non modifiables)
          const f = res.data as any;
          if (f?.devis_id && Array.isArray(f.lignes) && f.lignes.length > 0) {
            try {
              const { data: dl } = await supabase.from("devis_lignes").select("nom, quantite, prix_unitaire, kit_ratio_service").eq("devis_id", f.devis_id);
              const cle = (n: unknown, q: unknown, p: unknown) => `${n}|${Number(q)}|${Number(p)}`;
              const ratios = new Map<string, number>();
              for (const d of (dl ?? []) as { nom: string; quantite: number; prix_unitaire: number; kit_ratio_service: number | null }[]) {
                if (d.kit_ratio_service != null) ratios.set(cle(d.nom, d.quantite, d.prix_unitaire), Number(d.kit_ratio_service));
              }
              if (ratios.size > 0) f.lignes = f.lignes.map((l: any) => { const r = ratios.get(cle(l.nom, l.quantite, l.prix_unitaire)); return r !== undefined ? { ...l, kit_ratio_service: r } : l; });
            } catch {
              // Devis d'origine illisible : on ne sait pas quelles lignes sont des kits → aucune n'est modifiable (jamais de total faux).
              f.lignes = f.lignes.map((l: any) => ({ ...l, kit_inconnu: true }));
            }
          }
          return res;
        }),
      supabase.from("apporteurs").select("id,nom,entreprise").eq("actif", true).order("nom"),
      supabase.from("acomptes").select("*").eq("facture_id", id).order("date_versement"),
      supabase.auth.getSession().then(async ({ data: { session } }) => session ? await supabase.from("profil").select("*").eq("id", session.user.id).maybeSingle() : { data: null }),
    ]).then(([{ data: f }, { data: ap }, { data: ac }, { data: pr }]) => {
      setFacture(f as any);
      // Arrivée depuis la création de la facture (?ajuster=1) : on propose tout de suite de facturer moins que prévu.
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.get("ajuster") === "1") {
          url.searchParams.delete("ajuster");
          window.history.replaceState(null, "", url.pathname + url.search);   // un rechargement ne rouvre pas la fenêtre
          const lg = ((f as any)?.lignes ?? []) as LigneFacturePourBaisse[];
          if ((f as any)?.statut === "a_envoyer" && lg.some(ligneServiceModifiable) && !factureAvecKit(lg)) setBaisse({ etape: "saisie", saisies: {} });
        }
      } catch { /* adresse illisible : la proposition reste disponible dans le bloc « Quantités de service » */ }
      if ((f as any)?.remise_facture_type && ((f as any).remise_facture_valeur ?? 0) > 0) {
        setRemiseType((f as any).remise_facture_type);
        setRemiseValeur(String((f as any).remise_facture_valeur));
        setRemiseMotif((f as any).remise_facture_motif ?? "");
      }
      setProfil((pr as Profil) ?? null);
      setApporteurs(ap ?? []);
      setApporteurId((f as any)?.apporteur_id ?? "");
      setAcomptes(ac ?? []);
    });
  }, [id]);

  function montantFromValeur(valeur: string, mode: AcompteInputMode, total: number): number {
    const v = parseFloat(valeur) || 0;
    if (mode === "pct") return Math.round(total * v / 100 * 100) / 100;
    return v;
  }

  function pctFromMontant(montant: number, total: number): number {
    if (total <= 0) return 0;
    return Math.round(montant / total * 1000) / 10;
  }

  const totalAcomptes = acomptes.reduce((a, ac) => a + ac.montant, 0);
  const soldeRestant = (facture?.total_ttc ?? 0) - totalAcomptes;

  const montantSaisi = facture ? montantFromValeur(acompteValeur, acompteMode, facture.total_ttc) : 0;
  const pctSaisi = facture && montantSaisi > 0 ? pctFromMontant(montantSaisi, facture.total_ttc) : 0;

  // Remise sur la facture, avant envoi : recalculée TOUJOURS depuis les totaux de base (service + matériaux), jamais depuis total_ttc,
  // pour que la modifier plusieurs fois ou la retirer ne dérive pas. Uniquement tant que la facture est « à envoyer ».
  async function enregistrerRemise(retirer = false) {
    if (!facture || facture.statut !== "a_envoyer") return;
    const base = totalAvantRemiseFacture(facture);
    const { montant, valeurRetenue, totalTtc } = retirer
      ? { montant: 0, valeurRetenue: 0, totalTtc: base }
      : calculerRemiseFacture(base, remiseType, parseFloat(remiseValeur.replace(",", ".")));
    if (totalTtc < totalAcomptes - 0.01) {
      alert(`Cette remise ramènerait la facture à ${fmt(totalTtc)}, sous le total des acomptes déjà versés (${fmt(totalAcomptes)}). Supprime ou réduis d'abord un acompte.`);
      return;
    }
    setSavingRemise(true);
    const maj = {
      total_ttc: totalTtc,
      remise_facture_type: montant > 0 ? remiseType : null,
      remise_facture_valeur: montant > 0 ? valeurRetenue : 0,
      remise_facture_montant: montant,
      remise_facture_motif: montant > 0 ? (nettoyerMotifRemise(remiseMotif) || null) : null,
    };
    // .eq("statut", "a_envoyer") : jamais de modification d'une facture déjà envoyée (modifiée depuis un autre onglet, par exemple).
    const { data, error } = await supabase.from("factures").update(maj).eq("id", id).eq("statut", "a_envoyer").select("id");
    setSavingRemise(false);
    if (echecSupabase(error, "Enregistrement de la remise (les migrations 010_remise_facture.sql et 011_remise_facture_motif.sql sont-elles appliquées ?)")) return;
    if (!data || data.length === 0) { alert("Cette facture n'est plus « à envoyer » : sa remise ne peut plus être modifiée."); return; }
    setFacture(f => f ? { ...f, ...maj } : f);
    if (montant === 0) { setRemiseValeur(""); setRemiseMotif(""); }
    else { setRemiseValeur(String(valeurRetenue)); setRemiseMotif(nettoyerMotifRemise(remiseMotif)); }
  }

  async function enregistrerBaisse() {
    if (!facture || !baisse || savingBaisse) return;
    const toutes = (facture.lignes ?? []) as unknown as LigneFacturePourBaisse[];
    const saisies: Record<string, number> = {};
    for (const l of toutes.filter(ligneServiceModifiable)) {
      const v = parseFloat((baisse.saisies[l.id] ?? "").replace(",", "."));
      if (Number.isFinite(v)) saisies[l.id] = v;
    }
    const res = calculerBaisseService(facture, toutes, saisies);
    if (!res.ok) { alert(res.erreur ?? "Modification impossible."); return; }
    if (res.totalTtc < totalAcomptes - 0.01) {
      alert(`Le nouveau total (${fmt(res.totalTtc)}) serait inférieur aux acomptes déjà versés (${fmt(totalAcomptes)}). Supprime ou réduis d'abord un acompte.`);
      return;
    }
    setSavingBaisse(true);
    const faites: { id: string; ancienne: number }[] = [];
    const annuler = async () => { for (const f of faites) await supabase.from("facture_lignes").update({ quantite: f.ancienne }).eq("id", f.id); };
    try {
      // Revérifie que la facture est toujours « à envoyer » (modifiée depuis un autre onglet, par exemple).
      const { data: etat, error: errEtat } = await supabase.from("factures").select("statut").eq("id", id).single();
      if (echecSupabase(errEtat, "Vérification de la facture")) return;
      if ((etat as { statut?: string } | null)?.statut !== "a_envoyer") { alert("Cette facture n'est plus « à envoyer » : ses quantités ne peuvent plus être modifiées."); return; }
      for (const l of res.lignes) {
        const { error } = await supabase.from("facture_lignes").update({ quantite: l.nouvelle }).eq("id", l.id);
        if (echecSupabase(error, `Modification de « ${l.nom} »`)) { await annuler(); return; }
        faites.push({ id: l.id, ancienne: l.ancienne });
      }
      const maj = {
        total_service: res.totalService, total_ttc: res.totalTtc,
        remise_facture_type: res.remise.montant > 0 ? res.remise.type : null,
        remise_facture_valeur: res.remise.montant > 0 ? res.remise.valeur : 0,
        remise_facture_montant: res.remise.montant,
        ...(res.remise.montant > 0 ? {} : { remise_facture_motif: null }),
      };
      const { data, error } = await supabase.from("factures").update(maj).eq("id", id).eq("statut", "a_envoyer").select("id");
      if (echecSupabase(error, "Enregistrement des nouveaux totaux") || !data || data.length === 0) { await annuler(); return; }
      setFacture(f => f ? { ...f, ...maj, lignes: (f.lignes ?? []).map(l => { const m = res.lignes.find(x => x.id === (l as unknown as { id: string }).id); return m ? { ...l, quantite: m.nouvelle } : l; }) } as Facture : f);
      if (res.remise.montant > 0) setRemiseValeur(String(res.remise.valeur)); else { setRemiseValeur(""); setRemiseMotif(""); }
      setBaisse(null);
    } finally { setSavingBaisse(false); }
  }

  async function saveApporteur() {
    setSavingApporteur(true);
    const { error } = await supabase.from("factures").update({ apporteur_id: apporteurId || null }).eq("id", id);
    echecSupabase(error, "Enregistrement de l'apporteur");
    setSavingApporteur(false);
  }

  async function marquerPayee() {
    const payeLe = new Date().toISOString();
    const { error } = await supabase.from("factures").update({ statut: "payee", paye_le: payeLe }).eq("id", id);
    if (echecSupabase(error, "Marquage de la facture comme payée")) return;
    setFacture(f => f ? { ...f, statut: "payee", paye_le: payeLe } : f);
  }

  async function marquerEnvoyeeEtEnvoyer(canal: CanalEnvoi) {
    if (!facture || envoiEnCours) return;
    setEnvoiEnCours(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: p } = await supabase.from("profil").select("*").eq("id", user.id).single();
      const { genPDFFactureBlob } = await import("@/lib/pdf");
      const blob = await genPDFFactureBlob(
        facture,
        p ?? { id: user.id, prefixe_devis: "DEV", prefixe_facture: "FAC", compteur_devis: 0, compteur_facture: 0, mention_tva: "TVA non applicable — Art. 293 B du CGI", conditions_paiement: "Paiement à réception", taux_horaire: 55, created_at: "", updated_at: "" },
        acomptes,
      );
      const fileName = `${user.id}/factures/${facture.numero}-${suffixeAleatoire()}.pdf`;
      const { error: uploadError } = await supabase.storage
        .from("documents")
        .upload(fileName, blob, { contentType: "application/pdf", upsert: true });
      if (uploadError) throw uploadError;
      const { data: urlData } = supabase.storage.from("documents").getPublicUrl(fileName);
      const pdfUrl = urlData.publicUrl;
      const { error: errStatut } = await supabase.from("factures").update({ statut: "envoyee" }).eq("id", id);
      if (echecSupabase(errStatut, "Passage de la facture au statut envoyée")) return;
      setFacture(f => f ? { ...f, statut: "envoyee" } : f);
      const client = facture.client as any;
      const msg = { prenom: client?.prenom, numero: facture.numero, totalTtc: facture.total_ttc, url: pdfUrl };
      if (canal === "sms") {
        // SMS : lien vers la page Elektron (logo en aperçu + bouton PDF), comme le lien de signature d'un devis ; à défaut, le PDF direct.
        const lienPage = lienPartageFacture(window.location.origin, fileName) ?? pdfUrl;
        window.location.href = lienSms(telephoneSms(client?.telephone), messageSms({ ...msg, url: lienPage }), estIos(navigator.userAgent));
      } else {
        const { objet, corps } = messageMail(msg);
        window.open(lienMailto(client?.email ?? "", objet, corps));
      }
    } catch (err) {
      console.error("Erreur envoi facture:", err);
      const { error: errStatut } = await supabase.from("factures").update({ statut: "envoyee" }).eq("id", id);
      if (echecSupabase(errStatut, "Passage de la facture au statut envoyée")) return;
      setFacture(f => f ? { ...f, statut: "envoyee" } : f);
      alert("Le lien de la facture n'a pas pu être préparé : le message n'a pas été ouvert. La facture est marquée « envoyée » : envoie-la toi-même (bouton PDF).");
    } finally { setEnvoiEnCours(false); }
  }

  async function envoyerRelance() {
    if (!facture) return;
    setSendingRelance(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: p } = await supabase.from("profil").select("*").eq("id", user.id).single();
      const { genPDFFactureBlob } = await import("@/lib/pdf");
      const blob = await genPDFFactureBlob(
        facture,
        p ?? { id: user.id, prefixe_devis: "DEV", prefixe_facture: "FAC", compteur_devis: 0, compteur_facture: 0, mention_tva: "TVA non applicable — Art. 293 B du CGI", conditions_paiement: "Paiement à réception", taux_horaire: 55, created_at: "", updated_at: "" },
        acomptes,
      );
      const fileName = `${user.id}/factures/${facture.numero}-${suffixeAleatoire()}.pdf`;
      const { error: errUpload } = await supabase.storage.from("documents").upload(fileName, blob, { contentType: "application/pdf", upsert: true });
      if (errUpload) throw errUpload;   // pas de mail de relance avec un lien mort
      const { data: urlData } = supabase.storage.from("documents").getPublicUrl(fileName);
      const pdfUrl = urlData.publicUrl;
      const client = facture.client as any;
      const email = client?.email ?? "";
      const prenom = client?.prenom ?? "";
      const retard = facture.date_echeance ? joursRetard(facture.date_echeance) : 0;
      const montantDu = soldeRestant > 0 ? soldeRestant : facture.total_ttc;
      const objet = encodeURIComponent(`Relance — Facture ${facture.numero} en attente de règlement`);
      const corps = encodeURIComponent(
        `Bonjour ${prenom},\n\nSauf erreur de ma part, la facture ${facture.numero} d'un montant de ${montantDu.toFixed(2).replace(".", ",")} € reste impayée${retard > 0 ? ` depuis ${retard} jour${retard > 1 ? "s" : ""}` : ""}.\n\nJe me permets de vous en rappeler le règlement dans les meilleurs délais.\n\n👉 Consulter la facture : ${pdfUrl}\n\nCordialement`
      );
      window.open(`mailto:${email}?subject=${objet}&body=${corps}`);
    } catch (err) {
      console.error("Erreur relance:", err);
      alert("Impossible de préparer la relance (PDF non envoyé au stockage). Réessaie.");
    }
    setSendingRelance(false);
  }

  async function marquerRelance() {
    const { error } = await supabase.from("factures").update({ statut: "relance" }).eq("id", id);
    if (echecSupabase(error, "Passage de la facture au statut relance")) return;
    setFacture(f => f ? { ...f, statut: "relance" } : f);
  }

  function supabaseSupprimer() {
    return supprimerAvecDependances("factures", id, [
      { table: "acomptes", colonne: "facture_id" },
      { table: "facture_lignes", colonne: "facture_id" },
    ]);
  }

  async function deleteFacture() {
    const error = await supabaseSupprimer();
    if (echecSupabase(error, "Suppression de la facture")) return;
    router.push("/factures");
  }

  async function ajouterAcompte() {
    if (!facture || !acompteValeur) return;
    const montant = montantFromValeur(acompteValeur, acompteMode, facture.total_ttc);
    if (montant <= 0) return;
    if (montant > soldeRestant + 0.01) {
      alert("Le montant dépasse le solde restant (" + fmt(soldeRestant) + ")");
      return;
    }
    setSavingAcompte(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setSavingAcompte(false); return; }
    const { data, error: errAcompte } = await supabase.from("acomptes").insert({
      facture_id: id,
      user_id: user.id,
      montant,
      date_versement: acompteDate,
      notes: acompteNotes || null,
    }).select().single();
    if (echecSupabase(errAcompte, "Enregistrement de l'acompte")) { setSavingAcompte(false); return; }
    if (data) {
      const newList = [...acomptes, data as Acompte].sort((a, b) => a.date_versement.localeCompare(b.date_versement));
      setAcomptes(newList);
      const nouveauSolde = soldeRestant - montant;
      if (nouveauSolde <= 0.01 && facture.statut !== "payee") {
        const payeLe = new Date().toISOString();
        const { error: errPaye } = await supabase.from("factures").update({ statut: "payee", paye_le: payeLe }).eq("id", id);
        if (!echecSupabase(errPaye, "Passage de la facture au statut payée")) {
          setFacture(f => f ? { ...f, statut: "payee", paye_le: payeLe } : f);
        }
      }
    }
    setAcompteValeur(""); setAcompteNotes(""); setAcompteDate(dateLocale());
    setShowAcompteForm(false);
    setSavingAcompte(false);
  }

  async function supprimerAcompte(acId: string) {
    const { error } = await supabase.from("acomptes").delete().eq("id", acId);
    if (echecSupabase(error, "Suppression de l'acompte")) return;
    setAcomptes(prev => prev.filter(a => a.id !== acId));
    setConfirmDeleteAcompte(null);
  }

  async function dl() {
    if (!facture) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data: p } = await supabase.from("profil").select("*").eq("id", user.id).single();
    const { genPDFFacture } = await import("@/lib/pdf");
    await genPDFFacture(
      facture,
      p ?? { id: user.id, prefixe_devis: "DEV", prefixe_facture: "FAC", compteur_devis: 0, compteur_facture: 0, mention_tva: "TVA non applicable — Art. 293 B du CGI", conditions_paiement: "Paiement à réception", taux_horaire: 55, created_at: "", updated_at: "" },
      acomptes,
    );
  }

  async function dlXml() {
    if (!facture) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data: p } = await supabase.from("profil").select("*").eq("id", user.id).single();
    const { genXMLFacture } = await import("@/lib/pdf");
    await genXMLFacture(
      facture,
      p ?? { id: user.id, prefixe_devis: "DEV", prefixe_facture: "FAC", compteur_devis: 0, compteur_facture: 0, mention_tva: "TVA non applicable — Art. 293 B du CGI", conditions_paiement: "Paiement à réception", taux_horaire: 55 },
      acomptes,
    );
  }

  if (!facture) return <Shell><div className="p-8 text-center text-ink-400">Chargement…</div></Shell>;

  const lignes = trierParOrdre((facture.lignes ?? []) as any[]);
  const blocs = grouperParPoste(lignes);
  const aDesPostes = blocs.some(b => b.poste !== null);
  const client = facture.client as any;
  const apporteurActuel = apporteurs.find(a => a.id === apporteurId);

  const lignesSBrut = lignes.filter((l: any) => l.type_branche === "service").reduce((a: number, l: any) => a + l.prix_unitaire * l.quantite, 0);
  const lignesMBrut = lignes.filter((l: any) => l.type_branche === "materiau").reduce((a: number, l: any) => a + l.prix_unitaire * l.quantite, 0);
  const remiseFideliteEur = facture.remise_fidelite_pct
    ? Math.round(facture.total_service / (1 - facture.remise_fidelite_pct / 100) * facture.remise_fidelite_pct / 100 * 100) / 100 : 0;
  const remiseS = (facture as any).remise_valeur > 0.01 ? Math.max(0, Math.round((lignesSBrut - facture.total_service - remiseFideliteEur) * 100) / 100) : 0;
  const remiseM = (facture as any).remise_valeur > 0.01 ? Math.max(0, Math.round((lignesMBrut - facture.total_materiau) * 100) / 100) : 0;
  const hasRemise = remiseS > 0.01 || remiseM > 0.01;
  const remiseFactureEur = montantRemiseFacture(facture);
  const baseRemise = totalAvantRemiseFacture(facture);
  const apercuRemise = calculerRemiseFacture(baseRemise, remiseType, parseFloat(remiseValeur.replace(",", ".")));

  const conformite = verifierConformiteFacture(facture, profil);

  const retardJours = facture.date_echeance ? joursRetard(facture.date_echeance) : 0;
  const estEnRetard = (facture.statut === "envoyee" || facture.statut === "relance") && retardJours > 15;

  return (
    <Shell>
      <div className="p-4 md:p-8 max-w-3xl mx-auto">

        {baisse && (() => {
          const toutes = (facture.lignes ?? []) as unknown as LigneFacturePourBaisse[];
          const modifiables = trierParOrdre(toutes as any[]).filter(ligneServiceModifiable) as unknown as LigneFacturePourBaisse[];
          const saisies: Record<string, number> = {};
          modifiables.forEach(l => { const v = parseFloat((baisse.saisies[l.id] ?? "").replace(",", ".")); if (Number.isFinite(v)) saisies[l.id] = v; });
          const res = calculerBaisseService(facture, toutes, saisies);
          const sousAcomptes = res.ok && res.totalTtc < totalAcomptes - 0.01;
          const erreur = !res.ok ? (Object.keys(saisies).length > 0 && modifiables.some(l => saisies[l.id] !== undefined && saisies[l.id] !== l.quantite) ? res.erreur : null) : sousAcomptes ? `Le nouveau total serait inférieur aux acomptes déjà versés (${fmt(totalAcomptes)}).` : null;
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4 overscroll-contain" role="dialog" aria-modal="true" aria-label="Modifier les quantités de service">
              <div className="bg-white rounded-2xl p-4 sm:p-6 max-w-md w-full shadow-2xl max-h-[88vh] max-h-[88dvh] overflow-y-auto overscroll-contain">
                {baisse.etape === "saisie" ? (
                  <>
                    <h3 className="font-semibold text-ink-900 text-lg mb-1">Modifier les heures de main-d&apos;œuvre</h3>
                    <p className="text-sm text-ink-500 mb-4">Change les quantités à la baisse (ex. 4 h → 3 h), ou garde la facture identique au devis. Main-d&apos;œuvre et services uniquement : les matériaux ne changent pas.</p>
                    <div className="space-y-3 mb-4">
                      {modifiables.map(l => (
                        <div key={l.id}>
                          <label className="label" htmlFor={`q-${l.id}`}>{l.nom} <span className="text-ink-400 font-normal">· {fmt(l.prix_unitaire)} / {l.unite || "unité"} · prévu : {l.quantite}</span></label>
                          <input id={`q-${l.id}`} type="number" inputMode="decimal" className="input !text-base sm:!text-sm" onFocus={e => e.currentTarget.select()} min="0.01" max={l.quantite} step="any"
                            value={baisse.saisies[l.id] ?? String(l.quantite)}
                            onChange={e => setBaisse(b => b ? { ...b, saisies: { ...b.saisies, [l.id]: e.target.value } } : b)} />
                        </div>
                      ))}
                    </div>
                    {res.ok && !sousAcomptes && (
                      <div className="rounded-xl bg-ink-50 px-3 py-2.5 text-sm mb-3 flex justify-between">
                        <span className="text-ink-500">Nouveau total TTC</span>
                        <span><span className="text-ink-400 line-through mr-2">{fmt(facture.total_ttc)}</span><strong>{fmt(res.totalTtc)}</strong></span>
                      </div>
                    )}
                    {erreur && <p className="text-sm text-red-600 mb-3" role="alert">{erreur}</p>}
                    <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-3">
                      <button onClick={() => setBaisse(null)} className="btn-ghost flex-1 justify-center">Garder comme le devis</button>
                      <button onClick={() => setBaisse(b => b ? { ...b, etape: "confirmation" } : b)} disabled={!res.ok || sousAcomptes} className="btn-volt flex-1 justify-center disabled:opacity-50">Continuer</button>
                    </div>
                  </>
                ) : (
                  <>
                    <h3 className="font-semibold text-ink-900 text-lg mb-2">Confirmer la modification ?</h3>
                    <ul className="text-sm text-ink-700 space-y-1 mb-3">
                      {res.lignes.map(l => <li key={l.id}><strong>{l.nom}</strong> : {l.ancienne} → <strong>{l.nouvelle}</strong> {l.unite}</li>)}
                    </ul>
                    <div className="rounded-xl bg-ink-50 px-3 py-2.5 text-sm mb-3 space-y-1">
                      <div className="flex justify-between"><span className="text-ink-500">Service</span><span>{fmt(facture.total_service)} → <strong>{fmt(res.totalService)}</strong></span></div>
                      <div className="flex justify-between"><span className="text-ink-500">Total TTC</span><span>{fmt(facture.total_ttc)} → <strong>{fmt(res.totalTtc)}</strong></span></div>
                    </div>
                    <p className="text-xs text-ink-500 mb-4">Les quantités ne pourront plus être remontées depuis la facture (uniquement diminuées). Le devis d&apos;origine n&apos;est pas modifié.</p>
                    <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-3">
                      <button onClick={() => setBaisse(b => b ? { ...b, etape: "saisie" } : b)} disabled={savingBaisse} className="btn-ghost flex-1 justify-center">Retour</button>
                      <button onClick={() => void enregistrerBaisse()} disabled={savingBaisse || !res.ok || sousAcomptes} className="btn-volt flex-1 justify-center disabled:opacity-50">{savingBaisse ? "Enregistrement…" : "Confirmer"}</button>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })()}

        {confirmDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl">
              <h3 className="font-semibold text-ink-900 text-lg mb-2">Supprimer cette facture ?</h3>
              <p className="text-sm text-ink-500 mb-5">Cette action est irréversible. La facture <strong>{facture.numero}</strong> et ses acomptes seront définitivement supprimés.</p>
              <div className="flex gap-3">
                <button onClick={() => setConfirmDelete(false)} className="btn-ghost flex-1 justify-center">Annuler</button>
                <button onClick={deleteFacture} className="flex-1 flex items-center justify-center gap-2 bg-red-500 hover:bg-red-600 text-white font-semibold rounded-xl px-4 py-2.5 text-sm transition-colors">
                  <Trash2 size={14} /> Supprimer
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmDeleteAcompte && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl">
              <h3 className="font-semibold text-ink-900 text-lg mb-2">Supprimer cet acompte ?</h3>
              <p className="text-sm text-ink-500 mb-5">Le versement sera retiré de l'historique.</p>
              <div className="flex gap-3">
                <button onClick={() => setConfirmDeleteAcompte(null)} className="btn-ghost flex-1 justify-center">Annuler</button>
                <button onClick={() => supprimerAcompte(confirmDeleteAcompte)} className="flex-1 flex items-center justify-center gap-2 bg-red-500 hover:bg-red-600 text-white font-semibold rounded-xl px-4 py-2.5 text-sm transition-colors">
                  <Trash2 size={14} /> Supprimer
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-3 mb-6">
          <Link href="/factures" className="btn-ghost !px-2.5 !py-2"><ArrowLeft size={16} /></Link>
          <h1 className="font-display text-2xl flex-1">{facture.numero}</h1>
          <span className={cn("badge", STATUT_COLORS[facture.statut])}>{STATUT_LABELS[facture.statut]}</span>
          <button onClick={() => setConfirmDelete(true)} className="btn-ghost !px-2.5 !py-2 text-red-400 hover:text-red-600 hover:bg-red-50">
            <Trash2 size={16} />
          </button>
        </div>

        {estEnRetard && (
          <div className="flex items-center gap-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm mb-4">
            <AlertTriangle size={16} className="shrink-0" />
            <p>Cette facture est en retard de <strong>{retardJours} jours</strong> — montant dû : <strong>{fmt(soldeRestant > 0 ? soldeRestant : facture.total_ttc)}</strong></p>
          </div>
        )}

        <div className="card card-inner mb-4 flex flex-wrap gap-4 text-sm">
          {client && <div><p className="label">Client</p><p className="font-semibold">{client.prenom ? `${client.prenom} ${client.nom}` : client.nom}</p></div>}
          <div><p className="label">Date</p><p>{fmtDate(facture.date_emission)}</p></div>
          {facture.date_echeance && <div><p className="label">Échéance</p><p className={retardJours > 15 && facture.statut !== "payee" ? "text-red-600 font-semibold" : ""}>{fmtDate(facture.date_echeance)}{retardJours > 0 && facture.statut !== "payee" ? ` (+${retardJours}j)` : ""}</p></div>}
          {facture.paye_le && <div><p className="label">Payée le</p><p className="text-emerald-600 font-semibold">{fmtDate(facture.paye_le)}</p></div>}
          {facture.moyen_paiement && <div><p className="label">Moyen</p><p>{facture.moyen_paiement}</p></div>}
          {facture.remise_fidelite_pct && <div><p className="label">Remise fidélité</p><p className="text-emerald-600 font-semibold">🎁 {facture.remise_fidelite_pct}% service</p></div>}
        </div>

        {devisAssocie && (
          <div className="card card-inner mb-4 flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-volt-100 flex items-center justify-center shrink-0">
              <Download size={16} className="text-volt-700" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs text-ink-400">Devis d'origine</p>
              <p className="font-semibold text-ink-900 text-sm">{devisAssocie.numero}</p>
            </div>
            <Link href={`/devis/${devisAssocie.id}`} className="btn-ghost !px-3 text-xs shrink-0">Voir →</Link>
          </div>
        )}

        {apporteurs.length > 0 && (
          <div className="card card-inner mb-4">
            <p className="label mb-2">Apporteur d'affaires <span className="text-ink-300 font-normal">(usage interne — n'apparaît pas sur le PDF)</span></p>
            <div className="flex gap-2">
              <select className="input flex-1" value={apporteurId} onChange={e => setApporteurId(e.target.value)}>
                <option value="">— Aucun apporteur —</option>
                {apporteurs.map(a => (
                  <option key={a.id} value={a.id}>{a.nom}{a.entreprise ? ` — ${a.entreprise}` : ""}</option>
                ))}
              </select>
              <button onClick={saveApporteur} disabled={savingApporteur} className="btn-ghost text-sm shrink-0">
                {savingApporteur ? "…" : "Enregistrer"}
              </button>
            </div>
            {apporteurActuel && (
              <p className="text-xs text-ink-400 mt-1.5">Commission calculée dans le CRM → Commissions apporteurs</p>
            )}
          </div>
        )}

        {facture.statut === "a_envoyer" && lignes.some(ligneServiceModifiable) && !factureAvecKit(lignes as any[]) && (
          <button onClick={() => setBaisse({ etape: "saisie", saisies: {} })} className="btn-volt w-full justify-center mb-3">
            Modifier les heures de main-d&apos;œuvre
          </button>
        )}
        {facture.statut !== "a_envoyer" && (
          <p className="text-xs text-ink-400 mb-3">Les quantités ne sont modifiables que tant que la facture est « À envoyer » (ici : {STATUT_LABELS[facture.statut] ?? facture.statut}).</p>
        )}

        <div className="card card-inner mb-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-100 text-xs text-ink-400">
                <th className="text-left pb-2">Désignation</th>
                <th className="text-right pb-2">Qté</th>
                <th className="text-right pb-2">P.U.</th>
                <th className="text-right pb-2">Total</th>
              </tr>
            </thead>
            <tbody>
              {blocs.map((b, bi) => (
                <Fragment key={b.poste ?? "__hors_poste"}>
                  {aDesPostes && (
                    <tr className={cn("border-b border-ink-100", bi % 2 === 1 ? "bg-ink-100" : "bg-white")}>
                      <td colSpan={3} className="py-2 px-2 text-xs font-semibold uppercase tracking-wide text-ink-700">{b.poste ?? "Autres prestations"}</td>
                      <td className="py-2 text-right text-xs font-semibold text-ink-900">{fmt(totalItems(b.items))}</td>
                    </tr>
                  )}
                  {b.items.map(({ l }, k) => (
                    <tr key={k} className={cn("border-b border-ink-50", aDesPostes && bi % 2 === 1 && "bg-ink-100")}>
                      <td className="py-2.5 pr-2">
                        <span className={cn("badge text-xs mr-1.5", l.type_branche === "service" ? "bg-volt-100 text-volt-700" : "bg-emerald-100 text-emerald-700")}>
                          {l.type_branche === "service" ? "S" : "M"}
                        </span>
                        <LigneImage url={(l as any).image_url} taille={28} className="inline-block align-middle mr-2" /><span className="font-medium">{l.nom}</span>
                        {l.kit_description && (
                          <p className="text-xs text-ink-400 italic mt-0.5 ml-6">{l.kit_description}</p>
                        )}
                      </td>
                      <td className="py-2.5 text-right">{l.quantite}</td>
                      <td className="py-2.5 text-right text-ink-500">{fmt(l.prix_unitaire)}</td>
                      <td className="py-2.5 text-right font-semibold">{fmt(l.prix_unitaire * l.quantite)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end mt-4">
            <div className="w-64 space-y-1 text-sm">
              <div className="flex justify-between text-ink-500"><span>Service</span><span>{fmt(facture.total_service + remiseS)}</span></div>
              {remiseS > 0.01 && <div className="flex justify-between text-red-500"><span>Remise service</span><span>− {fmt(remiseS)}</span></div>}
              <div className="flex justify-between text-ink-500"><span>Matériaux</span><span>{fmt(facture.total_materiau + remiseM)}</span></div>
              {remiseM > 0.01 && <div className="flex justify-between text-red-500"><span>Remise matériaux</span><span>− {fmt(remiseM)}</span></div>}
              {remiseFideliteEur > 0.01 && (
                <div className="flex justify-between text-emerald-600 font-medium">
                  <span>🎁 Fidélité ({facture.remise_fidelite_pct}%)</span><span>− {fmt(remiseFideliteEur)}</span>
                </div>
              )}
              {remiseFactureEur > 0.01 && (
                <div className="flex justify-between text-red-500 font-medium">
                  <span>{libelleRemiseFacture(facture)}</span><span>− {fmt(remiseFactureEur)}</span>
                </div>
              )}
              {remiseFactureEur > 0.01 && motifRemiseFacture(facture) && (
                <div className="text-xs italic text-red-400 -mt-0.5">Motif : {motifRemiseFacture(facture)}</div>
              )}
              {(hasRemise || remiseFideliteEur > 0.01 || remiseFactureEur > 0.01) && (
                <div className="flex justify-between text-red-600 font-medium text-xs pt-1 border-t border-ink-100">
                  <span>Total remises</span><span>− {fmt(remiseS + remiseM + remiseFideliteEur + remiseFactureEur)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-emerald-600 text-base pt-2 border-t border-ink-200">
                <span>Total TTC</span><span>{fmt(facture.total_ttc)}</span>
              </div>
              {acomptes.length > 0 && (
                <>
                  <div className="pt-2 border-t border-ink-100 space-y-1">
                    {acomptes.map(ac => (
                      <div key={ac.id} className="flex justify-between text-xs text-blue-600">
                        <span>Acompte {fmtDate(ac.date_versement)}{ac.notes ? " · " + ac.notes : ""}</span>
                        <span>− {fmt(ac.montant)}</span>
                      </div>
                    ))}
                  </div>
                  <div className={cn("flex justify-between font-bold text-base pt-2 border-t border-ink-200",
                    soldeRestant <= 0.01 ? "text-emerald-600" : "text-volt-600")}>
                    <span>Solde restant dû</span>
                    <span>{soldeRestant <= 0.01 ? "Soldé ✓" : fmt(soldeRestant)}</span>
                  </div>
                </>
              )}
            </div>
          </div>
          <p className="text-xs text-ink-300 mt-3">{profil?.mention_tva || "TVA non applicable — Art. 293 B du CGI"}</p>
        </div>

        {facture.statut === "a_envoyer" && (
          <div className="card card-inner mb-4">
            <p className="font-semibold text-ink-900 text-sm mb-1">Quantités de service</p>
            {!lignes.some(ligneServiceModifiable) ? (
              <p className="text-xs text-ink-400">Aucune ligne de main-d&apos;œuvre ou de service à diminuer sur cette facture (les matériaux et les kits ne changent pas).</p>
            ) : factureAvecKit(lignes as any[]) ? (
              <p className="text-xs text-ink-400">Le devis d&apos;origine n&apos;a pas pu être relu pour vérifier les kits : recharge la page, ou modifie le devis.</p>
            ) : (
              <>
                <p className="text-xs text-ink-400 mb-3">Facturer moins d&apos;heures ou de prestations que prévu au devis (ex. 4 h prévues, 3 h faites). Uniquement à la baisse, avant l&apos;envoi.</p>
                <button onClick={() => setBaisse({ etape: "saisie", saisies: {} })} className="btn-ghost text-sm">Facturer moins que prévu</button>
              </>
            )}
          </div>
        )}

        {facture.statut === "a_envoyer" && (
          <div className="card card-inner mb-4">
            <p className="font-semibold text-ink-900 text-sm mb-1">Remise sur la facture</p>
            <p className="text-xs text-ink-400 mb-3">À accorder avant l&apos;envoi : elle apparaît sur le PDF et dans le Factur-X, et réduit le total à payer.</p>
            <div className="flex rounded-xl border border-ink-200 overflow-hidden">
              <button onClick={() => { setRemiseType("pct"); setRemiseValeur(""); }}
                className={cn("px-3 py-2 text-xs font-semibold transition-colors", remiseType === "pct" ? "bg-ink-900 text-volt-400" : "bg-white text-ink-500 hover:bg-ink-50")}>%</button>
              <button onClick={() => { setRemiseType("eur"); setRemiseValeur(""); }}
                className={cn("px-3 py-2 text-xs font-semibold transition-colors border-l border-ink-200", remiseType === "eur" ? "bg-ink-900 text-volt-400" : "bg-white text-ink-500 hover:bg-ink-50")}>€</button>
              <input type="number" min="0" max={remiseType === "pct" ? 100 : baseRemise} step={remiseType === "pct" ? 0.5 : 1}
                placeholder={remiseType === "pct" ? "Ex : 10" : "Ex : 50"}
                value={remiseValeur} onChange={e => setRemiseValeur(e.target.value)}
                className="flex-1 px-3 py-2 text-sm text-right bg-white border-l border-ink-200 focus:outline-none" />
            </div>
            <input type="text" maxLength={MOTIF_REMISE_MAX} value={remiseMotif} onChange={e => setRemiseMotif(e.target.value)}
              placeholder="Motif de la remise (ex : geste commercial, client fidèle, retard de chantier…) — imprimé sur la facture"
              className="input text-sm mt-2 w-full" />
            {apercuRemise.montant > 0 && (
              <p className="text-xs text-ink-500 mt-2">
                Remise <span className="text-red-500 font-semibold">− {fmt(apercuRemise.montant)}</span> · total {fmt(baseRemise)} → <span className="font-semibold text-emerald-600">{fmt(apercuRemise.totalTtc)}</span>
                {apercuRemise.totalTtc < totalAcomptes - 0.01 && <span className="text-red-500 ml-1">· inférieur aux acomptes déjà versés ({fmt(totalAcomptes)})</span>}
              </p>
            )}
            <div className="flex gap-2 mt-3">
              {remiseFactureEur > 0 && (
                <button onClick={() => { void enregistrerRemise(true); }} disabled={savingRemise} className="btn-ghost flex-1 justify-center text-sm"><X size={13} /> Retirer la remise</button>
              )}
              <button onClick={() => { void enregistrerRemise(); }}
                disabled={savingRemise || apercuRemise.montant <= 0 || (apercuRemise.montant === remiseFactureEur && remiseType === facture.remise_facture_type && nettoyerMotifRemise(remiseMotif) === motifRemiseFacture(facture))}
                className="btn-volt flex-1 justify-center text-sm">
                <Save size={13} /> {savingRemise ? "Enregistrement…" : "Appliquer la remise"}
              </button>
            </div>
          </div>
        )}

        {conformite.length > 0 ? (
          <div className="card card-inner mb-4 border border-amber-200 bg-amber-50">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle size={15} className="text-amber-600 shrink-0" />
              <p className="font-semibold text-amber-800 text-sm">Facture électronique : à compléter</p>
            </div>
            <ul className="space-y-1">
              {conformite.map((m, i) => (
                <li key={i} className="text-xs text-amber-800">• {m}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-emerald-600 mb-4 px-1">
            <ShieldCheck size={14} className="shrink-0" />
            <span>Facture électronique conforme — PDF Factur-X (EN 16931) prêt à déposer sur une plateforme agréée.</span>
          </div>
        )}

        {facture.statut !== "payee" && facture.statut !== "envoyee" && (
          <div className="card card-inner mb-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="font-semibold text-ink-900 text-sm">Acomptes versés</p>
                {acomptes.length > 0 && (
                  <p className="text-xs text-ink-400 mt-0.5">{fmt(totalAcomptes)} encaissé · Solde {soldeRestant <= 0.01 ? "soldé" : fmt(soldeRestant)}</p>
                )}
              </div>
              {soldeRestant > 0.01 && (
                <button onClick={() => setShowAcompteForm(!showAcompteForm)}
                  className="btn-ghost !px-3 text-xs flex items-center gap-1.5">
                  <Plus size={13} /> Ajouter
                </button>
              )}
            </div>

            {acomptes.length === 0 && !showAcompteForm && (
              <p className="text-sm text-ink-400 italic text-center py-3">Aucun acompte enregistré</p>
            )}

            {acomptes.length > 0 && (
              <div className="space-y-2 mb-3">
                {acomptes.map((ac, i) => (
                  <div key={ac.id} className="flex items-center gap-3 px-3 py-2.5 bg-blue-50 border border-blue-100 rounded-xl">
                    <div className="w-6 h-6 rounded-full bg-blue-200 text-blue-700 flex items-center justify-center text-xs font-bold shrink-0">{i + 1}</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-ink-900">{fmt(ac.montant)}</p>
                      <p className="text-xs text-ink-400">
                        {fmtDate(ac.date_versement)}{ac.notes ? " · " + ac.notes : ""}
                        <span className="text-blue-400 ml-1">({pctFromMontant(ac.montant, facture.total_ttc)}%)</span>
                      </p>
                    </div>
                    <button onClick={() => setConfirmDeleteAcompte(ac.id)}
                      className="p-1.5 rounded-lg text-ink-300 hover:text-red-500 hover:bg-red-50 transition-colors shrink-0">
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showAcompteForm && (
              <div className="p-3 bg-ink-50 rounded-xl border border-ink-100 space-y-3">
                <p className="text-xs font-semibold text-ink-600 uppercase tracking-wide">Nouveau versement</p>
                <div className="flex gap-2 items-end">
                  <div className="flex-1">
                    <label className="label">Montant</label>
                    <div className="flex rounded-xl border border-ink-200 overflow-hidden">
                      <button onClick={() => setAcompteMode("eur")}
                        className={cn("px-3 py-2 text-xs font-semibold transition-colors",
                          acompteMode === "eur" ? "bg-ink-900 text-volt-400" : "bg-white text-ink-500 hover:bg-ink-50")}>€</button>
                      <button onClick={() => setAcompteMode("pct")}
                        className={cn("px-3 py-2 text-xs font-semibold transition-colors border-l border-ink-200",
                          acompteMode === "pct" ? "bg-ink-900 text-volt-400" : "bg-white text-ink-500 hover:bg-ink-50")}>%</button>
                      <input type="number" min="0" step="0.01"
                        placeholder={acompteMode === "eur" ? "Ex : 450" : "Ex : 30"}
                        value={acompteValeur} onChange={e => setAcompteValeur(e.target.value)}
                        className="flex-1 px-3 py-2 text-sm text-right bg-white border-l border-ink-200 focus:outline-none" />
                    </div>
                    {acompteValeur && montantSaisi > 0 && (
                      <p className="text-xs text-ink-400 mt-1">
                        {acompteMode === "eur" ? "soit " + pctSaisi + "% du total" : "soit " + fmt(montantSaisi)}
                        {montantSaisi > soldeRestant + 0.01 && (
                          <span className="text-red-500 ml-1">· dépasse le solde ({fmt(soldeRestant)})</span>
                        )}
                      </p>
                    )}
                  </div>
                  <div className="flex-1">
                    <label className="label">Date</label>
                    <input type="date" className="input text-sm" value={acompteDate} onChange={e => setAcompteDate(e.target.value)} />
                  </div>
                </div>
                <div>
                  <label className="label">Note (optionnel)</label>
                  <input className="input text-sm" placeholder="Ex : Virement, chèque, espèces…"
                    value={acompteNotes} onChange={e => setAcompteNotes(e.target.value)} />
                </div>
                <div className="flex gap-2">
                  <button onClick={() => { setShowAcompteForm(false); setAcompteValeur(""); setAcompteNotes(""); }}
                    className="btn-ghost flex-1 justify-center text-sm"><X size={13} /> Annuler</button>
                  <button onClick={ajouterAcompte}
                    disabled={savingAcompte || !acompteValeur || montantSaisi <= 0 || montantSaisi > soldeRestant + 0.01}
                    className="btn-volt flex-1 justify-center text-sm">
                    <Save size={13} /> {savingAcompte ? "Enregistrement…" : "Enregistrer"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {choixEnvoi && facture && (() => {
          const cl = facture.client as any;
          const tel = telephoneSms(cl?.telephone);
          const mobile = typeof navigator !== "undefined" && estMobile(navigator.userAgent, navigator.maxTouchPoints);
          const mail = (
            <button key="mail" type="button" disabled={envoiEnCours} onClick={() => { setChoixEnvoi(false); void marquerEnvoyeeEtEnvoyer("mail"); }}
              className={cn("w-full flex items-center gap-3 p-3.5 rounded-xl border text-left transition-colors disabled:opacity-50", !mobile ? "border-volt-400 bg-volt-50" : "border-ink-200 hover:border-volt-400")}>
              <Mail size={20} className="shrink-0 text-ink-500" />
              <span className="min-w-0"><span className="block font-semibold text-sm text-ink-900">Par e-mail</span>
                <span className="block text-xs text-ink-400 truncate">{cl?.email || "Pas d'e-mail enregistré : tu le saisiras dans ta messagerie"}</span></span>
            </button>
          );
          const sms = (
            <button key="sms" type="button" disabled={envoiEnCours || !tel} onClick={() => { setChoixEnvoi(false); void marquerEnvoyeeEtEnvoyer("sms"); }}
              className={cn("w-full flex items-center gap-3 p-3.5 rounded-xl border text-left transition-colors disabled:opacity-50", mobile ? "border-volt-400 bg-volt-50" : "border-ink-200 hover:border-volt-400")}>
              <MessageSquare size={20} className="shrink-0 text-ink-500" />
              <span className="min-w-0"><span className="block font-semibold text-sm text-ink-900">Par SMS</span>
                <span className="block text-xs text-ink-400 truncate">{tel ? `${cl?.telephone}${mobile ? "" : " · à faire depuis ton téléphone"}` : "Pas de numéro enregistré pour ce client"}</span></span>
            </button>
          );
          return (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink-900/60 backdrop-blur-sm" onClick={() => setChoixEnvoi(false)}>
              <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-2.5" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-ink-900">Envoyer la facture {facture.numero}</p>
                  <button type="button" onClick={() => setChoixEnvoi(false)} className="btn-ghost !px-2 !py-1 text-ink-400" aria-label="Fermer"><X size={16} /></button>
                </div>
                <p className="text-xs text-ink-400">Le message contient le lien de téléchargement du PDF. La facture passe à « Envoyée ».</p>
                {mobile ? [sms, mail] : [mail, sms]}
              </div>
            </div>
          );
        })()}

        <div className="flex flex-wrap gap-3">
          <button onClick={dl} className="btn-ghost flex-1 justify-center"><Download size={15} /> PDF Factur-X</button>
          <button onClick={dlXml} className="btn-ghost justify-center" title="XML CII seul (si la plateforme le demande)"><FileCode size={15} /> XML</button>
          {facture.statut === "a_envoyer" && (
            <button onClick={() => setChoixEnvoi(true)} disabled={envoiEnCours} className="btn-volt flex-1 justify-center disabled:opacity-50">
              <CheckCircle size={15} /> Envoyer la facture
            </button>
          )}
          {facture.statut === "relance" && (
            <button onClick={envoyerRelance} disabled={sendingRelance}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-colors disabled:opacity-50">
              <Mail size={15} /> {sendingRelance ? "Préparation…" : "Envoyer relance"}
            </button>
          )}
          {facture.statut !== "payee" && facture.statut !== "a_envoyer" && (
            <>
              {facture.statut === "envoyee" && (
                <button onClick={marquerRelance} className="btn-ghost flex-1 justify-center">
                  <Clock size={15} /> Marquer relancée
                </button>
              )}
              <button onClick={marquerPayee} className="btn-success flex-1 justify-center">
                <CheckCircle size={15} /> Marquer payée
              </button>
            </>
          )}
        </div>
      </div>
    </Shell>
  );
}
