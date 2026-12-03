import { Copy, Database, ExternalLink, KeyRound, Terminal } from "lucide-react";
import { useState } from "react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { env } from "@/lib/env";

const envTemplate = `VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=sua-anon-key-publica
VITE_APP_URL=http://localhost:5173`;

/**
 * Tela exibida quando as variáveis públicas do Supabase não existem.
 * Evita uma tela branca e explica exatamente o que fazer.
 */
export function ConfigMissingPage() {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(envTemplate);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="min-h-dvh bg-surface px-4 py-10 sm:px-6">
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        <Brand />

        <Card className="overflow-hidden">
          <div className="bg-navy-950 px-6 py-7 text-white">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[0.7rem] font-semibold tracking-wide text-brand-200 uppercase">
              <Database className="size-3.5" /> Configuração necessária
            </span>
            <h1 className="mt-3 text-xl font-bold tracking-tight">
              Conecte o AntiCalote ao seu projeto Supabase
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-navy-300">
              O aplicativo não inicializa sem as variáveis públicas do Supabase. Nenhuma credencial
              secreta deve ser colocada no frontend.
            </p>
          </div>

          <CardContent className="flex flex-col gap-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
              <p className="font-semibold">Faltando: {env.missing.join(", ")}</p>
              <p className="mt-0.5 text-[0.9rem] leading-relaxed">
                Crie o arquivo <code className="rounded bg-white/70 px-1 py-0.5 text-xs">.env.local</code>{" "}
                na raiz do projeto e reinicie o servidor de desenvolvimento.
              </p>
            </div>

            <div className="relative">
              <pre className="overflow-x-auto rounded-xl bg-navy-950 p-4 text-xs leading-relaxed text-navy-100">
                <code>{envTemplate}</code>
              </pre>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="absolute top-2.5 right-2.5"
                onClick={copy}
              >
                <Copy className="size-3.5" />
                {copied ? "Copiado" : "Copiar"}
              </Button>
            </div>

            <ol className="flex flex-col gap-2 text-sm leading-relaxed text-navy-600">
              <li className="flex gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-navy-100 text-[0.7rem] font-bold text-navy-700">
                  1
                </span>
                Crie um projeto em{" "}
                <a
                  href="https://supabase.com/dashboard"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline"
                >
                  supabase.com/dashboard <ExternalLink className="size-3" />
                </a>
              </li>
              <li className="flex gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-navy-100 text-[0.7rem] font-bold text-navy-700">
                  2
                </span>
                Em <span className="font-mono text-xs">Project Settings → API</span>, copie a URL e a
                chave <span className="font-mono text-xs">anon public</span>.
              </li>
              <li className="flex gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-navy-100 text-[0.7rem] font-bold text-navy-700">
                  3
                </span>
                Aplique as migrations de <span className="font-mono text-xs">supabase/migrations</span>{" "}
                (veja <span className="font-mono text-xs">docs/ENVIRONMENT.md</span>).
              </li>
              <li className="flex gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-navy-100 text-[0.7rem] font-bold text-navy-700">
                  4
                </span>
                Desative cadastro público em{" "}
                <span className="font-mono text-xs">Authentication → Providers → Email</span>.
              </li>
            </ol>

            <div className="flex items-start gap-2.5 rounded-xl bg-navy-50 px-3.5 py-3 text-xs leading-relaxed text-navy-600">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-brand-600" />
              A <span className="font-semibold">service_role key</span> nunca é usada no frontend. Se
              você a colar em uma variável VITE_*, ela vira pública.
            </div>

            <div className="flex items-center gap-2 text-xs text-navy-500">
              <Terminal className="size-4" />
              Depois de criar o arquivo: <span className="font-mono">npm run dev</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
