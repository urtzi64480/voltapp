// src/lib/jeux-promo.ts
// Registre des jeux promo (aimants à leads de la page publique).
//
// Pour ajouter un autre jeu :
//   1. Déposer sa page statique dans public/<dossier>/index.html et ajouter le rewrite dans next.config.mjs.
//   2. Ajouter une entrée ci-dessous (id = valeur du champ `source` envoyé à /api/public/jeu-lead).
//   3. Afficher sa carte sur src/app/demande/[userId]/page.tsx (même modèle que « maison-piegee »).
//   4. Autoriser son préfixe dans src/middleware.ts (routes publiques).
// L'API /api/public/jeu-lead (leads dans demandes_client) refuse déjà les codes d'un jeu terminé.
// Le jeu actuel garde aussi sa date de fin dans public/jeu/index.html (CONFIG.END_ISO) : les deux doivent rester identiques.

export interface JeuPromo {
  id: string;
  url: string;
  finISO: string;     // premier instant où le jeu n'est plus disponible
  finLabel: string;   // dernier jour, affiché au public
}

export const JEUX_PROMO: JeuPromo[] = [
  {
    id: "maison-piegee",
    url: "/jeu",
    finISO: "2027-03-01T00:00:00+01:00",
    finLabel: "28 février 2027",
  },
];

export function jeuPromo(id: string): JeuPromo | undefined {
  return JEUX_PROMO.find((j) => j.id === id);
}

export function jeuActif(id: string, maintenantMs: number = Date.now()): boolean {
  const j = jeuPromo(id);
  return !!j && maintenantMs < new Date(j.finISO).getTime();
}
