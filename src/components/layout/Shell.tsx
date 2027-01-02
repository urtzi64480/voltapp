"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Users, FileText, BookOpen,
  TrendingUp, Settings, Zap, Menu, X, Receipt, CalendarDays, AlertTriangle, ClipboardList, Inbox, CalendarCheck, Camera,
  LayoutTemplate, ClipboardCheck, PiggyBank, FileSpreadsheet, BellRing, DatabaseBackup, ChevronDown, ShoppingCart, Tag, Landmark,
} from "lucide-react";
import { useState, useEffect } from "react";
import { cn, dateLocale } from "@/lib/utils";
import { RUBRIQUES, estActif, lireOuvertes, rubriqueDe, rubriquesVisibles } from "@/lib/navigation";
import { lireStockage, ecrireStockage } from "@/lib/safe-storage";
import { supabase } from "@/lib/supabase";

const ICONES: Record<string, any> = {
  "/clients": Users, "/leads": Inbox, "/demandes": ClipboardList, "/rdv": CalendarCheck, "/devis": FileText, "/factures": Receipt,
  "/planning": CalendarDays, "/suivi": ClipboardCheck, "/plan": LayoutTemplate, "/tableau": Zap, "/etiquettes": Tag, "/realisations": Camera, "/entretiens": BellRing,
  "/crm": TrendingUp, "/rentabilite": PiggyBank, "/depenses": ShoppingCart, "/export-comptable": FileSpreadsheet, "/urssaf": Landmark,
  "/catalogue": BookOpen, "/sauvegarde": DatabaseBackup, "/parametres": Settings,
};

const BOTTOM_NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/clients",   label: "Clients",   icon: Users },
  { href: "/leads",     label: "Leads",     icon: Inbox },
  { href: "/devis",     label: "Devis",     icon: FileText },
  { href: "/crm",       label: "CRM",       icon: TrendingUp },
];

function NavLink({ href, label, Icon, active, onClick, badge }: {
  href: string; label: string; Icon: any; active: boolean; onClick?: () => void; badge?: number;
}) {
  return (
    <Link href={href} onClick={onClick}
      className={cn(
        "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 relative",
        active
          ? "bg-ink-800 text-volt-400 before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-volt-500"
          : "text-ink-400 hover:bg-ink-800/70 hover:text-white"
      )}>
      <Icon size={17} />
      <span className="flex-1">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="flex items-center justify-center w-5 h-5 rounded-full bg-red-500 text-white text-xs font-bold shrink-0">
          {badge > 9 ? "9+" : badge}
        </span>
      )}
    </Link>
  );
}

