"use client";

// Création d'une pièce en TAPANT ses cotes (relevé sur place) au lieu de la dessiner à la souris.
// Toute la logique de calcul est dans lib/piece-par-cotes.ts (pure, testée) : ce composant ne fait que saisir et prévisualiser.
// Les cotes sont les dimensions INTÉRIEURES (face finie à face finie), comme dans le formulaire « Pièce » existant.
import { useRef, useState } from "react";
import { Save, X, Plus, Trash2 } from "lucide-react";
import {
  MUR_DEFAUT, OuvertureType, Piece, PieceType, Point, PIECE_TYPES, UsagePorte, LABEL_USAGE_PORTE, nouvelleOuverture,
} from "@/lib/maison-types";
import {
  CoinEntaille, CotesPiece, FormePieceCotes, LABEL_COIN, OuvertureSaisie, construirePieceParCotes, longueursInterieuresCm, polygoneInterieurM,
} from "@/lib/piece-par-cotes";
import { fondModal } from "@/lib/fond-modal";
import { ChampsMur, LABEL_OUVERTURE, SaisieMur, murDepuisSaisie, saisieDepuisMur } from "./formulaires";

type CleChoix = "porte_interieure" | "porte_entree" | "porte_service" | "porte_coulissante" | "porte_garage" | "baie_vitree" | "fenetre" | "ouverture";
const CHOIX: { cle: CleChoix; label: string; type: OuvertureType; usage?: UsagePorte }[] = [
  { cle: "porte_interieure", label: LABEL_USAGE_PORTE.interieure, type: "porte", usage: "interieure" },
  { cle: "porte_entree", label: LABEL_USAGE_PORTE.entree, type: "porte", usage: "entree" },
  { cle: "porte_service", label: LABEL_USAGE_PORTE.service, type: "porte", usage: "service" },
  { cle: "fenetre", label: LABEL_OUVERTURE.fenetre, type: "fenetre" },
  { cle: "baie_vitree", label: LABEL_OUVERTURE.baie_vitree, type: "baie_vitree" },
  { cle: "porte_coulissante", label: LABEL_OUVERTURE.porte_coulissante, type: "porte_coulissante" },
  { cle: "porte_garage", label: LABEL_OUVERTURE.porte_garage, type: "porte_garage" },
  { cle: "ouverture", label: LABEL_OUVERTURE.ouverture, type: "ouverture" },
];
const choixDe = (cle: CleChoix) => CHOIX.find(c => c.cle === cle) ?? CHOIX[0];
const avecAllege = (t: OuvertureType) => t === "fenetre" || t === "ouverture";

// Dimensions par défaut = celles de la palette du plan (source unique : nouvelleOuverture).
function dimensionsDefaut(cle: CleChoix) {
  const c = choixDe(cle);
  const o = nouvelleOuverture(c.type, 0, 0.5, c.usage ?? "interieure");
  return { largeur: String(o.largeur), hauteur: String(o.hauteur ?? 100), allege: String(o.allege ?? 0) };
}

interface LigneOuverture { id: number; cle: CleChoix; mur: string; distance: string; largeur: string; hauteur: string; allege: string }

const nombre = (s: string) => (s.trim() === "" ? NaN : parseFloat(s.replace(",", ".")));

