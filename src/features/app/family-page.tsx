import { useOutletContext } from "react-router-dom";
import { useState, type FormEvent } from "react";
import { KeyRound, Plus, Tag, UserMinus, UserPlus, Users } from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { formatTimestampDate, initials } from "@/lib/format";
import { phoneToAuthEmail } from "@/lib/phone";
import { appErrorMessage } from "./app-errors";
import { useCreateManagedFamily, type FamilyContext } from "./use-family";
import {
  useCategories,
  useCreateCategory,
  useCreateFamilyMember,
  useFamilyMembers,
  useManagedFamilies,
  useToggleCategory,
  useUpdateFamilyMember,
  type FamilyMemberWithProfile,
} from "./use-family-admin";

type FamilySectionProps = {
  familyId: string;
  ownerId: string;
  isAdmin: boolean;
  canManageMembers: boolean;
};

function MembersSection({
  familyId,
  ownerId,
  isAdmin,
  canManageMembers,
}: FamilySectionProps) {
  const members = useFamilyMembers(familyId);
  const updateMember = useUpdateFamilyMember(familyId);
  const { toast } = useToast();
  const [removing, setRemoving] = useState<FamilyMemberWithProfile | undefined>();

  const run = async (
    member: FamilyMemberWithProfile,
    patch: { role?: "representative" | "member"; status?: "active" | "removed" },
    title: string,
  ) => {
    try {
      await updateMember.mutateAsync({ memberId: member.id, ...patch });
      toast({ tone: "success", title, description: member.name });
      setRemoving(undefined);
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível alterar o membro",
        description: appErrorMessage(cause),
      });
    }
  };

  if (members.isPending) return <div className="h-32 animate-pulse rounded-card bg-white" />;
  if (members.isError) {
    return (
      <Alert tone="error" title="Não foi possível carregar os membros">
        {members.error.message}
      </Alert>
    );
  }

  const active = members.data.filter((member) => member.status === "active");
  // O dono pode administrar sem participar; quando ele sai, o vínculo removido
  // não deve aparecer como um membro removido da lista.
  const removed = members.data.filter(
    (member) => member.status !== "active" && member.user_id !== ownerId,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Membros ({active.length})</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 p-0 pb-4">
        <ul className="divide-y divide-navy-100">
          {active.map((member) => {
            const isOwner = member.user_id === ownerId;
            return (
              <li key={member.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-navy-100 text-xs font-bold text-navy-700">
                  {initials(member.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-navy-900">
                    {member.name}
                    {isOwner ? (
                      <span className="ml-2 text-xs font-medium text-navy-400">(dono)</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-navy-500">
                    Desde {formatTimestampDate(member.joined_at)}
                  </p>
                </div>
                <Badge
                  tone={
                    isOwner || member.role === "admin"
                      ? "green"
                      : member.role === "representative"
                        ? "blue"
                        : "neutral"
                  }
                >
                  {isOwner || member.role === "admin"
                    ? "Administrador"
                    : member.role === "representative"
                      ? "Representante"
                      : "Membro"}
                </Badge>

                {isOwner ? null : (
                  <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                    {isAdmin && member.role !== "admin" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={updateMember.isPending}
                        onClick={() =>
                          run(
                            member,
                            {
                              role:
                                member.role === "representative" ? "member" : "representative",
                            },
                            member.role === "representative"
                              ? "Representante removido"
                              : "Novo representante",
                          )
                        }
                      >
                        {member.role === "representative"
                          ? "Tornar membro"
                          : "Tornar representante"}
                      </Button>
                    ) : null}

                    {member.role !== "admin" && canManageMembers ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-700 hover:bg-red-50"
                        onClick={() => setRemoving(member)}
                      >
                        <UserMinus className="size-4" />
                        Remover
                      </Button>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {removed.length > 0 ? (
          <div className="px-4">
            <p className="text-xs font-semibold tracking-wide text-navy-400 uppercase">Removidos</p>
            <ul className="mt-2 flex flex-col gap-2">
              {removed.map((member) => (
                <li
                  key={member.id}
                  className="flex items-center gap-2 rounded-xl border border-dashed border-navy-200 px-3 py-2"
                >
                  <span className="truncate text-sm text-navy-600">{member.name}</span>
                  <Badge tone="neutral" className="ml-auto">
                    removido
                  </Badge>
                  {canManageMembers && (isAdmin || member.role !== "admin") ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => run(member, { status: "active" }, "Membro reativado")}
                    >
                      Reativar
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>

      <Modal
        open={Boolean(removing)}
        onClose={() => setRemoving(undefined)}
        title="Remover membro?"
        description={
          removing
            ? `${removing.name} perde o acesso à família. Despesas e saldos antigos continuam preservados; o membro pode ser reativado depois.`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setRemoving(undefined)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              loading={updateMember.isPending}
              onClick={() =>
                removing && run(removing, { status: "removed" }, "Membro removido")
              }
            >
              Remover acesso
            </Button>
          </>
        }
      />
    </Card>
  );
}

function AddMemberSection({
  familyId,
  familyName,
  isAdmin,
}: {
  familyId: string;
  familyName: string;
  isAdmin: boolean;
}) {
  const createMember = useCreateFamilyMember(familyId);
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"member" | "representative">("member");

  const previewAuthEmail = phoneToAuthEmail(phone);
  const trimmedName = name.trim();
  const canCreateRepresentative = isAdmin;

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    if (trimmedName.length < 2) {
      toast({
        tone: "error",
        title: "Nome inválido",
        description: "Informe o nome do integrante com pelo menos 2 caracteres.",
      });
      return;
    }

    if (!previewAuthEmail) {
      toast({
        tone: "error",
        title: "Celular inválido",
        description: "Informe um número com DDD (ex.: 11 99999-9999).",
      });
      return;
    }

    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      toast({
        tone: "error",
        title: "Senha fraca",
        description: "Use pelo menos 8 caracteres, com letra e número.",
      });
      return;
    }

    try {
      const result = await createMember.mutateAsync({
        name: trimmedName,
        phone,
        password,
        role: canCreateRepresentative ? role : "member",
      });

      setName("");
      setPhone("");
      setPassword("");
      setRole("member");

      toast({
        tone: "success",
        title: result.created ? "Usuário criado" : "Usuário vinculado",
        description: result.created
          ? `${trimmedName} já pode entrar com o celular e a senha definidos aqui.`
          : `${trimmedName} já tinha conta e agora faz parte da família.`,
      });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível cadastrar o usuário",
        description: appErrorMessage(cause),
      });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Criar usuário</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="flex items-start gap-2 text-sm leading-relaxed text-navy-600">
          <KeyRound className="mt-0.5 size-4 shrink-0 text-brand-600" />
          <span>
            A conta é criada aqui mesmo, com login pelo celular. Depois, envie o número e a senha
            para o integrante pelo WhatsApp.
            {isAdmin
              ? " Você pode cadastrar membros e representantes."
              : " Representantes são cadastrados apenas pelo administrador."}
          </span>
        </p>

        <p className="rounded-xl border border-navy-100 bg-navy-50/70 px-3 py-2 text-sm text-navy-700">
          Família de destino:{" "}
          <span className="font-semibold text-navy-900">{familyName}</span>
        </p>

        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome do integrante" htmlFor="member-name" hint="Ex.: Maria">
            <Input
              id="member-name"
              placeholder="Nome"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </Field>

          <Field
            label="Celular do usuário"
            htmlFor="member-phone"
            hint={previewAuthEmail ? `Login: ${previewAuthEmail}` : "Ex.: (11) 99999-9999"}
          >
            <Input
              id="member-phone"
              type="tel"
              inputMode="tel"
              placeholder="(11) 99999-9999"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
            />
          </Field>

          <Field
            label="Senha inicial"
            htmlFor="member-password"
            hint="Mín. 8 caracteres, com letra e número. Se o celular já tiver conta, a senha atual é mantida."
          >
            <Input
              id="member-password"
              type="password"
              autoComplete="new-password"
              placeholder="••••••••"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </Field>

          {canCreateRepresentative ? (
            <Field
              label="Perfil"
              htmlFor="member-role"
              hint="Somente você, administrador, pode criar representantes."
            >
              <Select
                id="member-role"
                value={role}
                onChange={(event) =>
                  setRole(event.target.value === "representative" ? "representative" : "member")
                }
              >
                <option value="member">Membro</option>
                <option value="representative">Representante</option>
              </Select>
            </Field>
          ) : (
            <Field label="Perfil" htmlFor="member-role-fixed" hint="Criado como membro da família.">
              <Input id="member-role-fixed" value="Membro" readOnly disabled />
            </Field>
          )}

          <div className="sm:col-span-2">
            <Button
              type="submit"
              loading={createMember.isPending}
              disabled={trimmedName.length < 2 || !phone.trim() || !password}
            >
              <UserPlus className="size-4" />
              Criar usuário
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function CategoriesSection({ familyId }: { familyId: string }) {
  const categories = useCategories(familyId);
  const createCategory = useCreateCategory(familyId);
  const toggleCategory = useToggleCategory(familyId);
  const { toast } = useToast();
  const [name, setName] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;

    try {
      await createCategory.mutateAsync(name);
      setName("");
      toast({ tone: "success", title: "Categoria criada" });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível criar a categoria",
        description: appErrorMessage(cause),
      });
    }
  };

  const toggle = async (id: string, isActive: boolean) => {
    try {
      await toggleCategory.mutateAsync({ id, isActive });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível alterar a categoria",
        description: appErrorMessage(cause),
      });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Categorias</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm leading-relaxed text-navy-600">
          As categorias padrão são globais. Crie categorias próprias da família para organizar as
          despesas.
        </p>

        <form onSubmit={submit} className="flex gap-2">
          <Input
            placeholder="Nova categoria (ex.: Padaria)"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            aria-label="Nome da nova categoria"
          />
          <Button type="submit" loading={createCategory.isPending} disabled={!name.trim()}>
            <Plus className="size-4" />
            Adicionar
          </Button>
        </form>

        {categories.isPending ? (
          <div className="h-16 animate-pulse rounded-xl bg-navy-50" />
        ) : categories.isError ? (
          <Alert tone="error" title="Não foi possível carregar as categorias">
            {categories.error.message}
          </Alert>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {categories.data.map((category) => {
              const isCustom = category.family_id !== null;
              return (
                <li
                  key={category.id}
                  className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${
                    category.is_active
                      ? "border-navy-200 text-navy-700"
                      : "border-dashed border-navy-200 text-navy-400"
                  }`}
                >
                  <Tag className="size-3.5" />
                  {category.name}
                  {isCustom ? (
                    <button
                      type="button"
                      onClick={() => toggle(category.id, !category.is_active)}
                      className="ml-1 text-[0.65rem] font-semibold text-brand-700 hover:underline"
                    >
                      {category.is_active ? "desativar" : "ativar"}
                    </button>
                  ) : (
                    <span className="text-[0.65rem] text-navy-400">padrão</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

type FamilyOption = {
  id: string;
  name: string;
  ownerId: string;
  isAdmin: boolean;
  isRepresentative: boolean;
  canManageMembers: boolean;
  isParticipant: boolean;
};

export function FamilyPage() {
  const family = useOutletContext<FamilyContext | null>();
  const managed = useManagedFamilies();
  const createFamily = useCreateManagedFamily();
  const { toast } = useToast();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newFamilyOpen, setNewFamilyOpen] = useState(false);
  const [newFamilyName, setNewFamilyName] = useState("");

  if (!family) {
    return (
      <EmptyState
        icon={<Users className="size-6" />}
        title="Sem família"
        description="Crie sua família no início para gerenciar membros."
      />
    );
  }

  const options: FamilyOption[] = (managed.data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    ownerId: row.ownerId,
    isAdmin: row.role === "admin",
    isRepresentative: row.role === "representative",
    canManageMembers: true,
    isParticipant: row.isParticipant,
  }));

  // A família do contexto entra sempre na lista (mesmo para membro comum),
  // para continuar sendo possível consultar os próprios membros.
  if (!options.some((option) => option.id === family.family.id)) {
    options.push({
      id: family.family.id,
      name: family.family.name,
      ownerId: family.family.owner_id,
      isAdmin: family.isAdmin,
      isRepresentative: family.isRepresentative,
      canManageMembers: family.canManageMembers,
      isParticipant: true,
    });
  }

  const selected =
    options.find((option) => option.id === selectedId) ??
    options.find((option) => option.id === family.family.id) ??
    options[0];

  const roleLabel = selected.isAdmin
    ? "Administrador"
    : selected.isRepresentative
      ? "Representante"
      : "Membro";

  /**
   * Só quem já administra ou representa alguma família pode criar outra.
   * Membro comum usa a tela de início (onboarding) para a própria família e
   * não gerencia cadastros de terceiros.
   */
  const canCreateFamily = options.some((option) => option.canManageMembers);

  const submitNewFamily = async (event: FormEvent) => {
    event.preventDefault();

    const name = newFamilyName.trim();
    if (name.length < 2) {
      toast({
        tone: "error",
        title: "Nome inválido",
        description: "Informe um nome com pelo menos 2 caracteres.",
      });
      return;
    }

    try {
      const created = await createFamily.mutateAsync(name);
      setSelectedId(created.id);
      setNewFamilyName("");
      setNewFamilyOpen(false);
      toast({
        tone: "success",
        title: "Família criada",
        description: `${created.name}. Agora cadastre o representante ou os membros.`,
      });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível criar a família",
        description: appErrorMessage(cause),
      });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={selected.name}
        description="Membros e categorias da família."
        badge={
          <Badge
            tone={selected.isAdmin ? "green" : selected.isRepresentative ? "blue" : "neutral"}
          >
            {roleLabel}
          </Badge>
        }
        action={
          canCreateFamily ? (
            <Button size="sm" variant="outline" onClick={() => setNewFamilyOpen(true)}>
              <Plus className="size-4" />
              Nova família
            </Button>
          ) : null
        }
      />

      {options.length > 1 ? (
        <Card>
          <CardContent>
            <Field
              label="Família"
              htmlFor="family-switcher"
              hint="Escolha qual família você quer gerenciar. Você é administrador ou representante das listadas."
            >
              <Select
                id="family-switcher"
                value={selected.id}
                onChange={(event) => setSelectedId(event.target.value)}
              >
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                    {option.isAdmin
                      ? " · administrador"
                      : option.isRepresentative
                        ? " · representante"
                        : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </CardContent>
        </Card>
      ) : null}

      {!selected.isParticipant ? (
        <Alert tone="neutral" title="Família gerenciada">
          Você administra esta família e cadastra os usuários, mas não participa do rateio.
          Somente os membros ativos entram nos saldos e acertos.
        </Alert>
      ) : null}

      {!selected.canManageMembers ? (
        <Alert tone="neutral" title="Visão de membro">
          Você pode consultar membros e categorias. Cadastro de usuários e alterações
          administrativas são exclusivos do representante e do administrador.
        </Alert>
      ) : null}

      <MembersSection
        key={`members-${selected.id}`}
        familyId={selected.id}
        ownerId={selected.ownerId}
        isAdmin={selected.isAdmin}
        canManageMembers={selected.canManageMembers}
      />

      {selected.canManageMembers ? (
        <AddMemberSection
          key={`add-${selected.id}`}
          familyId={selected.id}
          familyName={selected.name}
          isAdmin={selected.isAdmin}
        />
      ) : null}

      {selected.isAdmin ? (
        <CategoriesSection key={`categories-${selected.id}`} familyId={selected.id} />
      ) : null}

      <Modal
        open={newFamilyOpen}
        onClose={() => setNewFamilyOpen(false)}
        title="Nova família"
        description="A família é criada em seu nome, mas você não entra como membro. Depois cadastre o representante e os membros e inclua-a nas temporadas."
        footer={
          <>
            <Button variant="outline" onClick={() => setNewFamilyOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              form="new-family-form"
              loading={createFamily.isPending}
              disabled={newFamilyName.trim().length < 2}
            >
              Criar família
            </Button>
          </>
        }
      >
        <form
          id="new-family-form"
          onSubmit={submitNewFamily}
          className="flex flex-col gap-4"
          noValidate
        >
          <Field label="Nome da família" htmlFor="new-family-name" hint="Ex.: Família Souza">
            <Input
              id="new-family-name"
              placeholder="Nome da família"
              maxLength={80}
              value={newFamilyName}
              onChange={(event) => setNewFamilyName(event.target.value)}
              required
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
