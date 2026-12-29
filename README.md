<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
  <img src="docs/assets/logo-light.svg" width="88" height="88" alt="Hakito logo">
</picture>

# Hakito

**Small ticks. Clear days.**

A free, lightweight, cross-platform alternative to Microsoft To Do, Todoist and TickTick.<br>
Built with Rust, Tauri and React.

[Download](#download) · [Features](#features) · [Microsoft sync](#microsoft-sync-if-you-want-it) · [Development](#development)

<img src="docs/assets/screenshot.png" width="900" alt="Hakito showing My Day with sample tasks, split diagonally between the light and dark theme">

</div>

## Why Hakito

- **Free.** No subscription and no paid tier.
- **Light.** The macOS download is about 3 MB.
- **No account needed.** Start right away; your tasks stay on your device.
- **Works offline.** Changes are saved locally first and synced later if you sign in.
- **Private.** No ads, analytics or tracking.

## Features

| | |
| :-- | :-- |
| **My Day** | A fresh page every morning, with suggestions for what to pick up |
| **Smart lists** | Important, Planned, All and Completed |
| **Natural input** | Type `call the dentist tomorrow at 9:00` and the date is set (English and German) |
| **Task details** | Steps, notes, due dates, reminders, repeats, categories and files up to 25 MB |
| **Organization** | Lists with emoji and colors, groups, `#tags`, search, sorting and drag and drop |
| **Keyboard** | Shortcuts for everyday actions; press `?` to see them all |
| **Backup** | Without an account, save and restore everything as a single file |
| **Appearance** | Light and dark themes, in English and German |

## Download

| Platform | Architecture | Download |
| :-- | :-- | :-- |
| **macOS** 13+ | Apple silicon | [`.dmg`](../../releases/latest/download/Hakito_macos_arm64.dmg) |
| | Intel | [`.dmg`](../../releases/latest/download/Hakito_macos_x64.dmg) |
| **Windows** | x64 | [`.exe`](../../releases/latest/download/Hakito_windows_x64.exe) |
| | ARM64 | [`.exe`](../../releases/latest/download/Hakito_windows_arm64.exe) |
| **Linux** | x64 | [`.AppImage`](../../releases/latest/download/Hakito_linux_x64.AppImage) · [`.deb`](../../releases/latest/download/Hakito_linux_x64.deb) |
| | ARM64 | [`.AppImage`](../../releases/latest/download/Hakito_linux_arm64.AppImage) · [`.deb`](../../releases/latest/download/Hakito_linux_arm64.deb) |

The apps are not signed with a paid developer certificate yet, so your system warns you on first start:

- **macOS**: open Hakito once, then allow it under *System Settings → Privacy & Security → Open Anyway*.
- **Windows**: choose *More info → Run anyway*.
- **Linux**: make the AppImage executable first: `chmod +x Hakito_linux_*.AppImage`.

Older versions and release notes are on the [releases page](../../releases).

## Microsoft sync, if you want it

Already have tasks in Microsoft To Do? Sign in with your Microsoft account and keep working with the same lists on all your devices. Signing in is optional.

- **Your existing tasks, in sync.** Hakito uses the official Microsoft Graph API.
- **Your password stays with Microsoft.** You sign in on Microsoft's own page, in your browser.
- **Your own registration, if you prefer.** The download works as is; on the login screen you can enter the client ID of your own Microsoft Entra app instead.
- **Direct connection.** The desktop app talks to Microsoft without a Hakito server in between and keeps your sign-in in the system keychain.

Some things, such as My Day and list groups, sync between Hakito devices but do not appear in Microsoft To Do. See [Microsoft API limits](docs/DEVELOPMENT.md#microsoft-api-limits).

## Development

You need [Bun](https://bun.sh) 1.5+, [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```bash
bun install
bun run desktop:dev
```

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers the web version, [Microsoft sign-in setup](docs/DEVELOPMENT.md#set-up-microsoft-sign-in), architecture and release builds.

## Contributing

Found a bug or have an idea? [Open an issue](../../issues). For pull requests, please run `bun run check` first.

## License

[Apache 2.0 with Commons Clause](LICENSE). You may use, modify and share Hakito for free, but you may not sell it. The source is available, though this is not an OSI-approved open source license.

## Disclaimer

Microsoft To Do, Todoist and TickTick are trademarks of their respective owners. This project is independent and is not affiliated with, endorsed by, or sponsored by any of these companies.
