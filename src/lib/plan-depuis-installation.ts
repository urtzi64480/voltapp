// Reprise du plan dessiné par le client (outil « Préparez votre installation ») dans le plan VoltApp.
// Chaque pièce devient un rectangle (mètres) de même position et mêmes mesures. Les contours sont posés SANS « modeleMurs » :
// le plan les lit alors comme des faces intérieures finies et ajoute les murs vers l'extérieur (voir migrerModeleMurs),
// donc les mesures du client restent les dimensions intérieures. Les appareillages ne sont pas repris : le client donne des
// quantités, pas des emplacements précis.
import type { Niveau, Piece, PieceType } from "./maison-types";
import type { PlanClient, TypePiecePlan } from "./installation-lead";
import { TYPES_PIECE_PLAN } from "./installation-lead";

const TYPE_VOLTAPP: Record<TypePiecePlan, PieceType> = {
  entree: "circulation", couloir: "circulation", sejour: "sejour", cuisine: "cuisine", chambre: "chambre", sdb: "sdb",
  wc: "wc", bureau: "autre", buanderie: "autre", garage: "garage", ext: "exterieur", autre: "autre",
};

/** JSON enregistré dans la demande → niveaux prêts pour projets.maison_config ({ niveaux }), ou null si illisible. */
export function niveauxDepuisPlanInstallation(brut: string | null | undefined): Niveau[] | null {
  if (!brut) return null;
  let plan: PlanClient;
  try { plan = JSON.parse(brut) as PlanClient; } catch { return null; }
  if (!plan || plan.v !== 1 || !Array.isArray(plan.pieces) || plan.pieces.length === 0) return null;
  const valides = plan.pieces.filter(p => p && (TYPES_PIECE_PLAN as readonly string[]).includes(p.type)
    && [p.x, p.z, p.w, p.d].every(n => typeof n === "number" && Number.isFinite(n)) && p.w > 0 && p.d > 0);
  if (!valides.length) return null;
  // Origine : le plan démarre à 1 m du coin haut-gauche (marge pour les murs et les cotes), identique pour tous les étages
  // afin que les pièces d'un étage restent au-dessus de celles du dessous.
  const minX = Math.min(...valides.map(p => p.x)), minZ = Math.min(...valides.map(p => p.z));
  const etages = Array.from(new Set(valides.map(p => Math.trunc(p.niv ?? 0)))).sort((a, b) => a - b);
  let idPiece = 0;
  return etages.map((niv, i): Niveau => ({
    id: i + 1,
    nom: niv < 0 ? "Sous-sol" : niv === 0 ? "Rez-de-chaussée" : `Étage ${niv}`,
    type: niv < 0 ? "sous_sol" : niv === 0 ? "rdc" : "etage",
    ordre: niv,
    pieces: valides.filter(p => Math.trunc(p.niv ?? 0) === niv).map((p): Piece => {
      const x = Math.round((p.x - minX + 1) * 100) / 100, y = Math.round((p.z - minZ + 1) * 100) / 100;
      return {
        id: ++idPiece,
        nom: p.nom,
        type: TYPE_VOLTAPP[p.type],
        contour: [{ x, y }, { x: x + p.w, y }, { x: x + p.w, y: y + p.d }, { x, y: y + p.d }],
        appareillages: [],
      };
    }),
  }));
}
