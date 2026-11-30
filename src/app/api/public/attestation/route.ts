// src/app/api/public/attestation/route.ts
// Attestation d'assurance (décennale / RC pro) consultable par les clients via le QR code de la page publique.
//  · ?userId=<uuid>&verifier=1 → JSON { disponible } (la page publique n'affiche le QR code que si c'est vrai) ;
//  · ?userId=<uuid>            → redirection vers l'attestation (lien signé court), sinon une page d'explication.
// Jamais d'attestation expirée ou non commencée (on n'affirme pas une couverture qui n'existe pas) ; seul le fichier d'attestation est exposé.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { attestationUtilisable, type InfosAssurance } from "@/lib/assurance";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKET = "documents-pro";
const DUREE_LIEN_SECONDES = 300;

const page = (message: string, status: number) => new NextResponse(
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Attestation d'assurance</title></head>` +
  `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#1c1917;text-align:center"><h1 style="font-size:1.25rem">Attestation d'assurance</h1><p style="color:#57534e;line-height:1.5">${message}</p></body></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
);

async function attestationDe(userId: string): Promise<{ chemin: string } | null> {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data, error } = await supabase.from("profil")
    .select("assurance_assureur, assurance_debut, assurance_fin, assurance_fichier").eq("id", userId).maybeSingle();
  if (error || !data) return null;
  const a = data as InfosAssurance;
  if (!a.assurance_fichier || !attestationUtilisable(a)) return null;
  return { chemin: a.assurance_fichier };
}

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("userId") ?? "";
  const verifier = req.nextUrl.searchParams.get("verifier") === "1";
  if (!UUID_RE.test(userId)) return verifier ? NextResponse.json({ disponible: false }, { status: 400 }) : page("Lien invalide.", 400);

  try {
    const att = await attestationDe(userId);
    if (verifier) return NextResponse.json({ disponible: !!att }, { headers: { "cache-control": "no-store" } });
    if (!att) return page("L'attestation n'est pas disponible en ligne pour le moment. Vous pouvez me la demander directement, je vous l'envoie avec plaisir.", 404);

    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(att.chemin, DUREE_LIEN_SECONDES);
    if (error || !data?.signedUrl) return page("L'attestation n'a pas pu être ouverte. Merci de réessayer dans un instant.", 502);
    return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "cache-control": "no-store" } });
  } catch {
    return verifier ? NextResponse.json({ disponible: false }, { status: 500 }) : page("Service momentanément indisponible. Merci de réessayer.", 500);
  }
}
