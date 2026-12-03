import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { userContactLabel } from "@/lib/phone";
import { getSupabase } from "@/lib/supabase";
import { authErrorMessage } from "@/features/auth/auth-errors";

const schema = z.object({
  name: z.string().trim().min(2, "Informe seu nome.").max(80),
});

type Values = z.infer<typeof schema>;

export function SettingsPage() {
  const { profile, user, refreshProfile, signOut } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    values: { name: profile?.name ?? "" },
  });

  const submit = form.handleSubmit(async (values) => {
    if (!user) return;
    const { error } = await getSupabase()
      .from("profiles")
      .update({ name: values.name.trim() })
      .eq("id", user.id);

    if (error) {
      toast({ tone: "error", title: "Não foi possível salvar", description: error.message });
      return;
    }

    await refreshProfile();
    await queryClient.invalidateQueries({ queryKey: ["family-context", user.id] });
    toast({ tone: "success", title: "Perfil atualizado" });
  });

  const handleSignOut = async () => {
    try {
      await signOut();
      queryClient.clear();
      navigate("/login", { replace: true });
    } catch (cause) {
      toast({
        tone: "error",
        title: "Não foi possível sair",
        description: authErrorMessage(cause),
      });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Ajustes" description="Seu perfil e a sessão neste dispositivo." />

      <Card>
        <CardHeader>
          <CardTitle>Seu perfil</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field label="Nome" htmlFor="profile-name" error={form.formState.errors.name?.message}>
            <Input
              id="profile-name"
              autoComplete="name"
              aria-invalid={Boolean(form.formState.errors.name)}
              {...form.register("name")}
            />
          </Field>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-navy-800">Celular</span>
            <Input value={userContactLabel(user)} readOnly disabled />
            <p className="text-xs text-navy-500">
              O celular de acesso é definido pelo administrador e não pode ser alterado aqui.
            </p>
          </div>

          <Button
            type="button"
            onClick={submit}
            loading={form.formState.isSubmitting}
            className="self-start"
          >
            Salvar alterações
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sessão</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-navy-600">
            Sair encerra a sessão neste dispositivo. Você pode entrar novamente com celular e senha.
          </p>
          <Button variant="outline" className="self-start text-red-700" onClick={handleSignOut}>
            <LogOut className="size-4" />
            Sair da conta
          </Button>
        </CardContent>
      </Card>

    </div>
  );
}
