import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// UUID Elektron — même exception que demande/page.tsx (hardcodé volontairement).
const USER_ID = "d506c94e-40c7-4bcd-a48c-97e86f4ea7c0";

// Ancienne URL Vercel affichée sur les cartes de visite imprimées — à rediriger en permanence.
const OLD_VERCEL_HOST = "voltapp-ten.vercel.app";
const NEW_DOMAIN = "elektron-electricite.fr";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hostname = request.headers.get("host") || "";

  // ── 1. Ancien host Vercel (cartes de visite) → toujours /login sur le nouveau domaine. ──
  //    DOIT être vérifié avant le routage de la racine "/", sinon une visite sur
  //    l'ancien host atterrit sur /demande en gardant l'ancien hostname, sans jamais
  //    être redirigée. Ici le chemin n'est volontairement PAS préservé : quel que soit
  //    ce qui est tapé sur l'ancien host, on renvoie vers l'espace de connexion.
  if (hostname === OLD_VERCEL_HOST) {
    const url = new URL(`/login`, `https://${NEW_DOMAIN}`);
    return NextResponse.redirect(url, 301);
  }

  // ── 2. Racine du site (sur le nouveau domaine) = page publique de demande client. ──
  if (pathname === "/") {
    return NextResponse.redirect(new URL(`/demande/${USER_ID}`, request.url));
  }

  // ── 3. Routes publiques — pas d'auth requise ──
  //    /a-propos et /api/public/* : visiteurs anonymes (clients qui scannent le
  //    QR code, formulaire de RDV). /images : assets statiques référencés par ces
  //    mêmes pages publiques (photo de présentation, vignette). /devis/signer et /liste :
  //    liens envoyés directement aux clients (signature du devis, liste de courses après
  //    devis signé) — sans ça, un client sans session (le cas normal) est redirigé vers
  //    /login au lieu de sa page. /robots.txt et /sitemap.xml : générés par Next.js
  //    (src/app/robots.ts, src/app/sitemap.ts) et lus par les crawlers sans session —
  //    sans cette exception ils étaient redirigés vers /login, invisibles pour Google.
  //    /facture/<uid>/<fichier> : lien d'une facture envoyée par SMS (aperçu avec le logo + téléchargement du PDF).
  //    /auth/confirm : page d'activation / réinitialisation du mot de passe (lien email, sans session).
  //    /tableau/[id]/public : tableau électrique partagé au client (QR code / lien).
  const isTableauPublic = /^\/tableau\/[^/]+\/public\/?$/.test(pathname);
  // Correspondance par SEGMENT : "/demande" ne doit pas laisser passer "/demandes" (page privée
  // de l'artisan). Un simple startsWith("/demande") la rendait publique, sans contrôle de session.
  const estSousChemin = (prefixe: string) => pathname === prefixe || pathname.startsWith(`${prefixe}/`);
  if (
    isTableauPublic ||
    estSousChemin("/login") ||
    estSousChemin("/auth/confirm") ||
    estSousChemin("/demande") ||
    estSousChemin("/devis/signer") ||
    estSousChemin("/facture") ||
    estSousChemin("/liste") ||
    estSousChemin("/a-propos") ||
    estSousChemin("/api/public") ||
    estSousChemin("/images") ||
    estSousChemin("/carte-nfc") ||
    estSousChemin("/jeu") ||
    estSousChemin("/mon-installation") ||
    pathname === "/sw.js" ||
    pathname === "/icon-192.png" ||
    pathname === "/icon-512.png" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml"
  ) {
    return NextResponse.next();
  }

  // ── 4. Tout le reste nécessite une session ──
  const response = NextResponse.next();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options?: Record<string, unknown> }[]) {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options as Parameters<typeof response.cookies.set>[2]);
          });
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.json|icons|apple-touch-icon.png).*)",],
};
