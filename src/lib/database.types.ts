/**
 * Tipos do banco de dados (Supabase / PostgreSQL).
 *
 * Este arquivo é mantido manualmente e espelha as migrations em `supabase/migrations`.
 * Ao alterar o schema, atualize este arquivo e `docs/DATABASE.md`.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type UserRole = "admin" | "representative" | "member";
export type MemberStatus = "active" | "invited" | "removed";
export type SeasonStatus = "planned" | "active" | "closed";
export type SeasonMemberStatus = "active" | "removed";
export type ExpenseStatus = "active" | "cancelled";
export type SettlementStatus = "pending" | "confirmed" | "contested" | "cancelled";
export type SuggestionStatus = "open" | "superseded";

type Table<Row, Insert = Partial<Row>, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type ProfileRow = {
  id: string;
  name: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
};

export type FamilyRow = {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
  updated_at: string;
};

export type FamilyMemberRow = {
  id: string;
  family_id: string;
  user_id: string;
  role: UserRole;
  status: MemberStatus;
  joined_at: string;
};

export type InvitationRow = {
  id: string;
  family_id: string;
  email: string;
  token_hash: string;
  expires_at: string;
  status: "pending" | "accepted" | "expired" | "revoked";
  invited_by: string;
  created_at: string;
};

export type SeasonRow = {
  id: string;
  family_id: string;
  name: string;
  description: string | null;
  start_date: string;
  end_date: string | null;
  status: SeasonStatus;
  created_at: string;
  updated_at: string;
};

export type SeasonMemberRow = {
  id: string;
  season_id: string;
  family_member_id: string;
  status: SeasonMemberStatus;
  joined_at: string;
};

/** Família que participa (e rateia) uma temporada. */
export type SeasonFamilyRow = {
  id: string;
  season_id: string;
  family_id: string;
  status: SeasonMemberStatus;
  joined_at: string;
};

/** Quanto uma família deve em uma despesa. */
export type ExpenseFamilyShareRow = {
  id: string;
  expense_id: string;
  family_id: string;
  share_cents: number;
  created_at: string;
};

/** Subgasto da temporada: rateio restrito às famílias listadas. */
export type SeasonSplitGroupRow = {
  group_id: string;
  name: string;
  family_ids: string[];
  /** Quantos lançamentos usam este subgasto (ativos ou cancelados). */
  expense_count: number;
};

/** Linha retornada por `public.season_families_overview(season_id)`. */
export type SeasonFamilyOverviewRow = {
  family_id: string;
  family_name: string;
  status: SeasonMemberStatus;
  joined_at: string;
  member_count: number;
  representative_name: string;
};

/** Item retornado por `public.list_family_directory()`. */
export type FamilyDirectoryRow = {
  id: string;
  name: string;
  representative_name: string;
};

export type ExpenseGroupRow = {
  id: string;
  family_id: string;
  name: string;
  description: string | null;
  created_at: string;
};

export type ExpenseGroupMemberRow = {
  id: string;
  group_id: string;
  family_member_id: string;
};

export type CategoryRow = {
  id: string;
  family_id: string | null;
  name: string;
  icon: string;
  is_active: boolean;
  created_at: string;
};

