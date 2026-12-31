/** @type {import('next').NextConfig} */
const nextConfig = {
  env: { NEXT_PUBLIC_BUILD: (process.env.VERCEL_GIT_COMMIT_SHA || "local").slice(0, 7) }, // affiché discrètement dans le pré-devis : permet de vérifier quelle version est déployée
  async rewrites() {
    // Jeu « La Maison Piégée » : page statique servie sur /jeu
    // Outil client « Préparez votre installation » (3D) : page statique servie sur /mon-installation
    return [
      { source: "/jeu", destination: "/jeu/index.html" },
      { source: "/mon-installation", destination: "/mon-installation/index.html" },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // 'unsafe-eval' uniquement en développement (Next en a besoin pour le rechargement à chaud) ; jamais en production.
              `script-src 'self' ${process.env.NODE_ENV === "production" ? "" : "'unsafe-eval' "}'unsafe-inline' https://unpkg.com`,
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
              "font-src 'self' https://fonts.gstatic.com",
              "img-src 'self' data: blob: https:",
              "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.google.com",
              "frame-src 'self'",
              "frame-ancestors 'self'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "worker-src 'self' blob:",
              "upgrade-insecure-requests",
              "manifest-src 'self'",
            ].join("; "),
          },
        ],
      },
      {
        // Le service worker doit toujours être revérifié (mise à jour immédiate des nouvelles versions).
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        source: "/manifest.json",
        headers: [
          { key: "Cache-Control", value: "no-store, must-revalidate" },
        ],
      },
    ];
  },
};
export default nextConfig;
