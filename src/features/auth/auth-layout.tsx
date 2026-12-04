import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Brand } from "@/components/brand";
import { cn } from "@/lib/utils";

/**
 * Layout das telas públicas de autenticação.
 * Mobile first: formulário em coluna única com cartão; desktop ganha painel lateral.
 */
export function AuthLayout({
  title,
  description,
  children,
  footer,
  backTo,
  backLabel = "Voltar",
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  backTo?: string;
  backLabel?: string;
}) {
  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-navy-950 p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-brand-500/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-brand-400/10 blur-3xl"
        />

        <Link to="/login" className="relative flex items-center gap-2.5">
          <Brand className="h-16" />
        </Link>

        <div className="relative max-w-md">
          <p className="mb-3 inline-flex rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-brand-200">
            Despesas da família, sem planilha
          </p>
          <h2 className="text-3xl leading-tight font-bold tracking-tight">
            Quem pagou, quem deve e quanto cada um recebe.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-navy-300">
            Registre as compras da temporada, anexe a nota fiscal e deixe o cálculo com a gente.
            A soma dos saldos sempre fecha em zero.
          </p>

          <dl className="mt-8 grid gap-3 text-sm">
            {[
              ["Divisão por grupo", "Cerveja, churrasco, adultos — cada compra no grupo certo."],
              ["Notas guardadas", "Comprovante no armazenamento privado, com link assinado."],
              ["Acerto sugerido", "Menos transferências para zerar as contas."],
            ].map(([label, text]) => (
              <div key={label} className="flex gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
                <span className="mt-1 size-1.5 shrink-0 rounded-full bg-brand-400" />
                <div>
                  <dt className="font-semibold text-white">{label}</dt>
                  <dd className="mt-0.5 text-[0.8rem] leading-snug text-navy-300">{text}</dd>
                </div>
              </div>
            ))}
          </dl>
        </div>

        <p className="relative text-xs text-navy-500">
          Feito para usar no celular, na casa da praia, com sinal ruim.
        </p>
      </aside>

      <main className="flex min-h-dvh flex-col px-5 pt-safe pb-10 sm:px-8">
        <header
          className={cn(
            "flex items-center",
            backTo
              ? "justify-between py-5"
              : "flex-1 justify-center pt-6 lg:flex-none lg:justify-end lg:py-5",
          )}
        >
          {backTo ? (
            <Link
              to={backTo}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 transition-colors hover:text-navy-900"
            >
              <ArrowLeft className="size-4" />
              {backLabel}
            </Link>
          ) : (
            <Link to="/login" className="flex justify-center lg:hidden" aria-label="AntiCalote">
              <Brand className="h-32" />
            </Link>
          )}
          <span className="hidden text-xs text-navy-400 lg:block">AntiCalote</span>
        </header>

        <div
          className={cn(
            "mx-auto flex w-full max-w-md flex-col py-6",
            backTo ? "flex-1 justify-center" : "lg:flex-1 lg:justify-center",
          )}
        >
          <h1 className="sr-only lg:hidden">{title}</h1>

          <div className="mb-6 hidden lg:block">
            <h1 className="text-2xl leading-tight font-bold tracking-tight text-navy-900">{title}</h1>
            {description ? (
              <p className="mt-1.5 text-sm leading-relaxed text-navy-500">{description}</p>
            ) : null}
          </div>

          <div className="rounded-card border border-navy-100/80 bg-white p-5 shadow-[var(--shadow-card)] sm:p-6">
            {children}
          </div>

          {footer ? <div className="mt-5 text-center text-sm text-navy-500">{footer}</div> : null}
        </div>

        {!backTo ? <div aria-hidden className="flex-1 lg:hidden" /> : null}
      </main>
    </div>
  );
}
