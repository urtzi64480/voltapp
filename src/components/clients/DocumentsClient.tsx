"use client";
// Documents libres d'une fiche client : PDF, devis reçus de concurrents, plans d'architecte, photos, tableurs…
import { useCallback, useEffect, useRef, useState } from "react";
import { FileArchive, FileImage, FileSpreadsheet, FileText, File as FileIcon, Ruler, Plus, Trash2, Download } from "lucide-react";
import { supabase } from "@/lib/supabase";
import ConfirmDialog from "@/components/ConfirmDialog";
import {
  BUCKET_DOCUMENTS_CLIENT, GenreDocument, LABEL_GENRE, cheminDocument, dossierClient, genreDocument, horodatageDe, nomAffiche, refuserFichier, tailleLisible,
} from "@/lib/documents-client";

interface Doc { nom: string; chemin: string; taille: number | null; mime: string | null; date: number | null; }

const ICONES: Record<GenreDocument, typeof FileText> = {
  pdf: FileText, image: FileImage, tableur: FileSpreadsheet, texte: FileText, plan: Ruler, archive: FileArchive, autre: FileIcon,
};

export default function DocumentsClient({ clientId }: { clientId: string }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const [asupprimer, setAsupprimer] = useState<Doc | null>(null);
  const entree = useRef<HTMLInputElement>(null);

  const charger = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setDocs([]); return; }
    const dossier = dossierClient(user.id, clientId);
    const { data, error } = await supabase.storage.from(BUCKET_DOCUMENTS_CLIENT).list(dossier, { limit: 500, sortBy: { column: "created_at", order: "desc" } });
    if (error) {
      setErreur(`Chargement impossible : ${error.message}${/bucket|not found/i.test(error.message) ? " (la migration 020 n'a pas été lancée dans Supabase ?)" : ""}`);
      setDocs([]);
      return;
    }
    const liste = (data ?? []).filter(o => o.id).map<Doc>(o => {
      const meta = (o.metadata ?? {}) as { size?: number; mimetype?: string };
      return {
        nom: o.name, chemin: `${dossier}/${o.name}`, taille: meta.size ?? null, mime: meta.mimetype ?? null,
        date: horodatageDe(o.name) ?? (o.created_at ? Date.parse(o.created_at) : null),
      };
    }).sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
    setDocs(liste);
  }, [clientId]);

  useEffect(() => { void charger(); }, [charger]);

  async function ajouter(fichiers: FileList | null) {
    if (!fichiers || fichiers.length === 0) return;
    const liste = Array.from(fichiers);
    if (entree.current) entree.current.value = "";
    setErreur(""); setEnvoi(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setErreur("Session expirée, reconnecte-toi."); return; }
      const echecs: string[] = [];
      let n = 0;
      for (const f of liste) {
        const refus = refuserFichier(f);
        if (refus) { echecs.push(refus); continue; }
        // +n : deux fichiers envoyés dans la même milliseconde gardent des chemins distincts.
        const chemin = cheminDocument(user.id, clientId, f.name, Date.now() + n++);
        const { error } = await supabase.storage.from(BUCKET_DOCUMENTS_CLIENT).upload(chemin, f, { contentType: f.type || "application/octet-stream" });
        if (error) echecs.push(`« ${f.name} » : ${error.message}`);
      }
      if (echecs.length > 0) setErreur(`Non envoyé — ${echecs.join(" · ")}`);
      await charger();
    } finally { setEnvoi(false); }
  }

  async function ouvrir(d: Doc) {
    setErreur("");
    // Fenêtre ouverte tout de suite (pendant le tap) : sinon Safari iPhone bloque l'ouverture après l'attente réseau.
    const fenetre = window.open("", "_blank");
    const { data, error } = await supabase.storage.from(BUCKET_DOCUMENTS_CLIENT).createSignedUrl(d.chemin, 300);
    if (error || !data) { fenetre?.close(); setErreur(`Ouverture impossible : ${error?.message ?? "lien indisponible"}`); return; }
    if (fenetre) fenetre.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  }

  async function telecharger(d: Doc) {
    setErreur("");
    const { data, error } = await supabase.storage.from(BUCKET_DOCUMENTS_CLIENT).createSignedUrl(d.chemin, 300, { download: nomAffiche(d.nom) });
    if (error || !data) { setErreur(`Téléchargement impossible : ${error?.message ?? "lien indisponible"}`); return; }
    window.location.href = data.signedUrl;
  }

  async function supprimer(d: Doc) {
    setAsupprimer(null);
    const { error } = await supabase.storage.from(BUCKET_DOCUMENTS_CLIENT).remove([d.chemin]);
    if (error) { setErreur(`Suppression impossible : ${error.message}`); return; }
    setDocs(l => (l ?? []).filter(x => x.chemin !== d.chemin));
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-1">
        <h3 className="text-xs font-semibold text-ink-400 uppercase tracking-wide">Autres documents ({docs?.length ?? 0})</h3>
        <button type="button" onClick={() => entree.current?.click()} disabled={envoi} className="btn-ghost text-xs !py-1.5">
          <Plus size={14} /> {envoi ? "Envoi…" : "Ajouter"}
        </button>
        <input ref={entree} type="file" multiple className="hidden" onChange={e => void ajouter(e.target.files)} />
      </div>
      <p className="text-xs text-ink-400 mb-2 px-1">PDF, devis de concurrents, plans d&apos;architecte, photos, tableurs… (25 Mo max par fichier). Privés : visibles par toi seul.</p>
      {erreur && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl p-3 mb-2" role="alert">{erreur}</p>}
      {docs === null ? (
        <p className="text-sm text-ink-400 px-1">Chargement…</p>
      ) : docs.length === 0 ? (
        <button type="button" onClick={() => entree.current?.click()} className="card card-inner w-full text-center py-6 text-ink-400 text-sm hover:border-volt-400 transition-colors">
          Aucun document — touche pour en ajouter
        </button>
      ) : (
        <div className="space-y-2">
          {docs.map(d => {
            const genre = genreDocument(d.nom, d.mime);
            const Icone = ICONES[genre];
            return (
              <div key={d.chemin} className="card card-inner flex items-center gap-1 !p-2">
                <button type="button" onClick={() => void ouvrir(d)} className="flex-1 min-w-0 flex items-center gap-3 text-left p-1.5 rounded-xl hover:bg-volt-50 transition-colors">
                  <Icone size={18} className="text-ink-400 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-sm text-ink-900 truncate">{nomAffiche(d.nom)}</span>
                    <span className="block text-xs text-ink-400 truncate">
                      {[LABEL_GENRE[genre], tailleLisible(d.taille), d.date ? new Date(d.date).toLocaleDateString("fr-FR") : ""].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </button>
                <button type="button" onClick={() => void telecharger(d)} className="btn-ghost !px-2.5 !py-2 text-ink-500" aria-label="Télécharger"><Download size={15} /></button>
                <button type="button" onClick={() => setAsupprimer(d)} className="btn-ghost !px-2.5 !py-2 text-red-500" aria-label="Supprimer"><Trash2 size={15} /></button>
              </div>
            );
          })}
        </div>
      )}
      <ConfirmDialog open={!!asupprimer} title="Supprimer ce document ?"
        message={asupprimer ? `« ${nomAffiche(asupprimer.nom)} » sera supprimé définitivement.` : ""}
        onConfirm={() => { if (asupprimer) void supprimer(asupprimer); }} onCancel={() => setAsupprimer(null)} />
    </div>
  );
}
