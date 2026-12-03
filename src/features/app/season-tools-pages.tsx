import { CalendarCheck } from "lucide-react";
import { SeasonToolShell } from "./season-tool-shell";

export function SeasonClosingPage() {
  return (
    <SeasonToolShell
      stage="Etapa 5"
      title="Encerramento"
      description="Fechamento da temporada com totais, saldos e pendências."
      icon={CalendarCheck}
      items={[
        "Total gasto, por categoria e por participante.",
        "Saldos finais e transferências pendentes/confirmadas.",
        "Bloqueio de novos lançamentos após o encerramento, com reabertura auditada.",
      ]}
    />
  );
}
