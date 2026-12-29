/**
 * Shows due reminders while the app is running (window, background tab or
 * hidden desktop window). Push notifications for a closed web app need a server.
 */
import { useStore } from "@/store/store";
import { t } from "./i18n";
import { notify } from "./platform";

const CHECK_INTERVAL = 15_000;
const SEEN_KEY = "hakito.remindedUntil";
/** Reminders missed for longer, e.g. during a holiday, are not repeated. */
const MAX_AGE = 12 * 3600_000;

function check() {
  const now = Date.now();
  const since = Math.max(
    Number(localStorage.getItem(SEEN_KEY) ?? now),
    now - MAX_AGE,
  );
  localStorage.setItem(SEEN_KEY, String(now));
  if (localStorage.getItem("hakito.reminders") === "off") return;
  for (const task of Object.values(useStore.getState().tasks)) {
    if (!task.reminder || task.done) continue;
    const time = Date.parse(task.reminder);
    if (time > since && time <= now)
      void notify(task.title, t("reminderTitle"), task.id);
  }
}

export function startReminders(): () => void {
  check();
  const timer = setInterval(check, CHECK_INTERVAL);
  return () => clearInterval(timer);
}
