import { expect, test, type BrowserContext, type Page } from "@playwright/test";

declare global {
  interface Window {
    __printCount?: number;
  }
}

async function attachErrorCollectors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Ignore expected Google font offline fetch notice when offline simulation runs
      if (!text.includes("fonts.googleapis.com") && !text.includes("ERR_INTERNET_DISCONNECTED")) {
        consoleErrors.push(text);
      }
    }
  });

  await page.addInitScript(() => {
    window.__printCount = 0;
    window.print = () => {
      window.__printCount = (window.__printCount ?? 0) + 1;
    };
  });

  return { pageErrors, consoleErrors };
}

async function signInAsAdmin(page: Page, context: BrowserContext) {
  await page.goto("/");
  await expect(page.getByText("Ceylon Oil Mill")).toBeVisible();
  await expect(page.getByText("Admin sign in")).toBeVisible();

  // Trigger offline mode so CI / local QA signs in deterministically without live Supabase credentials
  await context.setOffline(true);
  await expect(page.getByText("Offline Mode")).toBeVisible();

  await page.getByLabel(/Admin username/i).fill("Nimal Perera");
  await page.locator("#admin-password").fill("1234");
  await page.getByRole("button", { name: /^Sign in$/i }).click();

  await expect(
    page.getByRole("heading", { name: "Business overview" })
  ).toBeVisible();

  await context.setOffline(false);
}

