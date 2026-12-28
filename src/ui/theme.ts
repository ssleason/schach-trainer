export type ThemeChoice = "system" | "light" | "dark";

const STORAGE_KEY = "theme";

export function getStoredTheme(): ThemeChoice {
  const v = localStorage.getItem(STORAGE_KEY);
  return v === "light" || v === "dark" ? v : "system";
}

/** Setzt data-theme am <html>-Element. "system" entfernt es, damit prefers-color-scheme wieder greift. */
export function setTheme(choice: ThemeChoice): void {
  localStorage.setItem(STORAGE_KEY, choice);
  applyTheme(choice);
}

export function applyTheme(choice: ThemeChoice = getStoredTheme()): void {
  if (choice === "system") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", choice);
  }
}
