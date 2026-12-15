"use client";
// src/app/plan/[clientId]/releve/page.tsx
//
// RELEVÉ SUR PLACE — page pensée pour le TÉLÉPHONE (le plan complet reste l'outil du PC). On tape ce qu'on mesure : pièces
// (rectangle ou en L), murs, portes et fenêtres, sans dessiner. Les pièces apparaissent ensuite sur le plan, à replacer à la souris.
//
// Enregistrement : voir lib/releve-sauvegarde.ts. On n'envoie jamais l'état de l'écran, seulement des opérations rejouées sur la
// dernière version en base : rien de ce qui a été fait ailleurs n'est écrasé. Les opérations en attente sont gardées dans le
// téléphone (réseau coupé, page fermée) et rejouées dès que possible.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, Lock, Plus, RefreshCw, Save, Trash2, WifiOff, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Client, Projet } from "@/types";
import { qsProjet, useProjets } from "@/lib/projets";
import ConfirmDialog from "@/components/ConfirmDialog";
import {
  Niveau, NIVEAU_TYPES, NiveauType, PIECE_TYPES, Piece, PieceType, estAnnexe, nouveauNiveau, reamorcerCompteurId,
} from "@/lib/maison-types";
import { estRectangle } from "@/lib/dimensions-piece";
import { geometrieMurs, longueursUtilesCm, migrerModeleMurs, surfaceUtile } from "@/lib/murs";
import { ModifsPiece, OpReleve, appliquerModifsPiece, appliquerOps } from "@/lib/releve";
import { enregistrerOps } from "@/lib/releve-sauvegarde";
import { lireStockage, ecrireStockage, retirerStockage } from "@/lib/safe-storage";
import { PieceParCotesForm } from "@/components/plan/editeur/PieceParCotes";
import {
  Champ, EditeurOuvertures, LigneOuverture, SchemaPiece, cotesOk, ligneDepuisOuverture, lignesVersSaisies, nombre, tailleChamp,
} from "@/components/plan/editeur/ChampsOuvertures";
import { cn } from "@/lib/utils";

// ─── Utilitaires ─────────────────────────────────────────────────────────────────────────────────────────────

const cleOps = (projetId: string) => `voltapp-releve-ops-${projetId}`;
const TYPES_OP = new Set(["ajouterNiveau", "ajouterPiece", "modifierPiece", "supprimerPiece"]);

function lireOpsEnAttente(projetId: string): OpReleve[] {
  try {
    const v = JSON.parse(lireStockage("local", cleOps(projetId)) ?? "[]");
    return Array.isArray(v) ? v.filter((o): o is OpReleve => !!o && typeof o === "object" && TYPES_OP.has((o as { t?: string }).t ?? "")) : [];
  } catch { return []; }
}
function ecrireOpsEnAttente(projetId: string, ops: OpReleve[]) {
  if (ops.length === 0) retirerStockage("local", cleOps(projetId));
  else ecrireStockage("local", cleOps(projetId), JSON.stringify(ops));
}

type Lecture = { ok: true; niveaux: Niveau[] } | { ok: false; erreur: string };

/** Plan enregistré → niveaux prêts à afficher (mêmes conversions que le plan PC). Plan illisible : jamais remplacé par un plan vide. */
function lirePlan(brut: string | null | undefined): Lecture {
  if (!brut || brut.trim() === "") return { ok: true, niveaux: [] };
  try {
    const p = JSON.parse(brut);
    if (!p || typeof p !== "object" || !Array.isArray(p.niveaux)) return { ok: true, niveaux: [] };
    return { ok: true, niveaux: preparer(p.niveaux as Niveau[]) };
  } catch {
    return { ok: false, erreur: "Le plan enregistré est illisible. Ouvre-le sur le plan PC avant d'utiliser le relevé." };
  }
}
function preparer(niveaux: Niveau[]): Niveau[] {
  const { niveaux: n } = migrerModeleMurs(niveaux);
  reamorcerCompteurId(n);
  return n;
}

const nomNiveau = (n: Niveau) => n.nom || NIVEAU_TYPES[n.type];
const m2 = (v: number | null) => (v == null ? "—" : `${v.toFixed(1).replace(".", ",")} m²`);

