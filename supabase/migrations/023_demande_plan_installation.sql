-- Plan dessiné par le client dans l'outil « Préparez votre installation » (/mon-installation).
-- JSON texte {"v":1,"pieces":[{nom,type,x,z,w,d}]} en mètres ; repris dans le plan VoltApp à la conversion en client.
alter table demandes_client add column if not exists plan_installation text;
