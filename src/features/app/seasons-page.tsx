import { Link, useOutletContext } from "react-router-dom";
import { useState } from "react";
import { CalendarRange, Plus } from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import type { SeasonRow } from "@/lib/database.types";
import { formatDateRange, seasonStatusLabel, seasonStatusTone } from "@/lib/format";
import { SeasonFormModal } from "./season-form-modal";
import { useSeasons, type FamilyContext } from "./use-family";

function SeasonCard({ season }: { season: SeasonRow }) {
  return (
    <Card className="h-full transition-shadow hover:shadow-md">
      <CardContent className="flex h-full flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold text-navy-900">{season.name}</p>
            <p className="mt-0.5 text-xs text-navy-500">
              {formatDateRange(season.start_date, season.end_date)}
            </p>
          </div>
          <Badge tone={seasonStatusTone[season.status] ?? "neutral"}>
            {seasonStatusLabel[season.status] ?? season.status}
          </Badge>
        </div>

        {season.description ? (
          <p className="line-clamp-2 text-sm leading-snug text-navy-600">
            {season.description}
          </p>
        ) : null}

        <Link
          to={`/app/seasons/${season.id}`}
          className="mt-auto text-xs font-semibold text-brand-700 hover:underline"
        >
          Abrir temporada
        </Link>
      </CardContent>
    </Card>
  );
}

export function SeasonsPage() {
  const family = useOutletContext<FamilyContext | null>();
  const seasons = useSeasons(family?.family.id);
  const [createOpen, setCreateOpen] = useState(false);

  const currentSeasons = seasons.data?.filter((season) => season.status !== "closed") ?? [];
  const closedSeasons = seasons.data?.filter((season) => season.status === "closed") ?? [];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Temporadas"
        description="Cada temporada tem participantes e despesas próprias."
        action={
          family?.isAdmin ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" />
              Nova
            </Button>
          ) : undefined
        }
      />

      {!family ? (
        <EmptyState
          icon={<CalendarRange className="size-6" />}
          title="Crie sua família primeiro"
          description="As temporadas pertencem a uma família."
          action={
            <Link to="/app/dashboard">
              <Button size="sm">Ir para o início</Button>
            </Link>
          }
        />
      ) : seasons.isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-20 animate-pulse rounded-card bg-white" />
          ))}
        </div>
      ) : seasons.isError ? (
        <Alert tone="error" title="Não foi possível carregar as temporadas">
          {seasons.error.message}
        </Alert>
      ) : seasons.data.length === 0 ? (
        <EmptyState
          icon={<CalendarRange className="size-6" />}
          title="Nenhuma temporada cadastrada"
          description={
            family.isAdmin
              ? "Crie a primeira temporada, como “Verão 2026/2027” ou “Natal 2026”, e escolha os participantes."
              : "O administrador da família ainda não criou uma temporada."
          }
          action={
            family.isAdmin ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" />
                Criar temporada
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          {currentSeasons.length > 0 ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {currentSeasons.map((season) => (
                <li key={season.id}>
                  <SeasonCard season={season} />
                </li>
              ))}
            </ul>
          ) : null}

          {closedSeasons.length > 0 ? (
            <section className="flex flex-col gap-2">
              <div>
                <h2 className="text-sm font-semibold text-navy-900">Histórico</h2>
                <p className="text-xs text-navy-500">
                  Temporadas encerradas continuam disponíveis para consulta. Encerrar não apaga
                  despesas, comprovantes nem acertos.
                </p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {closedSeasons.map((season) => (
                  <li key={season.id}>
                    <SeasonCard season={season} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}

      {family ? (
        <SeasonFormModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          family={family}
        />
      ) : null}
    </div>
  );
}
