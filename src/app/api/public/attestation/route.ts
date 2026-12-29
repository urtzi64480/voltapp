// src/app/api/public/attestation/route.ts
// Attestation d'assurance (décennale / RC pro) consultable par les clients via le QR code de la page publique.
//  · ?userId=<uuid>&verifier=1 → JSON { disponible } (la page publique n'affiche le QR code que si c'est vrai) ;
//  · ?userId=<uuid>            → le fichier d'attestation lui-même, servi directement par cette adresse (PAS de redirection vers un lien
//    signé : ce lien expire, et une page rouverte plus tard donnait « InvalidJWT / exp claim timestamp check failed »), sinon une page d'explication.
// Jamais d'attestation expirée ou non commencée (on n'affirme pas une couverture qui n'existe pas) ; seul le fichier d'attestation est exposé.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { attestationUtilisable, type InfosAssurance } from "@/lib/assurance";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store"; // Next met en cache les fetch de supabase-js : sans ça la route relisait l'ANCIENNE ligne de profil (ancienne attestation, fichier supprimé → « n'a pas pu être ouverte »).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKET = "documents-pro";
// Jamais de copie en cache (navigateur, visionneuse PDF du téléphone, CDN) : après un remplacement, c'est toujours la dernière attestation.
const SANS_CACHE = { "cache-control": "no-store, no-cache, must-revalidate, max-age=0", pragma: "no-cache", expires: "0", "cdn-cache-control": "no-store", "vercel-cdn-cache-control": "no-store" } as const;

/** Type du fichier d'après son contenu (signature binaire) ; null = format non servi. */
/** Client Supabase serveur sans aucun cache de données Next (ligne de profil et fichier toujours relus à chaque requête). */
const clientSansCache = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  auth: { persistSession: false },
});

function typeMime(b: Uint8Array): { mime: string; ext: string } | null {
  if (b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  return null;
}

const page = (message: string, status: number) => new NextResponse(
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Attestation d'assurance</title></head>` +
  `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#1c1917;text-align:center"><h1 style="font-size:1.25rem">Attestation d'assurance</h1><p style="color:#57534e;line-height:1.5">${message}</p></body></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
);

async function attestationDe(userId: string): Promise<{ chemin: string; nom: string | null; depot: string | null } | null> {
  const supabase = clientSansCache();
  const { data, error } = await supabase.from("profil")
    .select("assurance_assureur, assurance_debut, assurance_fin, assurance_fichier, assurance_fichier_nom").eq("id", userId).maybeSingle();
  if (error || !data) return null;
  const a = data as InfosAssurance;
  if (!a.assurance_fichier || !attestationUtilisable(a)) return null;
  const ts = Number(/attestation-decennale-(\d{10,})\./.exec(a.assurance_fichier)?.[1]);
  return { chemin: a.assurance_fichier, nom: a.assurance_fichier_nom ?? null, depot: Number.isFinite(ts) && ts > 0 ? new Date(ts).toISOString() : null };
}

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("userId") ?? "";
  const verifier = req.nextUrl.searchParams.get("verifier") === "1";
  if (!UUID_RE.test(userId)) return verifier ? NextResponse.json({ disponible: false }, { status: 400 }) : page("Lien invalide.", 400);

  try {
    const att = await attestationDe(userId);
    if (verifier) return NextResponse.json({ disponible: !!att, version: att ? (att.chemin.split("/").pop() ?? "") : null, nom: att?.nom ?? null, depot: att?.depot ?? null }, { headers: SANS_CACHE });
    if (!att) return page("L'attestation n'est pas disponible en ligne pour le moment. Vous pouvez me la demander directement, je vous l'envoie avec plaisir.", 404);

    const supabase = clientSansCache();
    const { data, error } = await supabase.storage.from(BUCKET).download(att.chemin);
    if (error || !data) return page("L'attestation n'a pas pu être ouverte. Merci de réessayer dans un instant.", 502);
    const octets = new Uint8Array(await data.arrayBuffer());
    const type = typeMime(octets);
    if (!type) return page("L'attestation n'a pas pu être ouverte (format de fichier non reconnu).", 502);
    return new NextResponse(octets, {
      status: 200,
      headers: {
        "content-type": type.mime,
        // Nom différent à chaque nouveau dépôt : un fichier téléchargé se distingue de l'ancien.
        "content-disposition": `inline; filename="attestation-assurance-${(att.chemin.split("/").pop() ?? "").replace(/\D/g, "").slice(0, 13) || "x"}.${type.ext}"`,
        "x-attestation-fichier": att.chemin.split("/").pop() ?? "",
        ...SANS_CACHE,
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return verifier ? NextResponse.json({ disponible: false }, { status: 500 }) : page("Service momentanément indisponible. Merci de réessayer.", 500);
  }
}