test.describe("Ceylon Oil Mill POS — Full End-to-End & Visual QA", () => {
  test("1. Admin login, full-screen responsive layout & all 14 navigation modules load cleanly", async ({
    page,
    context,
  }) => {
    const { pageErrors, consoleErrors } = await attachErrorCollectors(page);
    await signInAsAdmin(page, context);

    // Full-screen desktop viewport check — zero horizontal scroll overflow
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

    // Production and Bottling must remain removed from navigation
    await expect(
      page.locator("nav").getByRole("button", { name: /^Production$/i })
    ).toHaveCount(0);
    await expect(
      page.locator("nav").getByRole("button", { name: /^Bottling$/i })
    ).toHaveCount(0);

    const routes = [
      "Sales POS",
      "Purchasing",
      "Oil stock",
      "Raw materials",
      "Products & prices",
      "Sales history",
      "Suppliers",
      "Expenses",
      "Staff & payroll",
      "Profit & loss",
      "Cash register",
      "Reports",
      "Settings",
      "Overview",
    ];

    for (const label of routes) {
      await page.locator("nav").getByRole("button", { name: label, exact: true }).click();
      await expect(page.locator("header")).toContainText(label);
    }

    // Mobile viewport check (390x844) + responsive drawer toggle
    await page.setViewportSize({ width: 390, height: 844 });
    const menuBtn = page.getByRole("button", { name: "Open navigation menu" });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await expect(page.getByRole("button", { name: "Close navigation" })).toBeVisible();
    await page.keyboard.press("Escape");

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("2. Sales POS completes Cash bill directly on Enter (no Cash/Card/Bank modal), auto-prints & deducts bulk oil", async ({
    page,
    context,
  }) => {
    const { pageErrors, consoleErrors } = await attachErrorCollectors(page);
    await signInAsAdmin(page, context);

    await page.locator("nav").getByRole("button", { name: "Sales POS", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Sales POS" })).toBeVisible();

    const bulkBadge = page.getByText(/Bulk tank:\s*[\d.]+\s*L left/i);
    const beforeText = await bulkBadge.innerText();
    const beforeLiters = Number.parseFloat(beforeText.match(/([\d.]+)\s*L/)?.[1] ?? "0");
    expect(beforeLiters).toBeGreaterThan(1);

    // Add one 500 ml bottle
    await page.getByRole("button", { name: /\+ Add to bill/i }).nth(1).click();
    await expect(page.getByText("1 in bill")).toBeVisible();

    // Press Enter directly — must NOT open Checkout & Payment (Card / Bank Transfer)
    await page.keyboard.press("Enter");
    await expect(page.getByText("18 · Checkout & Payment")).toHaveCount(0);
    await expect(page.getByText("Bank Transfer")).toHaveCount(0);

    // Must immediately open Receipt Preview & trigger auto-print
    await expect(page.getByText(/19 · Receipt Preview/i)).toBeVisible();
    await expect
      .poll(async () => page.evaluate(() => window.__printCount ?? 0))
      .toBeGreaterThanOrEqual(1);

    await page.getByRole("button", { name: "Close", exact: true }).click();

    const afterText = await bulkBadge.innerText();
    const afterLiters = Number.parseFloat(afterText.match(/([\d.]+)\s*L/)?.[1] ?? "0");
    expect(Number((beforeLiters - afterLiters).toFixed(2))).toBe(0.5);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("3. Global barcode scan from Overview (TopBar F2) opens Quick Cash Bill, prints on Enter & updates reports", async ({
    page,
    context,
  }) => {
    const { pageErrors, consoleErrors } = await attachErrorCollectors(page);
    await signInAsAdmin(page, context);

    await expect(
      page.getByRole("heading", { name: "Business overview" })
    ).toBeVisible();

    // Press F2 to focus TopBar quick barcode box anywhere
    await page.keyboard.press("F2");
    const quickInput = page.getByPlaceholder(/Scan barcode anywhere/i);
    await expect(quickInput).toBeFocused();
    await quickInput.fill("200000000025");
    await quickInput.press("Enter");

    // Quick Scan Bill modal must show 1 bottle & Cash-only total (no Card / Bank Transfer options)
    await expect(page.getByText(/Quick Scan Bill/i)).toBeVisible();
    await expect(page.getByText(/1 bottles · 0\.25 L deducted from bulk/i)).toBeVisible();
    await expect(page.getByText("Total cash payable")).toBeVisible();
    await expect(page.getByRole("button", { name: "Bank Transfer" })).toHaveCount(0);

    // Wait past 100ms scanner bounce guard, then press Enter to print
    await page.waitForTimeout(160);
    await page.keyboard.press("Enter");

    await expect(page.getByText(/19 · Receipt Preview/i)).toBeVisible();
    await expect
      .poll(async () => page.evaluate(() => window.__printCount ?? 0))
      .toBeGreaterThanOrEqual(1);

    await page.getByRole("button", { name: "Close", exact: true }).click();

    // Verify P&L and Cash Register stay live & updated without errors
    await page.locator("nav").getByRole("button", { name: "Cash register", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Cash register", exact: true })).toBeVisible();

    await page.locator("nav").getByRole("button", { name: "Profit & loss", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Monthly profit & loss/i })).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("4. Purchasing increases coconut stock & Raw materials sale records revenue", async ({
    page,
    context,
  }) => {
    const { pageErrors, consoleErrors } = await attachErrorCollectors(page);
    await signInAsAdmin(page, context);

    // Purchase 10 kg Amu pol
    await page.locator("nav").getByRole("button", { name: "Purchasing", exact: true }).click();
    const amuCard = page.getByRole("button", { name: /Amu pol/i });
    const stockBeforeMatch = (await amuCard.innerText()).match(/Stock:\s*([\d.]+)\s*kg/i);
    const stockBefore = Number.parseFloat(stockBeforeMatch?.[1] ?? "0");

    await page.locator("#quick-purchase-kg").fill("10");
    await page.getByRole("button", { name: /Confirm purchase & print/i }).click();
    await expect(page.getByText(/19 · Receipt Preview/i)).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).click();

    const stockAfterMatch = (await amuCard.innerText()).match(/Stock:\s*([\d.]+)\s*kg/i);
    const stockAfter = Number.parseFloat(stockAfterMatch?.[1] ?? "0");
    expect(Number((stockAfter - stockBefore).toFixed(2))).toBe(10);

    // Sell 2 kg raw material -> verify sale recorded
    await page.locator("nav").getByRole("button", { name: "Raw materials", exact: true }).click();
    await page.getByLabel("Weight sold (KG)").fill("2");
    await page.getByRole("button", { name: "Record raw sale" }).click();
    await expect(page.getByText(/Added to Cash Register & P&L/i)).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("5. Settings Bill Customizer, Auto-Backup Engine & Recovery Self-Test pass", async ({
    page,
    context,
  }) => {
    const { pageErrors, consoleErrors } = await attachErrorCollectors(page);
    await signInAsAdmin(page, context);

    await page.locator("nav").getByRole("button", { name: "Settings", exact: true }).click();
    await expect(
      page.getByText(/Auto-Backup & Daily Google Drive Engine/i)
    ).toBeVisible();

    const autoDailyCheckbox = page.getByLabel(/Enable automatic daily backup/i);
    await expect(autoDailyCheckbox).toBeChecked();

    await page.getByRole("button", { name: "Backup now", exact: true }).click();
    await expect(page.getByText(/Verified backup/i)).toBeVisible();
    await expect(page.getByText(/Recent rolling snapshots/i)).toBeVisible();

    await page.getByRole("button", { name: /Run recovery test/i }).click();
    await expect(page.getByText(/Recovery test PASSED/i)).toBeVisible();

    // Verify Bill format customizer save works cleanly
    await page.getByRole("button", { name: /Save bill format/i }).click();
    await expect(
      page.getByText(/Bill header, layout, and footer format saved/i)
    ).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("6. Mobile viewport (360x780): zero horizontal overflow across all 14 screens, bottom quick-nav & mobile POS checkout work", async ({
    page,
    context,
  }) => {
    const { pageErrors, consoleErrors } = await attachErrorCollectors(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await signInAsAdmin(page, context);

    const mobileQuickNav = page.getByRole("region", {
      name: "Mobile quick navigation",
    });
    await expect(mobileQuickNav).toBeVisible();

    // Verify zero horizontal overflow across all 14 operational screens on 360px mobile
    const routes = [
      "Overview",
      "Sales POS",
      "Purchasing",
      "Oil stock",
      "Raw materials",
      "Products & prices",
      "Sales history",
      "Suppliers",
      "Expenses",
      "Staff & payroll",
      "Profit & loss",
      "Cash register",
      "Reports",
      "Settings",
    ];

    for (const label of routes) {
      await mobileQuickNav.getByRole("button", { name: "Menu", exact: true }).click();
      await page.locator("nav").getByRole("button", { name: label, exact: true }).click();
      await expect(page.locator("header")).toContainText(label);

      const dims = await page.evaluate(() => {
        const main = document.querySelector("main");
        return {
          docScroll: document.documentElement.scrollWidth,
          winInner: window.innerWidth,
          mainScroll: main ? main.scrollWidth : 0,
          mainClient: main ? main.clientWidth : 0,
        };
      });
      expect(dims.docScroll, `${label} document overflow`).toBeLessThanOrEqual(
        dims.winInner
      );
      expect(dims.mainScroll, `${label} main overflow`).toBeLessThanOrEqual(
        dims.mainClient
      );
    }

    // Mobile TopBar Quick Scan works from Overview
    await mobileQuickNav.getByRole("button", { name: "Home", exact: true }).click();
    await page.getByRole("button", { name: "Quick scan barcode" }).click();
    await page.getByPlaceholder("Enter barcode or bottle size…").fill("200000000100");
    await page.getByRole("button", { name: "Bill", exact: true }).click();
    await expect(page.getByText(/Quick Scan Bill/i)).toBeVisible();
    await page.getByRole("button", { name: "Close modal" }).click();

    // Mobile Sales POS sticky checkout bar & receipt print
    await mobileQuickNav.getByRole("button", { name: "Sales", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Sales POS" })).toBeVisible();
    await page.getByRole("button", { name: /\+ Add to bill/i }).first().click();

    const mobilePrintBtn = page.getByRole("button", { name: "Print Bill", exact: true });
    await expect(mobilePrintBtn).toBeVisible();
    await mobilePrintBtn.click();
    await expect(page.getByText(/19 · Receipt Preview/i)).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).click();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
