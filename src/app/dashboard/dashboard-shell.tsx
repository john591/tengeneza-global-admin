"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Building2,
  BadgeCheck,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  Database,
  FileText,
  Globe2,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  TerminalSquare,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { SIDEBAR_COOKIE } from "./sidebar-cookie";

type NavItem = { name: string; href: string; icon: LucideIcon; exact?: boolean };

const NAVIGATION: { label: string | null; items: NavItem[] }[] = [
  { label: null, items: [{ name: "Overview", href: "/dashboard", icon: LayoutDashboard, exact: true }] },
  {
    label: "Manage",
    items: [
      { name: "Institutions", href: "/dashboard/institutions", icon: Building2 },
      { name: "Users", href: "/dashboard/users", icon: Users },
      { name: "Countries", href: "/dashboard/countries", icon: Globe2 },
    ],
  },
  {
    label: "Monitor",
    items: [
      { name: "Repair reviews", href: "/dashboard/repairs", icon: BadgeCheck },
      { name: "Monthly reports", href: "/dashboard/monthly-reports", icon: FileText },
      { name: "Analytics", href: "/dashboard/analytics", icon: ChartNoAxesCombined },
      { name: "Audit log", href: "/dashboard/audit-logs", icon: ShieldCheck },
    ],
  },
  {
    label: "Platform",
    items: [
      { name: "Data model", href: "/dashboard/data-model", icon: Database, exact: true },
      { name: "SQL editor", href: "/dashboard/data-model/sql-editor", icon: TerminalSquare },
      { name: "Settings", href: "/dashboard/settings", icon: Settings },
    ],
  },
];

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Overview",
  institutions: "Institutions",
  users: "Users",
  countries: "Countries",
  analytics: "Analytics",
  "audit-logs": "Audit log",
  repairs: "Repair reviews",
  "monthly-reports": "Monthly reports",
  "data-model": "Data model",
  "sql-editor": "SQL editor",
  settings: "Settings",
  profile: "Profile",
  new: "New",
};

function isActive(item: NavItem, pathname: string) {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** Breadcrumb trail from the URL. Unknown segments (record ids) read as "Details". */
function breadcrumbs(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  return segments.map((segment, index) => ({
    href: `/${segments.slice(0, index + 1).join("/")}`,
    label: SEGMENT_LABELS[segment] ?? "Details",
  }));
}

function initials(name: string | null, email: string) {
  const source = name || email.split("@")[0] || "?";
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : parts[0]?.[1] ?? "")).toUpperCase();
}

