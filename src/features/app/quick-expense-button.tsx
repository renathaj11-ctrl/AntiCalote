import { useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { formatDateRange, seasonStatusLabel, seasonStatusTone } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useSeasons } from "./use-family";

/**
 * Atalho do cabeçalho mobile para lançar uma despesa.
 *
 * - Nenhuma temporada: avisa e leva para a tela de temporadas.
 * - Uma temporada: abre direto o lançamento.
 * - Várias temporadas: abre um seletor com a temporada corrente já marcada.
 */
export function QuickExpenseButton({ familyId }: { familyId?: string }) {
  const seasons = useSeasons(familyId);
  const navigate = useNavigate();
  const { toast } = useToast();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [seasonId, setSeasonId] = useState("");

  const list = seasons.data ?? [];
  const currentSeason =
    list.find((season) => season.status === "active") ??
    list.find((season) => season.status === "planned") ??
    list[0];

  const openExpenseForm = (id: string) => {
    setPickerOpen(false);
    navigate(`/app/seasons/${id}/expenses/new`);
  };

  const handleClick = () => {
    if (seasons.isError) {
      toast({
        tone: "error",
        title: "Não foi possível carregar as temporadas",
        description: seasons.error.message,
      });
      return;
    }

    if (seasons.isPending) return;

    if (list.length === 0) {
      toast({
        tone: "info",
        title: "Nenhuma temporada criada",
        description: "Crie uma temporada para poder lançar despesas.",
      });
      navigate("/app/seasons");
      return;
    }

    if (list.length === 1) {
      openExpenseForm(list[0]!.id);
      return;
    }

    setSeasonId((currentSeason ?? list[0]!).id);
    setPickerOpen(true);
  };

  const picker = (
    <Modal
      open={pickerOpen}
      onClose={() => setPickerOpen(false)}
      title="Lançar despesa"
      description="Escolha a temporada que vai receber a despesa."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setPickerOpen(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!seasonId}
            onClick={() => seasonId && openExpenseForm(seasonId)}
          >
            Abrir lançamento
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Temporada" className="flex flex-col gap-2">
        {list.map((season) => {
          const checked = season.id === seasonId;
          const closed = season.status === "closed";
          return (
            <label
              key={season.id}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
                checked
                  ? "border-brand-500 bg-brand-50"
                  : "border-navy-200 bg-white hover:bg-navy-50",
                closed && "cursor-not-allowed opacity-60",
              )}
            >
              <input
                type="radio"
                name="quick-expense-season"
                value={season.id}
                checked={checked}
                disabled={closed}
                onChange={() => setSeasonId(season.id)}
                className="mt-0.5 size-4 shrink-0 accent-brand-600"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-navy-900">
                    {season.name}
                  </span>
                  <Badge tone={seasonStatusTone[season.status] ?? "neutral"}>
                    {seasonStatusLabel[season.status] ?? season.status}
                  </Badge>
                </span>
                <span className="mt-0.5 block text-xs text-navy-500">
                  {formatDateRange(season.start_date, season.end_date)}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </Modal>
  );

  return (
    <>
      <Button
        size="sm"
        className="shrink-0 px-2.5 text-xs"
        onClick={handleClick}
        disabled={seasons.isPending}
      >
        <Plus className="size-4" />
        Despesa
      </Button>

      {/* Portal: o cabeçalho usa backdrop-filter, que prende `position: fixed` ao header. */}
      {createPortal(picker, document.body)}
    </>
  );
}
