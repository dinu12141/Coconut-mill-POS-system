const CONTROL_AND_ANGLE_RE = /[\x00-\x1F\x7F<>]/g;
const MULTI_SPACE_RE = /\s+/g;
const BARCODE_RE = /^[A-Za-z0-9\-_]{4,32}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;

export interface ValidationOutcome<T = string> {
  ok: boolean;
  value?: T;
  error?: string;
}

/**
 * Strips control characters and angle brackets to mitigate injection/HTML confusion,
 * collapses whitespace, and caps string length.
 */
export function sanitizeText(input: unknown, maxLen = 120): string {
  const raw = typeof input === "string" ? input : String(input ?? "");
  return raw
    .replace(CONTROL_AND_ANGLE_RE, "")
    .replace(MULTI_SPACE_RE, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeSearchQuery(input: unknown, maxLen = 64): string {
  return sanitizeText(input, maxLen);
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) before RFC-4180 CSV quoting.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  const trimmedStart = raw.replace(/^[\s]+/, "");
  const needsFormulaGuard =
    trimmedStart.length > 0 && /^[=+\-@\t\r]/.test(trimmedStart);
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Deeply clones parsed JSON while stripping prototype-pollution keys.
 */
export function stripPrototypePollutionKeys<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripPrototypePollutionKeys(item)) as unknown as T;
  }
  if (input && typeof input === "object") {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      clean[k] = stripPrototypePollutionKeys(v);
    }
    return clean as T;
  }
  return input;
}

export function validateRequiredText(
  label: string,
  input: unknown,
  minLen = 1,
  maxLen = 120
): ValidationOutcome<string> {
  const cleaned = sanitizeText(input, maxLen + 1);
  if (cleaned.length < minLen) {
    return {
      ok: false,
      error:
        minLen === 1
          ? `${label} is required.`
          : `${label} must be at least ${minLen} characters.`,
    };
  }
  if (cleaned.length > maxLen) {
    return {
      ok: false,
      error: `${label} cannot exceed ${maxLen} characters.`,
    };
  }
  return { ok: true, value: cleaned };
}

export function validatePositiveNumber(
  label: string,
  input: unknown,
  max = 10_000_000
): ValidationOutcome<number> {
  const num = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(num) || num <= 0) {
    return { ok: false, error: `${label} must be greater than 0.` };
  }
  if (num > max) {
    return {
      ok: false,
      error: `${label} cannot exceed ${max.toLocaleString("en-LK")}.`,
    };
  }
  return { ok: true, value: num };
}

export function validateNonNegativeNumber(
  label: string,
  input: unknown,
  max = 10_000_000
): ValidationOutcome<number> {
  const num = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: `${label} cannot be negative.` };
  }
  if (num > max) {
    return {
      ok: false,
      error: `${label} cannot exceed ${max.toLocaleString("en-LK")}.`,
    };
  }
  return { ok: true, value: num };
}

export function validatePositiveInt(
  label: string,
  input: unknown,
  max = 100_000
): ValidationOutcome<number> {
  const num = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    return { ok: false, error: `${label} must be a positive whole number.` };
  }
  if (num > max) {
    return {
      ok: false,
      error: `${label} cannot exceed ${max.toLocaleString("en-LK")}.`,
    };
  }
  return { ok: true, value: num };
}

export function validateDateString(
  label: string,
  input: unknown
): ValidationOutcome<string> {
  const clean = sanitizeText(input, 20);
  if (!DATE_RE.test(clean)) {
    return { ok: false, error: `${label} must be in YYYY-MM-DD format.` };
  }
  const [y, m, d] = clean.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    return { ok: false, error: `${label} is not a valid calendar date.` };
  }
  if (y < 2020 || y > 2100) {
    return { ok: false, error: `${label} year must be between 2020 and 2100.` };
  }
  return { ok: true, value: clean };
}

export function validateBarcode(input: unknown): ValidationOutcome<string> {
  const clean = sanitizeText(input, 32);
  if (!BARCODE_RE.test(clean)) {
    return {
      ok: false,
      error: "Barcode must be 4–32 alphanumeric characters (or - / _).",
    };
  }
  return { ok: true, value: clean };
}

export function validatePhone(input: unknown): ValidationOutcome<string> {
  const clean = sanitizeText(input, 24);
  if (!clean || clean === "—") return { ok: true, value: "—" };
  if (!PHONE_RE.test(clean)) {
    return {
      ok: false,
      error: "Phone number must contain 7–20 digits or + - ( ) characters.",
    };
  }
  return { ok: true, value: clean };
}