export type ExpenseRow = {
  id: string;
  season_id: string;
  description: string;
  amount_cents: number;
  category_id: string | null;
  payer_id: string;
  payer_family_id: string | null;
  split_group_id: string | null;
  created_by: string;
  purchased_at: string;
  notes: string | null;
  status: ExpenseStatus;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type ExpenseMemberRow = {
  id: string;
  expense_id: string;
  family_member_id: string;
  share_cents: number;
  created_at: string;
};

export type ExpenseReceiptRow = {
  id: string;
  expense_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  created_at: string;
};

export type SettlementRow = {
  id: string;
  season_id: string;
  payer_id: string | null;
  receiver_id: string | null;
  payer_family_id: string | null;
  receiver_family_id: string | null;
  amount_cents: number;
  status: SettlementStatus;
  created_by: string;
  confirmed_at: string | null;
  confirmed_by: string | null;
  created_at: string;
  updated_at: string;
};

export type SettlementSuggestionRow = {
  id: string;
  season_id: string;
  version: number;
  status: SuggestionStatus;
  generated_at: string;
};

export type SettlementSuggestionItemRow = {
  id: string;
  suggestion_id: string;
  payer_id: string;
  receiver_id: string;
  amount_cents: number;
};

export type AuditLogRow = {
  id: string;
  family_id: string;
  user_id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  old_data: Json | null;
  new_data: Json | null;
  created_at: string;
};

/** Linha retornada por `public.season_family_balances(season_id)`. */
export type FamilyBalanceRow = {
  family_id: string;
  family_name: string;
  paid_cents: number;
  owed_cents: number;
  balance_cents: number;
  sent_confirmed_cents: number;
  received_confirmed_cents: number;
  pending_sent_cents: number;
  pending_received_cents: number;
  net_balance_cents: number;
};

/** Item retornado por `public.season_family_settlement_suggestions(season_id)`. */
export type FamilyTransferSuggestionRow = {
  payer_family_id: string;
  receiver_family_id: string;
  amount_cents: number;
};

/** Linha retornada por `public.season_balances(season_id)`. */
export type SeasonBalanceRow = {
  family_member_id: string;
  paid_cents: number;
  owed_cents: number;
  balance_cents: number;
  sent_confirmed_cents: number;
  received_confirmed_cents: number;
  pending_sent_cents: number;
  pending_received_cents: number;
  net_balance_cents: number;
};

/** Item retornado por `public.settlement_suggestions(season_id)`. */
export type TransferSuggestionRow = {
  payer_id: string;
  receiver_id: string;
  amount_cents: number;
};

export type ExpenseHistoryRow = {
  id: string;
  action: string;
  actor_name: string;
  old_data: Json | null;
  new_data: Json | null;
  created_at: string;
};

export type InvitationPreview = {
  family_name: string;
  email: string;
  status: InvitationRow["status"];
  expires_at: string;
  already_member: boolean;
};

export interface Database {
  public: {
    Tables: {
      profiles: Table<ProfileRow, { id: string; name: string; avatar_url?: string | null }>;
      families: Table<FamilyRow>;
      family_members: Table<FamilyMemberRow>;
      invitations: Table<InvitationRow>;
      seasons: Table<SeasonRow>;
      season_members: Table<SeasonMemberRow>;
      season_families: Table<SeasonFamilyRow>;
      expense_family_shares: Table<ExpenseFamilyShareRow>;
      expense_groups: Table<ExpenseGroupRow>;
      expense_group_members: Table<ExpenseGroupMemberRow>;
      categories: Table<CategoryRow>;
      expenses: Table<ExpenseRow>;
      expense_members: Table<ExpenseMemberRow>;
      expense_receipts: Table<ExpenseReceiptRow>;
      settlements: Table<SettlementRow>;
      settlement_suggestions: Table<SettlementSuggestionRow>;
      settlement_suggestion_items: Table<SettlementSuggestionItemRow>;
      audit_logs: Table<AuditLogRow>;
    };
    Views: Record<string, never>;
    Functions: {
      create_family: {
        Args: { p_name: string };
        Returns: FamilyRow;
      };
      create_managed_family: {
        Args: { p_name: string };
        Returns: FamilyRow;
      };
      add_family_member_by_phone: {
        Args: { p_family_id: string; p_phone: string; p_name: string };
        Returns: string;
      };
      create_invitation: {
        Args: { p_family_id: string; p_email: string; p_expires_days?: number };
        Returns: string;
      };
      invitation_preview: {
        Args: { p_token: string };
        Returns: InvitationPreview[];
      };
      accept_invitation: {
        Args: { p_token: string };
        Returns: string;
      };
      create_season: {
        Args: {
          p_family_id: string;
          p_name: string;
          p_description?: string | null;
          p_start_date?: string;
          p_end_date?: string | null;
          p_status?: SeasonStatus;
          p_family_member_ids?: string[];
        };
        Returns: SeasonRow;
      };
      update_season: {
        Args: {
          p_season_id: string;
          p_name: string;
          p_description: string | null;
          p_start_date: string;
          p_end_date: string | null;
          p_status: SeasonStatus;
        };
        Returns: SeasonRow;
      };
      set_season_members: {
        Args: { p_season_id: string; p_family_member_ids: string[] };
        Returns: number;
      };
      create_season_with_families: {
        Args: {
          p_name: string;
          p_description: string | null;
          p_start_date: string;
          p_end_date: string | null;
          p_status: SeasonStatus;
          p_family_ids: string[];
        };
        Returns: SeasonRow;
      };
      update_season_with_families: {
        Args: {
          p_season_id: string;
          p_name: string;
          p_description: string | null;
          p_start_date: string;
          p_end_date: string | null;
          p_status: SeasonStatus;
          p_family_ids?: string[] | null;
        };
        Returns: SeasonRow;
      };
      set_season_families: {
        Args: { p_season_id: string; p_family_ids: string[] };
        Returns: number;
      };
      season_families_overview: {
        Args: { p_season_id: string };
        Returns: SeasonFamilyOverviewRow[];
      };
      list_family_directory: {
        Args: Record<string, never>;
        Returns: FamilyDirectoryRow[];
      };
      create_family_expense: {
        Args: {
          p_season_id: string;
          p_description: string;
          p_amount_cents: number;
          p_category_id?: string | null;
          p_payer_family_id?: string | null;
          p_purchased_at?: string;
          p_notes?: string | null;
          p_split_group_id?: string | null;
        };
        Returns: ExpenseRow;
      };
      update_family_expense: {
        Args: {
          p_expense_id: string;
          p_description: string;
          p_amount_cents: number;
          p_category_id?: string | null;
          p_payer_family_id?: string | null;
          p_purchased_at?: string;
          p_notes?: string | null;
          p_split_group_id?: string | null;
        };
        Returns: ExpenseRow;
      };
      season_split_groups_overview: {
        Args: { p_season_id: string };
        Returns: SeasonSplitGroupRow[];
      };
      sync_season_split_groups: {
        Args: { p_season_id: string; p_groups: Json };
        /** Caminhos de comprovantes removidos junto com subgastos excluídos. */
        Returns: string[];
      };
      delete_season: {
        Args: { p_season_id: string };
        /** Caminhos de comprovantes removidos junto com a temporada. */
        Returns: string[];
      };
      season_family_balances: {
        Args: { p_season_id: string };
        Returns: FamilyBalanceRow[];
      };
      season_family_settlement_suggestions: {
        Args: { p_season_id: string };
        Returns: FamilyTransferSuggestionRow[];
      };
      create_expense_group: {
        Args: {
          p_family_id: string;
          p_name: string;
          p_description?: string | null;
          p_family_member_ids?: string[];
        };
        Returns: ExpenseGroupRow;
      };
      update_expense_group: {
        Args: {
          p_group_id: string;
          p_name: string;
          p_description: string | null;
          p_family_member_ids: string[];
        };
        Returns: ExpenseGroupRow;
      };
      season_balances: {
        Args: { p_season_id: string };
        Returns: SeasonBalanceRow[];
      };
      settlement_suggestions: {
        Args: { p_season_id: string };
        Returns: TransferSuggestionRow[];
      };
      profile_display_name: {
        Args: { p_user_id: string };
        Returns: string;
      };
      create_expense: {
        Args: {
          p_season_id: string;
          p_description: string;
          p_amount_cents: number;
          p_category_id?: string | null;
          p_payer_id: string;
          p_purchased_at?: string;
          p_notes?: string | null;
          p_member_ids: string[];
          p_share_cents: number[];
        };
        Returns: ExpenseRow;
      };
      update_expense: {
        Args: {
          p_expense_id: string;
          p_description: string;
          p_amount_cents: number;
          p_category_id?: string | null;
          p_payer_id: string;
          p_purchased_at?: string;
          p_notes?: string | null;
          p_member_ids: string[];
          p_share_cents: number[];
        };
        Returns: ExpenseRow;
      };
      cancel_expense: {
        Args: { p_expense_id: string };
        Returns: ExpenseRow;
      };
      attach_expense_receipt: {
        Args: {
          p_expense_id: string;
          p_storage_path: string;
          p_file_name: string;
          p_mime_type: string;
          p_file_size: number;
        };
        Returns: ExpenseReceiptRow;
      };
      delete_expense_receipt: {
        Args: { p_receipt_id: string };
        Returns: string;
      };
      expense_history: {
        Args: { p_expense_id: string };
        Returns: ExpenseHistoryRow[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
