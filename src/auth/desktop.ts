/**
 * Desktop sign-in. The OAuth flow runs in Rust (`src-tauri/src/auth.rs`): the
 * system browser shows Microsoft's page and the refresh token stays in the
 * system keychain. The web view only ever receives short-lived access tokens.
 */
import { AuthError } from "@/graph/client";
import { config, hideClientId } from "@/lib/config";
import { invoke } from "@/lib/platform";
import type { AuthProvider } from "./index";

/** Error payload of the Rust commands. */
interface NativeError {
  kind: "auth" | "network" | "other";
  message: string;
}

async function call<T>(
  command: string,
  args: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    const { kind, message: raw } = error as NativeError;
    const message = hideClientId(raw ?? String(error));
    if (kind === "auth") throw new AuthError(message);
    // The sync engine treats TypeErrors like a failed `fetch`: offline, try again.
    throw kind === "network" ? new TypeError(message) : new Error(message);
  }
}

export const desktopAuth: AuthProvider = {
  signIn: () => call("auth_sign_in", { clientId: config.clientId }),
  completeSignIn: async () => false,
  getAccessToken: (forceRefresh = false) =>
    call("auth_access_token", { clientId: config.clientId, forceRefresh }),
  signOut: () => call("auth_sign_out", {}),
};
