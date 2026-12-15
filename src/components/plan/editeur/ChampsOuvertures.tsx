"use client";

// Briques communes de saisie « par cotes » : éditeur de portes / fenêtres (lignes) et schéma numéroté des murs.
// Utilisées par « Pièce par cotes » (plan PC, PieceParCotes.tsx) et par le Relevé téléphone (page /plan/[clientId]/releve).
// `plein` = variante téléphone : champs de 16 px (sinon iOS zoome la page à chaque saisie) et grandes zones tactiles.
import type { ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Ouverture, OuvertureType, Piece, Point, UsagePorte, LABEL_USAGE_PORTE, nouvelleOuverture } from "@/lib/maison-types";
import { OuvertureAvecOrigine, distanceOuverture, longueursInterieuresCm } from "@/lib/piece-par-cotes";
import { LABEL_OUVERTURE } from "./formulaires";

export type CleChoix = "porte_interieure" | "porte_entree" | "porte_service" | "porte_coulissante" | "porte_garage" | "baie_vitree" | "fenetre" | "ouverture";
export const CHOIX: { cle: CleChoix; label: string; type: OuvertureType; usage?: UsagePorte }[] = [
  { cle: "porte_interieure", label: LABEL_USAGE_PORTE.interieure, type: "porte", usage: "interieure" },
  { cle: "porte_entree", label: LABEL_USAGE_PORTE.entree, type: "porte", usage: "entree" },
  { cle: "porte_service", label: LABEL_USAGE_PORTE.service, type: "porte", usage: "service" },
  { cle: "fenetre", label: LABEL_OUVERTURE.fenetre, type: "fenetre" },
  { cle: "baie_vitree", label: LABEL_OUVERTURE.baie_vitree, type: "baie_vitree" },
  { cle: "porte_coulissante", label: LABEL_OUVERTURE.porte_coulissante, type: "porte_coulissante" },
  { cle: "porte_garage", label: LABEL_OUVERTURE.porte_garage, type: "porte_garage" },
  { cle: "ouverture", label: LABEL_OUVERTURE.ouverture, type: "ouverture" },
];
export const choixDe = (cle: CleChoix) => CHOIX.find(c => c.cle === cle) ?? CHOIX[0];
export const avecAllege = (t: OuvertureType) => t === "fenetre" || t === "ouverture";
export const nombre = (s: string) => (s.trim() === "" ? NaN : parseFloat(s.replace(",", ".")));
export const cotesOk = (v: string) => v.trim() === "" || Number.isFinite(nombre(v));

export interface LigneOuverture {
  id: number; cle: CleChoix; mur: string; distance: string; largeur: string; hauteur: string; allege: string;
  /** Ouverture déjà posée qu'on modifie (son type ne change pas ; ses autres réglages sont conservés). */
  existante?: Ouverture;
}

let sequence = 0;

// Dimensions par défaut = celles de la palette du plan (source unique : nouvelleOuverture).
export function dimensionsDefaut(cle: CleChoix) {
  const c = choixDe(cle);
  const o = nouvelleOuverture(c.type, 0, 0.5, c.usage ?? "interieure");
  return { largeur: String(o.largeur), hauteur: String(o.hauteur ?? 100), allege: String(o.allege ?? 0) };
}

export function nouvelleLigne(mur = "1"): LigneOuverture {
  return { id: ++sequence, cle: "porte_interieure", mur, distance: "", ...dimensionsDefaut("porte_interieure") };
}

function cleDepuis(o: Ouverture): CleChoix {
  if (o.type === "porte") return o.usage === "entree" ? "porte_entree" : o.usage === "service" ? "porte_service" : "porte_interieure";
  return o.type as CleChoix;
}

/** Ligne de saisie d'une ouverture existante : la distance affichée est celle mesurée sur place (depuis le début du mur). */
export function ligneDepuisOuverture(piece: Piece, o: Ouverture): LigneOuverture {
  const arr = (v: number) => String(Math.round(v * 10) / 10);
  return { id: ++sequence, cle: cleDepuis(o), mur: String(o.segIndex + 1), distance: arr(distanceOuverture(piece, o)), largeur: arr(o.largeur), hauteur: arr(o.hauteur ?? 0), allege: arr(o.allege ?? 0), existante: o };
}

export function lignesVersSaisies(lignes: LigneOuverture[]): OuvertureAvecOrigine[] {
  return lignes.map(l => {
    const c = l.existante ? { type: l.existante.type, usage: l.existante.usage } : choixDe(l.cle);
    return {
      type: c.type, usage: c.usage, mur: parseInt(l.mur, 10) - 1, distanceCm: nombre(l.distance), largeurCm: nombre(l.largeur),
      hauteurCm: nombre(l.hauteur), allegeCm: avecAllege(c.type) ? nombre(l.allege) : 0, existante: l.existante,
    };
  });
}

export const tailleChamp = (plein?: boolean) => (plein ? "!py-3 !text-base" : "!py-1.5 !text-sm");

export function Champ({ libelle, valeur, onChange, placeholder, ok = true, plein, mode = "numeric", autoFocus }: {
  libelle: string; valeur: string; onChange: (v: string) => void; placeholder?: string; ok?: boolean; plein?: boolean; mode?: "numeric" | "decimal"; autoFocus?: boolean;
}) {
  return (
    <label className={`flex flex-col gap-0.5 ${plein ? "text-xs" : "text-[11px]"} text-ink-500`}>
      {libelle}
      <input className={`input ${tailleChamp(plein)} ${ok ? "" : "!border-red-400"}`} inputMode={mode} placeholder={placeholder} value={valeur} autoFocus={autoFocus}
        enterKeyHint="next" onChange={e => onChange(e.target.value)} />
    </label>
  );
}

