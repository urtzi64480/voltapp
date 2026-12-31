// src/app/api/public/jeu-lead/route.ts
// Reçoit les leads du jeu « La Maison Piégée » (public/jeu/index.html) et les enregistre
// dans demandes_client (visibles dans /leads, avec notification push), comme une demande de devis.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isRateLimited, recordAttempt, getClientIp, isTooFast, corpsTropGros } from "@/lib/rate-limit";
import { notifierProprietaire } from "@/lib/push-serveur";
import { notifDemandeDevis } from "@/lib/push-evenements";
import { jeuActif, jeuPromo } from "@/lib/jeux-promo";

// UUID Elektron — même exception que src/app/page.tsx et middleware.ts (hardcodé volontairement).
const USER_ID = "d506c94e-40c7-4bcd-a48c-97e86f4ea7c0";

const CODE_RE = /^GEGE-[A-Z0-9]{6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: NextRequest) {
  if (corpsTropGros(req, 100000)) return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.source !== "string" || !jeuPromo(body.source)) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  const type = body.type === "promo" ? "promo" : "checklist";
  const nom = txt(body.name, 80);
  const email = txt(body.email, 120);
  const telephone = txt(body.phone, 20);
  const commune = txt(body.commune, 80);
  const need = txt(body.need, 60);
  const code = txt(body.code, 20);

  if (!nom || !EMAIL_RE.test(email) || body.consent !== true) {
    return NextResponse.json({ error: "Champs requis manquants." }, { status: 400 });
  }
  if (type === "promo" && (!telephone || !commune || !CODE_RE.test(code))) {
    return NextResponse.json({ error: "Champs requis manquants." }, { status: 400 });
  }

  if (type === "promo" && !jeuActif(body.source as string)) {
    return NextResponse.json({ error: "Le jeu est terminé." }, { status: 410 });
  }

  // Les contrôles anti-bot répondent « succès » sans rien enregistrer (comme /api/public/demande).
  if (isTooFast(body.loadedAt)) return NextResponse.json({ success: true });

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const ip = getClientIp(req);
  if (await isRateLimited(supabase, ip, "devis")) {
    return NextResponse.json({ error: "Trop d'envois récents. Réessayez dans quelques minutes." }, { status: 429 });
  }

  const accuracy = typeof body.accuracy === "number" && Number.isFinite(body.accuracy) ? Math.round(body.accuracy) : null;
  const expiresAt = txt(body.expiresAt, 40);
  const lignes = [
    type === "promo" ? `Jeu « La Maison Piégée » — CODE ${code} (offre : ${txt(body.offer, 120)}, valable jusqu'au ${expiresAt.slice(0, 10)})` : "Jeu « La Maison Piégée » — a demandé le guide NF C 15-100",
    accuracy !== null ? `Précision au jeu : ${accuracy} %` : "",
    need ? `Projet : ${need}` : "",
    `Email : ${email}`,
  ].filter(Boolean);

  const { error: insErr } = await supabase.from("demandes_client").insert({
    user_id: USER_ID,
    statut: "nouveau",
    nom,
    telephone: telephone || "non renseigné",
    email,
    adresse_chantier: commune || "non renseignée",
    type_travaux: [type === "promo" ? "Jeu – code déplacement offert" : "Jeu – guide NF C 15-100"],
    description: lignes.join("\n"),
    photos: [],
  });

  if (insErr) {
    console.error("Erreur insertion lead jeu:", insErr);
    return NextResponse.json({ error: "Une erreur est survenue. Réessayez ou appelez-nous directement." }, { status: 500 });
  }

  await recordAttempt(supabase, ip, "devis");
  await notifierProprietaire(USER_ID, notifDemandeDevis(nom, [type === "promo" ? `Jeu : code ${code}` : "Jeu : guide NF C 15-100"], commune ? `Commune : ${commune}` : null));

  return NextResponse.json({ success: true });
}
