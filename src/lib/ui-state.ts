/** Short-lived UI state and device settings that are neither saved with the tasks nor synced. */
import { create } from "zustand";

export type Theme = "system" | "light" | "dark";

interface ConfirmRequest {
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
}

interface UiState {
  selection: string[];
  /** Start of a shift-click range. */
  anchor: string | null;
  sidebarOpen: boolean;
  dialog: "settings" | "shortcuts" | null;
  confirm: ConfirmRequest | null;
  /** List or group whose name is being edited. */
  renaming: string | null;
  theme: Theme;
}

export const useUi = create<UiState>()(() => ({
  selection: [],
  anchor: null,
  sidebarOpen: localStorage.getItem("hakito.sidebar") !== "closed",
  dialog: null,
  confirm: null,
  renaming: null,
  theme: (localStorage.getItem("hakito.theme") as Theme | null) ?? "system",
}));

export const clearSelection = () =>
  useUi.setState({ selection: [], anchor: null });

export function toggleSidebar() {
  const sidebarOpen = !useUi.getState().sidebarOpen;
  localStorage.setItem("hakito.sidebar", sidebarOpen ? "open" : "closed");
  useUi.setState({ sidebarOpen });
}

const darkQuery = matchMedia("(prefers-color-scheme: dark)");

/** `public/theme.js` does the same before the first paint. */
export function applyTheme(theme = useUi.getState().theme) {
  localStorage.setItem("hakito.theme", theme);
  useUi.setState({ theme });
  const dark = theme === "dark" || (theme === "system" && darkQuery.matches);
  document.documentElement.classList.toggle("dark", dark);
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", dark ? "#0c0c0c" : "#ffffff");
  }
}
darkQuery.addEventListener("change", () => applyTheme());

export const confirm = (request: ConfirmRequest) =>
  useUi.setState({ confirm: request });
