// src/app/api/public/installation-lead/route.ts
// Reçoit les demandes de l'outil « Préparez votre installation » (public/mon-installation/index.html)
// et les enregistre dans demandes_client (visibles dans /leads, avec notification push), comme une demande de devis.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isRateLimited, recordAttempt, getClientIp, isTooFast, corpsTropGros } from "@/lib/rate-limit";
import { notifierProprietaire } from "@/lib/push-serveur";
import { notifDemandeDevis } from "@/lib/push-evenements";
import { descriptionInstallation, nettoyerPieces, nettoyerPlan } from "@/lib/installation-lead";

// UUID Elektron — même exception que jeu-lead, middleware.ts et la page d'accueil publique.
const USER_ID = "d506c94e-40c7-4bcd-a48c-97e86f4ea7c0";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROJETS = ["Je rénove", "Je construis", "J’ajoute un équipement"];
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: NextRequest) {
  if (corpsTropGros(req, 1000000)) return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });

  const nom = txt(body.name, 80);
  const telephone = txt(body.phone, 20);
  const commune = txt(body.commune, 80);
  const email = txt(body.email, 120);
  const message = txt(body.message, 600);
  const projet = PROJETS.includes(txt(body.projet, 40)) ? txt(body.projet, 40) : "";
  const pieces = nettoyerPieces(body.rooms);
  const plan = nettoyerPlan(body.plan);

  if (!nom || telephone.replace(/\D/g, "").length < 10 || !commune || (email && !EMAIL_RE.test(email)) || body.consent !== true || pieces.length === 0) {
    return NextResponse.json({ error: "Champs requis manquants." }, { status: 400 });
  }

  // Les contrôles anti-bot répondent « succès » sans rien enregistrer (comme /api/public/demande).
  if (typeof body.honeypot === "string" && body.honeypot.trim() !== "") return NextResponse.json({ success: true });
  if (isTooFast(body.loadedAt)) return NextResponse.json({ success: true });

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const ip = getClientIp(req);
  if (await isRateLimited(supabase, ip, "devis")) {
    return NextResponse.json({ error: "Trop d'envois récents. Réessayez dans quelques minutes ou appelez-nous directement." }, { status: 429 });
  }

  const ligne = {
    user_id: USER_ID,
    statut: "nouveau",
    nom,
    telephone,
    email: email || null,
    adresse_chantier: commune,
    type_travaux: ["Outil 3D – installation"],
    description: descriptionInstallation(projet, pieces, email, message),
    photos: [],
  };
  const avecPlan: Record<string, unknown> = plan ? { ...ligne, plan_installation: JSON.stringify(plan) } : ligne;
  let { error: insErr } = await supabase.from("demandes_client").insert(avecPlan);
  // Migration 023 pas encore exécutée (colonne absente) : on enregistre quand même la demande, sans le plan.
  if (insErr && plan && /plan_installation/.test(`${insErr.message} ${insErr.details ?? ""}`)) {
    console.error("Colonne demandes_client.plan_installation absente (migration 023) : demande enregistrée sans le plan.");
    ({ error: insErr } = await supabase.from("demandes_client").insert(ligne));
  }

  if (insErr) {
    console.error("Erreur insertion demande outil installation:", insErr);
    return NextResponse.json({ error: "Une erreur est survenue. Réessayez ou appelez-nous directement." }, { status: 500 });
  }

  await recordAttempt(supabase, ip, "devis");
  await notifierProprietaire(USER_ID, notifDemandeDevis(nom, ["Outil 3D – installation"], `Commune : ${commune}`));

  return NextResponse.json({ success: true });
}
