# iina-plugin-xspf

An [IINA](https://iina.io) plugin that adds support for opening and playing **XSPF** (XML Shareable Playlist Format) URLs and local `.xspf` files directly in IINA.

Because `mpv` / `libmpv` does not natively parse XSPF XML playlists, opening an `.xspf` URL (for example, from services that expose `/xspf` endpoints) normally fails in IINA. This plugin intercepts XSPF URLs and files via `mpv`'s `on_load` / `on_load_fail` hooks, converts them into an `#EXTM3U` playlist on the fly, and hands them cleanly to IINA.

## Features

- **Automatic URL interception**: Paste any `.xspf` or `/xspf` URL into **File → Open URL…** (including URLs with query parameters like `?oauth_token=...`).
- **Fallback content detection**: Even if a URL doesn't end in `.xspf`, `on_load_fail` checks whether the response is XSPF XML and loads it automatically.
- **Local `.xspf` file support**: Open local `.xspf` files via the plugin menu or by dropping/opening them in IINA.
- **Metadata preservation**: Decodes XML entities (`&amp;`, Unicode characters, CDATA), preserves track `<title>`, `<creator>`, and `<duration>` in `#EXTINF`, and resolves relative `<location>` URLs.
- **Privacy-first logging**: Sensitive query parameters (`oauth_token`, `access_token`, `token`, `key`, `sig`, `u`, passwords, etc.) are automatically redacted from all console logs, and temporary playlist files use hashed filenames in `@tmp/`.
- **Zero runtime dependencies**: Pure JavaScript bundle compatible directly with IINA's JavaScriptCore runtime.

## Requirements

- **IINA 1.4.0+** (with the plugin system enabled in **Settings → Plugins**).

## Installation

### Option 1: Install from GitHub (recommended for end users)

1. Open **IINA → Settings → Plugins**.
2. Click **Install from GitHub…**.
3. Enter `YOUR_GITHUB_USERNAME/iina-plugin-xspf` and install.

### Option 2: Install locally for development

```bash
npm run build
```

Then either:
- Pack into a `.iinaplgz` package with `iina-plugin pack .` and open the resulting file in IINA, **or**
- Link/copy this folder into `~/Library/Application Support/com.colliderli.iina/plugins/io.github.iina-plugin-xspf.iinaplugin-dev` and enable developer plugins in IINA.

## Usage

- **Open URL**: Press `⌘⇧O` (**File → Open URL…**) and paste any XSPF URL, or use **Plugins → XSPF Playlist Support → Open XSPF URL…**.
- **Open Local File**: Use **Plugins → XSPF Playlist Support → Open Local XSPF File…**.

## Development

Works with **Bun** or **Node.js 18+** (zero external dependencies):

```bash
# Build dist/index.js from src/
bun scripts/build.mjs   # or: npm run build

# Run unit tests
bun test test/xspf.test.mjs   # or: npm test
```

## Before Publishing to GitHub

1. Update `ghRepo`, `identifier`, and `author` in [`Info.json`](./Info.json).
2. Update the GitHub repository slug in this `README.md`.
3. Never commit personal `.xspf` files containing real tokens (note that `*.local.xspf` is ignored in `.gitignore`).

## License

[MIT](./LICENSE)
