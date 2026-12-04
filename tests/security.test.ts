import test from "node:test";
import assert from "node:assert/strict";
import {
  authenticateStaff,
  IDLE_TIMEOUT_MS,
  isSessionValid,
  resetLocalAdminCredentials,
  resetLoginThrottle,
  SESSION_MAX_AGE_MS,
  updateAdminCredentials,
} from "../src/lib/authService";
import {
  computeFastChecksum,
  MAX_BACKUP_FILE_BYTES,
  normalizeMillState,
  parseBackupFile,
  runRollingBackup,
} from "../src/lib/backupRecovery";
import { buildEscPosPayload } from "../src/lib/escpos";
import { captureSecurityEvent, getTelemetryEvents, redactSensitiveText } from "../src/lib/monitoring";
import { canAccessRoute, hasPermission } from "../src/lib/rbac";
import { createUniqueId } from "../src/lib/utils";
import {
  sanitizeCsvCell,
  sanitizeSearchQuery,
  sanitizeText,
  stripPrototypePollutionKeys,
  validateBarcode,
  validateDateString,
  validatePhone,
  validatePositiveInt,
  validatePositiveNumber,
  validateRequiredText,
} from "../src/lib/validation";
import { INITIAL_MILL_STATE } from "../src/store/seedData";
import { authorizeMutation, claimClientTxnId } from "../src/store/securityGuards";

test("1. RBAC enforces least privilege across Admin, Manager, Cashier, Staff", () => {
  // Protected routes
  assert.equal(canAccessRoute("Admin", "settings"), true);
  assert.equal(canAccessRoute("Manager", "settings"), false);
  assert.equal(canAccessRoute("Manager", "profit-loss"), true);
  assert.equal(canAccessRoute("Cashier", "sales-pos"), true);
  assert.equal(canAccessRoute("Cashier", "expenses"), false);
  assert.equal(canAccessRoute("Cashier", "settings"), false);
  assert.equal(canAccessRoute("Staff", "oil-stock"), true);
  assert.equal(canAccessRoute("Staff", "sales-pos"), false);

  // Action permissions
  assert.equal(hasPermission("Cashier", "purchase:override-rate"), false);
  assert.equal(hasPermission("Cashier", "stock:adjust-oil"), false);
  assert.equal(hasPermission("Manager", "stock:adjust-oil"), true);
  assert.equal(hasPermission("Manager", "backup:manage"), false);
  assert.equal(hasPermission("Admin", "backup:manage"), true);
});

test("2. authorizeMutation blocks unauthenticated, expired, idle, and unauthorized calls", () => {
  const now = 1_700_000_000_000;
  const activeAdmin = {
    isAuthenticated: true,
    role: "Admin" as const,
    sessionExpiresAt: now + SESSION_MAX_AGE_MS,
    lastActivityAt: now - 1000,
  };
  assert.equal(authorizeMutation(activeAdmin, "settings:manage", now).ok, true);

  // Unauthenticated blocked
  const unauth = authorizeMutation(
    { ...activeAdmin, isAuthenticated: false },
    "pos:checkout",
    now
  );
  assert.equal(unauth.ok, false);
  assert.equal(unauth.expiredReason, "missing");

  // Idle > 15m blocked
  const idle = authorizeMutation(
    { ...activeAdmin, lastActivityAt: now - IDLE_TIMEOUT_MS - 1 },
    "pos:checkout",
    now
  );
  assert.equal(idle.ok, false);
  assert.equal(idle.expiredReason, "idle");

  // Session max age expired blocked
  const expired = authorizeMutation(
    { ...activeAdmin, sessionExpiresAt: now - 1 },
    "pos:checkout",
    now
  );
  assert.equal(expired.ok, false);
  assert.equal(expired.expiredReason, "expired");

  // Unauthorized role blocked
  const cashierSettings = authorizeMutation(
    { ...activeAdmin, role: "Cashier" },
    "settings:manage",
    now
  );
  assert.equal(cashierSettings.ok, false);
  assert.equal(cashierSettings.deniedAction, "settings:manage");
});

test("3. isSessionValid checks expiration boundaries accurately", () => {
  const now = 1_700_000_000_000;
  assert.equal(isSessionValid(undefined, undefined, now).valid, false);
  assert.equal(
    isSessionValid(now + 10_000, now - 5_000, now).valid,
    true
  );
  assert.equal(
    isSessionValid(now, now - 5_000, now).reason,
    "expired"
  );
  assert.equal(
    isSessionValid(now + SESSION_MAX_AGE_MS, now - IDLE_TIMEOUT_MS, now).reason,
    "idle"
  );
});

