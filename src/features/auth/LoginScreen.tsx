import { useEffect, useState, type FormEvent } from "react";
import { Lock, ShieldCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import {
  authenticateStaff,
  getAdminDisplayUsername,
  getLoginThrottleRemainingSeconds,
  isUsingDefaultAdminPassword,
  registerFirstSupabaseAdmin,
} from "@/lib/authService";
import { getSupabaseConfig } from "@/lib/syncEngine";
import { cn } from "@/lib/utils";
import { useMillStore } from "@/store/millStore";

export function LoginScreen() {
  const {
    login,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
    recordAuthFailure,
  } = useMillStore();
  const supabaseConfigured = getSupabaseConfig().configured;
  const isDesktop =
    typeof window !== "undefined" && Boolean(window.ceylonDesktop?.isDesktop);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const hasCachedOffline = !isUsingDefaultAdminPassword();
  const offlineFallbackActive = supabaseConfigured && !isOnline;
  const useEmailField = supabaseConfigured && !offlineFallbackActive;
  const usingDefaultPin = !hasCachedOffline && (!supabaseConfigured || offlineFallbackActive);

  const [authView, setAuthView] = useState<"signin" | "setup">("signin");
  const [fullName, setFullName] = useState("Nimal Perera");
  const [username, setUsername] = useState(() =>
    !useEmailField || hasCachedOffline ? getAdminDisplayUsername() : ""
  );
  const [pin, setPin] = useState(() => (usingDefaultPin ? "1234" : ""));
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const [infoNotice, setInfoNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    getLoginThrottleRemainingSeconds()
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => {
      setIsOnline(false);
      setAuthView("signin");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const id = window.setInterval(() => {
      setCooldownSeconds(getLoginThrottleRemainingSeconds());
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownSeconds]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || cooldownSeconds > 0) return;

    clearSessionExpiredNotice();
    setError("");
    setInfoNotice("");
    setSubmitting(true);

    try {
      if (supabaseConfigured && authView === "setup") {
        if (pin !== confirmPin) {
          setError("Password and confirmation do not match.");
          return;
        }
        const setupRes = await registerFirstSupabaseAdmin({
          fullName,
          email: username,
          password: pin,
        });
        if (!setupRes.ok) {
          setError(setupRes.error ?? "Unable to register Supabase Admin.");
          return;
        }
        if (setupRes.needsEmailConfirmation) {
          setInfoNotice(
            "Admin account created! Check your email inbox to confirm your address, then sign in."
          );
          setAuthView("signin");
          setPin("");
          setConfirmPin("");
          return;
        }
        if (setupRes.userName && setupRes.sessionExpiresAt) {
          login({
            userName: setupRes.userName,
            role: "Admin",
            authMode: "supabase",
            sessionExpiresAt: setupRes.sessionExpiresAt,
          });
        }
        return;
      }

      const result = await authenticateStaff({
        identifier: username,
        secret: pin,
      });

      if (!result.ok || !result.userName || !result.role || !result.sessionExpiresAt) {
        const msg = result.error ?? "Authentication failed.";
        setError(msg);
        if (result.cooldownSeconds) {
          setCooldownSeconds(result.cooldownSeconds);
        } else {
          setCooldownSeconds(getLoginThrottleRemainingSeconds());
        }
        recordAuthFailure(username, msg);
        return;
      }

      login({
        userName: result.userName,
        role: "Admin",
        authMode: result.authMode ?? "demo",
        sessionExpiresAt: result.sessionExpiresAt,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
      <div className="w-full max-w-[440px] space-y-5">
        {/* Brand Badge */}
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-forest-900 text-white shadow-md mb-1">
            <span className="text-xl font-bold tracking-wider">C</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Ceylon Oil Mill
          </h1>
          <p className="text-sm text-ink-secondary">
            POS &amp; Operations Management System
          </p>
        </div>

        <Card className="border-border shadow-md">
          <CardContent className="p-6 space-y-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-gold">
                  Screen 01 · Admin Login
                </span>
                <h2 className="text-lg font-bold text-ink mt-0.5 flex items-center gap-2">
                  {authView === "setup" && supabaseConfigured ? (
                    <UserPlus className="w-4 h-4 text-primary" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-primary" />
                  )}
                  <span>
                    {authView === "setup" && supabaseConfigured
                      ? "First-time Admin setup"
                      : "Admin sign in"}
                  </span>
                </h2>
              </div>
              <span
                className={cn(
                  "px-2 py-0.5 rounded-md text-[11px] font-semibold border",
                  offlineFallbackActive || !supabaseConfigured
                    ? "bg-amber-bg text-amber-ink border-amber-ink/20"
                    : "bg-primary-soft text-primary border-primary/20"
                )}
              >
                {offlineFallbackActive
                  ? isDesktop
                    ? "Desktop Offline"
                    : "Offline Mode"
                  : supabaseConfigured
                    ? "Supabase Auth"
                    : isDesktop
                      ? "Desktop Local"
                      : "Local Admin"}
              </span>
            </div>

            {supabaseConfigured && !offlineFallbackActive && (
              <div className="grid grid-cols-2 rounded-xl border border-border bg-surface-muted p-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAuthView("signin");
                    setError("");
                  }}
                  className={cn(
                    "py-1.5 rounded-lg font-semibold transition-colors cursor-pointer",
                    authView === "signin"
                      ? "bg-forest-900 text-white"
                      : "text-ink-secondary hover:text-ink"
                  )}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthView("setup");
                    setError("");
                    setInfoNotice("");
                  }}
                  className={cn(
                    "py-1.5 rounded-lg font-semibold transition-colors cursor-pointer",
                    authView === "setup"
                      ? "bg-forest-900 text-white"
                      : "text-ink-secondary hover:text-ink"
                  )}
                >
                  First-time setup
                </button>
              </div>
            )}

            {sessionExpiredNotice && (
              <div
                role="alert"
                className="text-xs font-medium text-amber-ink bg-amber-bg border border-amber-ink/20 rounded-lg px-3 py-2"
              >
                {sessionExpiredNotice}
              </div>
            )}

            {infoNotice && (
              <div
                role="status"
                className="text-xs font-medium text-forest-900 bg-primary-soft border border-primary-border rounded-lg px-3 py-2"
              >
                {infoNotice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {supabaseConfigured && authView === "setup" && (
                <Input
                  label="Admin display name"
                  type="text"
                  maxLength={60}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nimal Perera"
                />
              )}

              <Input
                label={useEmailField ? "Admin email" : "Admin username / email"}
                type={useEmailField ? "email" : "text"}
                maxLength={80}
                autoComplete={useEmailField ? "email" : "username"}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  useEmailField
                    ? "admin@ceylonoilmill.lk"
                    : "Enter Admin username or email"
                }
              />

              <Input
                label={useEmailField ? "Password" : "Password / PIN"}
                type="password"
                maxLength={128}
                autoComplete={
                  authView === "setup" ? "new-password" : "current-password"
                }
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder={
                  authView === "setup"
                    ? "Minimum 6 characters"
                    : "Enter password or PIN"
                }
                hint={
                  offlineFallbackActive
                    ? hasCachedOffline
                      ? "Offline mode active — sign in using your cached Admin email/password."
                      : "Offline first launch — default Admin: Nimal Perera, PIN: 1234."
                    : supabaseConfigured
                      ? authView === "setup"
                        ? "Creates your primary Admin account in Supabase Auth."
                        : "Authenticated via Supabase Auth (Role: Admin)."
                      : usingDefaultPin
                        ? "Default PIN: 1234 — you can change username & password in Settings."
                        : "Enter your updated Admin password or PIN."
                }
              />

              {supabaseConfigured && authView === "setup" && (
                <Input
                  label="Confirm password"
                  type="password"
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="Re-enter password"
                />
              )}

              {error && (
                <p
                  role="alert"
                  className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
                >
                  {error}
                </p>
              )}

              <Button
                type="submit"
                variant="primary"
                size="pos"
                className="w-full"
                disabled={submitting || cooldownSeconds > 0}
              >
                <Lock className="w-4 h-4" />
                <span>
                  {cooldownSeconds > 0
                    ? `Wait ${cooldownSeconds}s...`
                    : submitting
                      ? "Verifying..."
                      : supabaseConfigured && authView === "setup"
                        ? "Create Admin account"
                        : "Sign in as Admin"}
                </span>
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="text-center text-xs text-ink-muted">
          Single Admin account · Full access to all 23 mill operations
        </p>
      </div>
    </div>
  );
}
