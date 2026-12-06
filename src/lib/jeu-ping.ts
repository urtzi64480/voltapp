// src/lib/jeu-ping.ts
// Anti-doublon des notifications « quelqu'un joue » : une seule alerte par visiteur (IP) et par fenêtre.
// Mémoire du processus serverless : suffisant ici (le jeu envoie déjà au plus 1 signal / 12 h / appareil,
// et la notification porte un tag fixe qui remplace la précédente sur le téléphone).
export const JEU_PING_COOLDOWN_MS = 30 * 60 * 1000;
const MAX_ENTREES = 500;

export function peutNotifier(vus: Map<string, number>, ip: string, maintenant: number, cooldownMs: number = JEU_PING_COOLDOWN_MS): boolean {
  if (vus.size > MAX_ENTREES) {
    for (const [k, t] of vus) if (maintenant - t >= cooldownMs) vus.delete(k);
    if (vus.size > MAX_ENTREES) vus.clear();
  }
  const cle = ip && ip !== "unknown" ? ip : "inconnue";
  const dernier = vus.get(cle);
  if (dernier !== undefined && maintenant - dernier < cooldownMs) return false;
  vus.set(cle, maintenant);
  return true;
}
