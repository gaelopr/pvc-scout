import { expect, test, type Page } from "@playwright/test";
import { syntheticEcgFile } from "./fixtures/ecg";

/**
 * Regression suite for the flows repaired in the end-to-end audit. Each test
 * names the defect it guards against, and all of them run against the real
 * service: nothing here stubs the analysis numbers.
 * Each test gets a fresh browser context, so the provider's sessionStorage
 * starts empty.
 */

const ANALYSIS_BUDGET = 60_000;

/** The picker once it is live: `next dev` can render the static shell twice. */
const picker = (page: Page) => page.locator("#record-select:not([disabled])");

test("a deep link applies its own record and threshold", async ({ page }) => {
  await page.goto("/analyse?record=210&threshold=0.05");

  await expectResultsFor(page, "Record 210");
  // The proxy used to drop `threshold`, so the run silently used the tuned one.
  // The run header is now one line ("MLII 30:06 360 Hz threshold 0.0500 ·"), so the
  // assertion matches that line rather than a standalone chip.
  await expect(page.getByText(/threshold 0\.0500/).first()).toBeVisible();
  await expect(picker(page)).toHaveValue("210");
});

test("moving the threshold warns that the results are stale", async ({ page }) => {
  await page.goto("/analyse?record=210&threshold=0.05");
  await expectResultsFor(page, "Record 210");

  const slider = page.getByLabel("Decision threshold");
  await slider.focus();
  for (let step = 0; step < 3; step += 1) {
    await slider.press("ArrowRight");
  }

  // A moved slider used to look like a fresh result set.
  await expect(page.getByText(/Results below were computed at 0\.0500\./).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Record 210" })).toBeVisible();
});

test("a record opened from the queue keeps the picker in step", async ({ page }) => {
  await page.goto("/records");

  // `runRecord` used to analyse the row without updating the shared selection,
  // so the picker and the results disagreed. The queue is a list of cards now,
  // each card one button named "Record 200 open 31.9% … bigeminy Read".
  await page.getByRole("button", { name: /^Record 200\b/ }).click();

  await expect(page).toHaveURL(/\/analyse\?record=200$/);
  await expect(picker(page)).toHaveValue("200");
  await expectResultsFor(page, "Record 200");
});

test("the upload tab waits for a file and keeps ?record= out of the URL", async ({ page }) => {
  await page.goto("/analyse?mode=upload");

  await expect(page.getByRole("button", { name: "Upload ECG", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Upload mode used to analyse a record nobody asked for.
  await expect(page.getByText("Nothing analysed yet")).toBeVisible();

  await page.locator("#ecg-file").setInputFiles(syntheticEcgFile());
  await page.getByRole("button", { name: "Analyse upload" }).click();

  await expectResultsFor(page, "Uploaded signal");
  await expect(page.getByText("20 detected in the signal")).toBeVisible();
  // The run used to leave a `?record=` behind that a reload would replay.
  const url = new URL(page.url());
  expect(url.searchParams.get("mode")).toBe("upload");
  expect(url.searchParams.get("record")).toBeNull();
});

test("the sample CSV uploads with the defaults and reports a gated burden", async ({ page }) => {
  // The file the README and the project site link to, served by the app itself.
  const response = await page.request.get("/samples/pvc-scout-sample-3min.csv");
  expect(response.status()).toBe(200);
  const body = await response.body();

  await page.goto("/analyse?mode=upload");
  await page.locator("#ecg-file").setInputFiles({
    name: "pvc-scout-sample-3min.csv",
    mimeType: "text/csv",
    buffer: body,
  });
  await page.getByRole("button", { name: "Analyse upload" }).click();

  await expectResultsFor(page, "Uploaded signal");
  const main = page.locator("#main");
  // Three minutes is the shortest span with an estimable interval.
  await expect(main).toContainText("3:00");
  await expect(main.getByText("95% interval 21.6%–29.0%")).toBeVisible();
  await expect(main.getByLabel(/PVC burden gauge: 25\.8 percent/)).toBeVisible();
  await expect(main.getByText("Reliability checks passed")).toBeVisible();
});

test("a missing inference service surfaces an error with a retry", async ({ page }) => {
  const down = (route: Parameters<Parameters<Page["route"]>[1]>[0]) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "The inference service is not reachable." }),
    });
  await page.route("**/api/metrics", down);
  await page.route("**/api/records", down);

  await page.goto("/");

  // The dashboard used to sit on skeletons forever.
  const banner = page.locator("#main").getByRole("alert");
  await expect(banner).toContainText("The evaluation data could not be loaded");

  await page.unroute("**/api/metrics");
  await page.unroute("**/api/records");
  await banner.getByRole("button", { name: "Retry" }).click();

  await expect(banner).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Ventricular ectopic burden, measured." }),
  ).toBeVisible();
});

test("the last record survives a reload", async ({ page }) => {
  await page.goto("/analyse?record=202");
  await expectResultsFor(page, "Record 202");

  // The mount-time write used to clobber the stored choice before it was read,
  // so `/analyse` came back on the default record.
  await page.goto("/analyse");
  await expectResultsFor(page, "Record 202");
  await expect(picker(page)).toHaveValue("202");
});

test("a query change on the analyser re-runs without a reload", async ({ page }) => {
  await page.goto("/analyse?record=210");
  await expectResultsFor(page, "Record 210");

  await page.keyboard.press("/");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByLabel("Search commands").fill("record 202");
  await palette.getByRole("button", { name: /Analyse record 202/ }).click();
  await expect(page).toHaveURL(/\/analyse\?record=202$/);
  await expectResultsFor(page, "Record 202");

  // Going back changes the query on an already-mounted route. The view used to
  // keep the previous analysis because the route change was ignored.
  await page.goBack();
  await expect(page).toHaveURL(/\/analyse\?record=210$/);
  await expectResultsFor(page, "Record 210");
});

/* Helper ----------------------------------------------------------- */

async function expectResultsFor(page: Page, label: string) {
  await expect(page.getByRole("heading", { name: label })).toBeVisible({
    timeout: ANALYSIS_BUDGET,
  });
}
