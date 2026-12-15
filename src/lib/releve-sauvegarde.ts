// src/lib/releve-sauvegarde.ts
//
// Enregistrement du Relevé (téléphone). On ne renvoie JAMAIS l'état de l'écran : on relit le plan en base, on y REJOUE les
// opérations en attente (lib/releve.ts), puis on écrit seulement si personne n'a modifié le projet entre la lecture et l'écriture
// (comparaison sur updated_at). Sinon on recommence avec la nouvelle version. Les autres données du plan (circuits générés…)
// sont conservées telles quelles. Un plan illisible n'est jamais écrasé.
import { supabase } from "@/lib/supabase";
import type { Niveau } from "@/lib/maison-types";
import { OpReleve, appliquerOps } from "@/lib/releve";

export type ResultatEnregistrement = { ok: true; niveaux: Niveau[] } | { ok: false; erreur: string; reseau: boolean };

const ESSAIS = 4;

/** Lit le plan d'un projet : niveaux + horodatage (null = jamais modifié). Erreur explicite si les données sont illisibles. */
export async function lirePlanProjet(projetId: string): Promise<{ ok: true; niveaux: Niveau[]; brut: Record<string, unknown>; maj: string | null } | { ok: false; erreur: string; reseau: boolean }> {
  const { data, error } = await supabase.from("projets").select("maison_config, updated_at").eq("id", projetId).single();
  if (error || !data) return { ok: false, erreur: "Lecture du plan impossible (réseau ?).", reseau: true };
  const d = data as { maison_config?: string | null; updated_at?: string | null };
  let brut: Record<string, unknown> = {};
  if (d.maison_config && d.maison_config.trim() !== "") {
    try {
      const p = JSON.parse(d.maison_config);
      if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error("format");
      brut = p as Record<string, unknown>;
    } catch {
      return { ok: false, erreur: "Le plan enregistré est illisible : rien n'a été modifié.", reseau: false };
    }
  }
  const niveaux = Array.isArray(brut.niveaux) ? (brut.niveaux as Niveau[]) : [];
  return { ok: true, niveaux, brut, maj: d.updated_at ?? null };
}

export async function enregistrerOps(projetId: string, ops: OpReleve[]): Promise<ResultatEnregistrement> {
  if (ops.length === 0) {
    const l = await lirePlanProjet(projetId);
    return l.ok ? { ok: true, niveaux: l.niveaux } : l;
  }
  for (let essai = 0; essai < ESSAIS; essai++) {
    const l = await lirePlanProjet(projetId);
    if (!l.ok) return l;
    const niveaux = appliquerOps(l.niveaux, ops);
    const charge = JSON.stringify({ ...l.brut, niveaux });
    let q = supabase.from("projets").update({ maison_config: charge, updated_at: new Date().toISOString() } as never).eq("id", projetId);
    q = l.maj == null ? q.is("updated_at", null) : q.eq("updated_at", l.maj);
    const { data, error } = await q.select("id");
    if (error) return { ok: false, erreur: "Enregistrement impossible (réseau ?).", reseau: true };
    if (data && data.length > 0) return { ok: true, niveaux };
    // Aucune ligne modifiée : le projet a changé entre-temps (autre appareil). On rejoue sur la version récente.
  }
  return { ok: false, erreur: "Le plan est modifié en continu ailleurs : réessaie dans un instant.", reseau: false };
}
