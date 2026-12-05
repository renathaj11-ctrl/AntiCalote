import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { todayInSaoPaulo } from "@/lib/format";
import type { SeasonRow, SeasonStatus } from "@/lib/database.types";
import { appErrorMessage } from "./app-errors";
import { useSeasonSplitGroups, useSyncSeasonSplitGroups } from "./use-split-groups";
import type { FamilyContext } from "./use-family";
import {
  useCreateSeason,
  useFamilyDirectory,
  useSeasonFamilies,
  useUpdateSeason,
} from "./use-seasons";

const schema = z
  .object({
    name: z.string().trim().min(2, "Informe um nome com pelo menos 2 caracteres.").max(80),
    start_date: z.string().min(1, "Informe a data de início."),
    end_date: z.string().optional(),
    description: z.string().max(1000, "Use no máximo 1000 caracteres.").optional(),
    status: z.enum(["planned", "active", "closed"]),
  })
  .refine((values) => !values.end_date || values.end_date >= values.start_date, {
    path: ["end_date"],
    message: "A data final não pode ser anterior à inicial.",
  });

type Values = z.infer<typeof schema>;

type GroupDraft = {
  key: string;
  id?: string;
  name: string;
  familyIds: string[];
  /** Lançamentos já vinculados ao subgasto persistido. */
  expenseCount: number;
};

