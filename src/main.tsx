import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import { App, OtherTab } from "./app";
import { language, t } from "./lib/i18n";
import { isMac, isTauri } from "./lib/platform";
import { applyTheme } from "./lib/ui-state";
import { acquireTab, boot } from "./store/session";
import "./styles.css";

const root = createRoot(document.getElementById("root") as HTMLElement);

const TAKE_OVER = "hakito.takeover";

/** A reload guarantees fresh state from IndexedDB after the other tab has saved. */
function takeOverTab() {
  sessionStorage.setItem(TAKE_OVER, "1");
  location.reload();
}

async function start(takeOver: boolean) {
  sessionStorage.removeItem(TAKE_OVER);
  const showOtherTab = () => root.render(<OtherTab onUseHere={takeOverTab} />);
  if (!(await acquireTab(takeOver, showOtherTab))) return showOtherTab();
  let error: string | null = null;
  try {
    await boot();
  } catch (cause) {
    console.error(cause);
    error = cause instanceof Error ? cause.message : String(cause);
  }
  root.render(<App signInError={error} />);
}

/** Offers a reload once a new version has been downloaded in the background. */
async function registerServiceWorker() {
  const registration = await navigator.serviceWorker.register("/sw.js");
  const offer = (worker: ServiceWorker) =>
    toast(t("update"), {
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: t("reload"),
        onClick: () => worker.postMessage("activate"),
      },
    });
  if (registration.waiting && navigator.serviceWorker.controller)
    offer(registration.waiting);
  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller)
        offer(worker);
    });
  });
  let hadController = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) location.reload();
    hadController = true;
  });
}

document.documentElement.lang = language;
document.documentElement.classList.toggle("overlay-titlebar", isTauri && isMac);
applyTheme();
void start(sessionStorage.getItem(TAKE_OVER) === "1");
if (
  process.env.NODE_ENV === "production" &&
  !isTauri &&
  "serviceWorker" in navigator
)
  void registerServiceWorker();
