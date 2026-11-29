// Clés VAPID dérivées de SUPABASE_SERVICE_ROLE_KEY (déjà secrète côté serveur) : aucune variable d'environnement à ajouter.
// Même clé de service → mêmes clés VAPID à chaque déploiement ; changer la clé de service invalide les abonnements (ils se recréent).
import { createECDH, createHmac } from "crypto";
import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

const b64u = (b: Buffer) => b.toString("base64url");

export function clesVapid(secret: string): { publique: string; privee: string } {
  for (let i = 0; i < 8; i++) {
    const privee = createHmac("sha256", secret).update(`voltapp-vapid-v1:${i}`).digest();
    try {
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(privee);
      return { publique: b64u(ecdh.getPublicKey()), privee: b64u(privee) };
    } catch { /* scalaire invalide (probabilité ~2^-32) : on réessaie */ }
  }
  throw new Error("Clés VAPID impossibles à dériver");
}

export function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
}

export function configurerWebPush() {
  const k = clesVapid(process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  webpush.setVapidDetails("mailto:contact@elektron-electricite.fr", k.publique, k.privee);
  return { webpush, ...k };
}

/**
 * Envoie une notification immédiate à TOUS les appareils abonnés de l'électricien (iPhone et PC où l'application est installée et les notifications activées).
 * Ne lève jamais d'erreur et n'attend pas plus de 5 s : une panne de notification ne doit jamais empêcher l'enregistrement d'une demande.
 * `badge` = nombre d'éléments non lus (demandes de devis nouvelles + rendez-vous non consultés), affiché sur l'icône de l'application.
 */
export async function notifierProprietaire(userId: string, notif: { titre: string; corps: string; url: string; tag: string }): Promise<void> {
  const travail = async () => {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return;
    const db = admin();
    const { data: abos, error } = await db.from("push_abonnements").select("id, endpoint, p256dh, auth").eq("user_id", userId);
    if (error || !abos || abos.length === 0) return;
    const [leads, rdv] = await Promise.all([
      db.from("demandes_client").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("statut", "nouveau"),
      db.from("rdv").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("consulte", false),
    ]);
    const badge = (leads.count ?? 0) + (rdv.count ?? 0);
    const { webpush } = configurerWebPush();
    const charge = JSON.stringify({ ...notif, badge });
    await Promise.all(abos.map(async a => {
      try {
        await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, charge, { TTL: 24 * 3600, urgency: "high" });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from("push_abonnements").delete().eq("id", a.id);   // appareil désinstallé / notifications retirées
      }
    }));
  };
  try {
    await Promise.race([travail(), new Promise<void>(r => setTimeout(r, 5000))]);
  } catch (e) {
    console.error("Notification push impossible :", e);
  }
}
