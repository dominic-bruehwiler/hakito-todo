/** Thin `fetch` wrapper for Microsoft Graph: auth header, throttling, paging and errors. */
import { getAccessToken } from "@/auth";
import { config } from "@/lib/config";

export class GraphError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "GraphError";
  }

  /** The request may succeed later without changes. */
  get transient() {
    return this.status === 429 || this.status >= 500;
  }
}

/** The session is gone and the user has to sign in again. */
export class AuthError extends Error {
  override name = "AuthError";
}

const MAX_RETRIES = 3;
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface RequestOptions {
  method?: string;
  json?: unknown;
  headers?: Record<string, string>;
}

export async function graphFetch(
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  const url =
    path.startsWith("https://") || path.startsWith("http://")
      ? path
      : config.graphBase + path;
  // Paging and delta links come from responses. Never send the token to another host.
  if (new URL(url).origin !== new URL(config.graphBase).origin)
    throw new Error(`Unexpected Graph host: ${url}`);

  let refreshed = false;
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bearer ${await getAccessToken(refreshed)}`,
        Prefer: `outlook.timezone="${timeZone}", outlook.body-content-type="text"`,
        ...(options.json === undefined
          ? {}
          : { "Content-Type": "application/json" }),
        ...options.headers,
      },
      body:
        options.json === undefined ? undefined : JSON.stringify(options.json),
    });
    if (response.ok) return response;

    if (response.status === 401 && !refreshed) {
      refreshed = true;
      continue;
    }
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    const error = new GraphError(
      response.status,
      body?.error?.code ?? "",
      body?.error?.message ?? `HTTP ${response.status}`,
    );
    if (response.status === 401) throw new AuthError(error.message);
    // A failed POST with a 5xx may have been executed, so only throttled POSTs are repeated here.
    const repeatable =
      error.transient && (options.method !== "POST" || response.status === 429);
    if (!repeatable || attempt >= MAX_RETRIES) throw error;
    const retryAfter = Number(response.headers.get("Retry-After"));
    await sleep(retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt);
  }
}

export async function graph<T>(
  path: string,
  options?: RequestOptions,
): Promise<T> {
  const response = await graphFetch(path, options);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export interface Page<T> {
  value: T[];
  "@odata.nextLink"?: string;
  "@odata.deltaLink"?: string;
}

/** Follows `nextLink` to the end. */
export async function graphAll<T>(
  path: string,
): Promise<{ items: T[]; deltaLink?: string }> {
  const items: T[] = [];
  let next: string | undefined = path;
  let deltaLink: string | undefined;
  while (next) {
    const page: Page<T> = await graph<Page<T>>(next);
    items.push(...page.value);
    next = page["@odata.nextLink"];
    deltaLink = page["@odata.deltaLink"];
  }
  return { items, deltaLink };
}