// ─── Page ────────────────────────────────────────────────────────────────────────────────────────────────────

export default function RelevePage() {
  const params = useParams();
  const clientId = params.clientId as string;
  const { projets, projet, loading, changerProjet } = useProjets(clientId);
  if (loading) return <div className="min-h-screen flex items-center justify-center text-ink-400">Chargement…</div>;
  if (!projet) return <div className="min-h-screen flex items-center justify-center p-8 text-center text-ink-500">Impossible de charger le projet de ce client.</div>;
  return <Releve key={projet.id} clientId={clientId} projet={projet} projets={projets} onSelect={changerProjet} />;
}

type Etat = "ok" | "encours" | "erreur";

function Releve({ clientId, projet, projets, onSelect }: { clientId: string; projet: Projet; projets: Projet[]; onSelect: (id: string) => void }) {
  const [client, setClient] = useState<Client | null>(null);
  const lecture = useMemo(() => lirePlan(projet.maison_config), [projet.maison_config]);
  // Opérations restées en attente lors d'une visite précédente (réseau coupé, page fermée) : lues une seule fois, réaffichées tout de suite.
  const opsInitiales = useMemo(() => lireOpsEnAttente(projet.id), [projet.id]);
  const [niveaux, setNiveaux] = useState<Niveau[]>(() => {
    if (!lecture.ok) return [];
    const base = lecture.niveaux.length > 0 ? lecture.niveaux : [{ ...nouveauNiveau("rdc", 0), nom: "RDC" }];
    return appliquerOps(base, opsInitiales);
  });
  const [niveauId, setNiveauId] = useState<number | null>(() => [...niveaux].sort((a, b) => a.ordre - b.ordre)[0]?.id ?? null);
  const [etat, setEtat] = useState<Etat>("ok");
  const [messageErreur, setMessageErreur] = useState("");
  const [enAttente, setEnAttente] = useState(opsInitiales.length);
  const [horsLigne, setHorsLigne] = useState(false);
  const [creation, setCreation] = useState(false);
  const [ficheId, setFicheId] = useState<number | null>(null);
  const [nouveauNiveauOuvert, setNouveauNiveauOuvert] = useState(false);

  const opsRef = useRef<OpReleve[]>(opsInitiales);
  const niveauxRef = useRef(niveaux);
  niveauxRef.current = niveaux;
  const enCoursRef = useRef(false);
  const relancerRef = useRef(false);

  useEffect(() => {
    supabase.from("clients").select("*").eq("id", clientId).single().then(({ data: c }) => { if (c) setClient(c as Client); });
  }, [clientId]);

  const vider = useCallback(async () => {
    if (enCoursRef.current) { relancerRef.current = true; return; }
    if (opsRef.current.length === 0) return;
    enCoursRef.current = true;
    try {
      do {
        relancerRef.current = false;
        const lot = [...opsRef.current];
        if (lot.length === 0) break;
        setEtat("encours");
        const r = await enregistrerOps(projet.id, lot);
        if (!r.ok) { setEtat("erreur"); setMessageErreur(r.erreur); return; }
        opsRef.current = opsRef.current.slice(lot.length);
        ecrireOpsEnAttente(projet.id, opsRef.current);
        setEnAttente(opsRef.current.length);
        // L'écran reprend la version enregistrée (avec ce qui a été fait ailleurs) + ce qui reste à envoyer.
        const frais = appliquerOps(preparer(r.niveaux), opsRef.current);
        setNiveaux(frais);
        setNiveauId(id => (id != null && frais.some(n => n.id === id) ? id : frais[0]?.id ?? null));
      } while (opsRef.current.length > 0 || relancerRef.current);
      setEtat("ok"); setMessageErreur("");
    } finally { enCoursRef.current = false; }
  }, [projet.id]);

  const faire = useCallback((op: OpReleve) => {
    setNiveaux(appliquerOps(niveauxRef.current, [op]));
    opsRef.current = [...opsRef.current, op];
    ecrireOpsEnAttente(projet.id, opsRef.current);
    setEnAttente(opsRef.current.length);
    void vider();
  }, [projet.id, vider]);

  // Reprise automatique : au chargement (opérations restées en attente), au retour du réseau.
  useEffect(() => { if (opsRef.current.length > 0) void vider(); }, [vider]);
  useEffect(() => {
    setHorsLigne(typeof navigator !== "undefined" && !navigator.onLine);
    const on = () => { setHorsLigne(false); void vider(); };
    const off = () => setHorsLigne(true);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [vider]);
  useEffect(() => {
    const avant = (e: BeforeUnloadEvent) => { if (opsRef.current.length > 0) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", avant);
    return () => window.removeEventListener("beforeunload", avant);
  }, []);

  const niveau = niveaux.find(n => n.id === niveauId) ?? null;
  const fiche = niveau?.pieces.find(p => p.id === ficheId) ?? null;
  const surfaceNiveau = niveau ? niveau.pieces.reduce((s, p) => s + (surfaceUtile(p) ?? 0), 0) : 0;
  const lienPlan = `/plan/${clientId}${qsProjet(projet.id)}`;

  if (!lecture.ok) {
    return (
      <div className="min-h-screen bg-ink-50 p-6 flex flex-col items-center justify-center gap-4 text-center">
        <AlertTriangle className="text-amber-500" size={32} />
        <p className="text-ink-700 max-w-sm">{lecture.erreur}</p>
        <Link href={lienPlan} className="btn-volt">Ouvrir le plan</Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink-50 pb-32">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-ink-200 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <div className="flex items-center gap-2">
          <Link href={lienPlan} className="btn-ghost !px-2.5 !py-2" aria-label="Retour au plan"><ArrowLeft size={18} /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-xl text-ink-900 leading-tight">Relevé</h1>
            <p className="text-xs text-ink-500 truncate">{[client ? `${client.prenom ?? ""} ${client.nom ?? ""}`.trim() : "", projet.nom].filter(Boolean).join(" · ")}</p>
          </div>
          <StatutEnregistrement etat={etat} enAttente={enAttente} horsLigne={horsLigne} onRetry={() => void vider()} />
        </div>
        {projets.length > 1 && (
          <select className="input !py-2 !text-base mt-2" value={projet.id} disabled={enAttente > 0} aria-label="Projet"
            onChange={e => onSelect(e.target.value)}>
            {projets.map(p => <option key={p.id} value={p.id}>{p.nom}</option>)}
          </select>
        )}
        <div className="flex gap-2 overflow-x-auto mt-2 -mx-1 px-1 pb-0.5" role="tablist" aria-label="Niveaux">
          {[...niveaux].sort((a, b) => a.ordre - b.ordre).map(n => (
            <button key={n.id} type="button" role="tab" aria-selected={n.id === niveauId} onClick={() => setNiveauId(n.id)}
              className={cn("shrink-0 px-4 py-2 rounded-full text-sm font-semibold border transition-colors",
                n.id === niveauId ? "bg-ink-900 text-volt-400 border-ink-900" : "bg-white text-ink-600 border-ink-200")}>
              {nomNiveau(n)} <span className="opacity-60 font-normal">· {n.pieces.length}</span>
            </button>
          ))}
          <button type="button" onClick={() => setNouveauNiveauOuvert(true)} className="shrink-0 px-3.5 py-2 rounded-full text-sm font-semibold border border-dashed border-ink-300 text-ink-500 bg-white"><Plus size={14} className="inline -mt-0.5" /> Niveau</button>
        </div>
      </header>

      <main className="p-3 flex flex-col gap-3 max-w-lg mx-auto">
        {niveau && niveau.pieces.length === 0 && (
          <div className="card card-inner text-center text-ink-500 text-sm">
            <p className="font-semibold text-ink-700 mb-1">Aucune pièce sur ce niveau</p>
            Appuie sur « Nouvelle pièce » et tape tes cotes : longueur, largeur, portes, fenêtres.
          </div>
        )}
        {niveau?.pieces.map(p => <CartePiece key={p.id} piece={p} onOuvrir={() => setFicheId(p.id)} />)}
        {niveau && niveau.pieces.length > 0 && (
          <p className="text-center text-xs text-ink-400">Surface utile du niveau : <span className="font-semibold text-ink-600">{m2(surfaceNiveau)}</span></p>
        )}
      </main>

      <div className="fixed bottom-0 inset-x-0 z-30 bg-gradient-to-t from-ink-50 via-ink-50/95 to-transparent px-3 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button type="button" disabled={!niveau} onClick={() => setCreation(true)} className="btn-volt w-full !py-4 !text-base !rounded-2xl max-w-lg mx-auto flex disabled:opacity-40">
          <Plus size={20} /> Nouvelle pièce
        </button>
      </div>

      {creation && niveau && (
        <PieceParCotesForm plein origine={{ x: 1, y: 1 }} onCancel={() => setCreation(false)}
          onValidate={piece => { faire({ t: "ajouterPiece", niveauId: niveau.id, piece, niveauSiAbsent: { ...niveau, pieces: [] } }); setCreation(false); }} />
      )}

      {fiche && niveau && (
        <FichePiece key={fiche.id} piece={fiche} onClose={() => setFicheId(null)}
          onSave={p => { if (JSON.stringify(p) !== JSON.stringify(fiche)) faire({ t: "modifierPiece", niveauId: niveau.id, piece: p }); setFicheId(null); }}
          onDelete={() => { faire({ t: "supprimerPiece", niveauId: niveau.id, pieceId: fiche.id }); setFicheId(null); }} />
      )}

      {nouveauNiveauOuvert && (
        <FormNiveau onCancel={() => setNouveauNiveauOuvert(false)}
          onValidate={(type, nom) => {
            const ordre = Math.max(-1, ...niveauxRef.current.filter(n => !estAnnexe(n)).map(n => n.ordre)) + 1;
            const n = nouveauNiveau(type, ordre);
            n.nom = nom.trim();
            faire({ t: "ajouterNiveau", niveau: n });
            setNiveauId(n.id);
            setNouveauNiveauOuvert(false);
          }} />
      )}
    </div>
  );
}

// ─── Statut d'enregistrement ─────────────────────────────────────────────────────────────────────────────────

function StatutEnregistrement({ etat, enAttente, horsLigne, onRetry }: { etat: Etat; enAttente: number; horsLigne: boolean; onRetry: () => void }) {
  if (etat === "erreur" || (horsLigne && enAttente > 0)) {
    return (
      <button type="button" onClick={onRetry} className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 px-3 py-2 text-xs font-semibold">
        {horsLigne ? <WifiOff size={14} /> : <RefreshCw size={14} />} {enAttente} en attente · Réessayer
      </button>
    );
  }
  if (etat === "encours" || enAttente > 0) return <span className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500"><RefreshCw size={14} className="animate-spin" /> Enregistrement…</span>;
  return <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><Check size={14} /> Enregistré</span>;
}

// ─── Carte d'une pièce ───────────────────────────────────────────────────────────────────────────────────────

function CartePiece({ piece, onOuvrir }: { piece: Piece; onOuvrir: () => void }) {
  const utiles = longueursUtilesCm(piece);
  const dims = estRectangle(piece.contour) && utiles.length === 4 ? `${utiles[0]} × ${utiles[1]} cm` : `${piece.contour.length} murs`;
  const nbOuv = piece.ouvertures?.length ?? 0;
  const nbApp = piece.appareillages.length;
  return (
    <button type="button" onClick={onOuvrir} className="card card-inner !p-4 text-left flex items-center gap-3 active:scale-[0.99] transition-transform">
      <span className="w-3 h-12 rounded-full shrink-0" style={{ background: piece.couleurFond ?? PIECE_TYPES[piece.type]?.stroke ?? "#a8a29e" }} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink-900 text-base truncate">{piece.nom || "Pièce sans nom"}</p>
        <p className="text-sm text-ink-500">{PIECE_TYPES[piece.type]?.label ?? "Pièce"} · {dims} · {m2(surfaceUtile(piece))}</p>
        <p className="text-xs text-ink-400 mt-0.5">
          {nbOuv} porte{nbOuv > 1 ? "s" : ""} / fenêtre{nbOuv > 1 ? "s" : ""}{nbApp > 0 ? ` · ${nbApp} appareil${nbApp > 1 ? "s" : ""} posé${nbApp > 1 ? "s" : ""}` : ""}
          {piece.verrouillee && <Lock size={11} className="inline ml-1.5 -mt-0.5" />}
        </p>
      </div>
      <ChevronRight size={20} className="text-ink-300 shrink-0" />
    </button>
  );
}

// ─── Fiche d'une pièce (modification) ────────────────────────────────────────────────────────────────────────

function FichePiece({ piece, onSave, onDelete, onClose }: { piece: Piece; onSave: (p: Piece) => void; onDelete: () => void; onClose: () => void }) {
  const verrou = !!piece.verrouillee;
  const [nom, setNom] = useState(piece.nom);
  const [type, setType] = useState<PieceType>(piece.type);
  const [hauteur, setHauteur] = useState(piece.hauteurPlafond != null ? String(piece.hauteurPlafond) : "");
  const rectangle = estRectangle(piece.contour);
  const indices = rectangle ? [0, 1] : piece.contour.map((_, i) => i);
  const utilesInit = longueursUtilesCm(piece);
  const [saisies, setSaisies] = useState<Record<number, string>>({});
  const [lignes, setLignes] = useState<LigneOuverture[]>(() => (piece.ouvertures ?? []).map(o => ligneDepuisOuverture(piece, o)));
  const [confirmSupp, setConfirmSupp] = useState(false);
  const t = tailleChamp(true);

  const utiles: Record<number, number> = {};
  for (const i of indices) {
    if (saisies[i] === undefined) continue;
    const v = nombre(saisies[i]);
    if (!Number.isFinite(v) || Math.round(v) !== utilesInit[i]) utiles[i] = v;
  }
  const modifs: ModifsPiece = { nom, type, hauteurPlafond: hauteur, utiles, ouvertures: lignesVersSaisies(lignes) };
  const res = appliquerModifsPiece(piece, modifs);
  const apercu = res.ok ? res.piece : piece;
  const poly = geometrieMurs(apercu).utile;
  const nbMurs = apercu.contour.length;
  const longueursMurs = longueursUtilesCm(apercu);
  const marques = new Set(lignes.map(l => parseInt(l.mur, 10) - 1).filter(i => i >= 0 && i < nbMurs));
  const etiquette = (i: number) => (rectangle ? (i === 0 ? "Largeur (cm)" : "Longueur (cm)") : `Mur ${i + 1} (cm)`);
  const nbApp = piece.appareillages.length;

  return (
    <div className="fixed inset-0 z-50 bg-white flex flex-col">
      <div className="flex items-center justify-between border-b border-ink-200 px-4 py-3 shrink-0 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <p className="font-semibold text-ink-900 truncate">{piece.nom || "Pièce"}</p>
        <button type="button" onClick={onClose} className="btn-ghost !px-3 !py-2" aria-label="Fermer"><X size={18} /></button>
      </div>

      <div className="p-4 flex flex-col gap-4 overflow-y-auto flex-1">
        {verrou && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 flex gap-2"><Lock size={16} className="shrink-0 mt-0.5" />
            Pièce verrouillée sur le plan : déverrouille-la depuis le plan pour la modifier.</p>
        )}
        <fieldset disabled={verrou} className="flex flex-col gap-4 min-w-0 disabled:opacity-60">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5 text-xs text-ink-500">Nom
              <input className={`input ${t}`} value={nom} onChange={e => setNom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-0.5 text-xs text-ink-500">Type
              <select className={`input ${t}`} value={type} onChange={e => setType(e.target.value as PieceType)}>
                {Object.entries(PIECE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
          </div>

          <div>
            <p className="label">Dimensions intérieures{rectangle ? "" : " — par mur"}</p>
            <div className="grid grid-cols-2 gap-2">
              {indices.map(i => (
                <Champ key={i} libelle={etiquette(i)} valeur={saisies[i] ?? String(utilesInit[i])} plein
                  ok={saisies[i] === undefined || cotesOk(saisies[i])} onChange={v => setSaisies(s => ({ ...s, [i]: v }))} />
              ))}
            </div>
            <p className="text-[11px] text-ink-400 mt-1.5">De face finie à face finie. Les portes et fenêtres gardent leur distance depuis l&apos;angle.{nbApp > 0 ? " Les appareils posés au mur suivent leur mur." : ""}</p>
          </div>

          <div>
            <SchemaPiece poly={poly} marques={marques} />
            <p className="text-[11px] text-ink-400 text-center mt-1">● = début du mur (sens du plan) · chiffre gris = longueur intérieure en cm</p>
          </div>

          <div className="border-t border-ink-100 pt-3">
            <EditeurOuvertures plein lignes={lignes} onChange={setLignes} nbMurs={nbMurs} longueursMurs={longueursMurs} />
          </div>

          <label className="flex flex-col gap-0.5 text-xs text-ink-500">Hauteur sous plafond (m) — vide = hauteur du niveau
            <input className={`input ${t}`} inputMode="decimal" value={hauteur} onChange={e => setHauteur(e.target.value)} placeholder="Ex : 2.50" />
          </label>

          {res.ok
            ? <p className="text-sm text-ink-500">Surface utile : <span className="font-semibold text-ink-900">{m2(surfaceUtile(res.piece))}</span></p>
            : <p className="text-sm text-red-600" role="alert">{res.erreur}</p>}

          {!verrou && (
            <button type="button" onClick={() => setConfirmSupp(true)} className="btn-danger !py-3 self-start"><Trash2 size={16} /> Supprimer la pièce</button>
          )}
        </fieldset>
      </div>

      <div className="flex gap-2 border-t border-ink-200 shrink-0 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={onClose} className="btn-ghost flex-1 !py-3">{verrou ? "Fermer" : "Annuler"}</button>
        {!verrou && <button type="button" disabled={!res.ok} onClick={() => { if (res.ok) onSave(res.piece); }} className="btn-volt flex-1 !py-3 disabled:opacity-40"><Save size={16} /> Enregistrer</button>}
      </div>

      <ConfirmDialog open={confirmSupp} title="Supprimer cette pièce ?"
        message={`« ${piece.nom || "Pièce sans nom"} » sera supprimée du plan${nbApp > 0 ? `, avec ses ${nbApp} appareil${nbApp > 1 ? "s" : ""} posé${nbApp > 1 ? "s" : ""}` : ""}. Les circuits déjà générés seront à regénérer.`}
        onConfirm={() => { setConfirmSupp(false); onDelete(); }} onCancel={() => setConfirmSupp(false)} />
    </div>
  );
}

// ─── Nouveau niveau ──────────────────────────────────────────────────────────────────────────────────────────

const TYPES_NIVEAU: NiveauType[] = ["rdc", "etage", "sous_sol", "combles", "garage"];

function FormNiveau({ onValidate, onCancel }: { onValidate: (type: NiveauType, nom: string) => void; onCancel: () => void }) {
  const [type, setType] = useState<NiveauType>("etage");
  const [nom, setNom] = useState("");
  const t = tailleChamp(true);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink-900/60 backdrop-blur-sm" onClick={onCancel}>
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-3" onClick={e => e.stopPropagation()}>
        <p className="font-semibold text-ink-900">Nouveau niveau</p>
        <label className="flex flex-col gap-0.5 text-xs text-ink-500">Type
          <select className={`input ${t}`} value={type} onChange={e => setType(e.target.value as NiveauType)}>
            {TYPES_NIVEAU.map(k => <option key={k} value={k}>{NIVEAU_TYPES[k]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-xs text-ink-500">Nom (facultatif)
          <input className={`input ${t}`} value={nom} onChange={e => setNom(e.target.value)} placeholder={NIVEAU_TYPES[type]} />
        </label>
        <p className="text-[11px] text-ink-400">Pour une annexe (pool house…), utilise le plan PC : elle a son propre tableau.</p>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="btn-ghost flex-1 !py-3">Annuler</button>
          <button type="button" onClick={() => onValidate(type, nom)} className="btn-volt flex-1 !py-3"><Plus size={16} /> Créer</button>
        </div>
      </div>
    </div>
  );
}
