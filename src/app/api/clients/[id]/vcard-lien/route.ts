// Crée un lien signé de 10 minutes vers la fiche contact d'un client de l'électricien connecté.
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { signerLienVcard } from "@/lib/vcard-lien";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!UUID_RE.test(params.id)) return NextResponse.json({ error: "Client invalide." }, { status: 400 });
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return NextResponse.json({ error: "Configuration serveur incomplète." }, { status: 500 });
  const cookieStore = cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { get: (n: string) => cookieStore.get(n)?.value, set: () => {}, remove: () => {} } });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non connecté." }, { status: 401 });
  const { data: c, error } = await supabase.from("clients").select("id").eq("id", params.id).eq("user_id", user.id).maybeSingle();
  if (error) return NextResponse.json({ error: "Lecture impossible." }, { status: 500 });
  if (!c) return NextResponse.json({ error: "Client introuvable." }, { status: 404 });
  const { exp, sig } = signerLienVcard(secret, params.id);
  return NextResponse.json({ url: `${req.nextUrl.origin}/api/public/vcard?c=${params.id}&e=${exp}&s=${sig}` }, { headers: { "cache-control": "no-store" } });
}
