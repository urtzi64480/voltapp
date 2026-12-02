// Fiche contact (.vcf) d'un client de l'électricien connecté. Servie directement par cette adresse :
// sur iPhone, ouvrir le lien affiche la fiche « Contact » avec le bouton pour l'ajouter ; sur ordinateur, le fichier se télécharge.
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { construireVcard, nomFichierVcard } from "@/lib/vcard";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!UUID_RE.test(params.id)) return new NextResponse("Client invalide.", { status: 400 });
  const cookieStore = cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { get: (n: string) => cookieStore.get(n)?.value, set: () => {}, remove: () => {} } });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Non connecté.", { status: 401 });
  // user_id explicite en plus des règles d'accès : un client n'est jamais lu pour un autre compte.
  const { data: c, error } = await supabase.from("clients")
    .select("nom, prenom, telephone, email, adresse, code_postal, ville, notes, disponibilites, type_client")
    .eq("id", params.id).eq("user_id", user.id).maybeSingle();
  if (error) return new NextResponse("Lecture impossible.", { status: 500 });
  if (!c) return new NextResponse("Client introuvable.", { status: 404 });
  return new NextResponse(construireVcard(c), {
    status: 200,
    headers: {
      "content-type": "text/vcard; charset=utf-8",
      "content-disposition": `inline; filename="${nomFichierVcard(c)}"`,
      "cache-control": "no-store",
    },
  });
}
