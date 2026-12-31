-- 025 — Verrouillage maximal des droits : un visiteur (rôle anon) n'a accès qu'à ce qui est
-- réellement public. Tout le reste passe par l'API serveur (clé service) ou par une session connectée.

-- 1. Tables et séquences : aucun droit pour anon, sauf lecture des réalisations (page /a-propos)
--    et de la vue profil_public (nom + logo).
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select on public.realisations to anon;
grant select on public.profil_public to anon;

-- Les futures tables ne donnent plus rien à anon par défaut.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- 2. Fonctions : exécutables par les utilisateurs connectés ; anon n'a que les accès par jeton
--    (liens envoyés aux clients : signature de devis, liste de courses, tableau partagé).
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'get_devis_public_liste', 'get_devis_public_liste_refs', 'get_devis_signature',
      'get_devis_signature_apercu', 'get_public_profil_by_devis_token', 'get_tableau_public',
      'get_tableau_public_projet', 'sign_devis', 'update_devis_public_liste_checked')
  loop
    execute format('grant execute on function %s to anon', f.sig);
  end loop;
end $$;
-- handle_new_user : réservée au déclencheur d'inscription.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- 3. Chemin de recherche fixé sur la dernière fonction qui n'en avait pas.
do $$ begin
  if to_regprocedure('public.update_updated_at()') is not null then
    alter function public.update_updated_at() set search_path = public;
  end if;
end $$;
