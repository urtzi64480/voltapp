import type { Metadata } from "next";
import { supabase } from "@/lib/supabase";
import { nomAffiche, logoDepuisBucket } from "@/lib/apercuSignature";
import { BUCKET_FACTURES, lireLienFacture } from "@/lib/facture-partage";

// Jamais de cache : l'aperçu reflète le logo actuel de l'artisan.
export const dynamic = "force-dynamic";

async function charger(uid: string, fichier: string) {
  const lien = lireLienFacture(uid, fichier);
  if (!lien) return null;
  const pdfUrl = supabase.storage.from(BUCKET_FACTURES).getPublicUrl(lien.chemin).data.publicUrl;
  // Le fichier doit exister : un lien fabriqué à la main n'affiche rien.
  try {
    const r = await fetch(pdfUrl, { method: "HEAD", cache: "no-store" });
    if (!r.ok) return null;
  } catch { return null; }
  let entreprise = "";
  let logoUrl: string | undefined;
  try {
    const { data: p } = await supabase.from("profil_public").select("nom_entreprise, prenom, nom, logo_url").eq("id", lien.uid).maybeSingle();
    if (p) { entreprise = nomAffiche(p); logoUrl = (p as { logo_url?: string }).logo_url || undefined; }
  } catch { /* aperçu sans nom */ }
  if (!logoUrl) logoUrl = await logoDepuisBucket(supabase, lien.uid);
  return { numero: lien.numero, pdfUrl, entreprise, logoUrl };
}

// Aperçu du lien (SMS, WhatsApp, iMessage…) : logo et nom de l'artisan, comme le lien de signature d'un devis.
export async function generateMetadata({ params }: { params: { uid: string; fichier: string } }): Promise<Metadata> {
  const defaut: Metadata = { title: "Facture" };
  try {
    const f = await charger(params.uid, params.fichier);
    if (!f) return defaut;
    const title = `Facture ${f.numero}${f.entreprise ? ` — ${f.entreprise}` : ""}`;
    const description = "Téléchargez votre facture au format PDF.";
    return {
      title, description,
      ...(f.logoUrl ? { icons: { icon: f.logoUrl, apple: f.logoUrl } } : {}),
      openGraph: { type: "website", title, description, images: f.logoUrl ? [{ url: f.logoUrl, width: 512, height: 512 }] : undefined },
      twitter: { card: "summary", title, description, images: f.logoUrl ? [f.logoUrl] : undefined },
      robots: { index: false, follow: false },
    };
  } catch { return defaut; }
}

export default async function Page({ params }: { params: { uid: string; fichier: string } }) {
  const f = await charger(params.uid, params.fichier);
  if (!f) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 text-center bg-stone-50">
        <p className="text-stone-600 max-w-sm">Ce lien de facture est invalide ou n&apos;est plus disponible. Contacte ton électricien.</p>
      </main>
    );
  }
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-stone-50">
      <div className="w-full max-w-sm bg-white rounded-3xl shadow-sm border border-stone-200 p-6 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {f.logoUrl && <img src={f.logoUrl} alt={f.entreprise || "Logo"} className="h-20 w-auto max-w-full mx-auto mb-4 object-contain" />}
        {f.entreprise && <p className="font-semibold text-stone-900">{f.entreprise}</p>}
        <h1 className="text-xl font-bold text-stone-900 mt-1">Facture {f.numero}</h1>
        <p className="text-sm text-stone-500 mt-1 mb-5">Ta facture est prête au format PDF.</p>
        <a href={f.pdfUrl} className="block w-full rounded-2xl bg-stone-900 text-white font-semibold py-3.5 text-base">Télécharger la facture (PDF)</a>
      </div>
    </main>
  );
}
