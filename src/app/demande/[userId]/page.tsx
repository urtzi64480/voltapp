"use client";
import { lireStockage, ecrireStockage, retirerStockage } from "@/lib/safe-storage";
import { jeuActif, jeuPromo } from "@/lib/jeux-promo";
import { useState, useRef, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { ChevronRight, ChevronLeft, CheckCircle, Upload, X, Loader2, FileText, CalendarDays, Phone, UserPlus, Zap, ShieldCheck, Gamepad2, Gift, Box } from "lucide-react";

const TYPES_TRAVAUX = [
  "Dépannage électrique",
  "Mise aux normes",
  "Tableau électrique",
  "Prises / Interrupteurs",
  "Éclairage",
  "IRVE (borne de recharge)",
  "Climatisation / Chauffage",
  "Autre",
];

type Step = 1 | 2 | 3;
type Mode = "devis" | "rdv" | "urgence" | null;

interface FormData {
  nom: string;
  telephone: string;
  email: string;
  adresse_chantier: string;
  type_travaux: string[];
  description: string;
  disponibilites: string;
  honeypot: string;
}

interface Profil {
  nom_entreprise: string | null;
  logo_url: string | null;
}

interface DispoDay {
  date: string; // YYYY-MM-DD
  matin: boolean;
  aprem: boolean;
}

interface RdvSlot {
  date: string;
  periode: "matin" | "aprem";
}

interface RdvFormData {
  nom: string;
  telephone: string;
  email: string;
  adresse: string;
  description: string;
  honeypot: string;
}

const EMPTY_RDV_FORM: RdvFormData = { nom: "", telephone: "", email: "", adresse: "", description: "", honeypot: "" };

// URL de la carte de contact (vCard) — fichier statique servi depuis public/carte-nfc/
// Jeu promo « La Maison Piégée » : fin d'opération gérée dans src/lib/jeux-promo.ts.
const JEU_ACTIF = jeuActif("maison-piegee");
const JEU_FIN_LABEL = jeuPromo("maison-piegee")?.finLabel ?? "";

const VCARD_URL = "/carte-nfc/index.html";

// Numéro d'urgence — affiché en clair et cliquable (tel:)
const URGENCE_TEL_AFFICHE = "07 69 99 52 22";
const URGENCE_TEL_LIEN = "tel:+33769995222";

function fmtDateLabel(dateKey: string) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const label = date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// Déduit le type d'appareil à partir du user-agent — seulement mobile ou desktop
// (les tablettes sont regroupées avec mobile, usage tactile similaire).
function detectDeviceType(ua: string): "mobile" | "desktop" {
  const s = ua.toLowerCase();
  if (/mobi|android|iphone|ipad|ipod|tablet|nexus 7|nexus 9|nexus 10|kfapwi/.test(s)) return "mobile";
  return "desktop";
}

// Détection simple du navigateur à partir du user-agent (sans dépendance externe).
// L'ordre des tests compte : Edge et Opera embarquent "Chrome" dans leur UA.
function detectBrowser(ua: string): string {
  if (/edg\//i.test(ua)) return "Edge";
  if (/opr\/|opera/i.test(ua)) return "Opera";
  if (/chrome|crios/i.test(ua)) return "Chrome";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/safari/i.test(ua)) return "Safari";
  return "Autre";
}

// Détection simple du système d'exploitation à partir du user-agent.
function detectOS(ua: string): string {
  if (/windows/i.test(ua)) return "Windows";
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/mac os/i.test(ua)) return "macOS";
  if (/linux/i.test(ua)) return "Linux";
  return "Autre";
}

