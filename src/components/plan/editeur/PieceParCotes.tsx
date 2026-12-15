"use client";

// Création d'une pièce en TAPANT ses cotes (relevé sur place) au lieu de la dessiner à la souris.
// Toute la logique de calcul est dans lib/piece-par-cotes.ts (pure, testée) : ce composant ne fait que saisir et prévisualiser.
// Les cotes sont les dimensions INTÉRIEURES (face finie à face finie), comme dans le formulaire « Pièce » existant.
// `plein` = écran entier (page Relevé téléphone) ; sinon fenêtre centrée (plan PC).
import { useState } from "react";
import { Save, X } from "lucide-react";
import { MUR_DEFAUT, Piece, PieceType, Point, PIECE_TYPES } from "@/lib/maison-types";
import {
  CoinEntaille, CotesPiece, FormePieceCotes, LABEL_COIN, construirePieceParCotes, longueursInterieuresCm, polygoneInterieurM,
} from "@/lib/piece-par-cotes";
import { fondModal } from "@/lib/fond-modal";
import { ChampsMur, SaisieMur, murDepuisSaisie, saisieDepuisMur } from "./formulaires";
import {
  Champ, EditeurOuvertures, LigneOuverture, SchemaPiece, cotesOk, lignesVersSaisies, nombre, tailleChamp,
} from "./ChampsOuvertures";

