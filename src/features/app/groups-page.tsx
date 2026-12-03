import { useOutletContext } from "react-router-dom";
import { useState } from "react";
import { Pencil, Plus, Trash2, UsersRound } from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Modal } from "@/components/ui/dialog";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { appErrorMessage } from "./app-errors";
import { GroupFormModal } from "./group-form-modal";
import type { FamilyContext } from "./use-family";
import { useDeleteGroup, useGroups, type ExpenseGroupWithMembers } from "./use-groups";

export function GroupsPage() {
  const family = useOutletContext<FamilyContext | null>();
  const groups = useGroups(family?.family.id);
  const deleteGroup = useDeleteGroup(family?.family.id);
  const { toast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseGroupWithMembers | undefined>();
  const [deleting, setDeleting] = useState<ExpenseGroupWithMembers | undefined>();

  const nameById = new Map((family?.members ?? []).map((member) => [member.id, member.name]));

  const openCreate = () => {
    setEditing(undefined);
    setFormOpen(true);
  };

  const openEdit = (group: ExpenseGroupWithMembers) => {
    setEditing(group);
    setFormOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleting) return;

    try {
      await deleteGroup.mutateAsync(deleting.id);
      toast({ tone: "success", title: "Grupo excluído", description: deleting.name });
      setDeleting(undefined);
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível excluir",
        description: appErrorMessage(cause),
      });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Grupos de divisão"
        description="Combinações reutilizáveis de participantes, como “Cerveja” ou “Churrasco”."
        action={
          family?.isAdmin ? (
            <Button size="sm" onClick={openCreate}>
              <Plus className="size-4" />
              Novo
            </Button>
          ) : undefined
        }
      />

      {!family ? (
        <EmptyState
          icon={<UsersRound className="size-6" />}
          title="Crie sua família primeiro"
          description="Os grupos pertencem a uma família."
        />
      ) : groups.isPending ? (
        <div className="h-24 animate-pulse rounded-card bg-white" />
      ) : groups.isError ? (
        <Alert tone="error" title="Não foi possível carregar os grupos">
          {groups.error.message}
        </Alert>
      ) : groups.data.length === 0 ? (
        <EmptyState
          icon={<UsersRound className="size-6" />}
          title="Nenhum grupo cadastrado"
          description={
            family.isAdmin
              ? "Crie um grupo para dividir despesas recorrentes com as mesmas pessoas."
              : "O administrador da família ainda não criou grupos."
          }
          action={
            family.isAdmin ? (
              <Button size="sm" onClick={openCreate}>
                <Plus className="size-4" />
                Criar grupo
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {groups.data.map((group) => (
            <li key={group.id}>
              <Card className="h-full">
                <CardContent className="flex h-full flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-navy-900">{group.name}</p>
                      {group.description ? (
                        <p className="mt-1 text-sm leading-snug text-navy-500">
                          {group.description}
                        </p>
                      ) : null}
                    </div>
                    <Badge tone="neutral">{group.memberIds.length}</Badge>
                  </div>

                  <ul className="flex flex-wrap gap-1.5">
                    {group.memberIds.map((memberId) => (
                      <li
                        key={memberId}
                        className="rounded-full bg-navy-50 px-2.5 py-1 text-xs font-medium text-navy-700"
                      >
                        {nameById.get(memberId) ?? "Membro"}
                      </li>
                    ))}
                  </ul>

                  {family.isAdmin ? (
                    <div className="mt-auto flex gap-2 pt-1">
                      <Button variant="outline" size="sm" onClick={() => openEdit(group)}>
                        <Pencil className="size-4" />
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-700 hover:bg-red-50"
                        onClick={() => setDeleting(group)}
                      >
                        <Trash2 className="size-4" />
                        Excluir
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {family ? (
        <GroupFormModal
          open={formOpen}
          onClose={() => setFormOpen(false)}
          family={family}
          group={editing}
        />
      ) : null}

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(undefined)}
        title="Excluir grupo?"
        description={
          deleting
            ? `“${deleting.name}” será removido. Grupos não guardam histórico financeiro; despesas já lançadas não são afetadas.`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleting(undefined)}>
              Cancelar
            </Button>
            <Button variant="danger" loading={deleteGroup.isPending} onClick={confirmDelete}>
              Excluir grupo
            </Button>
          </>
        }
      />
    </div>
  );
}
