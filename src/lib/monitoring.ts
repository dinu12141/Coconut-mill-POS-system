import { createUniqueId } from "./utils";

export interface TelemetryEvent {
  id: string;
  level: "info" | "error" | "security";
  message: string;
  context?: string;
  timestamp: string;
}

const MAX_EVENTS = 40;
const eventsBuffer: TelemetryEvent[] = [];

const SECRET_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*/g,
  /(password|pin|secret|apikey|token|service_role)\s*[:=]\s*[^\s,;]+/gi,
];

/**
 * Strips tokens, JWTs, passwords, and API secrets so they never reach logs or telemetry.
 */
export function redactSensitiveText(input: string): string {
  let out = input;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, "[REDACTED]");
  }
  return out.slice(0, 300);
}

export function getMonitoringConfig() {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  const configured = Boolean(dsn && dsn.trim().length > 0);
  return {
    sentryConfigured: configured,
    // Never expose raw DSN path/credentials in UI
    dsnPreview: configured ? "Configured via VITE_SENTRY_DSN" : "Not configured (local buffer active)",
  };
}

export function captureError(error: unknown, context = "app"): void {
  const raw =
    error instanceof Error ? error.message : String(error ?? "Unknown error");
  const message = redactSensitiveText(raw);

  eventsBuffer.unshift({
    id: createUniqueId("mon"),
    level: "error",
    message,
    context: redactSensitiveText(context),
    timestamp: new Date().toISOString().slice(0, 19).replace("T", " "),
  });
  if (eventsBuffer.length > MAX_EVENTS) {
    eventsBuffer.pop();
  }

  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (dsn && typeof console !== "undefined") {
    console.error(`[Sentry:${redactSensitiveText(context)}]`, message);
  }
}

export function captureSecurityEvent(action: string, detail: string): void {
  eventsBuffer.unshift({
    id: createUniqueId("sec"),
    level: "security",
    message: redactSensitiveText(`${action}: ${detail}`),
    context: "security",
    timestamp: new Date().toISOString().slice(0, 19).replace("T", " "),
  });
  if (eventsBuffer.length > MAX_EVENTS) {
    eventsBuffer.pop();
  }
}

export function getTelemetryEvents(): TelemetryEvent[] {
  return [...eventsBuffer];
}
