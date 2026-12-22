import { activityFr } from "./activity";
import { auditFr } from "./audit";
import { authFr, navFr } from "./auth";
import { commonFr, errorsFr } from "./common";
import { dashboardFr } from "./dashboard";
import { demoFr } from "./demo";
import type { Messages } from "./en";
import { forecastFr } from "./forecast";
import { goalAnalysisFr } from "./goalAnalysis";
import { goalsFr } from "./goals";
import { guideFr } from "./guide";
import { householdFr } from "./household";
import { overviewFr } from "./overview";
import { projectionFr } from "./projection";
import { reportInsightsFr } from "./reportInsights";
import { reportsFr } from "./reports";
import { retirementFr } from "./retirement";
import { runGuideFr } from "./runGuide";
import { spendingFr } from "./spending";
import { spendingBudgetFr } from "./spendingBudget";
import { wealthFr } from "./wealth";

export const fr: Messages = {
  common: commonFr,
  errors: errorsFr,
  nav: navFr,
  auth: authFr,
  dashboard: dashboardFr,
  household: householdFr,
  spending: spendingFr,
  spendingBudget: spendingBudgetFr,
  overview: overviewFr,
  reports: reportsFr,
  reportInsights: reportInsightsFr,
  forecast: forecastFr,
  activity: activityFr,
  audit: auditFr,
  demo: demoFr,
  wealth: wealthFr,
  projection: projectionFr,
  retirement: retirementFr,
  goals: goalsFr,
  goalAnalysis: goalAnalysisFr,
  runGuide: runGuideFr,
  guide: guideFr,
};
