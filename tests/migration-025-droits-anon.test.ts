import { describe, it, expect } from "vitest";
import { nouvelleBase, appliquerMigrations } from "./helpers/pg";

describe("025 — droits anon réduits au strict nécessaire", async () => {
  const db = await nouvelleBase();
  await db.exec("alter default privileges in schema public grant all on tables to anon, authenticated");
  await appliquerMigrations(db);
  const droit = async (sql: string) => ((await db.query(sql)).rows[0] as { v: boolean }).v;

  it("anon n'a aucun droit sur les tables métier", async () => {
    for (const t of ["profil", "clients", "devis", "factures", "demandes_client", "demande_rate_limit"]) {
      expect(await droit(`select has_table_privilege('anon','public.${t}','select') as v`), t).toBe(false);
      expect(await droit(`select has_table_privilege('anon','public.${t}','insert') as v`), t).toBe(false);
    }
  });
  it("anon lit seulement les réalisations et la vue profil_public", async () => {
    expect(await droit("select has_table_privilege('anon','public.realisations','select') as v")).toBe(true);
    expect(await droit("select has_table_privilege('anon','public.realisations','insert') as v")).toBe(false);
    expect(await droit("select has_table_privilege('anon','public.profil_public','select') as v")).toBe(true);
  });
  it("anon n'exécute que les fonctions à jeton, authenticated garde les autres", async () => {
    await db.exec("create function public.sign_devis(p_token text, p_signature text) returns void language sql as 'select 1'");
    await db.exec("create function public.fonction_interne() returns void language sql as 'select 1'");
    await db.exec(await (await import("node:fs/promises")).readFile("supabase/migrations/025_securite_droits_anon.sql", "utf8"));
    expect(await droit("select has_function_privilege('anon','public.sign_devis(text,text)','execute') as v")).toBe(true);
    expect(await droit("select has_function_privilege('anon','public.fonction_interne()','execute') as v")).toBe(false);
    expect(await droit("select has_function_privilege('anon','public.handle_new_user()','execute') as v")).toBe(false);
    expect(await droit("select has_function_privilege('authenticated','public.sign_devis(text,text)','execute') as v")).toBe(true);
  });
});