export function PieceParCotesForm({ origine, onValidate, onCancel, plein }: {
  /** Coin haut-gauche (mètres) où poser la pièce : libre de toute autre pièce, calculé par le plan. */
  origine: Point;
  onValidate: (piece: Piece) => void;
  onCancel: () => void;
  plein?: boolean;
}) {
  const [nom, setNom] = useState("");
  const [type, setType] = useState<PieceType>("autre");
  const [hauteurPlafond, setHauteurPlafond] = useState("");
  const [forme, setForme] = useState<FormePieceCotes>("rectangle");
  const [largeur, setLargeur] = useState("");
  const [longueur, setLongueur] = useState("");
  const [entailleLargeur, setEntailleLargeur] = useState("");
  const [entailleLongueur, setEntailleLongueur] = useState("");
  const [coin, setCoin] = useState<CoinEntaille>("haut-droite");
  const [saisieMur, setSaisieMur] = useState<SaisieMur>(saisieDepuisMur(MUR_DEFAUT));
  const [lignes, setLignes] = useState<LigneOuverture[]>([]);
  const t = tailleChamp(plein);

  const cotes: CotesPiece = {
    forme, largeurCm: nombre(largeur), longueurCm: nombre(longueur),
    ...(forme === "L" ? { entailleLargeurCm: nombre(entailleLargeur), entailleLongueurCm: nombre(entailleLongueur), coin } : {}),
  };
  const poly = polygoneInterieurM(cotes);
  const nbMurs = typeof poly === "string" ? (forme === "L" ? 6 : 4) : poly.length;
  const longueursMurs = typeof poly === "string" ? [] : longueursInterieuresCm(poly);
  const mur = murDepuisSaisie(saisieMur);
  const hauteurTexte = hauteurPlafond.trim();
  const hauteurM = hauteurTexte === "" ? undefined : nombre(hauteurPlafond);

  const resultat = mur == null
    ? { ok: false as const, erreur: "Épaisseurs de mur invalides." }
    : construirePieceParCotes({ nom, type, hauteurPlafondM: hauteurM, cotes, mur, ouvertures: lignesVersSaisies(lignes), origine });
  const vide = largeur.trim() === "" || longueur.trim() === "" || (forme === "L" && (entailleLargeur.trim() === "" || entailleLongueur.trim() === ""));

  // Passer de « En L » (6 murs) à « Rectangle » (4 murs) : une ouverture posée sur un mur qui n'existe plus revient sur le mur 1.
  const changerForme = (f: FormePieceCotes) => {
    setForme(f);
    const max = f === "L" ? 6 : 4;
    setLignes(ls => ls.map(l => (parseInt(l.mur, 10) > max ? { ...l, mur: "1" } : l)));
  };
  const murMarques = new Set(lignes.map(l => parseInt(l.mur, 10) - 1).filter(i => i >= 0 && i < nbMurs));
  const lib = plein ? "text-xs" : "text-[11px]";

  const corps = (
    <>
      <div className={`flex items-center justify-between border-b border-ink-200 shrink-0 ${plein ? "px-4 py-3" : "p-4"}`}>
        <p className="font-semibold text-ink-900">{plein ? "Nouvelle pièce" : "Pièce par cotes"}</p>
        <button onClick={onCancel} className={`btn-ghost text-ink-400 ${plein ? "!px-3 !py-2" : "!px-2 !py-1"}`} aria-label="Fermer"><X size={plein ? 18 : 16} /></button>
      </div>

      <div className="p-4 flex flex-col gap-4 overflow-y-auto flex-1">
        <div className="grid grid-cols-2 gap-2">
          <label className={`flex flex-col gap-0.5 ${lib} text-ink-500`}>Nom
            <input autoFocus={!plein} className={`input ${t}`} placeholder="Ex : Chambre 1" value={nom} onChange={e => setNom(e.target.value)} enterKeyHint="next" />
          </label>
          <label className={`flex flex-col gap-0.5 ${lib} text-ink-500`}>Type
            <select className={`input ${t}`} value={type} onChange={e => setType(e.target.value as PieceType)}>
              {Object.entries(PIECE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="label !mb-0">Dimensions intérieures (cm)</p>
            <div className="flex gap-1">
              {(["rectangle", "L"] as const).map(f => (
                <button key={f} type="button" onClick={() => changerForme(f)}
                  className={`btn-ghost ${plein ? "!px-3.5 !py-2 !text-sm" : "!px-2.5 !py-1 !text-xs"} ${forme === f ? "!bg-ink-900 !text-volt-400" : ""}`}>{f === "rectangle" ? "Rectangle" : "En L"}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Champ libelle={forme === "L" ? "Largeur totale" : "Largeur"} valeur={largeur} onChange={setLargeur} placeholder="Ex : 400" ok={cotesOk(largeur)} plein={plein} />
            <Champ libelle={forme === "L" ? "Longueur totale" : "Longueur"} valeur={longueur} onChange={setLongueur} placeholder="Ex : 300" ok={cotesOk(longueur)} plein={plein} />
          </div>
          {forme === "L" && (
            <div className="grid grid-cols-3 gap-2 mt-2">
              <Champ libelle="Angle manquant : larg." valeur={entailleLargeur} onChange={setEntailleLargeur} placeholder="Ex : 150" ok={cotesOk(entailleLargeur)} plein={plein} />
              <Champ libelle="Angle manquant : long." valeur={entailleLongueur} onChange={setEntailleLongueur} placeholder="Ex : 100" ok={cotesOk(entailleLongueur)} plein={plein} />
              <label className={`flex flex-col gap-0.5 ${lib} text-ink-500`}>Où ?
                <select className={`input ${t}`} value={coin} onChange={e => setCoin(e.target.value as CoinEntaille)}>
                  {(Object.keys(LABEL_COIN) as CoinEntaille[]).map(k => <option key={k} value={k}>{LABEL_COIN[k]}</option>)}
                </select>
              </label>
            </div>
          )}
          <p className="text-[11px] text-ink-400 mt-1.5">De face finie à face finie, comme on mesure sur place. Les murs s&apos;ajoutent vers l&apos;extérieur : tes cotes restent exactes.</p>
        </div>

        {typeof poly !== "string" && (
          <div>
            <SchemaPiece poly={poly} marques={murMarques} />
            <p className="text-[11px] text-ink-400 text-center mt-1">● = début du mur (sens horaire) · chiffre gris = longueur intérieure en cm</p>
          </div>
        )}

        <div className="border-t border-ink-100 pt-3">
          <p className="label">Murs : 3 couches (cm), appliquées à tous les murs</p>
          <ChampsMur valeur={saisieMur} onChange={setSaisieMur} />
          <p className="text-[11px] text-ink-400 mt-1">Réglable ensuite mur par mur dans les paramètres de la pièce.</p>
        </div>

        <div className="border-t border-ink-100 pt-3">
          <EditeurOuvertures lignes={lignes} onChange={setLignes} nbMurs={nbMurs} longueursMurs={longueursMurs} plein={plein} />
        </div>

        <label className={`flex flex-col gap-0.5 ${lib} text-ink-500`}>Hauteur sous plafond (m) — vide = hauteur du niveau
          <input className={`input ${t} ${hauteurTexte === "" || Number.isFinite(hauteurM) ? "" : "!border-red-400"}`} inputMode="decimal" placeholder="Ex : 2.50" value={hauteurPlafond} onChange={e => setHauteurPlafond(e.target.value)} />
        </label>

        {resultat.ok ? (
          <p className="text-xs text-ink-500">Surface utile : <span className="font-semibold text-ink-900">{resultat.surfaceUtileM2.toFixed(2)} m²</span>. La pièce sera posée à droite des autres : tu la déplaces ensuite sur le plan.</p>
        ) : !vide && <p className="text-xs text-red-600" role="alert">{resultat.erreur}</p>}
      </div>

      <div className={`flex gap-2 border-t border-ink-200 shrink-0 bg-white ${plein ? "px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" : "p-4"}`}>
        <button type="button" onClick={onCancel} className={`btn-ghost flex-1 ${plein ? "!py-3" : ""}`}>Annuler</button>
        <button type="button" disabled={!resultat.ok || vide} onClick={() => { if (resultat.ok) onValidate(resultat.piece); }}
          className={`btn-volt flex-1 disabled:opacity-40 ${plein ? "!py-3" : ""}`}><Save size={14} /> Créer la pièce</button>
      </div>
    </>
  );

  if (plein) return <div className="fixed inset-0 z-50 bg-white flex flex-col">{corps}</div>;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/60 backdrop-blur-sm p-4" {...fondModal(onCancel)}>
      <div className="card w-full max-w-md max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>{corps}</div>
    </div>
  );
}
