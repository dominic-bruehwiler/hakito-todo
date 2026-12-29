/**
 * Hash router: `#/<view>`, `#/<view>/<task>` and `#/search/<query>`. `#/` is the
 * sidebar on phones and My Day on larger screens. Real history entries make the
 * back button and back gesture work.
 */
import { useSyncExternalStore } from "react";
import { resolveId, useStore } from "@/store/store";

export interface Route {
  /** Smart view, list id, `search`, or null for the start page. */
  view: string | null;
  taskId: string | null;
  query: string;
}

const parse = (hash: string): Route => {
  const [view = "", rest = ""] = hash
    .replace(/^#\/?/, "")
    .split("/")
    .map(safeDecode);
  if (view === "search") {
    const [query = "", taskId = ""] = rest.split("\n");
    return { view, query, taskId: taskId || null };
  }
  return { view: view || null, taskId: rest || null, query: "" };
};

function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return "";
  }
}

export const currentRoute = () => parse(location.hash);

function subscribe(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

export function useRoute(): Route {
  const route = parse(useSyncExternalStore(subscribe, () => location.hash));
  // Re-render when a temporary id in the URL gets its final value.
  useStore((s) => s.aliases);
  return {
    ...route,
    view: route.view && resolveId(route.view),
    taskId: route.taskId && resolveId(route.taskId),
  };
}

const build = ({ view, taskId, query }: Route) => {
  if (!view) return "#/";
  const rest =
    view === "search"
      ? taskId
        ? `${query}\n${taskId}`
        : query
      : (taskId ?? "");
  return `#/${encodeURIComponent(view)}${rest ? `/${encodeURIComponent(rest)}` : ""}`;
};

export function navigate(to: Partial<Route>, replace = false) {
  const hash = build({ view: null, taskId: null, query: "", ...to });
  if (hash === location.hash) return;
  if (replace) location.replace(hash);
  else location.hash = hash;
}

export const openView = (view: string) => navigate({ view });

/** Opens or closes details. Switching between tasks does not pile up history entries. */
export function openTask(taskId: string | null) {
  const route = currentRoute();
  navigate(
    { ...route, view: route.view ?? "myday", taskId },
    route.taskId !== null,
  );
}

export function openSearch(query: string) {
  navigate({ view: "search", query }, currentRoute().view === "search");
}
