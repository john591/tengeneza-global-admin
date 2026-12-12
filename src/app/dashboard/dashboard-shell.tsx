
"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import {
  LayoutDashboard,
  Building2,
  Users,
  FileText,
  Ticket,
  Globe2,
  ChartNoAxesCombined,
  ShieldCheck,
  Settings,
  Database,
  Bell,
  LogOut,
  Menu,
  X,
  ChevronDown,
  UserRound,
} from "lucide-react";
import { useState } from "react";

const navigation = [
  { name: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { name: "Institutions", href: "/dashboard/institutions", icon: Building2 },
  { name: "Users", href: "/dashboard/users", icon: Users },
  { name: "Contracts", href: "/dashboard/contracts", icon: FileText },
  { name: "Licenses", href: "/dashboard/licenses", icon: Ticket },
  { name: "Countries", href: "/dashboard/countries", icon: Globe2 },
  { name: "Data Model", href: "/dashboard/data-model", icon: Database },
  { name: "Analytics", href: "/dashboard/analytics", icon: ChartNoAxesCombined },
  { name: "Audit logs", href: "/dashboard/audit-logs", icon: ShieldCheck },
  { name: "Settings", href: "/dashboard/settings", icon: Settings },
];

export default function DashboardShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  async function handleLogout() {
    setLoggingOut(true);

    const supabase = createClient();
    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error("Logout error:", error.message);
      setLoggingOut(false);
      return;
    }

    router.replace("/login");
    router.refresh();
  }

  const sidebar = (
    <aside className="flex h-full flex-col bg-[#10283A] text-white">
      <div className="flex h-20 items-center justify-between border-b border-white/10 px-6">
        <Link href="/dashboard" className="flex items-center gap-3">
          <Image
            src="/tengeneza-logo-round.svg"
            alt="Tengeneza"
            width={48}
            height={48}
            className="h-12 w-12 rounded-full"
            priority
          />
          <div>
            <p className="text-xl font-bold tracking-wide">TENGENEZA</p>
            <p className="text-[10px] tracking-[0.22em] text-teal-300">
              GLOBAL ADMIN
            </p>
          </div>
        </Link>

        <button
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-2 hover:bg-white/10 lg:hidden"
          aria-label="Close menu"
        >
          <X size={21} />
        </button>
      </div>

      <div className="px-5 pb-2 pt-7 text-xs font-semibold uppercase tracking-widest text-slate-400">
        Main menu
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
        {navigation.map((item) => {
          const active =
            pathname === item.href ||
            (item.href !== "/dashboard" &&
              pathname.startsWith(item.href + "/"));

          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition ${
                active
                  ? "bg-teal-500 text-white shadow-lg shadow-teal-950/20"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Icon size={19} />
              {item.name}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="mb-3 rounded-xl bg-white/5 p-3">
          <p className="text-xs font-semibold text-teal-300">
            GLOBAL ADMINISTRATION
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Central platform management
          </p>
        </div>

      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="fixed inset-y-0 left-0 z-40 hidden w-[270px] lg:block">
        {sidebar}
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            className="absolute inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation overlay"
          />
          <div className="relative h-full w-[280px]">{sidebar}</div>
        </div>
      )}

      <div className="lg:pl-[270px]">
        <header className="sticky top-0 z-30 flex h-20 items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur md:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu size={23} />
            </button>

            <div>
              <p className="text-sm font-semibold text-slate-800">
                Tengeneza Platform
              </p>
              <p className="text-xs text-slate-500">
                Global administration portal
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              className="relative rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50"
              aria-label="Notifications"
              title="Notifications"
            >
              <Bell size={19} />
            </button>

            <div className="relative border-l border-slate-200 pl-3 sm:pl-4">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((open) => !open)}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                className="flex items-center gap-2 rounded-xl p-2 text-left hover:bg-slate-50"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-100 font-bold text-teal-800">
                  SA
                </div>
                <span className="hidden sm:block">
                  <span className="block text-sm font-semibold text-slate-800">
                    Superuser
                  </span>
                  <span className="block text-xs text-slate-500">
                    Global administrator
                  </span>
                </span>
                <ChevronDown size={16} className="text-slate-500" />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
                >
                  <Link
                    href="/dashboard/profile"
                    role="menuitem"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    <UserRound size={17} />
                    Modifier le profil
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    disabled={loggingOut}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    <LogOut size={17} />
                    {loggingOut ? "Déconnexion..." : "Déconnexion"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="min-h-[calc(100vh-80px)] p-5 md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
