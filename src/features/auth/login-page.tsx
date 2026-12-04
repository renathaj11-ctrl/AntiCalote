import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { ArrowRight, Smartphone } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { safeRedirect } from "@/lib/navigation";
import { phoneToAuthEmail } from "@/lib/phone";
import { useAuth } from "./auth-context";
import { AuthLayout } from "./auth-layout";

const schema = z.object({
  phone: z
    .string()
    .trim()
    .refine((value) => Boolean(phoneToAuthEmail(value)), "Informe um celular válido com DDD."),
  password: z.string().min(1, "Informe sua senha."),
});

type LoginValues = z.infer<typeof schema>;

export function LoginPage() {
  const { signIn, status, error } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = safeRedirect(params.get("redirect"));

  const form = useForm<LoginValues>({
    resolver: zodResolver(schema),
    defaultValues: { phone: "", password: "" },
  });

  const submit = form.handleSubmit(async (values) => {
    try {
      await signIn(values.phone, values.password);
      navigate(redirect, { replace: true });
    } catch {
      // A mensagem já é exibida pelo contexto (form.formState.errors.root não cobre erros externos).
    }
  });

  return (
    <AuthLayout
      title="Entrar"
      description="Acesse com o número de celular cadastrado pelo administrador."
      footer={
        <div className="flex flex-col gap-0.5">
          <p className="text-xs text-navy-500">
            Criado e desenvolvido por{" "}
            <span className="font-medium text-navy-700">Felipe Schneider</span>
          </p>
          <a
            href="https://fscode.com.br"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-brand-700 underline-offset-2 hover:underline"
          >
            fscode.com.br
          </a>
        </div>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error ? <Alert tone="error">{error}</Alert> : null}

        <Field
          label="Celular"
          htmlFor="phone"
          error={form.formState.errors.phone?.message}
          hint="Com DDD. Ex.: (11) 99999-9999"
        >
          <Input
            id="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="(11) 99999-9999"
            aria-invalid={Boolean(form.formState.errors.phone)}
            {...form.register("phone")}
          />
        </Field>

        <Field label="Senha" htmlFor="password" error={form.formState.errors.password?.message}>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            aria-invalid={Boolean(form.formState.errors.password)}
            {...form.register("password")}
          />
        </Field>

        <Button type="submit" size="lg" loading={form.formState.isSubmitting || status === "loading"}>
          Entrar
          <ArrowRight className="size-4" />
        </Button>

        <p className="flex items-center gap-2 rounded-xl bg-navy-50 px-3 py-2.5 text-xs leading-snug text-navy-500">
          <Smartphone className="size-4 shrink-0 text-navy-400" />
          O acesso é criado e liberado exclusivamente pelo administrador da família.
        </p>
      </form>
    </AuthLayout>
  );
}
