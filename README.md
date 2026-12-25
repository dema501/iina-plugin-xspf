# iina-plugin-xspf

An [IINA](https://iina.io) plugin that adds support for opening and playing **XSPF** (XML Shareable Playlist Format) playlist URLs and local `.xspf` files directly in IINA.

Because `mpv` / `libmpv` does not natively parse XSPF XML playlists, opening an `.xspf` URL or local file normally fails in IINA. This plugin intercepts XSPF URLs and files via `mpv`'s `on_load` / `on_load_fail` hooks, converts them into an in-memory `memory://#EXTM3U` playlist, and hands them cleanly to IINA without ever writing temporary files to disk.

## Features

- **Automatic URL interception**: Paste any `.xspf` or `/xspf` URL into **File → Open URL…** (including URLs with query parameters like `?oauth_token=...`).
- **Fallback content detection**: Even if a URL doesn't end in `.xspf`, `on_load_fail` checks whether the response is XSPF XML and loads it automatically.
- **Local `.xspf` file support**: Open local `.xspf` files via **Plugins → XSPF Playlist Support → Open Local XSPF File…** or by dropping them into IINA.
- **In-memory conversion (`memory://#EXTM3U`)**: Never writes temporary playlist files to disk, keeping tokenized URLs out of `/tmp`.
- **Metadata preservation**: Decodes XML entities (`&amp;`, Unicode characters, CDATA), preserves track `<title>`, `<creator>`, and `<duration>` in `#EXTINF`, and resolves relative `<location>` URLs.
- **Privacy-first logging**: Sensitive query parameters (`oauth_token`, `access_token`, `token`, `key`, `sig`, `u`, passwords, etc.) are automatically redacted from all console logs.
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
- **Open Local File**: Use **Plugins → XSPF Playlist Support → Open Local XSPF File…** or drag a `.xspf` file into IINA.

## Permissions

- **`network-request` (`allowedDomains: ["*"]`)**: Used to fetch remote XSPF XML playlists from arbitrary hosts. If you only use a single host, you can narrow `allowedDomains` in [`Info.json`](./Info.json).
- **`file-system`**: Used **read-only** to read local `.xspf` files you open. The plugin never writes files to disk (converted playlists are passed to `mpv` in memory via `memory://#EXTM3U`) and never executes external programs.
- **`show-osd`**: Displays a brief on-screen confirmation with the loaded track count.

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
