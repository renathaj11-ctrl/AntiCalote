import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  CalendarRange,
  CheckCircle2,
  Layers,
  Pencil,
  Receipt,
  RotateCcw,
  Scale,
  Trash2,
  Users,
} from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Modal } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { formatDateRange, seasonStatusLabel, seasonStatusTone } from "@/lib/format";
import { appErrorMessage } from "./app-errors";
import { SeasonFormModal } from "./season-form-modal";
import type { FamilyContext } from "./use-family";
import { useDeleteSeason, useSeason, useSeasonFamilies, useUpdateSeason } from "./use-seasons";
import { useSeasonSplitGroups } from "./use-split-groups";

export function SeasonPage() {
  const family = useOutletContext<FamilyContext | null>();
  const { id } = useParams<{ id: string }>();
  const season = useSeason(id);
  const families = useSeasonFamilies(id);
  const splitGroups = useSeasonSplitGroups(id);
  const updateSeason = useUpdateSeason(id);
  const deleteSeason = useDeleteSeason(id);
  const { toast } = useToast();
  const navigate = useNavigate();

  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const activeFamilies = families.data?.filter((row) => row.status === "active") ?? [];
  const removedFamilies = families.data?.filter((row) => row.status === "removed") ?? [];
  const familyNameById = new Map(
    activeFamilies.map((row) => [row.family_id, row.family_name]),
  );
  const closing = season.data?.status !== "closed";
  const isOrganizer = Boolean(
    family?.isAdmin && season.data?.family_id === family.family.id,
  );

  const changeStatus = async () => {
    if (!season.data) return;

    try {
      await updateSeason.mutateAsync({
        name: season.data.name,
        description: season.data.description,
        startDate: season.data.start_date,
        endDate: season.data.end_date,
        status: closing ? "closed" : "active",
        familyIds: activeFamilies.map((row) => row.family_id),
      });
      toast({
        tone: "success",
        title: closing ? "Temporada encerrada" : "Temporada reaberta",
        description: closing
          ? "Novas despesas e acertos ficam bloqueados até reabrir."
          : "A temporada volta a aceitar lançamentos.",
      });
      setStatusOpen(false);
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível alterar a situação",
        description: appErrorMessage(cause),
      });
    }
  };

  const removeSeason = async () => {
    if (!season.data) return;

    try {
      await deleteSeason.mutateAsync();
      toast({
        tone: "success",
        title: "Temporada excluída",
        description: "Despesas, comprovantes, acertos e subgastos foram removidos junto.",
      });
      setDeleteOpen(false);
      navigate("/app/seasons");
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível excluir a temporada",
        description: appErrorMessage(cause),
      });
    }
  };

  const links = [
    {
      to: `/app/seasons/${id}/members`,
      title: "Famílias",
      description: "Famílias que entram no rateio desta temporada.",
      icon: Users,
      badge: null,
    },
    {
      to: `/app/seasons/${id}/expenses`,
      title: "Despesas",
      description: "Compras, pagador, divisão e comprovantes.",
      icon: Receipt,
      badge: null,
    },
    {
      to: `/app/seasons/${id}/balances`,
      title: "Saldos",
      description: "Quanto cada família pagou, deve e tem a receber.",
      icon: Scale,
      badge: null,
    },
    {
      to: `/app/seasons/${id}/settlements`,
      title: "Acertos",
      description: "PIX sugeridos e confirmação de recebimentos.",
      icon: ArrowLeftRight,
      badge: null,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/app/seasons"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 hover:text-navy-900"
      >
        <ArrowLeft className="size-4" />
        Temporadas
      </Link>

      {season.isPending ? (
        <div className="h-40 animate-pulse rounded-card bg-white" />
      ) : season.isError || !season.data ? (
        <Alert tone="error" title="Temporada não encontrada">
          Ela pode ter sido removida ou você não participa dela.
        </Alert>
      ) : (
        <>
          <PageHeader
            title={season.data.name}
            description={formatDateRange(season.data.start_date, season.data.end_date)}
            action={
              <div className="flex items-center gap-2">
                <Badge tone={seasonStatusTone[season.data.status] ?? "neutral"}>
                  {seasonStatusLabel[season.data.status] ?? season.data.status}
                </Badge>
                {isOrganizer ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditOpen(true)}
                      aria-label="Editar temporada"
                    >
                      <Pencil className="size-4" />
                      <span className="hidden sm:inline">Editar</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteOpen(true)}
                      aria-label="Excluir temporada"
                      className="text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="size-4" />
                      <span className="hidden sm:inline">Excluir</span>
                    </Button>
                  </>
                ) : null}
              </div>
            }
          />

          {season.data.status === "closed" ? (
            <Alert tone="warning" title="Temporada encerrada">
              Novas despesas e acertos estão bloqueados. O histórico continua disponível para
              consulta.
            </Alert>
          ) : null}

          {season.data.description ? (
            <Card>
              <CardContent className="text-sm leading-relaxed text-navy-600">
                {season.data.description}
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-2 text-navy-500">
                  <Users className="size-4" />
                  <span className="text-xs font-medium">Famílias participantes</span>
                </div>
                <p className="mt-1 text-2xl font-bold tracking-tight text-navy-900">
                  {families.isPending ? "—" : activeFamilies.length}
                </p>
                <p className="mt-0.5 text-xs text-navy-500">
                  {families.data?.reduce((sum, row) => sum + Number(row.member_count), 0) ?? 0}{" "}
                  pessoa(s) no total
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-2 text-navy-500">
                  <CalendarRange className="size-4" />
                  <span className="text-xs font-medium">Histórico</span>
                </div>
                <p className="mt-1 text-sm font-semibold text-navy-900">
                  {removedFamilies.length === 0
                    ? "Nenhuma família removida"
                    : `${removedFamilies.length} removida(s)`}
                </p>
                <p className="mt-0.5 text-xs text-navy-500">Despesas antigas são preservadas.</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="size-4 text-navy-500" />
                  <span className="text-sm font-semibold text-navy-900">Subgastos</span>
                </div>
                <Badge tone="neutral">{splitGroups.data?.length ?? 0}</Badge>
              </div>
              <p className="text-xs leading-relaxed text-navy-500">
                Despesas de um subgasto são divididas apenas entre as famílias escolhidas nele.
                Os demais lançamentos seguem o rateio geral.
              </p>

              {splitGroups.isPending ? (
                <div className="h-12 animate-pulse rounded-xl bg-navy-50" />
              ) : splitGroups.isError ? (
                <p className="text-xs text-red-700">{splitGroups.error.message}</p>
              ) : splitGroups.data.length === 0 ? (
                <p className="text-xs text-navy-500">
                  Nenhum subgasto criado. O organizador pode adicioná-los em Editar temporada.
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {splitGroups.data.map((group) => (
                    <li
                      key={group.group_id}
                      className="flex flex-col gap-0.5 rounded-xl border border-navy-100 px-3.5 py-2.5"
                    >
                      <span className="text-sm font-semibold text-navy-900">{group.name}</span>
                      <span className="text-xs text-navy-500">
                        {group.expense_count > 0
                          ? `${group.expense_count} lançamento${
                              group.expense_count === 1 ? "" : "s"
                            } · `
                          : ""}
                        {group.family_ids
                          .map((familyId) => familyNameById.get(familyId) ?? "Família")
                          .join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {isOrganizer && (splitGroups.data?.length ?? 0) > 0 ? (
                <p className="text-xs text-navy-500">
                  Para excluir um subgasto, use <strong>Editar temporada</strong>. Se ele tiver
                  lançamentos, o app avisa que eles também serão excluídos.
                </p>
              ) : null}
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2">
            {links.map((item) => (
              <Link key={item.to} to={item.to} className="group">
                <Card className="h-full transition-colors group-hover:border-brand-200 group-hover:bg-brand-50/30">
                  <CardContent className="flex items-start gap-3 p-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                      <item.icon className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-navy-900">{item.title}</p>
                        {item.badge ? <Badge tone="amber">{item.badge}</Badge> : null}
                      </div>
                      <p className="mt-0.5 text-xs leading-snug text-navy-500">
                        {item.description}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>

          {isOrganizer ? (
            <Card>
              <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy-50 text-navy-700">
                    {closing ? <CheckCircle2 className="size-5" /> : <RotateCcw className="size-5" />}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-navy-900">
                      {closing ? "Encerrar temporada" : "Reabrir temporada"}
                    </p>
                    <p className="text-xs leading-snug text-navy-500">
                      {closing
                        ? "Bloqueia novas despesas e acertos. Nada é apagado."
                        : "Volta a aceitar despesas e acertos. A ação fica registrada na auditoria."}
                    </p>
                  </div>
                </div>
                <Button
                  variant={closing ? "secondary" : "outline"}
                  size="sm"
                  onClick={() => setStatusOpen(true)}
                  className="self-start sm:self-auto"
                >
                  {closing ? "Encerrar" : "Reabrir"}
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {family ? (
            <SeasonFormModal
              open={editOpen}
              onClose={() => setEditOpen(false)}
              family={family}
              season={season.data}
            />
          ) : null}

          <Modal
            open={statusOpen}
            onClose={() => setStatusOpen(false)}
            title={closing ? "Encerrar temporada?" : "Reabrir temporada?"}
            description={
              closing
                ? "Participantes e despesas existentes continuam visíveis. Novos lançamentos ficam bloqueados até reabrir."
                : "A temporada volta ao estado em andamento e aceita novos lançamentos."
            }
            footer={
              <>
                <Button variant="outline" onClick={() => setStatusOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  variant={closing ? "secondary" : "primary"}
                  loading={updateSeason.isPending}
                  onClick={changeStatus}
                >
                  {closing ? "Encerrar temporada" : "Reabrir temporada"}
                </Button>
              </>
            }
          />

          <Modal
            open={deleteOpen}
            onClose={() => setDeleteOpen(false)}
            title="Excluir temporada?"
            description="Esta ação é definitiva e só pode ser feita pelo administrador."
            footer={
              <>
                <Button variant="outline" onClick={() => setDeleteOpen(false)}>
                  Cancelar
                </Button>
                <Button
                  variant="danger"
                  loading={deleteSeason.isPending}
                  onClick={removeSeason}
                >
                  Excluir temporada
                </Button>
              </>
            }
          >
            <p className="text-sm leading-relaxed text-navy-600">
              A temporada <strong>{season.data.name}</strong> será apagada junto com todas as
              despesas, comprovantes, acertos, sugestões e subgastos. Se você só quer parar de
              lançar, use <strong>Encerrar temporada</strong> para manter o histórico.
            </p>
          </Modal>
        </>
      )}
    </div>
  );
}
