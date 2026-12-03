import { cn } from "@/lib/utils";

const LOGO_SRC = "/brand/anticalote-logo.png";

/**
 * Marca oficial do AntiCalote (arte enviada em PNG, fundo transparente).
 * O logo já contém o nome, então não precisa de wordmark ao lado.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center", className)}>
      <img src={LOGO_SRC} alt="" aria-hidden draggable={false} className="h-full w-auto select-none" />
    </span>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("text-[1.02rem] font-extrabold tracking-tight text-navy-900", className)}>
      Anti<span className="text-brand-600">Calote</span>
    </span>
  );
}

export function Brand({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center", compact ? "h-9" : "h-11", className)}
      aria-label="AntiCalote"
    >
      <img
        src={LOGO_SRC}
        alt="AntiCalote"
        draggable={false}
        className="h-full w-auto select-none"
      />
    </span>
  );
}
