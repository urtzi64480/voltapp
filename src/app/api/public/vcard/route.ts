// Fiche contact (.vcf) d'un client, ouverte par un lien signé de 2 minutes (voir /api/clients/[id]/vcard-lien).
// Sur iPhone, Safari affiche directement la fiche « Contact » avec « Créer un nouveau contact ».
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { construireVcard, nomFichierVcard } from "@/lib/vcard";
import { verifierLienVcard } from "@/lib/vcard-lien";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const texte = (m: string, status: number) => new NextResponse(m, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("c") ?? "";
  const exp = Number(req.nextUrl.searchParams.get("e"));
  const sig = req.nextUrl.searchParams.get("s") ?? "";
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!UUID_RE.test(id) || !verifierLienVcard(secret, id, exp, sig)) return texte("Lien expiré ou invalide : recommence depuis la fiche client.", 403);
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, secret);
  const { data: c, error } = await supabase.from("clients")
    .select("nom, prenom, telephone, email, adresse, code_postal, ville, notes, disponibilites, type_client").eq("id", id).maybeSingle();
  if (error) return texte("Lecture impossible.", 500);
  if (!c) return texte("Client introuvable.", 404);
  return new NextResponse(construireVcard(c), {
    status: 200,
    headers: { "content-type": "text/vcard; charset=utf-8", "content-disposition": `inline; filename="${nomFichierVcard(c)}"`, "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" },
  });
}
