/**
 * Runtime configuration from `/boot.js`. The web server generates that file
 * from environment variables; the build writes a static copy for the desktop app.
 */
export interface AppConfig {
  /** Application (client) ID of the Microsoft Entra app registration. */
  clientId: string;
  authority: string;
  graphBase: string;
}

const injected =
  (globalThis as { HAKITO_CONFIG?: Partial<AppConfig> }).HAKITO_CONFIG ?? {};
const CLIENT_ID_KEY = "hakito.clientId";

/** The built-in ID counts as none, so that the login screen never shows it. */
const ownId = (id: string) =>
  id.trim().toLowerCase() === injected.clientId?.toLowerCase() ? "" : id.trim();

/** An ID the user entered on the login screen. It wins over the built-in one. */
export const customClientId = () =>
  ownId(globalThis.localStorage?.getItem(CLIENT_ID_KEY) ?? "");

export const hasBuiltInClientId = Boolean(injected.clientId);

export const config: AppConfig = {
  clientId: customClientId() || injected.clientId || "",
  authority: injected.authority || "https://login.microsoftonline.com/common",
  graphBase: injected.graphBase || "https://graph.microsoft.com/v1.0",
};

/** Stores the user's own ID; an empty one switches back to the built-in ID. */
export function saveClientId(id: string) {
  const custom = ownId(id);
  if (custom) localStorage.setItem(CLIENT_ID_KEY, custom);
  else localStorage.removeItem(CLIENT_ID_KEY);
  config.clientId = custom || injected.clientId || "";
}

/** Microsoft's error messages can contain the client ID. The built-in one is not shown. */
export const hideClientId = (message: string) =>
  injected.clientId ? message.replaceAll(injected.clientId, "…") : message;
