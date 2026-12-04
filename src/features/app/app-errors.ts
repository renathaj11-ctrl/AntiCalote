/**
 * Tradução dos erros das RPCs e do PostgREST para mensagens em português.
 * O banco usa códigos estáveis (ex.: SEASON_CLOSED) justamente para isso.
 */
const messages: Record<string, string> = {
  NOT_AUTHENTICATED: "Sua sessão expirou. Entre novamente.",
  session_not_found: "Sua sessão expirou. Entre novamente.",
  "invalid jwt": "Sua sessão expirou. Entre novamente.",
  "jwt expired": "Sua sessão expirou. Entre novamente.",
  FORBIDDEN: "Você não tem permissão para esta ação.",
  FAMILY_NAME_REQUIRED: "Informe o nome da família (entre 2 e 80 caracteres).",
  FORBIDDEN_CONFIRMATION: "Apenas o recebedor ou um administrador pode confirmar.",
  SEASON_NOT_FOUND: "Temporada não encontrada.",
  SEASON_CLOSED:
    "A temporada está encerrada. Reabra a temporada antes de alterar participantes ou lançar despesas.",
  SEASON_REQUIRES_PARTICIPANTS: "Selecione pelo menos um participante.",
  SEASON_REQUIRES_FAMILIES: "Selecione pelo menos uma família para a temporada.",
  OWN_FAMILY_REQUIRED: "Sua família precisa participar da temporada que você organiza.",
  SEASON_FAMILIES_LOCKED:
    "Esta temporada já tem despesas lançadas. As famílias participantes não podem mais mudar.",
  FAMILY_NOT_IN_SEASON: "Uma das famílias não participa desta temporada.",
  PAYER_FAMILY_NOT_IN_SEASON: "A família pagadora precisa participar da temporada.",
  PAYER_FAMILY_MISMATCH: "A família pagadora não corresponde ao membro que pagou.",
  AMOUNT_TOO_SMALL_TO_SPLIT:
    "O valor é pequeno demais para dividir entre todas as famílias (mínimo de 1 centavo cada).",
  SPLIT_GROUP_NOT_FOUND: "Subgasto não encontrado.",
  SPLIT_GROUP_NOT_IN_SEASON: "O subgasto selecionado não pertence a esta temporada.",
  SPLIT_GROUP_EMPTY: "O subgasto não tem famílias ativas para dividir o valor.",
  SPLIT_GROUP_REQUIRES_FAMILIES: "Selecione ao menos uma família para cada subgasto.",
  SPLIT_GROUP_FAMILY_NOT_IN_SEASON:
    "Todas as famílias de um subgasto precisam participar da temporada.",
  SPLIT_GROUP_DUPLICATE_NAME: "Já existe um subgasto com esse nome nesta temporada.",
  SPLIT_GROUP_IN_USE:
    "Este subgasto já tem lançamentos e não pode ser removido. Renomeie ou mantenha-o.",
  SPLIT_GROUP_NAME_REQUIRED: "Informe o nome do subgasto (entre 1 e 80 caracteres).",
  SEASON_FAMILY_IMMUTABLE: "Uma temporada não pode mudar de família.",
  SEASON_MEMBER_IDENTITY_IMMUTABLE: "Remova o participante e adicione outro em vez de trocar o vínculo.",
  INVALID_PARTICIPANT: "Um dos selecionados não é membro ativo desta família.",
  MEMBER_FROM_OTHER_FAMILY: "Um dos selecionados pertence a outra família.",
  MEMBER_NOT_ACTIVE: "Um dos selecionados não está ativo na família.",
  MEMBER_NOT_FOUND: "Membro não encontrado.",
  GROUP_NOT_FOUND: "Grupo não encontrado.",
  GROUP_REQUIRES_MEMBERS: "Selecione pelo menos um integrante para o grupo.",
  GROUP_FAMILY_IMMUTABLE: "Um grupo não pode mudar de família.",
  GROUP_MEMBER_IDENTITY_IMMUTABLE: "Remova o integrante e adicione outro em vez de trocar o vínculo.",
  OWNER_MUST_REMAIN_ADMIN:
    "O dono da família precisa ser administrador enquanto tiver vínculo ativo.",
  LAST_ADMIN: "A família precisa de pelo menos um administrador ativo.",
  FAMILY_OWNER_IMMUTABLE: "A transferência de dono da família não está disponível.",
  FAMILY_MEMBER_IDENTITY_IMMUTABLE: "O vínculo de um membro não pode ser reaproveitado para outra pessoa.",
  INVITATION_ALREADY_FINAL: "Este convite já foi aceito, revogado ou expirou e não pode ser alterado.",
  INVITATION_CANNOT_REOPEN: "Um convite finalizado não volta a pendente. Crie um novo convite.",
  INVITATION_IMMUTABLE: "Os dados do convite não podem ser alterados. Crie um novo convite.",
  ALREADY_MEMBER: "Esta pessoa já faz parte da família.",
  INVALID_EMAIL: "Informe um e-mail válido.",
  INVALID_PHONE: "Informe um celular válido com DDD.",
  NAME_REQUIRED: "Informe o nome do integrante (entre 2 e 80 caracteres).",
  INVALID_NAME: "Informe o nome do integrante (entre 2 e 80 caracteres).",
  PASSWORD_REQUIRED: "Defina uma senha para criar a conta (mínimo 8 caracteres, com letra e número).",
  WEAK_PASSWORD: "A senha precisa ter pelo menos 8 caracteres, com letra e número.",
  FORBIDDEN_ROLE: "Somente o administrador pode cadastrar representantes.",
  USER_CREATE_FAILED: "Não foi possível criar a conta. Tente novamente.",
  MEMBER_CREATE_FAILED: "Não foi possível vincular o usuário à família.",
  INVALID_FAMILY: "Família não encontrada.",
  EMAIL_EXISTS: "Este celular já está cadastrado. Verifique os dados.",
  "Failed to send a request to the Edge Function":
    "Não foi possível conectar ao serviço de cadastro. Verifique sua internet e tente novamente.",
  "Requested function was not found":
    "O cadastro de usuários não está publicado no servidor. Avise o administrador.",
  SERVER_MISCONFIGURED: "Cadastro de usuários não configurado no servidor. Avise o administrador.",
  USER_NOT_FOUND:
    "Nenhum usuário encontrado no Supabase para este celular. Crie a conta primeiro em Authentication → Users.",
  CATEGORY_FAMILY_IMMUTABLE: "Uma categoria não pode mudar de família.",
  DESCRIPTION_REQUIRED: "Informe a descrição da despesa.",
  INVALID_AMOUNT: "Informe um valor maior que zero.",
  PAYER_REQUIRED: "Selecione quem pagou a despesa.",
  EXPENSE_REQUIRES_PARTICIPANTS: "Selecione pelo menos um participante na divisão.",
  DUPLICATE_PARTICIPANT: "Há participantes repetidos na divisão.",
  INVALID_SHARE: "Todas as partes da divisão devem ser maiores que zero.",
  EXPENSE_NOT_FOUND: "Despesa não encontrada.",
  EXPENSE_CANCELLED: "Esta despesa já foi cancelada e não pode ser alterada.",
  MEMBER_NOT_IN_SEASON: "O pagador e os participantes devem estar ativos na temporada.",
  RECEIPT_NOT_FOUND: "Comprovante não encontrado.",
  INVALID_RECEIPT_PATH: "Caminho do comprovante inválido para esta família.",
  EXPENSE_SHARES_MISMATCH: "A soma das partes não confere com o valor da despesa.",
  duplicate: "Este registro já existe.",
  "duplicate key value": "Já existe um registro com esses dados.",
  "row-level security": "Você não tem permissão para esta ação.",
  "permission denied": "Seu usuário não tem permissão para esta ação.",
  "Failed to fetch": "Não foi possível conectar ao servidor. Verifique sua internet.",
};

export function appErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : error && typeof error === "object" && "message" in error
          ? String((error as { message: unknown }).message)
          : "";

  if (!raw) return "Não foi possível concluir a operação. Tente novamente.";

  for (const [code, message] of Object.entries(messages)) {
    if (raw.toLowerCase().includes(code.toLowerCase())) return message;
  }

  return raw;
}
