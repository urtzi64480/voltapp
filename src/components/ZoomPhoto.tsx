// src/components/ZoomPhoto.tsx
//
// ZOOM SUR LES PHOTOS — même comportement sur iPhone et sur PC :
//  • pincer à deux doigts (iPhone / Android / trackpad), molette de la souris, boutons + / − ;
//  • double-tap ou double-clic : zoom ×2,5 à l'endroit touché, puis retour à la vue entière ;
//  • photo zoomée : on la fait glisser au doigt ou à la souris.
// La page bloque le zoom natif du navigateur (viewport maximumScale = 1) : tout est donc géré ici, avec les « pointer events ».
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";

const ZOOM_MAX = 6;
const ZOOM_DOUBLE = 2.5;
type Vue = { s: number; x: number; y: number };
const VUE_ENTIERE: Vue = { s: 1, x: 0, y: 0 };

/** Image zoomable qui remplit son conteneur (qui doit avoir une hauteur : `h-full`, `h-[60vh]`, `absolute inset-0`…). */
export function ZoomImage({ src, alt = "", className = "" }: { src: string; alt?: string; className?: string }) {
  const zone = useRef<HTMLDivElement>(null);
  const [vue, setVue] = useState<Vue>(VUE_ENTIERE);
  const vueRef = useRef<Vue>(VUE_ENTIERE);
  const doigts = useRef(new Map<number, { x: number; y: number }>());
  const pincement = useRef<{ d: number; s: number; x: number; y: number; mx: number; my: number } | null>(null);
  const aBouge = useRef(false);
  const dernierTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const dernierTactile = useRef(0);

  const appliquer = useCallback((v: Vue) => {
    const el = zone.current;
    const s = Math.min(ZOOM_MAX, Math.max(1, v.s));
    const maxX = el ? ((s - 1) * el.clientWidth) / 2 : 0;
    const maxY = el ? ((s - 1) * el.clientHeight) / 2 : 0;
    const suivante = s <= 1 ? VUE_ENTIERE : { s, x: Math.min(maxX, Math.max(-maxX, v.x)), y: Math.min(maxY, Math.max(-maxY, v.y)) };
    vueRef.current = suivante;
    setVue(suivante);
  }, []);

  // Position d'un point de l'écran par rapport au centre de la zone.
  const depuisCentre = (cx: number, cy: number) => {
    const r = zone.current!.getBoundingClientRect();
    return { x: cx - r.left - r.width / 2, y: cy - r.top - r.height / 2 };
  };
  // Change le zoom en gardant fixe le point (fx, fy) sous le doigt / le curseur.
  const zoomerVers = useCallback((nouveau: number, fx: number, fy: number) => {
    const { s, x, y } = vueRef.current;
    const n = Math.min(ZOOM_MAX, Math.max(1, nouveau));
    const k = n / s;
    appliquer({ s: n, x: fx - (fx - x) * k, y: fy - (fy - y) * k });
  }, [appliquer]);
  const bascule = (fx: number, fy: number) => zoomerVers(vueRef.current.s > 1.05 ? 1 : ZOOM_DOUBLE, fx, fy);

  useEffect(() => { appliquer(VUE_ENTIERE); doigts.current.clear(); pincement.current = null; }, [src, appliquer]);

  // Molette : écouteur natif non passif (sinon la page défile derrière / le navigateur zoome toute la page avec Ctrl + molette).
  useEffect(() => {
    const el = zone.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = depuisCentre(e.clientX, e.clientY);
      zoomerVers(vueRef.current.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), p.x, p.y);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomerVers]);

  const onPointerDown = (e: React.PointerEvent) => {
    zone.current?.setPointerCapture(e.pointerId);
    doigts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (doigts.current.size === 1) aBouge.current = false;
    if (doigts.current.size === 2) {
      const [a, b] = Array.from(doigts.current.values());
      const m = depuisCentre((a.x + b.x) / 2, (a.y + b.y) / 2);
      pincement.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: vueRef.current.s, x: vueRef.current.x, y: vueRef.current.y, mx: m.x, my: m.y };
      aBouge.current = true;
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prec = doigts.current.get(e.pointerId);
    if (!prec) return;
    const dx = e.clientX - prec.x, dy = e.clientY - prec.y;
    doigts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (doigts.current.size === 2 && pincement.current) {
      const [a, b] = Array.from(doigts.current.values());
      const m = depuisCentre((a.x + b.x) / 2, (a.y + b.y) / 2);
      const g = pincement.current;
      const n = Math.min(ZOOM_MAX, Math.max(1, g.s * (Math.hypot(a.x - b.x, a.y - b.y) / g.d)));
      const k = n / g.s;
      appliquer({ s: n, x: m.x - (g.mx - g.x) * k, y: m.y - (g.my - g.y) * k });
    } else if (doigts.current.size === 1 && vueRef.current.s > 1) {
      if (Math.abs(dx) + Math.abs(dy) > 0) aBouge.current = true;
      appliquer({ ...vueRef.current, x: vueRef.current.x + dx, y: vueRef.current.y + dy });
    } else if (Math.abs(dx) + Math.abs(dy) > 3) aBouge.current = true;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const existait = doigts.current.delete(e.pointerId);
    if (doigts.current.size < 2) pincement.current = null;
    // Double-tap tactile (la souris passe par onDoubleClick).
    if (e.pointerType !== "mouse") dernierTactile.current = Date.now();
    if (existait && doigts.current.size === 0 && !aBouge.current && e.pointerType !== "mouse" && e.type === "pointerup") {
      const maintenant = Date.now();
      const prec = dernierTap.current;
      if (prec && maintenant - prec.t < 320 && Math.hypot(e.clientX - prec.x, e.clientY - prec.y) < 30) {
        const p = depuisCentre(e.clientX, e.clientY);
        bascule(p.x, p.y);
        dernierTap.current = null;
      } else dernierTap.current = { t: maintenant, x: e.clientX, y: e.clientY };
    }
  };

  const centre = () => ({ x: 0, y: 0 });
  const zoomBouton = (facteur: number) => { const c = centre(); zoomerVers(vueRef.current.s * facteur, c.x, c.y); };

  return (
    <div className={`${/\b(absolute|fixed)\b/.test(className) ? "" : "relative"} overflow-hidden ${className}`}>
      <div
        ref={zone}
        className="absolute inset-0 select-none"
        style={{ touchAction: "none", cursor: vue.s > 1 ? "grab" : "zoom-in" }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onDoubleClick={e => { if (Date.now() - dernierTactile.current < 700) return; const p = depuisCentre(e.clientX, e.clientY); bascule(p.x, p.y); }}
        onClick={e => e.stopPropagation()}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} draggable={false}
          className="w-full h-full object-contain pointer-events-none"
          style={{ transform: `translate(${vue.x}px, ${vue.y}px) scale(${vue.s})`, transformOrigin: "center center", willChange: "transform" }} />
      </div>
      <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-full bg-black/55 text-white backdrop-blur px-1 py-1" onClick={e => e.stopPropagation()}>
        <button type="button" onClick={() => zoomBouton(1 / 1.6)} disabled={vue.s <= 1} className="w-8 h-8 grid place-items-center rounded-full hover:bg-white/15 disabled:opacity-30" aria-label="Dézoomer"><Minus size={16} /></button>
        <button type="button" onClick={() => appliquer(VUE_ENTIERE)} disabled={vue.s <= 1} className="min-w-[2.75rem] h-8 px-1 text-xs font-medium tabular-nums rounded-full hover:bg-white/15 disabled:opacity-60" aria-label="Taille d'origine">{Math.round(vue.s * 100)} %</button>
        <button type="button" onClick={() => zoomBouton(1.6)} disabled={vue.s >= ZOOM_MAX} className="w-8 h-8 grid place-items-center rounded-full hover:bg-white/15 disabled:opacity-30" aria-label="Zoomer"><Plus size={16} /></button>
      </div>
    </div>
  );
}