// Affichage uniforme : le nom complet sur une seule ligne, tronqué proprement
// s'il est trop long, que ce soit "VoltApp" ou un nom d'entreprise long.
function LogoBlock({ nomEntreprise, logoUrl, size = "md" }: { nomEntreprise: string; logoUrl?: string | null; size?: "sm" | "md" }) {
  const nom = nomEntreprise.trim() || "VoltApp";
  // Si le lien du logo est cassé (fichier supprimé, bucket mal configuré...), on retombe
  // proprement sur l'icône par défaut au lieu d'afficher l'icône "image cassée" du navigateur.
  const [logoBroken, setLogoBroken] = useState(false);
  useEffect(() => { setLogoBroken(false); }, [logoUrl]);
  const showLogo = logoUrl && !logoBroken;

  if (size === "sm") {
    return (
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-7 h-7 rounded-lg bg-volt-500 flex items-center justify-center shrink-0 overflow-hidden">
          {showLogo
            ? <img src={logoUrl!} alt="logo" className="w-full h-full object-cover" onError={() => setLogoBroken(true)} />
            : <Zap size={14} className="text-ink-900" />}
        </div>
        <span className="font-display text-white text-sm leading-none truncate max-w-[150px]" title={nom}>
          {nom}
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-9 h-9 rounded-xl bg-volt-500 flex items-center justify-center shrink-0 overflow-hidden">
        {showLogo
          ? <img src={logoUrl!} alt="logo" className="w-full h-full object-cover" onError={() => setLogoBroken(true)} />
          : <Zap size={18} className="text-ink-900" />}
      </div>
      <span className="font-display text-white text-base leading-tight truncate max-w-[170px]" title={nom}>
        {nom}
      </span>
    </div>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [facturesEnRetard, setFacturesEnRetard] = useState(0);
  const [leadsNouveaux, setLeadsNouveaux] = useState(0);
  const [rdvNouveaux, setRdvNouveaux] = useState(0);
  const [nomEntreprise, setNomEntreprise] = useState("VoltApp");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  // Vrai tant que le profil ne dit pas explicitement le contraire (colonne absente ou erreur : menu complet, rien n'est masqué par accident).
  const [pagePublique, setPagePublique] = useState(true);

  const isActive = (href: string) => estActif(path, href);

  // Rubriques ouvertes : celle de la page active toujours ; le reste mémorisé sur l'appareil.
  const [ouvertes, setOuvertes] = useState<string[]>([]);
  useEffect(() => {
    const memo = lireOuvertes(lireStockage("local", "voltapp:menu-ouvert")) ?? [];
    const active = rubriqueDe(path);
    setOuvertes(active && !memo.includes(active) ? [...memo, active] : memo);
  }, [path]);
  const basculerRubrique = (nom: string) => setOuvertes(prev => {
    const suivant = prev.includes(nom) ? prev.filter(n => n !== nom) : [...prev, nom];
    ecrireStockage("local", "voltapp:menu-ouvert", JSON.stringify(suivant));
    return suivant;
  });
  const badgeDe = (href: string) =>
    href === "/factures" ? facturesEnRetard : href === "/leads" ? leadsNouveaux : href === "/rdv" ? rdvNouveaux : undefined;

  const menu = (onClick?: () => void) => (
    <>
      <NavLink href="/dashboard" label="Dashboard" Icon={LayoutDashboard} active={isActive("/dashboard")} onClick={onClick} />
      {rubriquesVisibles(pagePublique).map(r => {
        const ouverte = ouvertes.includes(r.nom);
        const alertes = r.items.reduce((a, i) => a + (badgeDe(i.href) ?? 0), 0);
        return (
          <div key={r.nom} className="pt-2">
            <button type="button" onClick={() => basculerRubrique(r.nom)} aria-expanded={ouverte}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-ink-500 hover:text-ink-300">
              <ChevronDown size={13} className={cn("transition-transform", !ouverte && "-rotate-90")} />
              <span className="flex-1 text-left">{r.nom}</span>
              {!ouverte && alertes > 0 && <span className="w-2 h-2 rounded-full bg-red-500" aria-label="Notifications dans cette rubrique" />}
            </button>
            {ouverte && (
              <div className="space-y-0.5">
                {r.items.map(i => (
                  <NavLink key={i.href} href={i.href} label={i.label} Icon={ICONES[i.href] ?? Zap} active={isActive(i.href)} onClick={onClick} badge={badgeDe(i.href)} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </>
  );

  useEffect(() => {
    async function loadProfil() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const { data } = await supabase
        .from("profil")
        .select("nom_entreprise, prenom, nom, logo_url")
        .eq("id", session.user.id)
        .single();
      if (data) {
        const name = data.nom_entreprise?.trim()
          || [data.prenom, data.nom].filter(Boolean).join(" ")
          || "VoltApp";
        setNomEntreprise(name);
        if ((data as any).logo_url) setLogoUrl((data as any).logo_url);
      }
    }
    async function loadPagePublique() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const { data } = await supabase.from("profil").select("page_publique").eq("id", session.user.id).maybeSingle();
      if ((data as { page_publique?: boolean } | null)?.page_publique === false) setPagePublique(false);
    }
    loadProfil();
    loadPagePublique().catch(() => { /* colonne absente : menu complet */ });
  }, []);

  // Pastille sur l'icône de l'application installée (iPhone, PC) = demandes de devis nouvelles + rendez-vous non consultés.
  useEffect(() => {
    const n = leadsNouveaux + rdvNouveaux;
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try {
      if (n > 0) void nav.setAppBadge?.(n).catch(() => {});
      else void nav.clearAppBadge?.().catch(() => {});
    } catch { /* API non disponible sur ce navigateur */ }
  }, [leadsNouveaux, rdvNouveaux]);

  useEffect(() => {
    const seuilDate = new Date();
    seuilDate.setDate(seuilDate.getDate() - 15);
    const seuil = dateLocale(seuilDate);

    supabase
      .from("factures")
      .select("id", { count: "exact" })
      .in("statut", ["envoyee", "relance"])
      .lt("date_echeance", seuil)
      .then(({ count }) => setFacturesEnRetard(count ?? 0));

    supabase
      .from("demandes_client")
      .select("id", { count: "exact" })
      .eq("statut", "nouveau")
      .then(({ count }) => setLeadsNouveaux(count ?? 0));

    supabase
      .from("rdv")
      .select("id", { count: "exact" })
      .eq("consulte", false)
      .then(({ count }) => setRdvNouveaux(count ?? 0));
  }, [path]);

  return (
    <div className="flex h-[100vh] supports-[height:100dvh]:h-dvh overflow-hidden">
      {/* ── Sidebar desktop ── */}
      <aside className="hidden md:flex flex-col w-56 bg-ink-900 shrink-0">
        <div className="flex items-center gap-3 px-4 py-4 border-b border-ink-700">
          <LogoBlock nomEntreprise={nomEntreprise} logoUrl={logoUrl} size="md" />
        </div>

        <nav className="flex-1 py-4 px-3 space-y-0.5 overflow-y-auto">
          {menu()}
        </nav>

        <div className="p-3 border-t border-ink-700">
          <Link href="/devis/nouveau"
            className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-volt-500 text-ink-900 text-sm font-semibold hover:bg-volt-400 transition-colors">
            <Zap size={15} />
            Nouveau devis
          </Link>
        </div>
      </aside>

      {/* ── Mobile header ── */}
      <div className="md:hidden fixed top-0 inset-x-0 z-40 bg-ink-900 border-b border-ink-700 flex items-center justify-between px-4 py-3">
        <LogoBlock nomEntreprise={nomEntreprise} logoUrl={logoUrl} size="sm" />
        <div className="flex items-center gap-2">
          {facturesEnRetard > 0 && (
            <Link href="/factures" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500 text-white text-xs font-semibold">
              <AlertTriangle size={12} /> {facturesEnRetard}
            </Link>
          )}
          {pagePublique && leadsNouveaux > 0 && (
            <Link href="/leads" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500 text-white text-xs font-semibold">
              <Inbox size={12} /> {leadsNouveaux}
            </Link>
          )}
          {pagePublique && rdvNouveaux > 0 && (
            <Link href="/rdv" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500 text-white text-xs font-semibold">
              <CalendarCheck size={12} /> {rdvNouveaux}
            </Link>
          )}
          <Link href="/devis/nouveau"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-volt-500 text-ink-900 text-xs font-semibold">
            <Zap size={12} /> Devis
          </Link>
          <button onClick={() => setDrawer(true)} className="p-1.5 rounded-lg text-ink-400 hover:text-white">
            <Menu size={20} />
          </button>
        </div>
      </div>

      {/* ── Mobile drawer ── */}
      {drawer && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} />
          <aside className="relative w-64 bg-ink-900 flex flex-col h-full shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-ink-700">
              <LogoBlock nomEntreprise={nomEntreprise} logoUrl={logoUrl} size="sm" />
              <button onClick={() => setDrawer(false)} className="text-ink-400 hover:text-white">
                <X size={20} />
              </button>
            </div>
            <nav className="flex-1 py-4 px-3 space-y-0.5 overflow-y-auto">
              {menu(() => setDrawer(false))}
            </nav>
          </aside>
        </div>
      )}

      {/* ── Main ── */}
      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto overscroll-contain md:pt-0 pt-14 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-6 bg-ink-50">
        {children}
      </main>

      {/* ── Bottom nav mobile ── */}
      <nav className="bottom-nav">
        {(pagePublique ? BOTTOM_NAV : BOTTOM_NAV.map(n => n.href === "/leads" ? { href: "/planning", label: "Planning", icon: CalendarDays } : n)).map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href}
            className={cn("bottom-nav-item relative", isActive(href) && "active")}>
            <Icon size={20} />
            {href === "/factures" && facturesEnRetard > 0 && (
              <span className="absolute top-0 right-3 w-4 h-4 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center">
                {facturesEnRetard > 9 ? "9+" : facturesEnRetard}
              </span>
            )}
            {href === "/leads" && leadsNouveaux > 0 && (
              <span className="absolute top-0 right-3 w-4 h-4 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center">
                {leadsNouveaux > 9 ? "9+" : leadsNouveaux}
              </span>
            )}
          </Link>
        ))}
      </nav>
    </div>
  );
}
