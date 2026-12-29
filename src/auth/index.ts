/** Microsoft sign-in. The browser and the desktop app implement the same interface. */
import { isTauri } from "@/lib/platform";

export const SCOPES = "openid profile offline_access User.Read Tasks.ReadWrite";

export interface AuthProvider {
  /** Resolves once signed in. In the browser the page is redirected instead. */
  signIn(): Promise<void>;
  /** Finishes a pending redirect. Returns true after a successful sign-in. */
  completeSignIn(): Promise<boolean>;
  getAccessToken(forceRefresh?: boolean): Promise<string>;
  signOut(): Promise<void>;
}

const provider: Promise<AuthProvider> = isTauri
  ? import("./desktop").then((m) => m.desktopAuth)
  : import("./web").then((m) => m.webAuth);

export const signIn = async () => (await provider).signIn();
export const completeSignIn = async () => (await provider).completeSignIn();
export const getAccessToken = async (force?: boolean) =>
  (await provider).getAccessToken(force);
export const signOut = async () => (await provider).signOut();
