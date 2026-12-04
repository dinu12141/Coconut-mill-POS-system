import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Lock, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import {
  authenticateStaff,
  getAdminDisplayUsername,
  getLoginThrottleRemainingSeconds,
  getRememberedAdminEmail,
  getRememberMePreference,
  isUsingDefaultAdminPassword,
  setRememberMePreference,
} from "@/lib/authService";
import { getSupabaseConfig } from "@/lib/syncEngine";
import { useMillStore } from "@/store/millStore";

export function LoginScreen() {
  const {
    login,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
    recordAuthFailure,
  } = useMillStore();

  const supaConfig = getSupabaseConfig();
  const supabaseConfigured = supaConfig.configured;
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const hasCachedOffline = !isUsingDefaultAdminPassword();
  const offlineFallbackActive = supabaseConfigured && !isOnline;
  const useEmailField = supabaseConfigured && !offlineFallbackActive;
  const usingDefaultPin =
    !hasCachedOffline && (!supabaseConfigured || offlineFallbackActive);

  const [rememberMe, setRememberMe] = useState<boolean>(() =>
    getRememberMePreference()
  );
  const [username, setUsername] = useState<string>(() => {
    const saved = getRememberedAdminEmail();
    if (saved) return saved;
    if (!useEmailField || hasCachedOffline) return getAdminDisplayUsername();
    return "";
  });
  const [pin, setPin] = useState<string>(() => (usingDefaultPin ? "1234" : ""));
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    getLoginThrottleRemainingSeconds()
  );

  // Warm up TLS connection to backend while user enters credentials for faster sign-in
  useEffect(() => {
    if (!supabaseConfigured || !supaConfig.url || typeof document === "undefined") {
      return;
    }
    try {
      const origin = new URL(supaConfig.url).origin;
      if (!document.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
        const link = document.createElement("link");
        link.rel = "preconnect";
        link.href = origin;
        link.crossOrigin = "anonymous";
        document.head.appendChild(link);
      }
    } catch {
      // Ignore malformed URL
    }
  }, [supabaseConfigured, supaConfig.url]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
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

  const handleRememberChange = (checked: boolean) => {
    setRememberMe(checked);
    setRememberMePreference(checked);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || cooldownSeconds > 0) return;

    clearSessionExpiredNotice();
    setError("");
    setSubmitting(true);
    setRememberMePreference(rememberMe);

    try {
      const result = await authenticateStaff({
        identifier: username,
        secret: pin,
      });

      if (
        !result.ok ||
        !result.userName ||
        !result.role ||
        !result.sessionExpiresAt
      ) {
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
      <div className="w-full max-w-[420px] space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-forest-900 text-white shadow-md ring-1 ring-gold/30 mb-1">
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
          <CardContent className="p-7 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-ink tracking-tight">
                  Admin sign in
                </h2>
                <p className="text-xs text-ink-secondary mt-0.5">
                  Enter your administrator credentials to continue.
                </p>
              </div>
              {!isOnline && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border bg-amber-bg text-amber-ink border-amber-ink/20 shrink-0">
                  <WifiOff className="w-3 h-3" />
                  <span>Offline Mode</span>
                </span>
              )}
            </div>

            {sessionExpiredNotice && (
              <div
                role="alert"
                className="text-xs font-medium text-amber-ink bg-amber-bg border border-amber-ink/20 rounded-lg px-3 py-2"
              >
                {sessionExpiredNotice}
              </div>
            )}

            <form onSubmit={handleSubmit} method="post" className="space-y-4">
              <Input
                id="admin-identifier"
                name={useEmailField ? "email" : "username"}
                label={useEmailField ? "Admin email" : "Admin username / email"}
                type={useEmailField ? "email" : "text"}
                maxLength={80}
                autoComplete={useEmailField ? "email" : "username"}
                autoFocus={!username}
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  useEmailField
                    ? "admin@ceylonoilmill.lk"
                    : "Enter Admin username or email"
                }
              />

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  {useEmailField ? "Password" : "Password / PIN"}
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    maxLength={128}
                    autoComplete="current-password"
                    autoFocus={Boolean(username)}
                    required
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Enter password"
                    className="w-full h-10 pl-3 pr-10 rounded-lg border border-border bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary disabled:bg-surface-muted disabled:text-ink-muted tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-muted hover:text-ink transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {usingDefaultPin && (
                  <p className="text-[11px] text-ink-muted">
                    Default offline PIN: 1234 — change anytime in Settings.
                  </p>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => handleRememberChange(e.target.checked)}
                  className="w-4 h-4 rounded border-border accent-primary cursor-pointer"
                />
                <span>Keep me signed in &amp; remember login email</span>
              </label>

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
                      ? "Signing in..."
                      : "Sign in"}
                </span>
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
