import { Link, useOutletContext, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { ArrowLeft, Save, UserMinus, Users } from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { appErrorMessage } from "./app-errors";
import type { FamilyContext } from "./use-family";
import { useFamilyDirectory, useSeason, useSeasonFamilies, useSetSeasonFamilies } from "./use-seasons";

export function SeasonMembersPage() {
  const family = useOutletContext<FamilyContext | null>();
  const { id } = useParams<{ id: string }>();
  const season = useSeason(id);
  const families = useSeasonFamilies(id);
  const directory = useFamilyDirectory();
  const setFamilies = useSetSeasonFamilies(id);
  const { toast } = useToast();

  const [selected, setSelected] = useState<string[] | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [id]);

  useEffect(() => {
    if (selected === null && families.data) {
      setSelected(
        families.data.filter((row) => row.status === "active").map((row) => row.family_id),
      );
    }
  }, [families.data, selected]);

  const isClosed = season.data?.status === "closed";
  const isOrganizer = Boolean(
    family?.isAdmin && season.data?.family_id === family.family.id,
  );
  const canEdit = isOrganizer && !isClosed;

  const toggle = (familyId: string) => {
    setSelected((current) => {
      const base = current ?? [];
      return base.includes(familyId)
        ? base.filter((item) => item !== familyId)
        : [...base, familyId];
    });
  };

  const save = async () => {
    if (!selected || selected.length === 0) {
      toast({ tone: "error", title: "Selecione pelo menos uma família." });
      return;
    }

    try {
      const total = await setFamilies.mutateAsync(selected);
      toast({
        tone: "success",
        title: "Famílias atualizadas",
        description: `${total} família(s) rateando esta temporada.`,
      });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível salvar",
        description: appErrorMessage(cause),
      });
    }
  };

  const removed = families.data?.filter((row) => row.status === "removed") ?? [];

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={`/app/seasons/${id}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 hover:text-navy-900"
      >
        <ArrowLeft className="size-4" />
        {season.data?.name ?? "Temporada"}
      </Link>

      <PageHeader
        title="Famílias"
        description="As despesas são divididas igualmente entre as famílias participantes."
        action={
          <Badge tone="green">
            {families.data?.filter((row) => row.status === "active").length ?? 0} ativas
          </Badge>
        }
      />

      {isClosed ? (
        <Alert tone="warning" title="Temporada encerrada">
          Reabra a temporada na tela inicial para alterar as famílias. O histórico atual continua
          preservado.
        </Alert>
      ) : null}

      {families.isError || directory.isError ? (
        <Alert tone="error" title="Não foi possível carregar as famílias">
          {families.error?.message ?? directory.error?.message}
        </Alert>
      ) : families.isPending || directory.isPending || !selected ? (
        <div className="h-56 animate-pulse rounded-card bg-white" />
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-navy-900">Famílias cadastradas</h2>
                <span className="text-xs text-navy-500">{selected.length} selecionada(s)</span>
              </div>

              <p className="text-xs leading-relaxed text-navy-500">
                Só o representante de cada família registra e confirma o acerto no fechamento. Os
                membros acertam internamente, fora do app.
              </p>

              <ul className="flex flex-col gap-1.5">
                {directory.data.map((row) => {
                  const checked = selected.includes(row.id);
                  const seasonRow = families.data?.find(
                    (item) => item.family_id === row.id && item.status === "active",
                  );
                  return (
                    <li key={row.id}>
                      <label
                        className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                          checked ? "border-brand-200 bg-brand-50/40" : "border-navy-100"
                        } ${canEdit ? "cursor-pointer hover:bg-navy-50" : "cursor-default"}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!canEdit}
                          onChange={() => toggle(row.id)}
                          className="size-4 accent-brand-600"
                        />
                        <span className="flex min-w-0 flex-col">
                          <span className="text-sm font-medium text-navy-800">
                            {row.name}
                            {row.id === family?.family.id ? (
                              <span className="ml-1.5 text-[0.7rem] font-semibold text-brand-700">
                                sua família
                              </span>
                            ) : null}
                          </span>
                          <span className="text-xs text-navy-500">
                            Representante: {row.representative_name}
                            {seasonRow ? ` · ${seasonRow.member_count} membro(s)` : ""}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>

              {canEdit ? (
                <Button
                  onClick={save}
                  loading={setFamilies.isPending}
                  disabled={selected.length === 0}
                  className="self-start"
                >
                  <Save className="size-4" />
                  Salvar famílias
                </Button>
              ) : (
                <p className="text-xs text-navy-500">
                  Apenas o administrador da família organizadora altera as participantes, e somente
                  com a temporada aberta.
                </p>
              )}
            </CardContent>
          </Card>

          {removed.length > 0 ? (
            <Card>
              <CardContent className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <UserMinus className="size-4 text-navy-500" />
                  <h2 className="text-sm font-semibold text-navy-900">Removidas</h2>
                </div>
                <p className="text-xs leading-relaxed text-navy-500">
                  Estas famílias saíram da temporada. Despesas e saldos antigos continuam válidos e
                  aparecem no histórico.
                </p>
                <ul className="flex flex-col gap-1.5">
                  {removed.map((row) => (
                    <li
                      key={row.family_id}
                      className="flex items-center gap-2 rounded-xl border border-dashed border-navy-200 px-3 py-2.5"
                    >
                      <Users className="size-4 text-navy-400" />
                      <span className="text-sm text-navy-600">{row.family_name}</span>
                      <Badge tone="neutral" className="ml-auto">
                        removida
                      </Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
