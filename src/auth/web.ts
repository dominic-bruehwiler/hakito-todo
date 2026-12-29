/**
 * Browser sign-in: OAuth 2.0 authorization code flow with PKCE against the
 * Microsoft identity platform (platform type "Single-page application").
 *
 * Microsoft limits refresh tokens of browser apps to 24 hours. After that a
 * redirect with `prompt=none` renews the session without user interaction, as
 * long as the user is still signed in at Microsoft.
 */
import { AuthError } from "@/graph/client";
import { config, hideClientId } from "@/lib/config";
import { type AuthProvider, SCOPES } from "./index";

const TOKENS = "hakito.tokens";
const PENDING = "hakito.signin";
const SILENT_TRIED = "hakito.silent";
/** Renew a little early so that a token does not expire on the way. */
const MARGIN = 5 * 60_000;
const STARTUP = 15_000;

interface Tokens {
  access: string;
  refresh: string;
  expires: number;
}
interface Pending {
  state: string;
  verifier: string;
  hash: string;
}

const redirectUri = () => `${location.origin}/`;
const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

const readTokens = () =>
  JSON.parse(localStorage.getItem(TOKENS) ?? "null") as Tokens | null;

async function redirect(silent: boolean) {
  const verifier = random();
  const state = random();
  const challenge = base64Url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  sessionStorage.setItem(
    PENDING,
    JSON.stringify({ state, verifier, hash: location.hash } satisfies Pending),
  );
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: "code",
    redirect_uri: redirectUri(),
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    ...(silent ? { prompt: "none" } : {}),
  });
  location.assign(`${config.authority}/oauth2/v2.0/authorize?${params}`);
}

async function requestTokens(grant: Record<string, string>): Promise<Tokens> {
  const response = await fetch(`${config.authority}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({
      client_id: config.clientId,
      scope: SCOPES,
      ...grant,
    }),
  });
  const body = (await response.json()) as Record<string, string>;
  if (!response.ok) {
    const message = hideClientId(
      body.error_description?.split("\n")[0] ??
        body.error ??
        `HTTP ${response.status}`,
    );
    throw response.status >= 500
      ? new TypeError(message)
      : new AuthError(message);
  }
  const tokens: Tokens = {
    access: body.access_token ?? "",
    refresh: body.refresh_token ?? grant.refresh_token ?? "",
    expires: Date.now() + Number(body.expires_in) * 1000,
  };
  localStorage.setItem(TOKENS, JSON.stringify(tokens));
  return tokens;
}

let refreshing: Promise<Tokens> | null = null;

export const webAuth: AuthProvider = {
  signIn: () => redirect(false),

  async completeSignIn() {
    const params = new URLSearchParams(location.search);
    const pending = JSON.parse(
      sessionStorage.getItem(PENDING) ?? "null",
    ) as Pending | null;
    if (!params.has("code") && !params.has("error")) return false;
    sessionStorage.removeItem(PENDING);
    // Removes the one-time code from the address bar and the history.
    history.replaceState(null, "", `/${pending?.hash ?? ""}`);
    if (!pending || params.get("state") !== pending.state) return false;
    const code = params.get("code");
    if (!code) {
      // The silent attempt found no session. The UI offers a normal sign-in.
      if (
        sessionStorage.getItem(SILENT_TRIED) ||
        params.get("error") === "access_denied"
      )
        return false;
      throw new AuthError(
        hideClientId(
          params.get("error_description")?.split("\n")[0] ??
            params.get("error") ??
            "",
        ),
      );
    }
    await requestTokens({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
      code_verifier: pending.verifier,
    });
    sessionStorage.removeItem(SILENT_TRIED);
    return true;
  },

  async getAccessToken(forceRefresh = false) {
    const tokens = readTokens();
    if (!tokens) throw new AuthError("Not signed in");
    if (!forceRefresh && tokens.expires - MARGIN > Date.now())
      return tokens.access;
    refreshing ??= requestTokens({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh,
    })
      .catch(async (error) => {
        // Only right after the start, never while the user is typing.
        if (
          error instanceof AuthError &&
          performance.now() < STARTUP &&
          !sessionStorage.getItem(SILENT_TRIED)
        ) {
          sessionStorage.setItem(SILENT_TRIED, "1");
          await redirect(true);
          await new Promise(() => {}); // The page is being left.
        }
        throw error;
      })
      .finally(() => {
        refreshing = null;
      });
    return (await refreshing).access;
  },

  async signOut() {
    localStorage.removeItem(TOKENS);
    sessionStorage.removeItem(SILENT_TRIED);
  },
};
