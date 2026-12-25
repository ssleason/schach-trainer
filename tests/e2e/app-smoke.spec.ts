// Grober Rauchtest: alle Seiten laden ohne Konsolenfehler (leere Datenbank).
import { test, expect } from "@playwright/test";

const ROUTES = ["/", "/import", "/games", "/train", "/review", "/progress", "/blitz", "/maia", "/settings"];

test("alle Hauptseiten laden ohne Konsolen-/Seitenfehler", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  for (const route of ROUTES) {
    await page.goto(`/#${route}`);
    await page.waitForSelector(".nav");
    await page.waitForTimeout(200);
  }

  expect(errors).toEqual([]);
});

test("Navigationsleiste zeigt alle erwarteten Einträge", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector(".nav");
  const labels = await page.locator(".nav a").allTextContents();
  expect(labels).toEqual([
    "Start",
    "Import",
    "Partien",
    "Training",
    "Fehler prüfen",
    "Fortschritt",
    "Blitz",
    "2000er sehen",
    "Einstellungen",
  ]);
});
