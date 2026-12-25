import {
  hashString,
  isRemoteUrl,
  looksLikeXspfContent,
  looksLikeXspfUrl,
  normalizeLocalPath,
  redactUrl,
  xspfToM3u,
} from "./xspf.js";

const { console, core, file, http, menu, mpv, utils } = iina;

// Track URLs already checked by this plugin to prevent retry loops.
const attemptedFallbackUrls = new Set();

/**
 * Write converted M3U8 content into IINA's plugin `@tmp/` directory
 * using a hashed filename so source URLs and tokens never appear on disk paths.
 *
 * @param {string} sourceKey
 * @param {string} m3uContent
 * @returns {string} Resolved absolute path to the temporary `.m3u8` file.
 */
function writeTempPlaylist(sourceKey, m3uContent) {
  const filename = `@tmp/xspf-${hashString(sourceKey)}.m3u8`;
  file.write(filename, m3uContent);
  return utils.resolvePath(filename);
}

/**
 * Fetch and convert a remote XSPF URL into a temporary M3U8 playlist.
 *
 * @param {string} url
 * @param {boolean} requireContentCheck
 * @returns {Promise<{ path: string, trackCount: number, title: string | null } | null>}
 */
async function convertRemoteXspf(url, requireContentCheck) {
  const safeUrl = redactUrl(url);
  console.log(`[xspf] Fetching playlist: ${safeUrl}`);

  const response = await http.get(url);
  if (response.statusCode < 200 || response.statusCode >= 300) {
    console.warn(`[xspf] HTTP ${response.statusCode} for ${safeUrl}`);
    return null;
  }

  const body = response.text || "";
  if (requireContentCheck && !looksLikeXspfContent(body)) {
    return null;
  }

  const converted = xspfToM3u(body, url);
  if (converted.trackCount === 0) {
    console.warn(`[xspf] No playable tracks found in ${safeUrl}`);
    return null;
  }

  const playlistPath = writeTempPlaylist(url, converted.m3u);
  console.log(
    `[xspf] Loaded ${converted.trackCount} track(s) from ${safeUrl}`
  );
  return {
    path: playlistPath,
    trackCount: converted.trackCount,
    title: converted.title,
  };
}

/**
 * Read and convert a local `.xspf` file into a temporary M3U8 playlist.
 *
 * @param {string} rawPath
 * @returns {{ path: string, trackCount: number, title: string | null } | null}
 */
function convertLocalXspf(rawPath) {
  const localPath = normalizeLocalPath(rawPath);
  if (!file.exists(localPath)) {
    console.warn(`[xspf] Local file not found: ${localPath}`);
    return null;
  }

  const body = file.read(localPath);
  if (!looksLikeXspfContent(body)) {
    console.warn(`[xspf] File does not appear to be valid XSPF: ${localPath}`);
    return null;
  }

  const converted = xspfToM3u(body, localPath);
  if (converted.trackCount === 0) {
    console.warn(`[xspf] No playable tracks found in ${localPath}`);
    return null;
  }

  const playlistPath = writeTempPlaylist(localPath, converted.m3u);
  console.log(
    `[xspf] Loaded ${converted.trackCount} track(s) from local XSPF file`
  );
  return {
    path: playlistPath,
    trackCount: converted.trackCount,
    title: converted.title,
  };
}

/**
 * Show a concise OSD message when an XSPF playlist is loaded.
 *
 * @param {{ trackCount: number, title: string | null }} result
 */
function notifyLoaded(result) {
  const label = result.title
    ? `${result.title} (${result.trackCount} tracks)`
    : `XSPF Playlist (${result.trackCount} tracks)`;
  core.osd(`Loaded ${label}`);
}

// Primary hook: intercept obvious XSPF URLs (`.xspf`, `/xspf`, `format=xspf`) and local `.xspf` files.
mpv.addHook("on_load", 50, async (next) => {
  try {
    const input = mpv.getString("stream-open-filename");
    if (!input || !looksLikeXspfUrl(input)) {
      return;
    }

    const result = isRemoteUrl(input)
      ? await convertRemoteXspf(input, true)
      : convertLocalXspf(input);

    if (result) {
      mpv.set("stream-open-filename", result.path);
      notifyLoaded(result);
    }
  } catch (error) {
    console.error(`[xspf] Failed to load XSPF playlist: ${String(error)}`);
  } finally {
    next();
  }
});

// Fallback hook: handle remote URLs without an `.xspf` extension that still serve XSPF XML.
mpv.addHook("on_load_fail", 50, async (next) => {
  try {
    const input = mpv.getString("stream-open-filename");
    if (
      !input ||
      !isRemoteUrl(input) ||
      looksLikeXspfUrl(input) ||
      attemptedFallbackUrls.has(input)
    ) {
      return;
    }

    attemptedFallbackUrls.add(input);
    const result = await convertRemoteXspf(input, true);
    if (result) {
      mpv.set("stream-open-filename", result.path);
      notifyLoaded(result);
    }
  } catch (error) {
    console.error(`[xspf] Fallback XSPF check failed: ${String(error)}`);
  } finally {
    next();
  }
});

// Add convenience menu items under IINA's Plugin menu.
menu.addItem(
  menu.item("Open XSPF URL…", () => {
    const input = utils.prompt("Enter XSPF playlist URL:");
    if (input && input.trim()) {
      core.open(input.trim());
    }
  })
);

menu.addItem(
  menu.item("Open Local XSPF File…", () => {
    const selected = utils.chooseFile("Choose an XSPF playlist", {
      allowedFileTypes: ["xspf"],
    });
    if (selected) {
      core.open(selected);
    }
  })
);
