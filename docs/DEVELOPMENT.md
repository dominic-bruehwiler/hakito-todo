# Development

Hakito runs as a desktop app (Tauri) and as a web app (PWA). Both share the same client.

## Quick start

You need [Bun](https://bun.sh) 1.5+. The desktop app also needs [Rust](https://rustup.rs) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/).

```bash
bun install
cp .env.example .env    # optional: set MS_CLIENT_ID, see below
bun run dev             # http://localhost:3000
```

| Command | Purpose |
| --- | --- |
| `bun run dev` | Development server with automatic reload |
| `bun run build` / `bun start` | Production build / web server (Hono) |
| `bun run desktop:dev` | Desktop app in development mode |
| `bun run desktop:build` | Build the desktop app (`src-tauri/target/release/bundle`) |
| `bun run check` | Lint, type check and tests |
| `bun run mock` | Local stand-in for Microsoft sign-in and Graph, port 4000 |
| `bun run icons` | Generate all icons from the logo |
| `bun run check:crates` | Check the minimum age of Rust crates (`--fix` downgrades) |

## Set up Microsoft sign-in

Sign-in needs a free app registration, created once. There is no secret, and the client ID is not confidential.

1. Open the [Microsoft Entra admin center](https://entra.microsoft.com) → *App registrations* → *New registration*.
2. Account types: *Accounts in any organizational directory and personal Microsoft accounts*.
3. Under *Authentication*, add two platforms:
   - **Single-page application**: `http://localhost:3000/` and the later address, e.g. `https://todo.example.com/`
     (with the trailing slash)
   - **Mobile and desktop applications**: `http://localhost`
4. Under *API permissions* (delegated, Microsoft Graph): `User.Read`, `Tasks.ReadWrite`, `offline_access`, `openid`, `profile`.
5. Set the *Application (client) ID* as `MS_CLIENT_ID` in `.env`. Otherwise the login screen asks for it.

For the desktop app, `MS_CLIENT_ID` is built in at build time. Without it, the app asks for an ID on first sign-in.
Users can always enter their own ID on the login screen; it takes precedence over the built-in one.

The built-in ID is not in the repository and the interface does not show it. It is still not a secret: Microsoft's
sign-in page has it in its address, and anyone can extract it from the app.

### Test without a Microsoft account

```bash
bun run mock
```

In a second terminal:

```bash
MS_CLIENT_ID=test MS_AUTHORITY=http://localhost:4000/common MS_GRAPH_BASE=http://localhost:4000/v1.0 bun run dev
```

## Releases

`.github/workflows/release.yml` builds all platforms and publishes them as a GitHub release. It needs the repository
secret `MS_CLIENT_ID`, set once with `gh secret set MS_CLIENT_ID`.

1. Raise `version` in `package.json` and commit.
2. Push a tag with the same version: `git tag v0.2.0 && git push origin v0.2.0`.

The download links in the README point to the latest release and expect file names without a version number, so the
workflow renames the bundles. Started by hand, it only builds and keeps the files as workflow artifacts.

The macOS app has an ad-hoc signature and the Windows installer none. Removing the warnings on first start needs an
Apple Developer ID with notarization and a Windows code signing certificate.

## Microsoft API limits

| Topic | Behavior in Hakito |
| --- | --- |
| My Day, groups, list themes, manual order | Graph has no fields for these. Hakito stores them as an *open extension* in the user's own mailbox and syncs them between Hakito devices. They do **not** appear in Microsoft To Do, and vice versa. |
| Sharing lists, assigning tasks | No API. Shared lists can be edited; invitations open Microsoft To Do. |
| Moving a task | Done as copy and delete, so the creation date changes. |
| Sign-in in the browser | Microsoft limits it to 24 hours. Hakito renews it on start as long as the Microsoft session exists. |
| Reminders | Shown while the app is running (macOS: also with the window closed). Push for a closed web app needs its own backend. |

## Architecture

```
src/            Client (React), shared by web and desktop
  model/        Data model, views, settings. Pure functions, independent of Microsoft
  graph/        Graph client and translation into the data model
  auth/         Sign-in: web.ts (browser), desktop.ts (calls Rust)
  store/        State, actions, outbox, sync, persistence
  features/     Interface by area
  components/   shadcn components and logo
  worker/       Service worker
server/         Hono server on Bun
src-tauri/      Desktop shell (Rust)
tests/          Tests and mock of the Microsoft services
```

**Data flow.** Every action changes the local state right away (Zustand + IndexedDB) and adds an operation to the outbox.
The sync engine sends the outbox in order, then fetches changes with delta queries. New objects have a temporary ID until
the server answers; it is then replaced everywhere.

**Rust or TypeScript?** All logic is TypeScript, so that web, desktop and later mobile use the same code. Rust only does
what a web view cannot do safely or at all: sign-in through the system browser with the refresh token in the keychain,
saving files, printing and window behavior.

**Own backend.** The server can get routes under `/api`. In the client, `graph/api.ts` (endpoints) and `store/sync.ts`
(syncing) are the places to replace; `model/` and `features/` stay unchanged.

**iOS and Android.** The interface and Rust library are prepared (`mobile_entry_point`, touch, safe areas). Still open are
`tauri ios init` and `tauri android init`, and sign-in by deep link instead of a loopback port in `src-tauri/src/auth.rs`.

## Security

- Packages must be at least 15 days old: npm through `bunfig.toml`, crates through `bun run check:crates`. Versions are pinned exactly.
- Strict Content Security Policy; the access token is only sent to the Graph host.
- Desktop: the refresh token never leaves Rust. In the browser, tokens are in the page's `localStorage`.
- Backup files are not encrypted.
