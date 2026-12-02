import { isSessionValid } from "@/lib/authService";
import { hasPermission, type PermissionAction } from "@/lib/rbac";
import type { MillState } from "@/types/system";

export interface AuthzCheckResult {
  ok: boolean;
  error?: string;
  expiredReason?: "expired" | "idle" | "missing";
  deniedAction?: PermissionAction;
}

/**
 * Authorizes a sensitive business mutation against active session validity and RBAC permissions.
 */
export function authorizeMutation(
  state: Pick<
    MillState,
    "isAuthenticated" | "role" | "sessionExpiresAt" | "lastActivityAt"
  >,
  action: PermissionAction,
  now = Date.now()
): AuthzCheckResult {
  if (!state.isAuthenticated) {
    return {
      ok: false,
      error: "Authentication required. Please sign in again.",
      expiredReason: "missing",
    };
  }

  const sessionCheck = isSessionValid(
    state.sessionExpiresAt,
    state.lastActivityAt,
    now
  );
  if (!sessionCheck.valid) {
    return {
      ok: false,
      error:
        sessionCheck.reason === "idle"
          ? "Session locked due to inactivity. Please sign in again."
          : "Your session has expired. Please sign in again.",
      expiredReason: sessionCheck.reason,
    };
  }

  if (!hasPermission(state.role, action)) {
    return {
      ok: false,
      error: `Unauthorized: ${state.role} role does not have permission (${action}).`,
      deniedAction: action,
    };
  }

  return { ok: true };
}

/**
 * Prevents duplicate submissions of the exact same clientTxnId while permitting
 * distinct transactions (even with identical items/amounts).
 */
export function claimClientTxnId(
  postedIds: Set<string>,
  clientTxnId?: string
): { ok: boolean; error?: string } {
  if (!clientTxnId) return { ok: true };
  if (postedIds.has(clientTxnId)) {
    return {
      ok: false,
      error: "Duplicate transaction prevented: this request was already processed.",
    };
  }
  postedIds.add(clientTxnId);
  return { ok: true };
}