export default function DashboardShell({
  children,
  user,
  environment,
  initialCollapsed,
}: {
  children: React.ReactNode;
  user: { name: string | null; email: string };
  environment: string;
  initialCollapsed: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const trail = breadcrumbs(pathname);
  const displayName = user.name ?? user.email;
  const isProduction = environment === "production";

  // Close the account menu on outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // Close the mobile drawer with Escape.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && setMobileOpen(false);
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }

  async function handleLogout() {
    setLoggingOut(true);
    const { error } = await createClient().auth.signOut();
    if (error) {
      setLoggingOut(false);
      return;
    }
    router.replace("/login");
    router.refresh();
  }

  const sidebar = (compact: boolean, mobile: boolean) => (
    <aside className="flex h-full flex-col bg-brand-navy text-white">
      <div className={`flex h-16 shrink-0 items-center border-b border-white/10 ${compact ? "justify-center px-2" : "justify-between pl-5 pr-3"}`}>
        <Link href="/dashboard" onClick={() => setMobileOpen(false)} className="flex min-w-0 items-center gap-3 rounded-lg" aria-label="Tengeneza Global Admin, overview">
          <Image src="/tengeneza-logo-round.svg" alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-full" priority />
          {!compact && (
            <span className="min-w-0 leading-tight">
              <span className="block text-[15px] font-semibold tracking-wide">Tengeneza</span>
              <span className="block text-[10px] font-medium uppercase tracking-[0.2em] text-teal-300">Global Admin</span>
            </span>
          )}
        </Link>
        {mobile && (
          <button type="button" onClick={() => setMobileOpen(false)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Close menu">
            <X size={20} />
          </button>
        )}
      </div>

      <nav aria-label="Main" className={`flex-1 overflow-y-auto py-4 ${compact ? "px-2" : "px-3"}`}>
        {NAVIGATION.map((group, index) => (
          <div key={group.label ?? index} className={index ? "mt-5" : ""}>
            {group.label && (compact
              ? <div className="mx-auto mb-2 h-px w-6 bg-white/10" aria-hidden />
              : <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{group.label}</p>)}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(item, pathname);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      title={compact ? item.name : undefined}
                      className={`group relative flex items-center gap-3 rounded-lg py-2 text-sm font-medium transition-colors ${compact ? "justify-center px-2" : "px-3"} ${
                        active ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-teal-400" aria-hidden />}
                      <Icon size={18} aria-hidden className={active ? "text-teal-300" : "text-slate-400 group-hover:text-slate-200"} />
                      {compact ? <span className="sr-only">{item.name}</span> : item.name}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {!mobile && (
        <div className={`shrink-0 border-t border-white/10 p-3 ${compact ? "flex justify-center" : ""}`}>
          <button
            type="button"
            onClick={toggleCollapsed}
            className={`flex items-center gap-3 rounded-lg py-2 text-sm text-slate-400 hover:bg-white/5 hover:text-white ${compact ? "px-2" : "w-full px-3"}`}
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            title={compact ? "Expand sidebar" : "Collapse sidebar"}
          >
            {compact ? <PanelLeftOpen size={18} aria-hidden /> : <><PanelLeftClose size={18} aria-hidden /> Collapse</>}
          </button>
        </div>
      )}
    </aside>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <a href="#main-content" className="sr-only z-[200] rounded-lg bg-white px-4 py-2 text-sm font-semibold text-teal-800 shadow focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>

      <div className={`fixed inset-y-0 left-0 z-40 hidden transition-[width] duration-200 lg:block ${collapsed ? "w-[68px]" : "w-[248px]"}`}>
        {sidebar(collapsed, false)}
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button type="button" className="absolute inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} aria-label="Close navigation" tabIndex={-1} />
          <div className="relative h-full w-[272px] shadow-2xl">{sidebar(false, true)}</div>
        </div>
      )}

      <div className={`transition-[padding] duration-200 ${collapsed ? "lg:pl-[68px]" : "lg:pl-[248px]"}`}>
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 backdrop-blur md:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" onClick={() => setMobileOpen(true)} className="-ml-1 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open navigation">
              <Menu size={22} />
            </button>
            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className="flex min-w-0 items-center gap-1.5 text-sm">
                {trail.map((crumb, index) => {
                  const last = index === trail.length - 1;
                  return (
                    <li key={crumb.href} className={`flex min-w-0 items-center gap-1.5 ${!last ? "hidden sm:flex" : ""}`}>
                      {index > 0 && <ChevronRight size={14} aria-hidden className="shrink-0 text-slate-300" />}
                      {last
                        ? <span aria-current="page" className="truncate font-semibold text-slate-900">{crumb.label}</span>
                        : <Link href={crumb.href} className="truncate text-slate-500 hover:text-slate-900">{crumb.label}</Link>}
                    </li>
                  );
                })}
              </ol>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span
              title={isProduction ? "You are working on live production data" : `Environment: ${environment}`}
              className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold sm:inline-flex ${isProduction ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200" : "bg-slate-100 text-slate-600"}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isProduction ? "bg-amber-500" : "bg-slate-400"}`} aria-hidden />
              {isProduction ? "Production" : environment.charAt(0).toUpperCase() + environment.slice(1)}
            </span>

            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label={`Account menu for ${displayName}`}
                className="flex items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-slate-100"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-xs font-semibold text-white" aria-hidden>
                  {initials(user.name, user.email)}
                </span>
                <span className="hidden max-w-44 md:block">
                  <span className="block truncate text-sm font-medium text-slate-800">{displayName}</span>
                  <span className="block text-xs text-slate-500">Global Admin</span>
                </span>
                <ChevronDown size={15} aria-hidden className="text-slate-400" />
              </button>

              {menuOpen && (
                <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <p className="truncate text-sm font-semibold text-slate-900">{user.name ?? "Global Admin"}</p>
                    <p className="truncate text-xs text-slate-500">{user.email}</p>
                  </div>
                  <div className="p-1.5">
                    <Link href="/dashboard/profile" role="menuitem" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                      <UserRound size={16} aria-hidden /> Your profile
                    </Link>
                    <Link href="/dashboard/settings" role="menuitem" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                      <Settings size={16} aria-hidden /> Settings
                    </Link>
                    <button type="button" role="menuitem" onClick={handleLogout} disabled={loggingOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50 disabled:opacity-50">
                      <LogOut size={16} aria-hidden /> {loggingOut ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="min-h-[calc(100vh-4rem)] p-4 outline-none md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