/** Schéma de la pièce : murs numérotés (le numéro est celui du formulaire), ● = début du mur, d'où se mesurent les distances. */
function SchemaPiece({ poly, marques }: { poly: Point[]; marques: Set<number> }) {
  const L = 240, H = 150, marge = 26;
  const xs = poly.map(p => p.x), ys = poly.map(p => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys), w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  const s = Math.min((L - 2 * marge) / (w || 1), (H - 2 * marge) / (h || 1));
  const ox = (L - w * s) / 2, oy = (H - h * s) / 2;
  const pt = (p: Point) => ({ x: ox + (p.x - minX) * s, y: oy + (p.y - minY) * s });
  const P = poly.map(pt);
  const longueurs = longueursInterieuresCm(poly);
  return (
    <svg viewBox={`0 0 ${L} ${H}`} className="w-full max-w-[260px] mx-auto" role="img" aria-label="Schéma de la pièce avec ses murs numérotés">
      <polygon points={P.map(p => `${p.x},${p.y}`).join(" ")} fill="#f5f5f4" stroke="#a8a29e" strokeWidth={1} />
      {P.map((a, i) => {
        const b = P[(i + 1) % P.length];
        const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
        const nx = dy / l, ny = -dx / l;   // normale SORTANTE (polygone parcouru dans le sens horaire à l'écran)
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const surMur = marques.has(i);
        return (
          <g key={i}>
            {surMur && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#f59e0b" strokeWidth={3} strokeLinecap="round" />}
            <circle cx={a.x} cy={a.y} r={2.6} fill="#1c1917" />
            <circle cx={mx + nx * 12} cy={my + ny * 12} r={7} fill={surMur ? "#f59e0b" : "#e7e5e4"} />
            <text x={mx + nx * 12} y={my + ny * 12 + 3} textAnchor="middle" fontSize={9} fontWeight={700} fill="#1c1917">{i + 1}</text>
            {l > 34 && <text x={mx - nx * 8} y={my - ny * 8 + 3} textAnchor="middle" fontSize={8} fill="#78716c">{longueurs[i]}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function PieceParCotesForm({ origine, onValidate, onCancel }: {
  /** Coin haut-gauche (mètres) où poser la pièce : libre de toute autre pièce, calculé par le plan. */
  origine: Point;
  onValidate: (piece: Piece) => void;
  onCancel: () => void;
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
  const compteur = useRef(0);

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
  const ouvertures: OuvertureSaisie[] = lignes.map(l => {
    const c = choixDe(l.cle);
    return { type: c.type, usage: c.usage, mur: parseInt(l.mur, 10) - 1, distanceCm: nombre(l.distance), largeurCm: nombre(l.largeur), hauteurCm: nombre(l.hauteur), allegeCm: avecAllege(c.type) ? nombre(l.allege) : 0 };
  });

  const resultat = mur == null
    ? { ok: false as const, erreur: "Épaisseurs de mur invalides." }
    : construirePieceParCotes({ nom, type, hauteurPlafondM: hauteurM, cotes, mur, ouvertures, origine });
  const vide = largeur.trim() === "" || longueur.trim() === "" || (forme === "L" && (entailleLargeur.trim() === "" || entailleLongueur.trim() === ""));

  const ajouterLigne = () => {
    const id = ++compteur.current;
    setLignes(ls => [...ls, { id, cle: "porte_interieure", mur: "1", distance: "", ...dimensionsDefaut("porte_interieure") }]);
  };
  // Passer de « En L » (6 murs) à « Rectangle » (4 murs) : une ouverture posée sur un mur qui n'existe plus revient sur le mur 1.
  const changerForme = (f: FormePieceCotes) => {
    setForme(f);
    const max = f === "L" ? 6 : 4;
    setLignes(ls => ls.map(l => (parseInt(l.mur, 10) > max ? { ...l, mur: "1" } : l)));
  };
  const majLigne = (id: number, patch: Partial<LigneOuverture>) => setLignes(ls => ls.map(l => (l.id === id ? { ...l, ...patch } : l)));
  const murMarques = new Set(lignes.map(l => parseInt(l.mur, 10) - 1).filter(i => i >= 0 && i < nbMurs));

  const champ = (libelle: string, valeur: string, onChange: (v: string) => void, placeholder?: string, ok = true) => (
    <label className="flex flex-col gap-0.5 text-[11px] text-ink-500">
      {libelle}
      <input className={`input !py-1.5 !text-sm ${ok ? "" : "!border-red-400"}`} inputMode="decimal" placeholder={placeholder} value={valeur} onChange={e => onChange(e.target.value)} />
    </label>
  );
  const cotesOk = (v: string) => v.trim() === "" || Number.isFinite(nombre(v));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/60 backdrop-blur-sm p-4" {...fondModal(onCancel)}>
      <div className="card w-full max-w-md max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-ink-200 shrink-0">
          <p className="font-semibold text-ink-900">Pièce par cotes</p>
          <button onClick={onCancel} className="btn-ghost !px-2 !py-1 text-ink-400" aria-label="Fermer"><X size={16} /></button>
        </div>

        <div className="p-4 flex flex-col gap-4 overflow-y-auto">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5 text-[11px] text-ink-500">Nom
              <input autoFocus className="input !py-1.5 !text-sm" placeholder="Ex : Chambre 1" value={nom} onChange={e => setNom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-0.5 text-[11px] text-ink-500">Type
              <select className="input !py-1.5 !text-sm" value={type} onChange={e => setType(e.target.value as PieceType)}>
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
                    className={`btn-ghost !px-2.5 !py-1 !text-xs ${forme === f ? "!bg-ink-900 !text-volt-400" : ""}`}>{f === "rectangle" ? "Rectangle" : "En L"}</button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {champ(forme === "L" ? "Largeur totale" : "Largeur", largeur, setLargeur, "Ex : 400", cotesOk(largeur))}
              {champ(forme === "L" ? "Longueur totale" : "Longueur", longueur, setLongueur, "Ex : 300", cotesOk(longueur))}
            </div>
            {forme === "L" && (
              <div className="grid grid-cols-3 gap-2 mt-2">
                {champ("Angle manquant : larg.", entailleLargeur, setEntailleLargeur, "Ex : 150", cotesOk(entailleLargeur))}
                {champ("Angle manquant : long.", entailleLongueur, setEntailleLongueur, "Ex : 100", cotesOk(entailleLongueur))}
                <label className="flex flex-col gap-0.5 text-[11px] text-ink-500">Où ?
                  <select className="input !py-1.5 !text-sm" value={coin} onChange={e => setCoin(e.target.value as CoinEntaille)}>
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
            <div className="flex items-center justify-between mb-2">
              <p className="label !mb-0">Portes et fenêtres</p>
              <button type="button" onClick={ajouterLigne} className="btn-ghost !px-2.5 !py-1 !text-xs"><Plus size={13} /> Ajouter</button>
            </div>
            {lignes.length === 0 && <p className="text-[11px] text-ink-400">Facultatif : tu pourras aussi les poser sur le plan.</p>}
            <div className="flex flex-col gap-3">
              {lignes.map(l => {
                const c = choixDe(l.cle);
                const idx = parseInt(l.mur, 10) - 1;
                const reste = longueursMurs[idx] != null && Number.isFinite(nombre(l.distance)) && Number.isFinite(nombre(l.largeur))
                  ? longueursMurs[idx] - nombre(l.distance) - nombre(l.largeur) : null;
                return (
                  <div key={l.id} className="rounded-xl border border-ink-100 bg-ink-50/60 p-2.5 flex flex-col gap-2">
                    <div className="flex gap-2">
                      <select className="input !py-1.5 !text-sm flex-1" value={l.cle} aria-label="Type d'ouverture"
                        onChange={e => { const cle = e.target.value as CleChoix; majLigne(l.id, { cle, ...dimensionsDefaut(cle) }); }}>
                        {CHOIX.map(o => <option key={o.cle} value={o.cle}>{o.label}</option>)}
                      </select>
                      <button type="button" onClick={() => setLignes(ls => ls.filter(x => x.id !== l.id))} className="btn-danger !px-2.5" aria-label="Retirer cette ouverture"><Trash2 size={14} /></button>
                    </div>
                    <div className={`grid gap-2 ${avecAllege(c.type) ? "grid-cols-5" : "grid-cols-4"}`}>
                      <label className="flex flex-col gap-0.5 text-[11px] text-ink-500">Mur
                        <select className="input !py-1.5 !text-sm" value={l.mur} onChange={e => majLigne(l.id, { mur: e.target.value })}>
                          {Array.from({ length: nbMurs }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
                        </select>
                      </label>
                      {champ("Du ●", l.distance, v => majLigne(l.id, { distance: v }), "cm", cotesOk(l.distance))}
                      {champ("Larg.", l.largeur, v => majLigne(l.id, { largeur: v }), undefined, cotesOk(l.largeur))}
                      {champ("Haut.", l.hauteur, v => majLigne(l.id, { hauteur: v }), undefined, cotesOk(l.hauteur))}
                      {avecAllege(c.type) && champ("Allège", l.allege, v => majLigne(l.id, { allege: v }), undefined, cotesOk(l.allege))}
                    </div>
                    {reste != null && (
                      <p className={`text-[11px] ${reste < 0 ? "text-red-600" : "text-ink-400"}`}>
                        {reste < 0 ? `Dépasse du mur de ${Math.abs(Math.round(reste))} cm` : `Il reste ${Math.round(reste)} cm entre l'ouverture et la fin du mur`}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            {lignes.length > 0 && <p className="text-[11px] text-ink-400 mt-1.5">« Du ● » : de l&apos;angle intérieur au début du mur jusqu&apos;au bord de l&apos;ouverture, mesuré le long du mur.</p>}
          </div>

          <label className="flex flex-col gap-0.5 text-[11px] text-ink-500">Hauteur sous plafond (m) — vide = hauteur du niveau
            <input className={`input !py-1.5 !text-sm ${hauteurTexte === "" || Number.isFinite(hauteurM) ? "" : "!border-red-400"}`} inputMode="decimal" placeholder="Ex : 2.50" value={hauteurPlafond} onChange={e => setHauteurPlafond(e.target.value)} />
          </label>

          {resultat.ok ? (
            <p className="text-xs text-ink-500">Surface utile : <span className="font-semibold text-ink-900">{resultat.surfaceUtileM2.toFixed(2)} m²</span>. La pièce sera posée à droite des autres : tu la déplaces ensuite à la grille du centimètre.</p>
          ) : !vide && <p className="text-xs text-red-600" role="alert">{resultat.erreur}</p>}
        </div>

        <div className="flex gap-2 p-4 border-t border-ink-200 shrink-0">
          <button type="button" onClick={onCancel} className="btn-ghost flex-1">Annuler</button>
          <button type="button" disabled={!resultat.ok || vide} onClick={() => { if (resultat.ok) onValidate(resultat.piece); }}
            className="btn-volt flex-1 disabled:opacity-40"><Save size={14} /> Créer la pièce</button>
        </div>
      </div>
    </div>
  );
}