/** Visionneuse plein écran : photos précédente / suivante, zoom, Échap pour fermer. `actions` : boutons en plus (ex. supprimer). */
export function VisionneusePhotos({ urls, depart = 0, onClose, actions }: { urls: string[]; depart?: number; onClose: () => void; actions?: React.ReactNode }) {
  const [i, setI] = useState(Math.min(Math.max(0, depart), Math.max(0, urls.length - 1)));
  const n = urls.length;
  const aller = useCallback((d: number) => setI(x => (x + d + n) % n), [n]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && n > 1) aller(-1);
      else if (e.key === "ArrowRight" && n > 1) aller(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aller, onClose, n]);
  if (n === 0) return null;
  return (
    <div className="fixed inset-0 z-[100] bg-black/95" role="dialog" aria-modal="true" aria-label="Photo agrandie">
      <ZoomImage src={urls[Math.min(i, n - 1)]} className="absolute inset-0" />
      <button type="button" onClick={onClose} className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-white/15 grid place-items-center text-white hover:bg-white/25" aria-label="Fermer"><X size={20} /></button>
      {actions && <div className="absolute top-4 left-4 z-10 flex gap-2">{actions}</div>}
      {n > 1 && (
        <>
          <button type="button" onClick={() => aller(-1)} className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/15 grid place-items-center text-white hover:bg-white/25" aria-label="Photo précédente"><ChevronLeft size={20} /></button>
          <button type="button" onClick={() => aller(1)} className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/15 grid place-items-center text-white hover:bg-white/25" aria-label="Photo suivante"><ChevronRight size={20} /></button>
          <p className="absolute bottom-4 left-4 z-10 text-white/70 text-sm tabular-nums">{Math.min(i, n - 1) + 1} / {n}</p>
        </>
      )}
    </div>
  );
}
