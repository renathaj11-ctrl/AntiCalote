import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/layout";
import { useAuth } from "@/features/auth/auth-context";

export function NotFoundPage() {
  const { status } = useAuth();
  const destination = status === "authenticated" ? "/app/dashboard" : "/login";

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-surface px-4 py-10">
      <Brand />
      <EmptyState
        className="w-full max-w-md"
        icon={<Compass className="size-6" />}
        title="Página não encontrada"
        description="O endereço acessado não existe ou foi movido."
        action={
          <Link to={destination}>
            <Button>Voltar ao início</Button>
          </Link>
        }
      />
    </div>
  );
}
