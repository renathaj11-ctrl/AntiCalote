import type * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "green" | "red" | "amber" | "blue";

const tones: Record<Tone, string> = {
  neutral: "bg-navy-100 text-navy-700",
  green: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100",
  red: "bg-red-50 text-red-700 ring-1 ring-red-100",
  amber: "bg-amber-50 text-amber-700 ring-1 ring-amber-100",
  blue: "bg-sky-50 text-sky-700 ring-1 ring-sky-100",
};

export function Badge({
  tone = "neutral",
  className,
  ...props
}: React.ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function Alert({
  tone = "neutral",
  title,
  children,
  className,
}: {
  tone?: "neutral" | "success" | "error" | "warning";
  title?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const styles = {
    neutral: "border-navy-200 bg-navy-50 text-navy-700",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
    error: "border-red-200 bg-red-50 text-red-800",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
  }[tone];

  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("rounded-xl border p-3.5 text-sm", styles, className)}>
      {title ? <p className="mb-0.5 font-semibold">{title}</p> : null}
      {children ? <div className="text-[0.925rem] leading-relaxed">{children}</div> : null}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Carregando"
      className={cn(
        "inline-block size-5 animate-spin rounded-full border-2 border-navy-300 border-t-brand-600",
        className,
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-lg bg-navy-100", className)} />;
}
