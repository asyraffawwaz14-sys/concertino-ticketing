// Shared by the crew console and the /scan page.

export type CheckInResult = {
  result: "checked_in" | "already_used" | "void" | "invalid" | "wrong_event";
  ticket_id: string | null;
  checked_in_at: string | null;
  seat: string | null;
  tier: string | null;
  tier_color: string | null;
  guest: string | null;
  invitation: boolean | null;
  show: string | null;
};

export const RESULT_LOOK: Record<CheckInResult["result"], { title: string; tone: "ok" | "warn" | "bad" }> = {
  checked_in: { title: "CHECKED IN", tone: "ok" },
  already_used: { title: "ALREADY CHECKED IN", tone: "warn" },
  wrong_event: { title: "WRONG SHOW", tone: "bad" },
  void: { title: "TICKET VOID", tone: "bad" },
  invalid: { title: "NOT A VALID TICKET", tone: "bad" },
};

// Accepts a full ticket URL (…/scan/<token>) or a bare 64-character token.
export function extractToken(text: string): string | null {
  const match = text.trim().toLowerCase().match(/([0-9a-f]{64})(?:[/?#]|$)/);
  return match ? match[1] : null;
}

export const jakartaTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(iso));
