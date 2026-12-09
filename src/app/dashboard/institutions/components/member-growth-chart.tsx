"use client";

import { useEffect, useState } from "react";

type MonthCount = { label: string; count: number };

export default function MemberGrowthChart({
  joinedDates,
}: {
  joinedDates: Array<string | null>;
}) {
  const [months, setMonths] = useState<MonthCount[]>([]);

  useEffect(() => {
    const now = new Date();
    const currentMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    );
    const nextMonths = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(
        Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() - 5 + index, 1)
      );
      const count = joinedDates.filter((joinedAt) => {
        if (!joinedAt) return false;
        const joined = new Date(joinedAt);
        return (
          joined.getUTCFullYear() === date.getUTCFullYear() &&
          joined.getUTCMonth() === date.getUTCMonth()
        );
      }).length;

      return {
        label: new Intl.DateTimeFormat("en", {
          month: "short",
          timeZone: "UTC",
        }).format(date),
        count,
      };
    });

    setMonths(nextMonths);
  }, [joinedDates]);

  const maxCount = Math.max(1, ...months.map((month) => month.count));

  return (
    <div className="rounded-xl border border-slate-100 p-3">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-800">Member growth</h3>
        <p className="text-xs text-slate-500">Newly joined members · last 6 months</p>
      </div>
      {months.length === 0 ? (
        <div className="flex h-16 items-center justify-center text-xs text-slate-400">
          Loading chart…
        </div>
      ) : (
        <>
          <div className="flex h-16 items-end justify-around gap-2 border-b border-slate-200 px-2">
            {months.map((month) => (
              <div
                key={month.label}
                className="flex h-full flex-1 flex-col items-center justify-end gap-1 pb-1"
              >
                <span className="text-xs font-medium text-slate-600">{month.count}</span>
                <div
                  className="w-full max-w-10 rounded-t-md bg-teal-600 transition-all"
                  style={{ height: `${Math.max(5, (month.count / maxCount) * 100)}%` }}
                  title={`${month.count} members`}
                />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-around gap-2 px-2">
            {months.map((month) => (
              <span key={month.label} className="flex-1 text-center text-[10px] text-slate-500">
                {month.label}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
