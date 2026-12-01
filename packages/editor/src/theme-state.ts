export type Theme = "light" | "dark";

export const darkQuery = "(prefers-color-scheme: dark)";

export const isTheme = (value: string | null | undefined): value is Theme =>
  value === "light" || value === "dark";

export const readChoice = (): Theme | "system" => {
  const { theme } = document.documentElement.dataset;

  return isTheme(theme) ? theme : "system";
};

export const readSystem = (): Theme =>
  globalThis.matchMedia(darkQuery).matches ? "dark" : "light";

export const shownTheme = (): Theme => {
  const choice = readChoice();

  return choice === "system" ? readSystem() : choice;
};
