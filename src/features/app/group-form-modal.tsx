import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { appErrorMessage } from "./app-errors";
import type { FamilyContext } from "./use-family";
import type { ExpenseGroupWithMembers } from "./use-groups";
import { useCreateGroup, useUpdateGroup } from "./use-groups";

const schema = z.object({
  name: z.string().trim().min(1, "Informe um nome.").max(60),
  description: z.string().max(500, "Use no máximo 500 caracteres.").optional(),
});

type Values = z.infer<typeof schema>;

export function GroupFormModal({
  open,
  onClose,
  family,
  group,
}: {
  open: boolean;
  onClose: () => void;
  family: FamilyContext;
  group?: ExpenseGroupWithMembers;
}) {
  const isEdit = Boolean(group);
  const createGroup = useCreateGroup(family.family.id);
  const updateGroup = useUpdateGroup(family.family.id);
  const { toast } = useToast();

  const activeMembers = family.members.filter((member) => member.status === "active");
  const [memberIds, setMemberIds] = useState<string[]>([]);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", description: "" },
  });

  useEffect(() => {
    if (!open) return;

    if (group) {
      form.reset({ name: group.name, description: group.description ?? "" });
      setMemberIds(group.memberIds);
    } else {
      form.reset({ name: "", description: "" });
      setMemberIds(activeMembers.map((member) => member.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, group?.id]);

  const toggle = (id: string) => {
    setMemberIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const submit = form.handleSubmit(async (values) => {
    if (memberIds.length === 0) {
      toast({ tone: "error", title: "Selecione pelo menos um integrante." });
      return;
    }

    const input = {
      name: values.name,
      description: values.description?.trim() ? values.description.trim() : null,
      memberIds,
    };

    try {
      if (isEdit && group) {
        await updateGroup.mutateAsync({ ...input, id: group.id });
        toast({ tone: "success", title: "Grupo atualizado" });
      } else {
        await createGroup.mutateAsync(input);
        toast({ tone: "success", title: "Grupo criado" });
      }
      onClose();
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível salvar o grupo",
        description: appErrorMessage(cause),
      });
    }
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Editar grupo" : "Novo grupo"}
      description="Grupos são combinações reutilizáveis de participantes, como “Cerveja” ou “Churrasco”."
      size="lg"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="group-form" loading={form.formState.isSubmitting}>
            {isEdit ? "Salvar" : "Criar grupo"}
          </Button>
        </>
      }
    >
      <form id="group-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Nome" htmlFor="group-name" error={form.formState.errors.name?.message}>
          <Input
            id="group-name"
            placeholder="Cerveja"
            aria-invalid={Boolean(form.formState.errors.name)}
            {...form.register("name")}
          />
        </Field>

        <Field label="Descrição (opcional)" htmlFor="group-description">
          <Textarea
            id="group-description"
            rows={2}
            placeholder="Quem divide as bebidas do churrasco."
            {...form.register("description")}
          />
        </Field>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-navy-800">
            Integrantes ({memberIds.length})
          </legend>
          <ul className="mt-1 flex flex-col gap-1.5">
            {activeMembers.map((member) => {
              const checked = memberIds.includes(member.id);
              return (
                <li key={member.id}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-navy-100 px-3 py-2.5 transition-colors hover:bg-navy-50">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(member.id)}
                      className="size-4 accent-brand-600"
                    />
                    <span className="text-sm font-medium text-navy-800">{member.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      </form>
    </Modal>
  );
}