test("4. Input validation & sanitization neutralizes dangerous strings and rejects bad numbers/dates", () => {
  assert.equal(
    sanitizeText('<script>alert("xss")</script>   Nimal\n\r\t', 30),
    'scriptalert("xss")/script Nima'
  );
  assert.equal(sanitizeSearchQuery("<b>2000</b>", 20), "b2000/b");

  assert.equal(validateRequiredText("Name", " ", 2, 50).ok, false);
  assert.equal(validatePositiveInt("Bottles", 0).ok, false);
  assert.equal(validatePositiveInt("Bottles", 2.5).ok, false);
  assert.equal(validatePositiveInt("Bottles", 5).ok, true);
  assert.equal(validatePositiveNumber("Weight", -10).ok, false);
  assert.equal(validatePositiveNumber("Weight", Infinity).ok, false);
  assert.equal(validatePositiveNumber("Weight", 95.5).ok, true);

  assert.equal(validateDateString("Date", "2026-02-30").ok, false);
  assert.equal(validateDateString("Date", "2026-12-02").ok, true);
  assert.equal(validateBarcode("<bad>").ok, false);
  assert.equal(validateBarcode("200000000025").ok, true);
  assert.equal(validatePhone("abc; drop table").ok, false);
  assert.equal(validatePhone("077-123-4567").ok, true);
});

test("5. CSV formula injection prevention quotes and neutralizes leading formula tokens", () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell("+1+1"), `"'+1+1"`);
  assert.equal(sanitizeCsvCell("@SUM(A1)"), `"'@SUM(A1)"`);
  assert.equal(sanitizeCsvCell("-100"), `"'-100"`);
  assert.equal(sanitizeCsvCell("Normal Rice"), `"Normal Rice"`);
});

test("6. Backup restore rejects >2MB payloads, prototype pollution, and negative stock", () => {
  const polluted = JSON.parse('{"__proto__":{"polluted":true},"ok":1}');
  const cleaned = stripPrototypePollutionKeys(polluted) as Record<string, unknown>;
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, "__proto__"), false);
  assert.equal(cleaned.ok, 1);

  const oversized = "x".repeat(MAX_BACKUP_FILE_BYTES + 1);
  assert.equal(parseBackupFile(oversized).ok, false);

  const negativeStockBackup = JSON.stringify({
    ...INITIAL_MILL_STATE,
    bulkOilL: -5,
  });
  assert.equal(parseBackupFile(negativeStockBackup).ok, false);

  const validBackup = JSON.stringify(INITIAL_MILL_STATE);
  assert.equal(parseBackupFile(validBackup).ok, true);
});

test("7. Duplicate request idempotency guard blocks identical clientTxnId while allowing distinct transactions", () => {
  const posted = new Set<string>();
  assert.equal(claimClientTxnId(posted, "sale-txn-1").ok, true);
  assert.equal(claimClientTxnId(posted, "sale-txn-1").ok, false);
  assert.equal(claimClientTxnId(posted, "sale-txn-2").ok, true);
});

test("8. Security logging redacts secrets, Bearer tokens, JWTs, and PINs", () => {
  const redacted = redactSensitiveText(
    "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.xyz password=SuperSecret123 service_role=key123"
  );
  assert.equal(redacted.includes("SuperSecret123"), false);
  assert.equal(redacted.includes("eyJhbGciOiJIUzI1NiJ9"), false);
  assert.equal(redacted.includes("key123"), false);

  captureSecurityEvent("AUTH_TEST", "Attempt with pin=9999 failed");
  const latest = getTelemetryEvents()[0];
  assert.equal(latest.level, "security");
  assert.equal(latest.message.includes("9999"), false);
});

