/** Server settings from environment variables; see `.env.example`. */
const env = process.env;

export const settings = {
  port: Number(env.PORT ?? 3000),
  clientId: env.MS_CLIENT_ID ?? "",
  authority: env.MS_AUTHORITY ?? "https://login.microsoftonline.com/common",
  graphBase: env.MS_GRAPH_BASE ?? "https://graph.microsoft.com/v1.0",
};

/** Contents of `/boot.js`, read by `src/lib/config.ts`. */
export function bootScript(): string {
  const { clientId, authority, graphBase } = settings;
  return `globalThis.HAKITO_CONFIG=${JSON.stringify({ clientId, authority, graphBase })};\n`;
}

/** Tags the bundler must not touch: they point at files with fixed names. */
export const HEAD_LINKS = `
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <script src="/boot.js"></script>
    <script src="/theme.js"></script>`;
