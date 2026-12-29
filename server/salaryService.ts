// Local-storage mode: server-side Firebase salary distribution is disabled.

interface PayoutResult {
  userId: string;
  fullName: string;
  position: string;
  salary: number;
  status: "PAID" | "ALREADY_PAID" | "FAILED";
  error?: string;
}

export async function runSalaryDistribution(): Promise<PayoutResult[]> {
  console.log("[Salary Service] Running in localStorage-only mode; server-side Firestore payouts are disabled.");
  return [];
}

export function initializeSalaryScheduler() {
  console.log("[Salary Service] Skipped background Firestore scheduler (localStorage-only mode).");
}
