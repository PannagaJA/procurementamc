import { CheckCircle2, Clock, XCircle, Circle } from "lucide-react";
import type { TimelineStep } from "@/lib/procurement/lifecycleProgress";
import { cn } from "@/lib/utils";

function stepIcon(status: TimelineStep["status"], compact?: boolean) {
  const cls = compact ? "w-3.5 h-3.5 shrink-0" : "w-4 h-4 shrink-0";
  switch (status) {
    case "done":
      return <CheckCircle2 className={cn(cls, "text-emerald-600 dark:text-emerald-400")} />;
    case "current":
      return <Clock className={cn(cls, "text-indigo-600 dark:text-indigo-400 animate-pulse")} />;
    case "rejected":
      return <XCircle className={cn(cls, "text-red-600 dark:text-red-400")} />;
    default:
      return <Circle className={cn(cls, "text-slate-300 dark:text-slate-700")} />;
  }
}

export function ProcurementTimeline({
  steps,
  compact = false,
}: {
  steps: TimelineStep[];
  compact?: boolean;
}) {
  if (!steps.length) return null;

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
        {steps.map((s, idx) => (
          <div key={s.key} className="flex items-center gap-1.5">
            <div
              className={cn(
                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full border",
                s.status === "done" &&
                  "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300",
                s.status === "current" &&
                  "bg-indigo-50 border-indigo-300 text-indigo-800 font-semibold dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300",
                s.status === "rejected" &&
                  "bg-red-50 border-red-200 text-red-800 font-semibold dark:bg-red-950/40 dark:border-red-900 dark:text-red-300",
                s.status === "pending" &&
                  "bg-slate-50 border-slate-200 text-slate-400 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-500",
              )}
            >
              {stepIcon(s.status, true)}
              <span>{s.label}</span>
            </div>
            {idx < steps.length - 1 && (
              <span className="text-slate-300 dark:text-slate-700 select-none">→</span>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <ol className="space-y-3">
      {steps.map((s, idx) => (
        <li key={s.key} className="flex items-start gap-3">
          <div className="flex flex-col items-center">
            <div className="mt-0.5">{stepIcon(s.status, false)}</div>
            {idx < steps.length - 1 && (
              <div className="w-px h-6 bg-slate-200 dark:bg-slate-800 my-1" />
            )}
          </div>
          <div className="flex-1 min-w-0 pb-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={cn(
                  "text-sm font-semibold",
                  s.status === "pending"
                    ? "text-slate-400 dark:text-slate-500"
                    : s.status === "rejected"
                      ? "text-red-700 dark:text-red-400"
                      : "text-slate-900 dark:text-slate-100",
                )}
              >
                {s.label}
              </span>
              {s.timestamp && (
                <span className="text-[11px] text-slate-400">
                  {String(s.timestamp).slice(0, 10)}
                </span>
              )}
            </div>
            {s.detail && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{s.detail}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
