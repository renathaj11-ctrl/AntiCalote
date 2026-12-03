import { useQuery } from "@tanstack/react-query";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Card, CardContent } from "@/components/ui/card";
import type { SeasonRow } from "@/lib/database.types";
import { getSupabase } from "@/lib/supabase";
import type { FamilyContext } from "./use-family";

/**
 * Casca das telas internas de uma temporada.
 * Valida o acesso lendo a temporada (RLS garante que só membros da família leem)
 * e exibe o aviso honesto da etapa responsável pela funcionalidade.
 */
export function SeasonToolShell({
  stage,
  title,
  description,
  icon: Icon,
  items,
  children,
}: {
  stage: string;
  title: string;
  description: string;
  icon: LucideIcon;
  items: string[];
  children?: React.ReactNode;
}) {
  const family = useOutletContext<FamilyContext | null>();
  const { id } = useParams<{ id: string }>();

  const season = useQuery({
    queryKey: ["season", id],
    enabled: Boolean(id) && Boolean(family),
    queryFn: async (): Promise<SeasonRow> => {
      const { data, error } = await getSupabase().from("seasons").select("*").eq("id", id!).single();
      if (error) throw new Error(error.message);
      return data;
    },
    retry: false,
  });

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={`/app/seasons/${id}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 hover:text-navy-900"
      >
        <ArrowLeft className="size-4" />
        {season.data ? season.data.name : "Temporada"}
      </Link>

      {season.isPending ? (
        <div className="h-36 animate-pulse rounded-card bg-white" />
      ) : season.isError || !season.data ? (
        <Alert tone="error" title="Temporada indisponível">
          Ela pode ter sido removida ou você não participa dela.
        </Alert>
      ) : (
        <>
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-[1.35rem] leading-tight font-bold tracking-tight text-navy-900">
                {title}
              </h1>
              <p className="mt-1 text-sm leading-snug text-navy-500">{description}</p>
            </div>
            <Badge tone="amber">{stage}</Badge>
          </header>

          {children}

          <Card>
            <CardContent className="flex flex-col gap-4">
              <div className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy-50 text-navy-500">
                  <Icon className="size-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-navy-900">O que será implementado</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed text-navy-600">
                    {items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <p className="rounded-xl bg-navy-50 px-3.5 py-3 text-xs leading-relaxed text-navy-600">
                Esta rota já existe e está protegida por autenticação e RLS. As funções SQL de saldo
                e sugestão de transferências já estão criadas; a interface entra na etapa indicada.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
