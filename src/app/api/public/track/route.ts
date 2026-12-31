// src/app/api/public/track/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getClientIp, limiteMemoire, corpsTropGros } from "@/lib/rate-limit";

type TrackTable = "demande_visites" | "demande_clics";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Route publique sans authentification : on borne la taille de chaque champ stocké.
const borne = (v: unknown, max: number): string | null =>
  typeof v === "string" && v ? v.slice(0, max) : null;

export async function POST(req: NextRequest) {
  if (corpsTropGros(req, 20_000)) return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  // Réponse « ok » silencieuse au-delà de 60 appels / minute / IP : le suivi ne doit jamais être un moyen de saturer la base.
  if (limiteMemoire(`track:${getClientIp(req)}`, 60, 60_000)) return NextResponse.json({ success: true });
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });

  const {
    table, user_id, type_clic,
    referrer, user_agent, device_type, navigateur, os, langue,
    page, mode,
  } = body as {
    table?: TrackTable;
    user_id?: string;
    type_clic?: string;
    referrer?: string | null;
    user_agent?: string;
    device_type?: string;
    navigateur?: string;
    os?: string;
    langue?: string;
    page?: string;
    mode?: string | null;
  };

  if (!table || (table !== "demande_visites" && table !== "demande_clics") || typeof user_id !== "string" || !UUID_RE.test(user_id)) {
    return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  // Géolocalisation approximative — headers injectés automatiquement par le edge
  // network Vercel sur chaque requête, aucun appel externe ni dépendance nécessaire.
  // Absents en local (dev), présents une fois déployé sur Vercel.
  const pays = req.headers.get("x-vercel-ip-country") || null;
  const region = req.headers.get("x-vercel-ip-country-region") || null;
  const villeRaw = req.headers.get("x-vercel-ip-city");
  let ville: string | null = null;
  if (villeRaw) {
    try { ville = decodeURIComponent(villeRaw); } catch { ville = villeRaw; } // en-tête mal encodé → valeur brute
  }

  // Coordonnées approximatives de la ville (même source) : arrondies à ~1 km, ignorées si invalides.
  const coord = (h: string, min: number, max: number): number | null => {
    const n = Number(req.headers.get(h));
    return req.headers.get(h) && Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
  };
  const latitude = coord("x-vercel-ip-latitude", -90, 90);
  const longitude = coord("x-vercel-ip-longitude", -180, 180);

  const row: Record<string, unknown> = {
    user_id,
    referrer: borne(referrer, 500),
    user_agent: borne(user_agent, 500),
    device_type: borne(device_type, 50),
    navigateur: borne(navigateur, 100),
    os: borne(os, 100),
    langue: borne(langue, 35),
    pays,
    region,
    ville,
  };

  if (table === "demande_visites") {
    row.page = borne(page, 300);
    row.mode = borne(mode, 50);
  }

  if (table === "demande_clics") {
    row.type_clic = borne(type_clic, 80) ?? "ajout_contact";
  }

  // Les colonnes latitude/longitude n'existent que sur demande_visites et seulement après la migration 014 :
  // si elles manquent, on enregistre la visite sans coordonnées plutôt que de la perdre.
  let { error } = await supabase.from(table).insert(table === "demande_visites" && latitude != null && longitude != null ? { ...row, latitude, longitude } : row);
  if (error && table === "demande_visites" && /latitude|longitude/i.test(error.message)) {
    ({ error } = await supabase.from(table).insert(row));
  }
  if (error) {
    console.error(`Erreur tracking (${table}):`, error);
    return NextResponse.json({ error: "Erreur d'enregistrement." }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