export function SeasonFormModal({
  open,
  onClose,
  family,
  season,
}: {
  open: boolean;
  onClose: () => void;
  family: FamilyContext;
  season?: SeasonRow;
}) {
  const isEdit = Boolean(season);
  const createSeason = useCreateSeason();
  const updateSeason = useUpdateSeason(season?.id);
  const directory = useFamilyDirectory();
  const seasonFamilies = useSeasonFamilies(open && season ? season.id : undefined);
  const splitGroups = useSeasonSplitGroups(open && season ? season.id : undefined);
  const syncSplitGroups = useSyncSeasonSplitGroups();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [familyIds, setFamilyIds] = useState<string[] | null>(null);
  const [groups, setGroups] = useState<GroupDraft[]>([]);
  const [groupsReady, setGroupsReady] = useState(!season);
  const [groupToRemove, setGroupToRemove] = useState<GroupDraft | null>(null);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      start_date: todayInSaoPaulo(),
      end_date: "",
      description: "",
      status: "planned",
    },
  });

  useEffect(() => {
    if (!open) return;

    if (season) {
      form.reset({
        name: season.name,
        start_date: season.start_date,
        end_date: season.end_date ?? "",
        description: season.description ?? "",
        status: season.status,
      });

      if (seasonFamilies.data) {
        setFamilyIds(
          seasonFamilies.data
            .filter((row) => row.status === "active")
            .map((row) => row.family_id),
        );
      } else {
        setFamilyIds(null);
      }
    } else {
      form.reset({
        name: "",
        start_date: todayInSaoPaulo(),
        end_date: "",
        description: "",
        status: "planned",
      });
      setFamilyIds([family.family.id]);
      setGroups([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, season?.id, seasonFamilies.data]);

  useEffect(() => {
    if (!open) {
      setGroupToRemove(null);
      return;
    }

    if (!season) {
      setGroupsReady(true);
      return;
    }

    if (!splitGroups.data) {
      // Evita exibir/submeter os subgastos da temporada anterior enquanto
      // a nova temporada ainda está carregando.
      setGroups([]);
      setGroupsReady(false);
      return;
    }

    setGroups(
      splitGroups.data.map((group) => ({
        key: group.group_id,
        id: group.group_id,
        name: group.name,
        familyIds: group.family_ids,
        expenseCount: group.expense_count,
      })),
    );
    setGroupsReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, season?.id, splitGroups.data]);

  const toggleFamily = (id: string) => {
    if (id === family.family.id) return;
    setFamilyIds((current) => {
      const base = current ?? [];
      return base.includes(id) ? base.filter((item) => item !== id) : [...base, id];
    });
    setGroups((current) =>
      current.map((group) =>
        group.familyIds.includes(id)
          ? { ...group, familyIds: group.familyIds.filter((item) => item !== id) }
          : group,
      ),
    );
  };

  const addGroup = () => {
    setGroups((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        name: "",
        familyIds: [...(familyIds ?? [])],
        expenseCount: 0,
      },
    ]);
  };

  const updateGroupName = (key: string, name: string) => {
    setGroups((current) =>
      current.map((group) => (group.key === key ? { ...group, name } : group)),
    );
  };

  const toggleGroupFamily = (key: string, familyId: string) => {
    const group = groups.find((item) => item.key === key);
    const adding = group ? !group.familyIds.includes(familyId) : false;

    // Uma família só pode dividir um subgasto se participar da temporada.
    // Ao marcá-la aqui, ela passa a participar (o checkbox acima também marca).
    if (adding) {
      setFamilyIds((current) => {
        const base = current ?? [];
        return base.includes(familyId) ? base : [...base, familyId];
      });
    }

    setGroups((current) =>
      current.map((item) => {
        if (item.key !== key) return item;
        return item.familyIds.includes(familyId)
          ? { ...item, familyIds: item.familyIds.filter((value) => value !== familyId) }
          : { ...item, familyIds: [...item.familyIds, familyId] };
      }),
    );
  };

  const requestRemoveGroup = (group: GroupDraft) => {
    if (group.id && group.expenseCount > 0) {
      setGroupToRemove(group);
      return;
    }

    setGroups((current) => current.filter((item) => item.key !== group.key));
  };

  const confirmRemoveGroup = () => {
    if (!groupToRemove) return;
    setGroups((current) => current.filter((group) => group.key !== groupToRemove.key));
    setGroupToRemove(null);
  };

  const submit = form.handleSubmit(async (values) => {
    if (isEdit && !groupsReady) {
      toast({
        tone: "error",
        title: "Subgastos ainda carregando",
        description: "Aguarde o carregamento para não apagar lançamentos por engano.",
      });
      return;
    }

    if (!familyIds || familyIds.length === 0) {
      toast({ tone: "error", title: "Selecione pelo menos uma família." });
      return;
    }

    const cleanedGroups = groups.map((group) => ({ ...group, name: group.name.trim() }));

    for (const group of cleanedGroups) {
      if (!group.name) {
        toast({ tone: "error", title: "Informe o nome do subgasto." });
        return;
      }
      if (group.familyIds.length === 0) {
        toast({
          tone: "error",
          title: "Subgasto sem famílias",
          description: `Selecione ao menos uma família em "${group.name}".`,
        });
        return;
      }
    }

    const seenNames = new Set<string>();
    for (const group of cleanedGroups) {
      const normalized = group.name.toLocaleLowerCase("pt-BR");
      if (seenNames.has(normalized)) {
        toast({
          tone: "error",
          title: "Subgasto repetido",
          description: `Já existe um subgasto chamado "${group.name}".`,
        });
        return;
      }
      seenNames.add(normalized);
    }

    const input = {
      name: values.name,
      description: values.description?.trim() ? values.description.trim() : null,
      startDate: values.start_date,
      endDate: values.end_date ? values.end_date : null,
      status: values.status as SeasonStatus,
      familyIds,
    };

    let seasonId = season?.id;
    let created: SeasonRow | undefined;

    try {
      if (isEdit) {
        await updateSeason.mutateAsync(input);
      } else {
        created = await createSeason.mutateAsync(input);
        seasonId = created.id;
      }
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível salvar a temporada",
        description: appErrorMessage(cause),
      });
      return;
    }

    if (seasonId) {
      try {
        await syncSplitGroups.mutateAsync({
          seasonId,
          groups: cleanedGroups.map((group) => ({
            id: group.id,
            name: group.name,
            familyIds: group.familyIds,
          })),
        });
      } catch (cause) {
        toast({
          tone: "error",
          title: created
            ? "Temporada criada, mas os subgastos não"
            : "Temporada salva, mas os subgastos não",
          description: appErrorMessage(cause),
        });
        if (created) {
          onClose();
          navigate(`/app/seasons/${created.id}`);
        }
        return;
      }
    }

    if (created) {
      toast({ tone: "success", title: "Temporada criada", description: created.name });
      onClose();
      navigate(`/app/seasons/${created.id}`);
    } else {
      toast({ tone: "success", title: "Temporada atualizada" });
      onClose();
    }
  });

  const directoryRows = directory.data ?? [];
  const otherFamilies = directoryRows.filter((row) => row.id !== family.family.id);
  const ownFamily = directoryRows.find((row) => row.id === family.family.id);
  const familyNameById = new Map(directoryRows.map((row) => [row.id, row.name]));
  familyNameById.set(family.family.id, family.family.name);

  /**
   * Famílias oferecidas nos subgastos: todas as cadastradas (não só as que já
   * participam da temporada). Uma família nova precisa aparecer aqui; ao ser
   * marcada, ela entra também nas famílias participantes da temporada.
   */
  const groupFamilyOptions = (() => {
    const options = new Map<string, string>();
    for (const row of directoryRows) options.set(row.id, row.name);
    for (const id of familyIds ?? []) {
      if (!options.has(id)) options.set(id, familyNameById.get(id) ?? "Família");
    }
    return [...options.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  })();

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={isEdit ? "Editar temporada" : "Nova temporada"}
      description={
        isEdit
          ? "Altere nome, período, situação e famílias. Com despesas lançadas, as famílias ficam travadas."
          : "Escolha as famílias que vão ratear esta temporada. Cada família acerta pelo seu representante."
      }
      size="lg"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="season-form"
            loading={form.formState.isSubmitting}
            disabled={!familyIds || familyIds.length === 0 || (isEdit && !groupsReady)}
          >
            {isEdit ? "Salvar" : "Criar temporada"}
          </Button>
        </>
      }
    >
      <form id="season-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Nome" htmlFor="season-name" error={form.formState.errors.name?.message}>
          <Input
            id="season-name"
            placeholder="Verão 2026/2027"
            aria-invalid={Boolean(form.formState.errors.name)}
            {...form.register("name")}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Início"
            htmlFor="season-start"
            error={form.formState.errors.start_date?.message}
          >
            <Input
              id="season-start"
              type="date"
              aria-invalid={Boolean(form.formState.errors.start_date)}
              {...form.register("start_date")}
            />
          </Field>

          <Field
            label="Fim (opcional)"
            htmlFor="season-end"
            error={form.formState.errors.end_date?.message}
            hint="Sem data final, a temporada fica em aberto."
          >
            <Input
              id="season-end"
              type="date"
              aria-invalid={Boolean(form.formState.errors.end_date)}
              {...form.register("end_date")}
            />
          </Field>
        </div>

        <Field
          label="Situação"
          htmlFor="season-status"
          hint="Planejada para organizar; em andamento para lançar despesas."
        >
          <Select id="season-status" {...form.register("status")}>
            <option value="planned">Planejada</option>
            <option value="active">Em andamento</option>
            <option value="closed">Encerrada</option>
          </Select>
        </Field>

        <Field label="Descrição (opcional)" htmlFor="season-description">
          <Textarea
            id="season-description"
            rows={3}
            placeholder="Casa de praia, de 20/12 a 28/02."
            {...form.register("description")}
          />
        </Field>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-navy-800">
            Famílias participantes ({familyIds?.length ?? 0})
          </legend>
          <p className="text-xs text-navy-500">
            A despesa é dividida igualmente entre as famílias. Membros da mesma família acertam
            entre si fora do app.
          </p>

          {directory.isPending || (isEdit && seasonFamilies.isPending && !familyIds) ? (
            <div className="h-20 animate-pulse rounded-xl bg-navy-50" />
          ) : directory.isError ? (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {directory.error.message}
            </p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1.5">
              {ownFamily ? (
                <li>
                  <label className="flex cursor-default items-center gap-3 rounded-xl border border-brand-200 bg-brand-50/40 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked
                      disabled
                      className="size-4 accent-brand-600"
                    />
                    <span className="text-sm font-medium text-navy-800">
                      {ownFamily.name}
                    </span>
                    <span className="ml-auto text-[0.7rem] font-semibold text-brand-700">
                      sua família
                    </span>
                  </label>
                </li>
              ) : null}

              {otherFamilies.map((row) => {
                const checked = Boolean(familyIds?.includes(row.id));
                return (
                  <li key={row.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-navy-100 px-3 py-2.5 transition-colors hover:bg-navy-50">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFamily(row.id)}
                        className="size-4 accent-brand-600"
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-sm font-medium text-navy-800">{row.name}</span>
                        <span className="text-xs text-navy-500">
                          Representante: {row.representative_name}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-2.5">
          <legend className="text-sm font-medium text-navy-800">
            Subgastos ({groups.length})
          </legend>
          <p className="text-xs text-navy-500">
            Crie grupos como &quot;Cerveja&quot; para lançamentos divididos só entre algumas famílias.
            Despesas sem subgasto continuam no rateio geral.
          </p>
          <p className="text-xs text-navy-500">
            Famílias criadas depois da temporada também aparecem nos subgastos abaixo — ao marcar
            uma delas, ela passa a participar da temporada.
          </p>

          {isEdit && splitGroups.isError ? (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {splitGroups.error.message}
            </p>
          ) : null}

          {isEdit && !groupsReady && !splitGroups.isError ? (
            <p className="text-xs text-navy-500">Carregando subgastos...</p>
          ) : null}

          {groups.map((group) => {
            return (
              <div
                key={group.key}
                className="flex flex-col gap-2 rounded-xl border border-navy-100 bg-navy-50/40 p-3"
              >
                <div className="flex items-center gap-2">
                  <Input
                    value={group.name}
                    placeholder="Ex.: Cerveja, Parque, Passeio"
                    maxLength={80}
                    onChange={(event) => updateGroupName(group.key, event.target.value)}
                    aria-label="Nome do subgasto"
                  />
                  {group.expenseCount > 0 ? (
                    <Badge tone="neutral">
                      {group.expenseCount} lançamento{group.expenseCount === 1 ? "" : "s"}
                    </Badge>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remover subgasto ${group.name || ""}`.trim()}
                    onClick={() => requestRemoveGroup(group)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>

                <p className="text-xs text-navy-500">
                  Dividir apenas entre as famílias selecionadas. Famílias que ainda não
                  participam da temporada entram nela ao serem marcadas aqui.
                </p>

                {group.expenseCount > 0 ? (
                  <p className="text-xs font-medium text-amber-700">
                    Ao remover este subgasto e salvar, os {group.expenseCount} lançamento
                    {group.expenseCount === 1 ? "" : "s"} vinculados também serão excluídos.
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-1.5">
                  {groupFamilyOptions.map(({ id, name }) => {
                    const checked = group.familyIds.includes(id);
                    const inSeason = Boolean(familyIds?.includes(id));
                    return (
                      <label
                        key={id}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          checked
                            ? "border-brand-300 bg-brand-50 text-brand-800"
                            : "border-navy-200 bg-white text-navy-600 hover:bg-navy-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleGroupFamily(group.key, id)}
                          className="size-3.5 accent-brand-600"
                        />
                        {name}
                        {!inSeason ? (
                          <span className="text-[0.65rem] font-semibold text-navy-400">
                            fora da temporada
                          </span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>

                {group.familyIds.length === 0 ? (
                  <p className="text-xs font-medium text-red-700">
                    Selecione ao menos uma família para este subgasto.
                  </p>
                ) : null}
              </div>
            );
          })}

          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addGroup}
              disabled={!familyIds || familyIds.length === 0}
            >
              <Plus className="size-4" />
              Adicionar subgasto
            </Button>
          </div>
        </fieldset>
        </form>
      </Modal>

      <Modal
        open={open && Boolean(groupToRemove)}
        onClose={() => setGroupToRemove(null)}
        title="Excluir subgasto com lançamentos?"
        description="Esta ação não pode ser desfeita depois de salvar a temporada."
        footer={
          <>
            <Button variant="outline" onClick={() => setGroupToRemove(null)}>
              Cancelar
            </Button>
            <Button variant="danger" onClick={confirmRemoveGroup}>
              Remover ao salvar
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-navy-600">
          O subgasto <strong>{groupToRemove?.name}</strong> tem{" "}
          <strong>{groupToRemove?.expenseCount ?? 0} lançamento(s)</strong> vinculado(s).
          Ao salvar a temporada, esses lançamentos e seus comprovantes também serão
          excluídos.
        </p>
      </Modal>
    </>
  );
}
