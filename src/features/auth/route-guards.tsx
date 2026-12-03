import { Navigate, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { Spinner } from "@/components/ui/feedback";
import { Brand } from "@/components/brand";
import { safeRedirect } from "@/lib/navigation";
import { useAuth } from "./auth-context";

function FullPageLoader({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface px-6">
      <Brand />
      <Spinner />
      <p className="text-sm text-navy-500">{label}</p>
    </div>
  );
}

/** Rotas privadas: exige sessão válida e preserva o destino original. */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "loading") return <FullPageLoader label="Verificando sua sessão…" />;

  if (status !== "authenticated") {
    const redirect = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirect)}`} replace />;
  }

  return <Outlet />;
}

/** Rotas de autenticação: usuário logado não deve ver login/cadastro. */
export function RequireGuest() {
  const { status } = useAuth();
  const [params] = useSearchParams();

  if (status === "loading") return <FullPageLoader label="Carregando…" />;
  // Preserva o destino pedido (ex.: convite) quando o login termina.
  if (status === "authenticated") {
    return <Navigate to={safeRedirect(params.get("redirect"))} replace />;
  }

  return <Outlet />;
}
