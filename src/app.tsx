import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/features/app/app-shell";
import { DashboardPage } from "@/features/app/dashboard-page";
import { FamilyPage } from "@/features/app/family-page";
import { SeasonPage } from "@/features/app/season-page";
import { SeasonBalancesPage } from "@/features/app/season-balances-page";
import { SeasonExpenseDetailPage } from "@/features/app/season-expense-detail-page";
import { SeasonExpensesPage } from "@/features/app/season-expenses-page";
import { SeasonMembersPage } from "@/features/app/season-members-page";
import { SeasonNewExpensePage } from "@/features/app/season-new-expense-page";
import { SeasonSettlementsPage } from "@/features/app/season-settlements-page";
import { SeasonsPage } from "@/features/app/seasons-page";
import { SettingsPage } from "@/features/app/settings-page";
import { LoginPage } from "@/features/auth/login-page";
import { RequireAuth, RequireGuest } from "@/features/auth/route-guards";
import { ConfigMissingPage } from "@/features/system/config-missing-page";
import { NotFoundPage } from "@/features/system/not-found-page";
import { env } from "@/lib/env";

export function App() {
  if (!env.isConfigured) {
    return <ConfigMissingPage />;
  }

  return (
    <Routes>
      <Route element={<RequireGuest />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Navigate to="/app/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="seasons" element={<SeasonsPage />} />
          <Route path="seasons/:id" element={<SeasonPage />} />
          <Route path="seasons/:id/expenses" element={<SeasonExpensesPage />} />
          <Route path="seasons/:id/expenses/new" element={<SeasonNewExpensePage />} />
          <Route path="seasons/:id/expenses/:expenseId" element={<SeasonExpenseDetailPage />} />
          <Route path="seasons/:id/balances" element={<SeasonBalancesPage />} />
          <Route path="seasons/:id/settlements" element={<SeasonSettlementsPage />} />
          <Route path="seasons/:id/members" element={<SeasonMembersPage />} />
          <Route path="family" element={<FamilyPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>

      <Route path="/" element={<Navigate to="/app/dashboard" replace />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
