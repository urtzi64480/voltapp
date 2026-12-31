import { describe, it, expect } from "vitest";
import { nouvelleBase, appliquerMigrations } from "./helpers/pg";

const A = "11111111-1111-1111-1111-111111111111";

describe("024 — le profil n'est plus lisible sans connexion", async () => {
  const db = await nouvelleBase();
  // Comme Supabase : toute table créée dans « public » est accordée par défaut à anon et authenticated (RLS décide ensuite).
  await db.exec("alter default privileges in schema public grant all on tables to anon, authenticated");
  await appliquerMigrations(db);
  await db.exec(`insert into auth.users (id, email) values ('${A}', 'a@x.fr') on conflict do nothing`);
  await db.exec(`insert into profil (id, nom_entreprise, iban) values ('${A}', 'Elektron', 'FR76 SECRET') on conflict (id) do update set nom_entreprise = 'Elektron', iban = 'FR76 SECRET'`);
  const enTantQue = async (role: "anon" | "authenticated", uid: string | null, sql: string) => {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
    await db.exec(`set role ${role}`);
    try { return await db.query(sql); } finally { await db.exec("reset role"); }
  };
  it("un visiteur ne lit ni l'IBAN ni le profil, seulement la vue nom + logo", async () => {
    await expect(enTantQue("anon", null, "select * from profil")).rejects.toThrow(); // depuis 025 : aucun droit du tout
    await expect(enTantQue("anon", null, "select iban from profil_public")).rejects.toThrow();
    const r = (await enTantQue("anon", null, "select nom_entreprise from profil_public")).rows as { nom_entreprise: string }[];
    expect(r[0].nom_entreprise).toBe("Elektron");
  });
  it("un visiteur ne peut ni modifier ni créer un profil", async () => {
    await expect(enTantQue("anon", null, "update profil set nom_entreprise = 'pirate'")).rejects.toThrow();
    await expect(enTantQue("anon", null, `insert into profil (id) values (gen_random_uuid())`)).rejects.toThrow();
  });
  it("le propriétaire lit toujours son profil complet", async () => {
    const r = (await enTantQue("authenticated", A, "select iban from profil")).rows as { iban: string }[];
    expect(r[0].iban).toBe("FR76 SECRET");
  });
  it("un visiteur ne peut plus insérer directement une demande (seule l'API le peut)", async () => {
    await expect(enTantQue("anon", null, `insert into demandes_client (user_id, nom) values ('${A}', 'spam')`)).rejects.toThrow();
  });
});