/** Schéma de la pièce : murs numérotés (le numéro est celui des formulaires), ● = début du mur, d'où se mesurent les distances. */
export function SchemaPiece({ poly, marques }: { poly: Point[]; marques: Set<number> }) {
  const L = 240, H = 150, marge = 26;
  const xs = poly.map(p => p.x), ys = poly.map(p => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys), w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  const s = Math.min((L - 2 * marge) / (w || 1), (H - 2 * marge) / (h || 1));
  const ox = (L - w * s) / 2, oy = (H - h * s) / 2;
  const P = poly.map(p => ({ x: ox + (p.x - minX) * s, y: oy + (p.y - minY) * s }));
  // Sens de parcours (à l'écran, y vers le bas) : aire signée > 0 = sens horaire. La normale sortante s'en déduit.
  const aire = P.reduce((acc, a, i) => { const b = P[(i + 1) % P.length]; return acc + (a.x * b.y - b.x * a.y); }, 0);
  const sens = aire >= 0 ? 1 : -1;
  const longueurs = longueursInterieuresCm(poly);
  return (
    <svg viewBox={`0 0 ${L} ${H}`} className="w-full max-w-[280px] mx-auto" role="img" aria-label="Schéma de la pièce avec ses murs numérotés">
      <polygon points={P.map(p => `${p.x},${p.y}`).join(" ")} fill="#f5f5f4" stroke="#a8a29e" strokeWidth={1} />
      {P.map((a, i) => {
        const b = P[(i + 1) % P.length];
        const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
        const nx = (dy / l) * sens, ny = (-dx / l) * sens;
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

/** Liste éditable des portes / fenêtres. `longueursMurs` (cm) sert à afficher ce qu'il reste avant la fin du mur. */
export function EditeurOuvertures({ lignes, onChange, nbMurs, longueursMurs, plein, vide }: {
  lignes: LigneOuverture[]; onChange: (l: LigneOuverture[]) => void; nbMurs: number; longueursMurs: number[]; plein?: boolean; vide?: ReactNode;
}) {
  const maj = (id: number, patch: Partial<LigneOuverture>) => onChange(lignes.map(l => (l.id === id ? { ...l, ...patch } : l)));
  const t = tailleChamp(plein);
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="label !mb-0">Portes et fenêtres</p>
        <button type="button" onClick={() => onChange([...lignes, nouvelleLigne("1")])} className={`btn-ghost ${plein ? "!px-3 !py-2 !text-sm" : "!px-2.5 !py-1 !text-xs"}`}><Plus size={plein ? 15 : 13} /> Ajouter</button>
      </div>
      {lignes.length === 0 && (vide ?? <p className="text-[11px] text-ink-400">Facultatif : tu pourras aussi les poser sur le plan.</p>)}
      <div className="flex flex-col gap-3">
        {lignes.map(l => {
          const type = l.existante ? l.existante.type : choixDe(l.cle).type;
          const idx = parseInt(l.mur, 10) - 1;
          const reste = longueursMurs[idx] != null && Number.isFinite(nombre(l.distance)) && Number.isFinite(nombre(l.largeur))
            ? longueursMurs[idx] - nombre(l.distance) - nombre(l.largeur) : null;
          return (
            <div key={l.id} className="rounded-xl border border-ink-100 bg-ink-50/60 p-2.5 flex flex-col gap-2">
              <div className="flex gap-2 items-center">
                {l.existante ? (
                  <p className={`flex-1 font-semibold text-ink-800 ${plein ? "text-base" : "text-sm"}`}>{choixDe(l.cle).label}</p>
                ) : (
                  <select className={`input ${t} flex-1`} value={l.cle} aria-label="Type d'ouverture"
                    onChange={e => { const cle = e.target.value as CleChoix; maj(l.id, { cle, ...dimensionsDefaut(cle) }); }}>
                    {CHOIX.map(o => <option key={o.cle} value={o.cle}>{o.label}</option>)}
                  </select>
                )}
                <button type="button" onClick={() => onChange(lignes.filter(x => x.id !== l.id))} className={`btn-danger ${plein ? "!px-3.5 !py-3" : "!px-2.5"}`} aria-label="Retirer cette ouverture"><Trash2 size={plein ? 16 : 14} /></button>
              </div>
              <div className={`grid gap-2 ${plein ? "grid-cols-3" : avecAllege(type) ? "grid-cols-5" : "grid-cols-4"}`}>
                <label className={`flex flex-col gap-0.5 ${plein ? "text-xs" : "text-[11px]"} text-ink-500`}>Mur
                  <select className={`input ${t}`} value={l.mur} onChange={e => maj(l.id, { mur: e.target.value })}>
                    {Array.from({ length: Math.max(nbMurs, idx + 1) }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
                  </select>
                </label>
                <Champ libelle="Du ● (cm)" valeur={l.distance} onChange={v => maj(l.id, { distance: v })} placeholder="cm" ok={cotesOk(l.distance)} plein={plein} />
                <Champ libelle="Larg. (cm)" valeur={l.largeur} onChange={v => maj(l.id, { largeur: v })} ok={cotesOk(l.largeur)} plein={plein} />
                <Champ libelle="Haut. (cm)" valeur={l.hauteur} onChange={v => maj(l.id, { hauteur: v })} ok={cotesOk(l.hauteur)} plein={plein} />
                {avecAllege(type) && <Champ libelle="Allège (cm)" valeur={l.allege} onChange={v => maj(l.id, { allege: v })} ok={cotesOk(l.allege)} plein={plein} />}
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
  );
}
