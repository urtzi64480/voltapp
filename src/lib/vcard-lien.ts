// src/lib/vcard-lien.ts — lien court et signé vers la fiche contact d'un client (serveur uniquement).
// Sert à ouvrir la fiche dans Safari sur iPhone, où la session de l'appli installée n'existe pas : le lien porte lui-même son autorisation (10 min).
import { createHmac, timingSafeEqual } from "crypto";

export const DUREE_LIEN_VCARD_MS = 10 * 60 * 1000;
const signature = (secret: string, clientId: string, exp: number) => createHmac("sha256", secret).update(`vcard|${clientId}|${exp}`).digest("hex").slice(0, 40);

export function signerLienVcard(secret: string, clientId: string, maintenant = Date.now()): { exp: number; sig: string } {
  const exp = maintenant + DUREE_LIEN_VCARD_MS;
  return { exp, sig: signature(secret, clientId, exp) };
}

export function verifierLienVcard(secret: string, clientId: string, exp: number, sig: string, maintenant = Date.now()): boolean {
  if (!secret || !Number.isFinite(exp) || exp < maintenant || exp > maintenant + DUREE_LIEN_VCARD_MS + 60_000) return false;
  const attendu = Buffer.from(signature(secret, clientId, exp)), recu = Buffer.from(String(sig));
  return attendu.length === recu.length && timingSafeEqual(attendu, recu);
}
