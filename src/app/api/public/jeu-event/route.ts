// src/app/api/public/jeu-event/route.ts
// Signal anonyme « quelqu'un lance une partie » envoyé par public/jeu/index.html → notification push à l'électricien.
// Aucune donnée personnelle : seulement un événement (+ lieu approximatif et appareil, comme le suivi des visites). Le jeu limite déjà à 1 signal / 12 h / appareil ; on ajoute
// ici un délai par IP et un tag de notification fixe (les alertes se remplacent au lieu de s'empiler).
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getClientIp, isTooFast } from "@/lib/rate-limit";
import { notifierProprietaire } from "@/lib/push-serveur";
import { jeuActif, jeuPromo } from "@/lib/jeux-promo";
import { peutNotifier } from "@/lib/jeu-ping";

// UUID Elektron — même exception que jeu-lead, middleware.ts et la page d'accueil publique.
const USER_ID = "d506c94e-40c7-4bcd-a48c-97e86f4ea7c0";
const vus = new Map<string, number>();

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.source !== "string" || !jeuPromo(body.source) || body.event !== "play") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }
  // Jeu terminé, robot ou doublon récent : on répond « ok » sans rien envoyer.
  if (!jeuActif(body.source) || isTooFast(body.loadedAt) || !peutNotifier(vus, getClientIp(req), Date.now())) {
    return NextResponse.json({ success: true });
  }
  // Trace dans le journal des clics (visible dans CRM > Jeu) : lieu approximatif et appareil, sans donnée personnelle.
  try {
    const h = (n: string) => req.headers.get(n) || null;
    let ville = h("x-vercel-ip-city");
    if (ville) { try { ville = decodeURIComponent(ville); } catch { /* valeur brute */ } }
    const ua = (h("user-agent") ?? "").slice(0, 500);
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { error } = await db.from("demande_clics").insert({
      user_id: USER_ID, type_clic: "jeu_partie", user_agent: ua,
      device_type: /mobile|android|iphone|ipad/i.test(ua) ? "mobile" : "desktop",
      pays: h("x-vercel-ip-country"), region: h("x-vercel-ip-country-region"), ville,
    });
    if (error) console.error("Erreur trace partie jeu:", error);
  } catch (e) { console.error("Erreur trace partie jeu:", e); }
  await notifierProprietaire(USER_ID, {
    titre: "Quelqu’un joue à La Maison Piégée",
    corps: "Une nouvelle partie vient d’être lancée.",
    url: "/crm",
    tag: "jeu-partie",
  });
  return NextResponse.json({ success: true });
}
