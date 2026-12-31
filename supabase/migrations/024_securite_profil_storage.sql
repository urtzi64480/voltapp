-- 024 — Durcissement (audit sécurité du 2026-12-31)
-- 1) Le profil (IBAN, BIC, SIRET, adresse, contrat d'assurance, taux…) n'est PLUS lisible sans connexion.
--    Les pages publiques lisent uniquement la vue « profil_public » (nom, logo).
create or replace view public.profil_public as
  select id, nom_entreprise, prenom, nom, logo_url from public.profil;
grant select on public.profil_public to anon, authenticated;
drop policy if exists profil_public_read on public.profil;
revoke insert, update, delete, truncate on public.profil from anon;

-- 2) Les formulaires publics passent par /api/public/* (clé serveur, validation, anti-spam) :
--    plus aucune insertion directe avec la clé publique.
drop policy if exists public_insert_demandes on public.demandes_client;
drop policy if exists anon_insert_clics on public.demande_clics;
drop policy if exists public_insert_demande_visites on public.demande_visites;

-- 3) Stockage : plus de liste publique des fichiers (les liens directs des buckets publics continuent de marcher).
drop policy if exists "Public read 1jb8i4j_0" on storage.objects;
drop policy if exists "public read documents" on storage.objects;
drop policy if exists demandes_photos_select on storage.objects;
drop policy if exists public_read_demande_photos on storage.objects;
drop policy if exists realisations_photos_public_read on storage.objects;
drop policy if exists logos_public_list on storage.objects;
create policy logos_public_list on storage.objects for select to anon, authenticated using (bucket_id = 'logos');
-- Téléversements des visiteurs : images seulement, 10 Mo maxi ; logos : images, 5 Mo.
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif'] where id = 'demande-photos';
update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp','image/svg+xml'] where id = 'logos';

-- 4) Fonction de création de compte : chemin de recherche fixé, non appelable depuis l'extérieur.
alter function public.handle_new_user() set search_path = public;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
