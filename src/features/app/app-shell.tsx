import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarRange,
  LayoutDashboard,
  LogOut,
  Settings,
  Users,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Spinner } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { userContactLabel } from "@/lib/phone";
import { useAuth } from "@/features/auth/auth-context";
import { QuickExpenseButton } from "./quick-expense-button";
import { useFamilyContext } from "./use-family";

const navItems = [
  { to: "/app/dashboard", label: "Início", icon: LayoutDashboard },
  { to: "/app/seasons", label: "Temporadas", icon: CalendarRange },
  { to: "/app/family", label: "Família", icon: Users },
  { to: "/app/settings", label: "Ajustes", icon: Settings },
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? parts[parts.length - 1]![0] : "";
  return `${first}${last}`.toUpperCase();
}

export function AppShell() {
  const { profile, user, signOut } = useAuth();
  const family = useFamilyContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const handleSignOut = async () => {
    await signOut();
    queryClient.clear();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-[15.5rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-navy-100 bg-white px-4 py-5 lg:flex">
        <Brand className="h-16" />

        <div className="mt-6 rounded-xl bg-navy-950 p-3.5 text-white">
          <p className="text-[0.7rem] font-semibold tracking-wider text-navy-400 uppercase">
            Família
          </p>
          <p className="mt-1 truncate text-sm font-semibold">
            {family.isPending ? "Carregando…" : (family.data?.family.name ?? "Sem família")}
          </p>
          {family.data ? (
            <Badge
              tone={family.data.isAdmin ? "green" : family.data.isRepresentative ? "blue" : "neutral"}
              className="mt-2"
            >
              {family.data.roleLabel}
            </Badge>
          ) : null}
        </div>

        <nav className="mt-5 flex flex-1 flex-col gap-1" aria-label="Navegação principal">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-brand-50 text-brand-800"
                    : "text-navy-600 hover:bg-navy-50 hover:text-navy-900",
                )
              }
            >
              <item.icon className="size-[1.15rem]" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-4 border-t border-navy-100 pt-4">
          <div className="flex items-center gap-3 px-1">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-navy-100 text-xs font-bold text-navy-700">
              {initials(profile?.name ?? "Membro")}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-navy-900">
                {profile?.name ?? "Membro"}
              </p>
              <p className="truncate text-xs text-navy-500">{userContactLabel(user)}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 w-full justify-start text-navy-600"
            onClick={handleSignOut}
          >
            <LogOut className="size-4" />
            Sair
          </Button>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 border-b border-navy-100 bg-white/90 px-4 py-2 pt-safe backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2">
            <Brand className="h-24 shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-0.5">
              <span className="font-brand text-[0.58rem] leading-none font-semibold tracking-[0.18em] text-navy-400 uppercase">
                Aqui a conta
              </span>
              <span className="font-brand mt-1 text-[1.75rem] leading-none font-semibold tracking-tight text-brand-500 uppercase">
                Fecha!
              </span>
            </div>
            <QuickExpenseButton familyId={family.data?.family.id} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5 pb-28 sm:px-6 lg:px-8 lg:py-8 lg:pb-10">
          {family.isPending ? (
            <div className="flex items-center justify-center py-24">
              <Spinner />
            </div>
          ) : family.isError ? (
            <Alert tone="error" title="Não foi possível carregar sua família">
              {family.error instanceof Error ? family.error.message : "Tente novamente."}
            </Alert>
          ) : (
            <Outlet context={family.data ?? null} />
          )}
        </main>

        <nav
          aria-label="Navegação principal"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-navy-100 bg-white/95 pb-safe backdrop-blur-md lg:hidden"
        >
          <div className="mx-auto grid max-w-lg grid-cols-4">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    "flex flex-col items-center gap-1 px-1 pt-2.5 pb-2 text-[0.68rem] font-medium transition-colors",
                    isActive ? "text-brand-700" : "text-navy-500 hover:text-navy-800",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={cn(
                        "grid size-9 place-items-center rounded-xl transition-colors",
                        isActive && "bg-brand-50",
                      )}
                    >
                      <item.icon className="size-[1.2rem]" />
                    </span>
                    {item.label}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
