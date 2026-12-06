// src/app/api/public/jeu-event/route.ts
// Signal anonyme « quelqu'un lance une partie » envoyé par public/jeu/index.html → notification push à l'électricien.
// Aucune donnée personnelle : seulement un événement. Le jeu limite déjà à 1 signal / 12 h / appareil ; on ajoute
// ici un délai par IP et un tag de notification fixe (les alertes se remplacent au lieu de s'empiler).
import { NextRequest, NextResponse } from "next/server";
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
  await notifierProprietaire(USER_ID, {
    titre: "Quelqu’un joue à La Maison Piégée",
    corps: "Une nouvelle partie vient d’être lancée.",
    url: "/leads",
    tag: "jeu-partie",
  });
  return NextResponse.json({ success: true });
}