function DemandePageContent({ userId }: { userId: string }) {
  const searchParams = useSearchParams();

  // Horodatage du chargement de la page — sert à détecter les soumissions trop
  // rapides (probable bot) côté serveur, pour les formulaires devis et RDV.
  const pageLoadedAt = useRef(Date.now());

  const [profil, setProfil] = useState<Profil | null>(null);
  const [profilLoading, setProfilLoading] = useState(true);
  // Attestation d'assurance (décennale + RC pro) : QR code affiché seulement si une attestation valide est en ligne.
  const [qrAttestation, setQrAttestation] = useState<string | null>(null);
  const [lienAttestation, setLienAttestation] = useState("");

  // Mode initial déduit du paramètre ?mode= (deep-link depuis /a-propos par ex.)
  // — sans ça les liens externes retombaient toujours sur l'écran de choix.
  const [mode, setMode] = useState<Mode>(() => {
    const m = searchParams.get("mode");
    return m === "devis" || m === "rdv" || m === "urgence" ? (m as Mode) : null;
  });

  // ── Devis ──
  const [step, setStep] = useState<Step>(1);
  const [form, setForm] = useState<FormData>({
    nom: "", telephone: "", email: "",
    adresse_chantier: "",
    type_travaux: [],
    description: "",
    disponibilites: "",
    honeypot: "",
  });
  // Joueur venant du jeu (?code=GEGE-XXXXXX) : le formulaire est pré-rempli avec ce qu'il a déjà saisi
  // (le jeu dépose ces infos dans le stockage local, même origine). Seuls les champs encore vides sont remplis.
  useEffect(() => {
    const code = searchParams.get("code") ?? "";
    if (!/^GEGE-[A-Z0-9]{6}$/.test(code)) return;
    let d: Record<string, unknown> = {};
    try { d = JSON.parse(lireStockage("local", "elektron_prefill_devis") ?? "{}") ?? {}; } catch { d = {}; }
    const t = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const TYPE_PAR_BESOIN: Record<string, string> = {
      "Dépannage": "Dépannage électrique",
      "Mise aux normes": "Mise aux normes",
      "Remplacement du tableau": "Tableau électrique",
      "Rénovation / construction": "Autre",
      "Autre": "Autre",
    };
    const type = TYPE_PAR_BESOIN[t(d.need, 60)];
    setForm((f) => ({
      ...f,
      nom: f.nom || t(d.nom, 80),
      telephone: f.telephone || t(d.telephone, 20),
      email: f.email || t(d.email, 120),
      adresse_chantier: f.adresse_chantier || t(d.commune, 80),
      type_travaux: f.type_travaux.length || !type ? f.type_travaux : [type],
      description: f.description || `Code jeu : ${code}`,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [photos, setPhotos] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── RDV ──
  const [dispoLoading, setDispoLoading] = useState(false);
  const [dispoLoaded, setDispoLoaded] = useState(false);
  const [dispoAvailable, setDispoAvailable] = useState(true);
  const [dispoDays, setDispoDays] = useState<DispoDay[]>([]);
  const [rdvSlot, setRdvSlot] = useState<RdvSlot | null>(null);
  const [rdvForm, setRdvForm] = useState<RdvFormData>(EMPTY_RDV_FORM);
  const [rdvPhotos, setRdvPhotos] = useState<File[]>([]);
  const [rdvPhotoPreviews, setRdvPhotoPreviews] = useState<string[]>([]);
  const rdvFileRef = useRef<HTMLInputElement>(null);
  const [rdvSubmitting, setRdvSubmitting] = useState(false);
  const [rdvSuccess, setRdvSuccess] = useState(false);
  const [rdvError, setRdvError] = useState<string | null>(null);

  // ── Tracking visite (une seule fois par fenêtre de 30 min, tous onglets confondus) ──
  // Passe par /api/public/track (plutôt qu'un insert direct Supabase) pour que le
  // serveur puisse ajouter la géolocalisation via les headers Vercel, indisponible côté client.
  //
  // localStorage (pas sessionStorage) + horodatage : contrairement à sessionStorage,
  // ça tient face au bouton "Retour" du navigateur, un nouvel onglet, ou un F5 — et
  // c'est la MÊME clé que /a-propos (voir TrackerAPropos.tsx), donc visiter demande
  // puis a-propos à quelques minutes d'écart ne compte qu'une seule visite au total.
  const visitLoggedRef = useRef(false);
  useEffect(() => {
    if (visitLoggedRef.current) return;
    visitLoggedRef.current = true;
    if (typeof window === "undefined") return;

    const FENETRE_SESSION_MS = 30 * 60 * 1000; // 30 minutes
    const storageKey = `voltapp_derniere_visite_${userId}`;
    const derniere = lireStockage("local", storageKey);
    const maintenant = Date.now();
    if (derniere && maintenant - Number(derniere) < FENETRE_SESSION_MS) return;
    ecrireStockage("local", storageKey, String(maintenant));

    const ua = navigator.userAgent;
    fetch("/api/public/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        table: "demande_visites",
        user_id: userId,
        referrer: document.referrer || null,
        user_agent: ua,
        device_type: detectDeviceType(ua),
        navigateur: detectBrowser(ua),
        os: detectOS(ua),
        langue: navigator.language || null,
        page: window.location.pathname,
        mode,
      }),
    }).catch((err) => console.error("Erreur tracking visite :", err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // ── Journal des écrans consultés (détail complet, sans gonfler le total de visites) ──
  // Contrairement à la visite ci-dessus (1 ligne par session, table demande_visites),
  // chaque écran distinct consulté est journalisé ici via demande_clics — même table
  // et logique que le clic "Ajouter à mes contacts", avec un type_clic préfixé
  // "ecran_". Ces lignes ne sont jamais comptées dans le total de visites du CRM,
  // seulement affichées dans le détail "Pages / actions demandées".
  useEffect(() => {
    if (typeof window === "undefined") return;
    const screenKey = mode ?? "accueil";
    const sessionKey = `voltapp_ecran_${userId}_${screenKey}`;
    if (lireStockage("session", sessionKey)) return;
    ecrireStockage("session", sessionKey, "1");

    fetch("/api/public/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        table: "demande_clics",
        user_id: userId,
        type_clic: `ecran_${screenKey}`,
      }),
    }).catch((err) => console.error("Erreur tracking écran :", err));
  }, [mode, userId]);

  // ── Tracking clic "Ajouter à mes contacts" ──
  // Non-bloquant : la requête part en tâche de fond, le lien vCard s'ouvre normalement
  // dans son nouvel onglet sans attendre la réponse serveur.
  const handleAjoutContact = () => {
    const ua = navigator.userAgent;
    fetch("/api/public/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        table: "demande_clics",
        type_clic: "ajout_contact",
        user_id: userId,
        referrer: document.referrer || null,
        user_agent: ua,
        device_type: detectDeviceType(ua),
        navigateur: detectBrowser(ua),
        os: detectOS(ua),
        langue: navigator.language || null,
      }),
    }).catch((err) => console.error("Erreur tracking clic ajout contact :", err));
  };

  useEffect(() => {
    async function loadProfil() {
      const { data } = await supabase
        .from("profil_public")
        .select("nom_entreprise, logo_url")
        .eq("id", userId)
        .single();
      setProfil(data ?? { nom_entreprise: null, logo_url: null });
      setProfilLoading(false);
    }
    loadProfil();
  }, [userId]);

  useEffect(() => {
    let vivant = true;
    (async () => {
      const r = await fetch(`/api/public/attestation?userId=${encodeURIComponent(userId)}&verifier=1`, { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (!vivant || !j?.disponible) return;
      const Q = await import("qrcode");
      const v = typeof j.version === "string" && j.version ? `&v=${encodeURIComponent(j.version)}` : "";   // change à chaque nouvelle attestation : aucune copie ancienne ne peut être réutilisée
      setLienAttestation(`/api/public/attestation?userId=${encodeURIComponent(userId)}${v}`);
      const url = await Q.toDataURL(`${window.location.origin}/api/public/attestation?userId=${encodeURIComponent(userId)}${v}`, { width: 480, margin: 1, errorCorrectionLevel: "M" });
      if (vivant) setQrAttestation(url);
    })().catch(() => { /* pas d'attestation en ligne ou réseau : le bloc reste simplement masqué */ });
    return () => { vivant = false; };
  }, [userId]);

  useEffect(() => {
    if (mode !== "rdv" || dispoLoaded) return;
    async function loadDispo() {
      setDispoLoading(true);
      try {
        const res = await fetch(`/api/public/disponibilites?userId=${userId}`);
        const data = await res.json();
        setDispoAvailable(!!data.available);
        setDispoDays(data.days ?? []);
      } catch {
        setDispoAvailable(false);
      } finally {
        setDispoLoading(false);
        setDispoLoaded(true);
      }
    }
    loadDispo();
  }, [mode, userId, dispoLoaded]);

  const nomEntreprise = profil?.nom_entreprise ?? "Électricien";
  const logoUrl = profil?.logo_url ?? null;

  const set = (k: keyof FormData, v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  const toggleType = (t: string) =>
    setForm((f) => ({
      ...f,
      type_travaux: f.type_travaux.includes(t)
        ? f.type_travaux.filter((x) => x !== t)
        : [...f.type_travaux, t],
    }));

  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    const arr = Array.from(files).slice(0, 5 - photos.length);
    const newPhotos = [...photos, ...arr];
    const newPreviews = [...photoPreviews, ...arr.map((f) => URL.createObjectURL(f))];
    setPhotos(newPhotos);
    setPhotoPreviews(newPreviews);
  };

  const removePhoto = (i: number) => {
    if (photoPreviews[i]) URL.revokeObjectURL(photoPreviews[i]);
    setPhotos(photos.filter((_, j) => j !== i));
    setPhotoPreviews(photoPreviews.filter((_, j) => j !== i));
  };

  // ── Photos RDV — même logique que les photos devis, état séparé ──
  const addRdvPhotos = (files: FileList | null) => {
    if (!files) return;
    const arr = Array.from(files).slice(0, 5 - rdvPhotos.length);
    const newPhotos = [...rdvPhotos, ...arr];
    const newPreviews = [...rdvPhotoPreviews, ...arr.map((f) => URL.createObjectURL(f))];
    setRdvPhotos(newPhotos);
    setRdvPhotoPreviews(newPreviews);
  };

  const removeRdvPhoto = (i: number) => {
    if (rdvPhotoPreviews[i]) URL.revokeObjectURL(rdvPhotoPreviews[i]);
    setRdvPhotos(rdvPhotos.filter((_, j) => j !== i));
    setRdvPhotoPreviews(rdvPhotoPreviews.filter((_, j) => j !== i));
  };

  const canNext1 = form.nom.trim() && form.telephone.trim();
  const canNext2 = form.adresse_chantier.trim() && form.type_travaux.length > 0;

  const backToChoice = () => {
    setMode(null);
    setStep(1);
    setRdvSlot(null);
    setRdvSuccess(false);
    setRdvError(null);
    setDispoLoaded(false);
    setDispoDays([]);
    setRdvPhotos([]);
    setRdvPhotoPreviews([]);
  };

  const submit = async () => {
    setLoading(true);
    setError(null);
    try {
      const photoUrls: string[] = [];
      for (const file of photos) {
        const ext = file.name.split(".").pop();
        const path = `${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("demande-photos")
          .upload(path, file, { upsert: false });
        if (upErr) throw upErr;
        const { data } = supabase.storage.from("demande-photos").getPublicUrl(path);
        photoUrls.push(data.publicUrl);
      }

      const res = await fetch("/api/public/demande", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          nom: form.nom.trim(),
          telephone: form.telephone.trim(),
          email: form.email.trim() || undefined,
          adresse_chantier: form.adresse_chantier.trim(),
          type_travaux: form.type_travaux,
          description: form.description.trim() || undefined,
          photos: photoUrls,
          disponibilites: form.disponibilites.trim() || undefined,
          honeypot: form.honeypot,
          loadedAt: pageLoadedAt.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Une erreur est survenue. Veuillez réessayer ou nous appeler directement.");
        return;
      }
      retirerStockage("local", "elektron_prefill_devis");
      setSuccess(true);
    } catch (e: any) {
      setError("Une erreur est survenue. Veuillez réessayer ou nous appeler directement.");
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const setRdv = (k: keyof RdvFormData, v: string) =>
    setRdvForm((f) => ({ ...f, [k]: v }));

  const canSubmitRdv = rdvForm.nom.trim() && rdvForm.telephone.trim();

  const submitRdv = async () => {
    if (!rdvSlot) return;
    setRdvSubmitting(true);
    setRdvError(null);
    try {
      const photoUrls: string[] = [];
      for (const file of rdvPhotos) {
        const ext = file.name.split(".").pop();
        const path = `${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("demande-photos")
          .upload(path, file, { upsert: false });
        if (upErr) throw upErr;
        const { data } = supabase.storage.from("demande-photos").getPublicUrl(path);
        photoUrls.push(data.publicUrl);
      }

      const res = await fetch("/api/public/rdv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          date: rdvSlot.date,
          periode: rdvSlot.periode,
          nom: rdvForm.nom.trim(),
          telephone: rdvForm.telephone.trim(),
          email: rdvForm.email.trim() || undefined,
          adresse: rdvForm.adresse.trim() || undefined,
          description: rdvForm.description.trim() || undefined,
          photos: photoUrls,
          honeypot: rdvForm.honeypot,
          loadedAt: pageLoadedAt.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRdvError(data.error || "Une erreur est survenue.");
        if (res.status === 409) {
          // créneau pris entre-temps : on retire ce créneau et on revient à la sélection
          setDispoDays((days) =>
            days.map((d) =>
              d.date === rdvSlot.date
                ? { ...d, [rdvSlot.periode]: false }
                : d
            )
          );
          setRdvSlot(null);
        }
        return;
      }
      setRdvSuccess(true);
    } catch (e) {
      setRdvError("Une erreur est survenue. Veuillez réessayer ou nous appeler directement.");
      console.error(e);
    } finally {
      setRdvSubmitting(false);
    }
  };

  // ── Tracking clic sur la carte du jeu « La Maison Piégée » (accroche promo) ──
  const handleClicJeu = () => {
    fetch("/api/public/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table: "demande_clics", user_id: userId, type_clic: "clic_jeu" }),
    }).catch((err) => console.error("Erreur tracking clic jeu :", err));
  };

  // ── Tracking clic sur la carte de l'outil « Préparez votre installation » ──
  const handleClicOutil = () => {
    fetch("/api/public/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table: "demande_clics", user_id: userId, type_clic: "clic_outil_installation" }),
    }).catch((err) => console.error("Erreur tracking clic outil :", err));
  };

  if (profilLoading) {
    return (
      <div className="min-h-screen bg-ink-50 flex items-center justify-center">
        <Loader2 size={32} className="animate-spin text-ink-400" />
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen bg-ink-50 flex flex-col items-center justify-center px-4">
        <div className="bg-white rounded-2xl shadow-sm border border-ink-200 p-8 max-w-sm w-full text-center">
          <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
            <CheckCircle size={32} className="text-green-600" />
          </div>
          <h2 className="font-display text-2xl text-ink-900 mb-2">Demande envoyée !</h2>
          <p className="text-ink-500 text-sm leading-relaxed">
            Merci <strong>{form.nom}</strong>, votre demande a bien été reçue.
            Nous vous recontacterons rapidement au <strong>{form.telephone}</strong>.
          </p>
          <div className="mt-6 pt-6 border-t border-ink-100 flex items-center justify-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt={nomEntreprise} width={28} height={28} className="opacity-80 object-contain" />
            ) : null}
            <span className="text-ink-400 text-xs">{nomEntreprise}</span>
          </div>
        </div>
      </div>
    );
  }

  if (rdvSuccess && rdvSlot) {
    return (
      <div className="min-h-screen bg-ink-50 flex flex-col items-center justify-center px-4">
        <div className="bg-white rounded-2xl shadow-sm border border-ink-200 p-8 max-w-sm w-full text-center">
          <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
            <CheckCircle size={32} className="text-green-600" />
          </div>
          <h2 className="font-display text-2xl text-ink-900 mb-2">Rendez-vous confirmé !</h2>
          <p className="text-ink-500 text-sm leading-relaxed">
            Merci <strong>{rdvForm.nom}</strong>, votre rendez-vous est fixé le{" "}
            <strong>{fmtDateLabel(rdvSlot.date)}</strong>, {rdvSlot.periode === "matin" ? "le matin (8h-12h)" : "l'après-midi (13h-17h)"}.
          </p>
          <div className="mt-6 pt-6 border-t border-ink-100 flex items-center justify-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt={nomEntreprise} width={28} height={28} className="opacity-80 object-contain" />
            ) : null}
            <span className="text-ink-400 text-xs">{nomEntreprise}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink-50">
      {/* Header */}
      <div className="bg-ink-900 px-4 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center gap-3">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={nomEntreprise}
              width={36}
              height={36}
              className="shrink-0 object-contain rounded-lg"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-volt-500 shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-white font-semibold text-sm leading-none">{nomEntreprise}</p>
            <p className="text-ink-400 text-xs mt-0.5">
              {mode === null
                ? "Que souhaitez-vous faire ?"
                : mode === "devis"
                ? "Demande de devis gratuit"
                : mode === "rdv"
                ? "Prise de rendez-vous"
                : "Urgence électrique"}
            </p>
          </div>
        </div>
        <div className="shrink-0 flex flex-row items-stretch sm:items-center gap-2 sm:ml-auto">
          <a
            href={URGENCE_TEL_LIEN}
            className="inline-flex items-center justify-center gap-1.5 flex-1 sm:flex-none px-3 sm:px-4 py-2.5 sm:py-2 rounded-lg bg-white/10 border border-white/15 text-white font-semibold text-sm sm:text-xs hover:bg-white/20 transition-colors">
            <Phone size={16} className="sm:hidden" />
            <Phone size={14} className="hidden sm:block" />
            <span>{URGENCE_TEL_AFFICHE}</span>
          </a>
          <a
            href={VCARD_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleAjoutContact}
            className="inline-flex items-center justify-center gap-1.5 flex-1 sm:flex-none px-3 sm:px-4 py-2.5 sm:py-2 rounded-lg bg-volt-500 text-ink-900 font-semibold text-sm sm:text-xs hover:bg-volt-400 transition-colors">
            <UserPlus size={16} className="sm:hidden" />
            <UserPlus size={14} className="hidden sm:block" />
            <span className="sm:hidden">Mon contact</span><span className="hidden sm:inline">Ajouter à mes contacts</span>
          </a>
        </div>
      </div>

      {/* ÉCRAN DE CHOIX */}
      {mode === null && (
        <div className="px-4 py-6 max-w-lg mx-auto space-y-4">
          {/* Action principale : l'outil 3D (public/mon-installation) — premier élément visible */}
          <a
            href="/mon-installation"
            onClick={handleClicOutil}
            className="block rounded-2xl bg-ink-900 text-white shadow-md ring-1 ring-volt-500/50 active:scale-[0.99] transition-transform">
            <div className="p-4">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-volt-500 text-ink-900 text-[10px] font-bold uppercase tracking-wide px-2.5 py-1">
                <Box size={12} /> Outil gratuit · sans engagement
              </span>
              <h1 className="font-display text-[22px] leading-tight mt-2.5">
                Préparez votre installation <span className="text-volt-400">en 3D</span>
              </h1>
              <p className="text-ink-300 text-[13px] mt-1.5 leading-snug">
                Placez vos pièces, choisissez vos équipements, puis recevez un chiffrage.
              </p>
              <div className="mt-3 w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-volt-500 text-ink-900 font-bold text-[15px] shadow-[inset_0_-2px_0_rgba(146,64,14,0.28)]">
                Commencer <ChevronRight size={16} />
              </div>
              <p className="text-ink-400 text-[10.5px] mt-2 text-center leading-snug">
                Pays Basque et Sud Landes
              </p>
            </div>
          </a>

          {/* Jeu promo : juste sous l'outil 3D, mis en avant (masqué après la fin de l'opération) */}
          {JEU_ACTIF && (
          <a
            href="/jeu"
            onClick={handleClicJeu}
            className="block rounded-2xl bg-white border-2 border-volt-500 shadow-sm active:scale-[0.99] transition-transform hover:shadow-md">
            <div className="p-4 flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-volt-500 flex items-center justify-center shrink-0">
                <Gift size={28} className="text-ink-900" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 rounded-full bg-ink-900 text-white text-[10px] font-bold uppercase tracking-wide px-2 py-0.5">
                  <Gamepad2 size={11} /> Jeu · 5 min
                </span>
                <p className="font-display text-[19px] text-ink-900 leading-tight mt-1">Gagnez le déplacement offert</p>
                <p className="text-ink-500 text-xs mt-0.5 leading-snug">Jusqu&apos;au {JEU_FIN_LABEL} · 1er devis signé, code valable 30 jours</p>
              </div>
              <div className="shrink-0 inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-volt-500 text-ink-900 font-bold text-sm">
                Jouer <ChevronRight size={16} />
              </div>
            </div>
          </a>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setMode("devis")}
              className="bg-white rounded-2xl border border-ink-200 p-4 flex flex-col items-start gap-2.5 text-left hover:border-volt-500 hover:shadow-sm transition-all">
              <div className="w-11 h-11 rounded-xl bg-volt-500/15 flex items-center justify-center">
                <FileText size={22} className="text-volt-600" />
              </div>
              <div>
                <p className="font-display text-lg text-ink-900 leading-tight">Demande de devis</p>
                <p className="text-ink-500 text-xs mt-0.5">Décrivez votre projet.</p>
              </div>
            </button>
            <button
              onClick={() => setMode("rdv")}
              className="bg-white rounded-2xl border border-ink-200 p-4 flex flex-col items-start gap-2.5 text-left hover:border-volt-500 hover:shadow-sm transition-all">
              <div className="w-11 h-11 rounded-xl bg-volt-500/15 flex items-center justify-center">
                <CalendarDays size={22} className="text-volt-600" />
              </div>
              <div>
                <p className="font-display text-lg text-ink-900 leading-tight">Rendez-vous</p>
                <p className="text-ink-500 text-xs mt-0.5">Choisissez un créneau.</p>
              </div>
            </button>
          </div>

          <button
            onClick={() => setMode("urgence")}
            className="w-full bg-white rounded-2xl border-2 border-red-200 px-4 py-3.5 flex items-center gap-3 text-left hover:border-red-400 hover:shadow-sm transition-all">
            <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center shrink-0">
              <Zap size={20} className="text-red-600" />
            </div>
            <div className="flex-1">
              <p className="font-display text-base text-ink-900 leading-tight">Urgences électriques</p>
              <p className="text-ink-500 text-xs mt-0.5">Panne, danger : appelez-moi directement.</p>
            </div>
            <ChevronRight size={20} className="text-ink-300 shrink-0" />
          </button>

          <a
            href="/a-propos"
            className="w-full bg-white rounded-2xl border border-ink-200 px-4 py-3.5 flex items-center gap-3 text-left hover:border-volt-500 hover:shadow-sm transition-all">
            <div className="w-10 h-10 rounded-xl bg-ink-100 flex items-center justify-center shrink-0 overflow-hidden">
              <img src="/images/ben-elektron-square.jpg" alt="Benoît" className="w-full h-full object-cover" />
            </div>
            <div className="flex-1">
              <p className="font-display text-base text-ink-900 leading-tight">En savoir plus</p>
              <p className="text-ink-500 text-xs mt-0.5">Qui je suis, mes réalisations.</p>
            </div>
            <ChevronRight size={20} className="text-ink-300 shrink-0" />
          </a>

          {qrAttestation && (
            <div className="bg-white rounded-2xl border border-ink-200 p-5 flex items-center gap-4">
              <a href={lienAttestation} target="_blank" rel="noopener noreferrer"
                className="w-24 h-24 shrink-0 rounded-lg bg-white border border-ink-100 overflow-hidden" aria-label="Ouvrir l'attestation d'assurance">
                <img src={qrAttestation} alt="QR code vers l'attestation d'assurance décennale et responsabilité civile professionnelle" className="w-full h-full" />
              </a>
              <div className="flex-1 min-w-0">
                <p className="font-display text-lg text-ink-900 flex items-center gap-1.5"><ShieldCheck size={18} className="text-volt-600 shrink-0" /> Mes assurances</p>
                <p className="text-ink-500 text-sm mt-0.5">Scannez ce QR code pour consulter mon attestation et vérifier que je dispose bien d&apos;une assurance décennale et d&apos;une responsabilité civile professionnelle.</p>
                <a href={lienAttestation} target="_blank" rel="noopener noreferrer" className="inline-block mt-1.5 text-sm font-semibold text-volt-700 hover:underline">Voir l&apos;attestation</a>
              </div>
            </div>
          )}
        </div>
      )}

      {/* URGENCE ÉLECTRIQUE */}
      {mode === "urgence" && (
        <div className="px-4 py-8 max-w-lg mx-auto space-y-4">
          <button
            onClick={backToChoice}
            className="flex items-center gap-1.5 text-ink-500 text-sm font-medium hover:text-ink-900 transition-colors">
            <ChevronLeft size={16} /> Retour
          </button>

          <div className="bg-white rounded-2xl border-2 border-red-200 p-6 text-center">
            <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
              <Zap size={28} className="text-red-600" />
            </div>
            <h1 className="font-display text-xl text-ink-900 mb-2">Urgence électrique</h1>
            <p className="text-ink-500 text-sm leading-relaxed mb-6">
              Panne, court-circuit, danger électrique : appelez-moi directement, je vous réponds au plus vite.
            </p>
            <a
              href={URGENCE_TEL_LIEN}
              className="w-full inline-flex items-center justify-center gap-2 py-4 rounded-xl bg-red-600 text-white font-bold text-lg hover:bg-red-500 transition-colors">
              <Phone size={20} />
              {URGENCE_TEL_AFFICHE}
            </a>
            <p className="text-ink-300 text-xs mt-4">Appuyez pour appeler directement</p>
          </div>
        </div>
      )}

      {/* PRISE DE RENDEZ-VOUS */}
      {mode === "rdv" && (
        <div className="px-4 py-6 max-w-lg mx-auto space-y-4">
          <button
            onClick={() => (rdvSlot ? setRdvSlot(null) : backToChoice())}
            className="flex items-center gap-1.5 text-ink-500 text-sm font-medium hover:text-ink-900 transition-colors">
            <ChevronLeft size={16} /> Retour
          </button>

          {/* Chargement */}
          {dispoLoading && (
            <div className="flex items-center justify-center py-16">
              <Loader2 size={28} className="animate-spin text-ink-400" />
            </div>
          )}

          {/* Système indisponible (calendrier non connecté) */}
          {!dispoLoading && !dispoAvailable && (
            <div className="bg-white rounded-2xl border border-ink-200 p-6 text-center">
              <div className="w-14 h-14 rounded-full bg-volt-500/15 flex items-center justify-center mx-auto mb-4">
                <Phone size={22} className="text-volt-600" />
              </div>
              <h1 className="font-display text-xl text-ink-900 mb-2">Réservation en ligne indisponible</h1>
              <p className="text-ink-500 text-sm leading-relaxed">
                Contactez-nous directement par téléphone pour fixer un rendez-vous.
              </p>
            </div>
          )}

          {/* Sélection du créneau */}
          {!dispoLoading && dispoAvailable && !rdvSlot && (
            <>
              <div>
                <h1 className="font-display text-2xl text-ink-900">Choisissez un créneau</h1>
                <p className="text-ink-500 text-sm mt-1">Du lundi au vendredi, par demi-journée.</p>
              </div>
              <div className="space-y-2">
                {dispoDays.map((day) => (
                  <div key={day.date} className="bg-white rounded-xl border border-ink-200 p-3 flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-ink-700 capitalize">{fmtDateLabel(day.date)}</span>
                    <div className="flex gap-2 shrink-0">
                      <button
                        disabled={!day.matin}
                        onClick={() => setRdvSlot({ date: day.date, periode: "matin" })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          day.matin
                            ? "bg-volt-500 text-ink-900 hover:bg-volt-400"
                            : "bg-ink-100 text-ink-300 cursor-not-allowed"
                        }`}>
                        {day.matin ? "Matin" : "Indisponible"}
                      </button>
                      <button
                        disabled={!day.aprem}
                        onClick={() => setRdvSlot({ date: day.date, periode: "aprem" })}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          day.aprem
                            ? "bg-volt-500 text-ink-900 hover:bg-volt-400"
                            : "bg-ink-100 text-ink-300 cursor-not-allowed"
                        }`}>
                        {day.aprem ? "Après-midi" : "Indisponible"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-center text-ink-300 text-xs pt-2">
                Week-end ? Contactez-nous directement par téléphone.
              </p>
            </>
          )}

          {/* Formulaire de contact pour le créneau choisi */}
          {rdvSlot && (
            <div className="space-y-4">
              <div>
                <h1 className="font-display text-2xl text-ink-900">Vos coordonnées</h1>
                <p className="text-ink-500 text-sm mt-1">
                  Créneau : <strong>{fmtDateLabel(rdvSlot.date)}</strong>,{" "}
                  {rdvSlot.periode === "matin" ? "matin (8h-12h)" : "après-midi (13h-17h)"}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-ink-200 p-4 space-y-4">
                {/* Honeypot — champ invisible pour un humain, souvent rempli par les bots */}
                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="site_web_rdv">Ne pas remplir ce champ</label>
                  <input
                    id="site_web_rdv"
                    type="text"
                    name="site_web"
                    tabIndex={-1}
                    autoComplete="off"
                    value={rdvForm.honeypot}
                    onChange={(e) => setRdv("honeypot", e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-600 mb-1.5">Nom complet *</label>
                  <input
                    type="text"
                    value={rdvForm.nom}
                    onChange={(e) => setRdv("nom", e.target.value)}
                    placeholder="Jean Dupont"
                    className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-600 mb-1.5">Téléphone *</label>
                  <input
                    type="tel"
                    value={rdvForm.telephone}
                    onChange={(e) => setRdv("telephone", e.target.value)}
                    placeholder="06 00 00 00 00"
                    className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-600 mb-1.5">Email <span className="text-ink-300 font-normal">(optionnel)</span></label>
                  <input
                    type="email"
                    value={rdvForm.email}
                    onChange={(e) => setRdv("email", e.target.value)}
                    placeholder="jean@email.com"
                    className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-600 mb-1.5">Adresse du chantier <span className="text-ink-300 font-normal">(optionnel)</span></label>
                  <input
                    type="text"
                    value={rdvForm.adresse}
                    onChange={(e) => setRdv("adresse", e.target.value)}
                    placeholder="12 rue des Fleurs, 64100 Bayonne"
                    className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-600 mb-1.5">Motif du rendez-vous <span className="text-ink-300 font-normal">(optionnel)</span></label>
                  <textarea
                    value={rdvForm.description}
                    onChange={(e) => setRdv("description", e.target.value)}
                    placeholder="Décrivez brièvement votre besoin…"
                    rows={3}
                    className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20 resize-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-600 mb-1.5">
                    Photos <span className="text-ink-300 font-normal">(optionnel, max 5)</span>
                  </label>
                  <input
                    ref={rdvFileRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => addRdvPhotos(e.target.files)}
                  />
                  {rdvPhotos.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-3">
                      {rdvPhotoPreviews.map((src, i) => (
                        <div key={i} className="relative">
                          <img src={src} alt="" className="w-16 h-16 object-cover rounded-lg border border-ink-200" />
                          <button
                            onClick={() => removeRdvPhoto(i)}
                            className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center">
                            <X size={10} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {rdvPhotos.length < 5 && (
                    <button
                      onClick={() => rdvFileRef.current?.click()}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-ink-200 text-ink-400 text-sm hover:border-volt-500 hover:text-volt-600 transition-colors w-full justify-center">
                      <Upload size={16} /> Ajouter des photos
                    </button>
                  )}
                </div>
              </div>

              {rdvError && (
                <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">
                  {rdvError}
                </div>
              )}

              <button
                onClick={submitRdv}
                disabled={!canSubmitRdv || rdvSubmitting}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-volt-500 text-ink-900 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-volt-400 transition-colors">
                {rdvSubmitting ? <><Loader2 size={16} className="animate-spin" /> Confirmation…</> : "Confirmer le rendez-vous"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* DEMANDE DE DEVIS (formulaire existant) */}
      {mode === "devis" && (
        <>
          {/* Progress */}
          <div className="bg-white border-b border-ink-200 px-4 py-3">
            <div className="flex items-center gap-2 max-w-lg mx-auto">
              {([1, 2, 3] as Step[]).map((s) => (
                <div key={s} className="flex items-center gap-2 flex-1">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${
                    step > s ? "bg-volt-500 text-ink-900" :
                    step === s ? "bg-ink-900 text-white" :
                    "bg-ink-100 text-ink-400"
                  }`}>
                    {step > s ? "✓" : s}
                  </div>
                  <span className={`text-xs font-medium hidden sm:block ${step === s ? "text-ink-900" : "text-ink-400"}`}>
                    {s === 1 ? "Coordonnées" : s === 2 ? "Chantier" : "Détails"}
                  </span>
                  {s < 3 && <div className={`h-0.5 flex-1 rounded ${step > s ? "bg-volt-500" : "bg-ink-100"}`} />}
                </div>
              ))}
            </div>
          </div>

          {/* Form */}
          <div className="px-4 py-6 max-w-lg mx-auto">
            <button onClick={backToChoice} className="flex items-center gap-1.5 text-ink-400 text-xs font-medium hover:text-ink-900 transition-colors mb-4">
              <ChevronLeft size={14} /> Retour au choix
            </button>

            {/* ÉTAPE 1 */}
            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <h1 className="font-display text-2xl text-ink-900">Vos coordonnées</h1>
                  <p className="text-ink-500 text-sm mt-1">Pour vous recontacter rapidement.</p>
                </div>
                <div className="bg-white rounded-2xl border border-ink-200 p-4 space-y-4">
                  {/* Honeypot — champ invisible pour un humain, souvent rempli par les bots */}
                  <div className="sr-only" aria-hidden="true">
                    <label htmlFor="site_web_devis">Ne pas remplir ce champ</label>
                    <input
                      id="site_web_devis"
                      type="text"
                      name="site_web"
                      tabIndex={-1}
                      autoComplete="off"
                      value={form.honeypot}
                      onChange={(e) => set("honeypot", e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink-600 mb-1.5">Nom complet *</label>
                    <input
                      type="text"
                      value={form.nom}
                      onChange={(e) => set("nom", e.target.value)}
                      placeholder="Jean Dupont"
                      className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink-600 mb-1.5">Téléphone *</label>
                    <input
                      type="tel"
                      value={form.telephone}
                      onChange={(e) => set("telephone", e.target.value)}
                      placeholder="06 00 00 00 00"
                      className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink-600 mb-1.5">Email <span className="text-ink-300 font-normal">(optionnel)</span></label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => set("email", e.target.value)}
                      placeholder="jean@email.com"
                      className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                    />
                  </div>
                </div>
                <button
                  onClick={() => setStep(2)}
                  disabled={!canNext1}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-volt-500 text-ink-900 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-volt-400 transition-colors">
                  Suivant <ChevronRight size={16} />
                </button>
              </div>
            )}

            {/* ÉTAPE 2 */}
            {step === 2 && (
              <div className="space-y-4">
                <div>
                  <h1 className="font-display text-2xl text-ink-900">Le chantier</h1>
                  <p className="text-ink-500 text-sm mt-1">Dites-nous où et quoi.</p>
                </div>
                <div className="bg-white rounded-2xl border border-ink-200 p-4 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-ink-600 mb-1.5">Adresse du chantier *</label>
                    <input
                      type="text"
                      value={form.adresse_chantier}
                      onChange={(e) => set("adresse_chantier", e.target.value)}
                      placeholder="12 rue des Fleurs, 64100 Bayonne"
                      className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink-600 mb-1.5">Type de travaux * <span className="text-ink-300 font-normal">(plusieurs possibles)</span></label>
                    <div className="flex flex-wrap gap-2">
                      {TYPES_TRAVAUX.map((t) => (
                        <button
                          key={t}
                          onClick={() => toggleType(t)}
                          className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                            form.type_travaux.includes(t)
                              ? "bg-volt-500 border-volt-500 text-ink-900"
                              : "bg-white border-ink-200 text-ink-600 hover:border-ink-400"
                          }`}>
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex gap-3">
                  <button onClick={() => setStep(1)} className="flex items-center gap-1.5 px-4 py-3 rounded-xl border border-ink-200 text-ink-600 text-sm font-medium hover:bg-ink-100 transition-colors">
                    <ChevronLeft size={16} /> Retour
                  </button>
                  <button
                    onClick={() => setStep(3)}
                    disabled={!canNext2}
                    className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl bg-volt-500 text-ink-900 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-volt-400 transition-colors">
                    Suivant <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}

            {/* ÉTAPE 3 */}
            {step === 3 && (
              <div className="space-y-4">
                <div>
                  <h1 className="font-display text-2xl text-ink-900">Détails</h1>
                  <p className="text-ink-500 text-sm mt-1">Plus d'infos = devis plus précis.</p>
                </div>
                <div className="bg-white rounded-2xl border border-ink-200 p-4 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-ink-600 mb-1.5">Description <span className="text-ink-300 font-normal">(optionnel)</span></label>
                    <textarea
                      value={form.description}
                      onChange={(e) => set("description", e.target.value)}
                      placeholder="Décrivez votre problème ou projet…"
                      rows={3}
                      className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20 resize-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink-600 mb-1.5">Disponibilités <span className="text-ink-300 font-normal">(optionnel)</span></label>
                    <input
                      type="text"
                      value={form.disponibilites}
                      onChange={(e) => set("disponibilites", e.target.value)}
                      placeholder="Ex : semaine prochaine, matin de préférence"
                      className="w-full px-3 py-2.5 rounded-xl border border-ink-200 text-sm text-ink-900 placeholder:text-ink-300 focus:outline-none focus:border-volt-500 focus:ring-2 focus:ring-volt-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ink-600 mb-1.5">
                      Photos <span className="text-ink-300 font-normal">(optionnel, max 5)</span>
                    </label>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => addPhotos(e.target.files)}
                    />
                    {photos.length > 0 && (
                      <div className="flex flex-wrap gap-2 mb-3">
                        {photoPreviews.map((src, i) => (
                          <div key={i} className="relative">
                            <img src={src} alt="" className="w-16 h-16 object-cover rounded-lg border border-ink-200" />
                            <button
                              onClick={() => removePhoto(i)}
                              className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center">
                              <X size={10} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {photos.length < 5 && (
                      <button
                        onClick={() => fileRef.current?.click()}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-ink-200 text-ink-400 text-sm hover:border-volt-500 hover:text-volt-600 transition-colors w-full justify-center">
                        <Upload size={16} /> Ajouter des photos
                      </button>
                    )}
                  </div>
                </div>

                {error && (
                  <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">
                    {error}
                  </div>
                )}

                <div className="flex gap-3">
                  <button onClick={() => setStep(2)} className="flex items-center gap-1.5 px-4 py-3 rounded-xl border border-ink-200 text-ink-600 text-sm font-medium hover:bg-ink-100 transition-colors">
                    <ChevronLeft size={16} /> Retour
                  </button>
                  <button
                    onClick={submit}
                    disabled={loading}
                    className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl bg-volt-500 text-ink-900 font-semibold text-sm disabled:opacity-60 hover:bg-volt-400 transition-colors">
                    {loading ? <><Loader2 size={16} className="animate-spin" /> Envoi…</> : "Envoyer ma demande"}
                  </button>
                </div>

                <p className="text-center text-ink-300 text-xs">
                  Devis gratuit · Sans engagement
                </p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function DemandePage({ params }: { params: { userId: string } }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-ink-50 flex items-center justify-center">
          <Loader2 size={32} className="animate-spin text-ink-400" />
        </div>
      }
    >
      <DemandePageContent userId={params.userId} />
    </Suspense>
  );
}
