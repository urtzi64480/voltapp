// src/components/JeuStats.tsx
// Suivi du jeu « La Maison Piégée » : parties lancées (signal anonyme du jeu), clics depuis la page d'accueil, codes gagnés.
"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Loader2, Smartphone, Monitor, Gamepad2, Gift } from "lucide-react";
import Link from "next/link";

interface Partie { created_at: string; ville: string | null; pays: string | null; device_type: string | null; }

const dateCourte = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " ·");

export default function JeuStats({ userId }: { userId: string }) {
  const [loading, setLoading] = useState(true);
  const [parties, setParties] = useState<Partie[]>([]);
  const [nbParties, setNbParties] = useState(0);
  const [nbClics, setNbClics] = useState(0);
  const [nbCodes, setNbCodes] = useState(0);
  const [nbGuides, setNbGuides] = useState(0);

  useEffect(() => {
    (async () => {
      const compte = (type: string) =>
        supabase.from("demande_clics").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("type_clic", type);
      const [recent, total, clics, codes, guides] = await Promise.all([
        supabase.from("demande_clics").select("created_at, ville, pays, device_type").eq("user_id", userId).eq("type_clic", "jeu_partie").order("created_at", { ascending: false }).limit(10),
        compte("jeu_partie"),
        compte("clic_jeu"),
        supabase.from("demandes_client").select("id", { count: "exact", head: true }).eq("user_id", userId).contains("type_travaux", ["Jeu – code déplacement offert"]),
        supabase.from("demandes_client").select("id", { count: "exact", head: true }).eq("user_id", userId).contains("type_travaux", ["Jeu – guide NF C 15-100"]),
      ]);
      setParties((recent.data ?? []) as Partie[]);
      setNbParties(total.count ?? 0);
      setNbClics(clics.count ?? 0);
      setNbCodes(codes.count ?? 0);
      setNbGuides(guides.count ?? 0);
      setLoading(false);
    })();
  }, [userId]);

  if (loading) return <div className="flex items-center justify-center py-8"><Loader2 size={20} className="animate-spin text-ink-400" /></div>;

  const kpi = (v: number, l: string) => (
    <div className="bg-ink-50 rounded-xl p-3 text-center">
      <p className="text-xl font-bold text-ink-900">{v}</p>
      <p className="text-ink-400 text-xs">{l}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {kpi(nbClics, "Clics depuis l'accueil")}
        {kpi(nbParties, "Parties lancées")}
        {kpi(nbCodes, "Codes gagnés")}
        {kpi(nbGuides, "Guides demandés")}
      </div>
      <p className="text-ink-400 text-xs flex items-center gap-1.5">
        <Gift size={13} /> Les codes et guides arrivent dans <Link href="/leads" className="underline text-volt-700">Demandes</Link>. Une partie est comptée une fois par appareil et par 12 h.
      </p>
      <div>
        <p className="text-xs font-semibold text-ink-600 mb-2 flex items-center gap-1.5"><Gamepad2 size={14} /> 10 dernières parties</p>
        <div className="space-y-2">
          {parties.map((p, i) => (
            <div key={`${p.created_at}-${i}`} className="bg-ink-50 rounded-xl p-3 text-sm flex items-center justify-between gap-2">
              <span className="text-ink-800 font-medium flex items-center gap-1.5 min-w-0">
                {p.device_type === "desktop" ? <Monitor size={14} className="shrink-0 text-ink-500" /> : <Smartphone size={14} className="shrink-0 text-ink-500" />}
                <span className="truncate">{p.ville ? `${p.ville}${p.pays ? ` · ${p.pays}` : ""}` : "Lieu inconnu"}</span>
              </span>
              <span className="text-ink-400 text-xs shrink-0">{dateCourte(p.created_at)}</span>
            </div>
          ))}
          {parties.length === 0 && <p className="text-ink-300 text-sm">Aucune partie enregistrée pour le moment.</p>}
        </div>
      </div>
    </div>
  );
}
