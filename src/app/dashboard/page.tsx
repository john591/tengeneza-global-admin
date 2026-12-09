
import {
  Building2,
  Users,
  Globe2,
  FileCheck2,
  ArrowUpRight,
  Activity,
  MapPin,
  ShieldCheck,
} from "lucide-react";

const metrics = [
  {
    title: "Institutions",
    value: "—",
    description: "Registered organizations",
    icon: Building2,
    color: "bg-blue-50 text-blue-700",
  },
  {
    title: "Users",
    value: "—",
    description: "Platform accounts",
    icon: Users,
    color: "bg-violet-50 text-violet-700",
  },
  {
    title: "Countries",
    value: "—",
    description: "Geographic coverage",
    icon: Globe2,
    color: "bg-teal-50 text-teal-700",
  },
  {
    title: "Active contracts",
    value: "—",
    description: "Currently valid contracts",
    icon: FileCheck2,
    color: "bg-amber-50 text-amber-700",
  },
];

const quickLinks = [
  {
    title: "Register an institution",
    description: "Onboard a new government or public organization.",
    href: "/dashboard/institutions",
    icon: Building2,
  },
  {
    title: "Manage platform users",
    description: "Review users, roles and access permissions.",
    href: "/dashboard/users",
    icon: Users,
  },
  {
    title: "Review security",
    description: "Monitor administrative activity and access.",
    href: "/dashboard/audit-logs",
    icon: ShieldCheck,
  },
];

export default function DashboardPage() {
  return (
    <div className="mx-auto max-w-[1500px] space-y-8">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm text-teal-700">
            <span className="h-2 w-2 rounded-full bg-teal-500" />
            Global control center
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Overview
          </h1>

          <p className="mt-2 text-sm text-slate-500">
            Monitor and manage the Tengeneza global ecosystem.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">Platform status</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            <span className="text-sm font-semibold text-slate-700">
              Monitoring setup pending
            </span>
          </div>
        </div>
      </section>

      <section className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;

          return (
            <div
              key={metric.title}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-md"
            >
              <div className="flex items-start justify-between">
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-xl ${metric.color}`}
                >
                  <Icon size={23} />
                </div>
                <ArrowUpRight size={18} className="text-slate-300" />
              </div>

              <p className="mt-6 text-3xl font-bold text-slate-900">
                {metric.value}
              </p>

              <p className="mt-1 font-semibold text-slate-700">
                {metric.title}
              </p>

              <p className="mt-1 text-xs text-slate-500">
                {metric.description}
              </p>
            </div>
          );
        })}
      </section>

      <section className="grid gap-6 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 xl:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Platform activity
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Global reporting and platform usage.
              </p>
            </div>

            <Activity className="text-teal-600" size={23} />
          </div>

          <div className="mt-8 flex min-h-52 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
            <Activity size={35} className="text-slate-400" />
            <p className="mt-3 font-semibold text-slate-700">
              Analytics data not connected
            </p>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Platform activity charts will appear here once reporting data
              is connected to Supabase.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">
              Geographic coverage
            </h2>
            <MapPin size={22} className="text-teal-600" />
          </div>

          <div className="mt-6 flex min-h-52 flex-col items-center justify-center rounded-xl bg-slate-50 p-5 text-center">
            <Globe2 size={38} className="text-slate-400" />
            <p className="mt-3 font-semibold text-slate-700">
              No geographic data yet
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Country coverage will be displayed here.
            </p>
          </div>
        </div>
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-lg font-bold text-slate-900">
            Quick access
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Frequently used administration functions.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {quickLinks.map((item) => {
            const Icon = item.icon;

            return (
              <a
                key={item.title}
                href={item.href}
                className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300 hover:shadow-md"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <Icon size={22} />
                  </div>
                  <ArrowUpRight
                    size={19}
                    className="text-slate-400 transition group-hover:text-teal-600"
                  />
                </div>

                <h3 className="mt-5 font-semibold text-slate-900">
                  {item.title}
                </h3>

                <p className="mt-2 text-sm leading-6 text-slate-500">
                  {item.description}
                </p>
              </a>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-3">
          <ShieldCheck size={23} className="text-teal-600" />
          <div>
            <h2 className="font-bold text-slate-900">
              Recent administrative activity
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Institutional registrations and security events.
            </p>
          </div>
        </div>

        <div className="mt-6 border-t border-slate-100 py-8 text-center">
          <p className="text-sm text-slate-500">
            No activity records available yet.
          </p>
        </div>
      </section>
    </div>
  );
}
