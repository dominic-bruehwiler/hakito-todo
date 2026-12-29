/** Differences between browser and Tauri. Tauri modules load on demand to keep the web bundle small. */
import { toast } from "sonner";
import { t } from "./i18n";

export const isTauri = "__TAURI_INTERNALS__" in globalThis;
export const isMac = /Mac|iPhone|iPad/.test(
  globalThis.navigator?.userAgent ?? "",
);
export const modKey = isMac ? "⌘" : "Ctrl+";

export async function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(command, args);
}

const SAFE_PROTOCOLS = ["https:", "http:", "mailto:"];

/** Opens a link outside the app. Links come from task data, so other protocols are refused. */
export async function openExternal(url: string) {
  if (!URL.canParse(url) || !SAFE_PROTOCOLS.includes(new URL(url).protocol))
    return;
  if (isTauri) await (await import("@tauri-apps/plugin-opener")).openUrl(url);
  else if (url.startsWith("mailto:")) location.href = url;
  else window.open(url, "_blank", "noopener,noreferrer");
}

export async function saveFile(blob: Blob, name: string) {
  if (isTauri) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const core = await import("@tauri-apps/api/core");
    await core.invoke("save_download", bytes, {
      headers: { "x-file-name": encodeURIComponent(name) },
    });
    toast(t("savedTo"));
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export const printPage = () =>
  isTauri ? invoke("print_page") : window.print();

// Notifications -------------------------------------------------------------

export async function notificationsAllowed(ask: boolean): Promise<boolean> {
  if (isTauri) {
    const api = await import("@tauri-apps/plugin-notification");
    return (
      (await api.isPermissionGranted()) ||
      (ask && (await api.requestPermission()) === "granted")
    );
  }
  if (!("Notification" in globalThis)) return false;
  if (Notification.permission === "default" && ask)
    return (await Notification.requestPermission()) === "granted";
  return Notification.permission === "granted";
}

export async function notify(title: string, body: string, tag: string) {
  if (!(await notificationsAllowed(false))) return;
  if (isTauri)
    return (await import("@tauri-apps/plugin-notification")).sendNotification({
      title,
      body,
    });
  // Mobile browsers only allow notifications through the service worker.
  const worker = await navigator.serviceWorker?.getRegistration();
  if (worker)
    await worker.showNotification(title, {
      body,
      tag,
      icon: "/icons/icon-192.png",
    });
  else new Notification(title, { body, tag });
}