test("9. Admin-only authentication verifies credentials, updates username/password with salted hash, and enforces UX throttle", async () => {
  resetLocalAdminCredentials();
  resetLoginThrottle();

  // Wrong username rejected even with default PIN
  const wrongUser = await authenticateStaff({
    identifier: "Unknown User",
    secret: "1234",
  });
  assert.equal(wrongUser.ok, false);

  for (let i = 0; i < 3; i++) {
    const fail = await authenticateStaff({
      identifier: "Nimal Perera",
      secret: "0000",
    });
    assert.equal(fail.ok, false);
  }
  // 5th total failure activates cooldown
  const fifth = await authenticateStaff({
    identifier: "Nimal Perera",
    secret: "0000",
  });
  assert.equal(fifth.ok, false);
  assert.ok((fifth.cooldownSeconds ?? 0) > 0);

  // Subsequent attempt blocked by UX cooldown
  const throttled = await authenticateStaff({
    identifier: "Nimal Perera",
    secret: "1234",
  });
  assert.equal(throttled.ok, false);

  // Default Admin login succeeds
  resetLoginThrottle();
  const okRes = await authenticateStaff({
    identifier: "Nimal Perera",
    secret: "1234",
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.role, "Admin");
  assert.equal(okRes.authMode, "demo");
  assert.ok((okRes.sessionExpiresAt ?? 0) > Date.now());

  // Wrong current secret blocks credential change
  const badChange = await updateAdminCredentials({
    currentSecret: "9999",
    newUsername: "Mill Owner",
    newSecret: "Ceylon@2026",
  });
  assert.equal(badChange.ok, false);

  // Valid credential update hashes new password and rejects old PIN
  const goodChange = await updateAdminCredentials({
    currentSecret: "1234",
    newUsername: "Mill Owner",
    newSecret: "Ceylon@2026",
  });
  assert.equal(goodChange.ok, true);
  assert.equal(goodChange.userName, "Mill Owner");

  const oldPinAttempt = await authenticateStaff({
    identifier: "Mill Owner",
    secret: "1234",
  });
  assert.equal(oldPinAttempt.ok, false);

  const newCredAttempt = await authenticateStaff({
    identifier: "Mill Owner",
    secret: "Ceylon@2026",
  });
  assert.equal(newCredAttempt.ok, true);
  assert.equal(newCredAttempt.role, "Admin");
  assert.equal(newCredAttempt.userName, "Mill Owner");

  // Updating display name without changing password preserves existing password
  const nameOnlyChange = await updateAdminCredentials({
    currentSecret: "Ceylon@2026",
    newUsername: "Ceylon Admin",
  });
  assert.equal(nameOnlyChange.ok, true);
  assert.equal(nameOnlyChange.userName, "Ceylon Admin");

  const nameOnlyLogin = await authenticateStaff({
    identifier: "Ceylon Admin",
    secret: "Ceylon@2026",
  });
  assert.equal(nameOnlyLogin.ok, true);

  resetLocalAdminCredentials();
});

test("10. Receipt formatter applies custom header, visibility toggles, and multi-line footer", () => {
  const samplePurchase = INITIAL_MILL_STATE.purchaseBills[0];
  assert.ok(samplePurchase, "Expected seeded purchase bill");

  const { previewText } = buildEscPosPayload(
    { kind: "purchase", bill: samplePurchase, isReprint: false },
    {
      ...INITIAL_MILL_STATE.hardware,
      shopName: "Lanka Coconut Oil Mill",
      receiptHeaderTagline: "100% Pure Cold Pressed",
      receiptHeaderExtra: "BR: PV-99881",
      purchaseBillTitle: "RAW MATERIAL RECEIPT",
      showWeightBreakdown: false,
      showSignatureLine: true,
      receiptFooterLine1: "Paid on delivery!",
      receiptFooterLine2: "Open daily 7am - 7pm",
      receiptFooterLine3: "Hotline: 077 123 4567",
    }
  );

  assert.ok(previewText.includes("LANKA COCONUT OIL MILL"));
  assert.ok(previewText.includes("100% Pure Cold Pressed"));
  assert.ok(previewText.includes("BR: PV-99881"));
  assert.ok(previewText.includes("[ RAW MATERIAL RECEIPT ]"));
  assert.equal(previewText.includes("Gross weight"), false);
  assert.ok(previewText.includes("Net weight"));
  assert.ok(previewText.includes("Seller Sign:"));
  assert.ok(previewText.includes("Paid on delivery!"));
  assert.ok(previewText.includes("Open daily 7am - 7pm"));
  assert.ok(previewText.includes("Hotline: 077 123 4567"));
});

test("11. createUniqueId generates distinct Web Crypto transaction IDs without Math.random", () => {
  const idA = createUniqueId("txn");
  const idB = createUniqueId("txn");
  assert.ok(idA.startsWith("txn-"));
  assert.ok(idB.startsWith("txn-"));
  assert.notEqual(idA, idB);
});

test("12. normalizeMillState prevents null-array crashes and runRollingBackup creates verified dated backups", async () => {
  const partialCorrupt = {
    ...INITIAL_MILL_STATE,
    rawMaterialSales: null as unknown as typeof INITIAL_MILL_STATE.rawMaterialSales,
    auditLogs: undefined as unknown as typeof INITIAL_MILL_STATE.auditLogs,
    hardware: null as unknown as typeof INITIAL_MILL_STATE.hardware,
    bulkOilL: -50,
  };
  const normalized = normalizeMillState(partialCorrupt);
  assert.equal(Array.isArray(normalized.rawMaterialSales), true);
  assert.equal(Array.isArray(normalized.auditLogs), true);
  assert.equal(normalized.bulkOilL, INITIAL_MILL_STATE.bulkOilL);
  assert.equal(typeof normalized.hardware.shopName, "string");

  const res = await runRollingBackup(INITIAL_MILL_STATE, "auto-daily");
  assert.equal(res.ok, true);
  assert.match(res.filename, /^ceylon-oil-mill-backup-\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(
    res.entry.checksum,
    computeFastChecksum(res.entry.rawStateJson)
  );
});
