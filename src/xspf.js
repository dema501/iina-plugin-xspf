// Pure JavaScript XSPF (XML Shareable Playlist Format) parser & M3U8 converter.
// Designed for IINA's JavaScriptCore runtime with zero external dependencies.

const SENSITIVE_QUERY_KEYS = new Set([
  "oauth_token",
  "access_token",
  "refresh_token",
  "id_token",
  "token",
  "auth",
  "authorization",
  "key",
  "api_key",
  "apikey",
  "sig",
  "signature",
  "secret",
  "password",
  "pass",
  "session",
  "sid",
  "u",
]);

/**
 * Decode standard XML entities and numeric character references.
 * Decodes `&amp;` last to avoid double-unescaping.
 *
 * @param {string} input
 * @returns {string}
 */
export function decodeXmlEntities(input) {
  if (!input || input.indexOf("&") === -1) {
    return input;
  }

  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const codePoint = parseInt(hex, 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : _;
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const codePoint = parseInt(dec, 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : _;
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * Redact credentials and sensitive query parameters from a URL before logging.
 *
 * @param {string} input
 * @returns {string}
 */
export function redactUrl(input) {
  if (!input || typeof input !== "string") {
    return "";
  }

  // Redact userinfo (e.g. https://user:pass@host/path)
  let sanitized = input.replace(
    /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/@\s]+)@/,
    "$1***@"
  );

  const hashIdx = sanitized.indexOf("#");
  const fragment = hashIdx >= 0 ? sanitized.slice(hashIdx) : "";
  const withoutHash = hashIdx >= 0 ? sanitized.slice(0, hashIdx) : sanitized;

  const queryIdx = withoutHash.indexOf("?");
  if (queryIdx === -1) {
    return sanitized;
  }

  const base = withoutHash.slice(0, queryIdx);
  const query = withoutHash.slice(queryIdx + 1);
  const redactedParams = query.split("&").map((part) => {
    if (!part) return part;
    const eqIdx = part.indexOf("=");
    const rawKey = eqIdx >= 0 ? part.slice(0, eqIdx) : part;
    let decodedKey = rawKey;
    try {
      decodedKey = decodeURIComponent(rawKey);
    } catch (_) {
      // Keep rawKey on malformed percent encoding
    }
    const lowerKey = decodedKey.toLowerCase();
    if (
      SENSITIVE_QUERY_KEYS.has(lowerKey) ||
      lowerKey.includes("token") ||
      lowerKey.includes("secret") ||
      lowerKey.includes("password")
    ) {
      return eqIdx >= 0 ? `${rawKey}=REDACTED` : `${rawKey}=REDACTED`;
    }
    return part;
  });

  return `${base}?${redactedParams.join("&")}${fragment}`;
}

/**
 * Return true if the string is an HTTP(S) URL.
 *
 * @param {string} input
 * @returns {boolean}
 */
export function isRemoteUrl(input) {
  return typeof input === "string" && /^https?:\/\//i.test(input.trim());
}

/**
 * Heuristic check for whether a URL or file path is likely an XSPF playlist.
 * Matches `.xspf` extensions, `/xspf` path segments (e.g. `/files/123/xspf`), and `format=xspf`.
 *
 * @param {string} input
 * @returns {boolean}
 */
export function looksLikeXspfUrl(input) {
  if (!input || typeof input !== "string") {
    return false;
  }

  const trimmed = input.trim();
  const withoutHash = trimmed.split("#")[0];
  const [pathPart, queryPart = ""] = withoutHash.split("?");

  if (/\.xspf$/i.test(pathPart)) {
    return true;
  }

  if (isRemoteUrl(trimmed)) {
    if (/\/xspf\/?$/i.test(pathPart)) {
      return true;
    }
    if (/(^|&)(format|type|output)=xspf(&|$)/i.test(queryPart)) {
      return true;
    }
  }

  return false;
}

/**
 * Heuristic check for whether raw text looks like an XSPF XML document.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function looksLikeXspfContent(text) {
  if (!text || typeof text !== "string") {
    return false;
  }
  const sample = text.slice(0, 4096);
  return (
    /<(?:[a-zA-Z0-9_-]+:)?playlist\b/i.test(sample) &&
    (/xspf\.org\/ns\/0/i.test(sample) ||
      /<(?:[a-zA-Z0-9_-]+:)?trackList\b/i.test(sample))
  );
}

/**
 * Convert a `file://` URI into a decoded local filesystem path.
 *
 * @param {string} input
 * @returns {string}
 */
export function normalizeLocalPath(input) {
  if (!input) return "";
  if (/^file:\/\//i.test(input)) {
    const stripped = input.replace(/^file:\/\/(?:localhost)?/i, "");
    try {
      return decodeURIComponent(stripped);
    } catch (_) {
      return stripped;
    }
  }
  return input;
}

/**
 * Resolve a track `<location>` against the playlist's base URL or file path.
 *
 * @param {string} location
 * @param {string} [baseUrl]
 * @returns {string}
 */
export function resolveTrackLocation(location, baseUrl) {
  const trimmed = location.trim();
  if (!trimmed) return "";

  // Already absolute URI (http://, https://, file://, rtsp://, etc.)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return trimmed;
  }

  // Already an absolute POSIX path
  if (trimmed.startsWith("/")) {
    if (baseUrl && isRemoteUrl(baseUrl)) {
      const originMatch = baseUrl.match(/^(https?:\/\/[^/?#]+)/i);
      if (originMatch) {
        return `${originMatch[1]}${trimmed}`;
      }
    }
    return trimmed;
  }

  if (!baseUrl) {
    return trimmed;
  }

  if (isRemoteUrl(baseUrl)) {
    const withoutQuery = baseUrl.split("#")[0].split("?")[0];
    const lastSlash = withoutQuery.lastIndexOf("/");
    const dir = lastSlash >= 8 ? withoutQuery.slice(0, lastSlash + 1) : `${withoutQuery}/`;
    return `${dir}${trimmed}`;
  }

  // Local file path base
  const localBase = normalizeLocalPath(baseUrl);
  const lastSlash = localBase.lastIndexOf("/");
  if (lastSlash >= 0) {
    return `${localBase.slice(0, lastSlash + 1)}${trimmed}`;
  }

  return trimmed;
}

/**
 * Extract the text content of a single XML tag from a snippet.
 * Supports optional namespace prefixes and CDATA sections.
 *
 * @param {string} xml
 * @param {string} tagName
 * @returns {string | null}
 */
function extractTagText(xml, tagName) {
  const regex = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}\\s*>`,
    "i"
  );
  const match = regex.exec(xml);
  if (!match) {
    return null;
  }
  return extractRawValue(match[1]);
}

/**
 * Extract all occurrences of a tag's text content from a snippet.
 *
 * @param {string} xml
 * @param {string} tagName
 * @returns {string[]}
 */
function extractAllTagText(xml, tagName) {
  const regex = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}\\s*>`,
    "gi"
  );
  const results = [];
  let match;
  while ((match = regex.exec(xml)) !== null) {
    const value = extractRawValue(match[1]);
    if (value) {
      results.push(value);
    }
  }
  return results;
}

/**
 * Unwrap CDATA or decode XML entities from raw tag body text.
 *
 * @param {string} raw
 * @returns {string}
 */
function extractRawValue(raw) {
  const trimmed = raw.trim();
  const cdataMatch = trimmed.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdataMatch) {
    return cdataMatch[1].trim();
  }
  // Remove inline CDATA wrappers if mixed with text
  const withoutCdata = trimmed.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return decodeXmlEntities(withoutCdata).trim();
}

/**
 * Parse an XSPF XML document into structured playlist metadata and tracks.
 *
 * @param {string} xml
 * @param {string} [baseUrl]
 * @returns {{ title: string | null, tracks: Array<{ location: string, title: string | null, creator: string | null, durationMs: number | null, image: string | null, info: string | null }> }}
 */
export function parseXspf(xml, baseUrl) {
  if (!xml || typeof xml !== "string") {
    return { title: null, tracks: [] };
  }

  // Strip XML comments before parsing tags
  const cleaned = xml.replace(/<!--[\s\S]*?-->/g, "");

  // Extract playlist-level title (outside <trackList>)
  const trackListMatch = /<(?:[a-zA-Z0-9_-]+:)?trackList(?:\s[^>]*)?>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?trackList\s*>/i.exec(
    cleaned
  );
  const headerPart = trackListMatch
    ? cleaned.slice(0, trackListMatch.index)
    : cleaned;
  const playlistTitle = extractTagText(headerPart, "title");

  const trackSource = trackListMatch ? trackListMatch[1] : cleaned;
  const trackRegex =
    /<(?:[a-zA-Z0-9_-]+:)?track(?:\s[^>]*)?>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?track\s*>/gi;

  const tracks = [];
  let match;
  while ((match = trackRegex.exec(trackSource)) !== null) {
    const body = match[1];
    const locations = extractAllTagText(body, "location");
    if (locations.length === 0) {
      continue;
    }

    const resolvedLocation = resolveTrackLocation(locations[0], baseUrl);
    if (!resolvedLocation) {
      continue;
    }

    const title = extractTagText(body, "title");
    const creator = extractTagText(body, "creator");
    const image = extractTagText(body, "image");
    const info = extractTagText(body, "info");
    const durationRaw = extractTagText(body, "duration");
    const parsedDuration =
      durationRaw !== null && /^\d+$/.test(durationRaw)
        ? parseInt(durationRaw, 10)
        : null;

    tracks.push({
      location: resolvedLocation,
      title: title || null,
      creator: creator || null,
      durationMs: parsedDuration,
      image: image || null,
      info: info || null,
    });
  }

  return {
    title: playlistTitle || null,
    tracks,
  };
}

/**
 * Sanitize a single-line M3U metadata string.
 *
 * @param {string} value
 * @returns {string}
 */
function sanitizeM3uText(value) {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/**
 * Convert an XSPF XML document into an `#EXTM3U` playlist string for mpv/IINA.
 *
 * @param {string} xml
 * @param {string} [baseUrl]
 * @returns {{ m3u: string, title: string | null, trackCount: number, tracks: Array<object> }}
 */
export function xspfToM3u(xml, baseUrl) {
  const { title, tracks } = parseXspf(xml, baseUrl);
  const lines = ["#EXTM3U"];

  if (title) {
    lines.push(`#PLAYLIST:${sanitizeM3uText(title)}`);
  }

  for (const track of tracks) {
    const durationSec =
      track.durationMs !== null ? Math.round(track.durationMs / 1000) : -1;

    let displayTitle = "";
    if (track.creator && track.title) {
      displayTitle = `${track.creator} - ${track.title}`;
    } else if (track.title) {
      displayTitle = track.title;
    } else if (track.creator) {
      displayTitle = track.creator;
    }

    if (displayTitle) {
      lines.push(`#EXTINF:${durationSec},${sanitizeM3uText(displayTitle)}`);
    } else if (durationSec >= 0) {
      lines.push(`#EXTINF:${durationSec},`);
    }

    lines.push(track.location);
  }

  return {
    m3u: `${lines.join("\n")}\n`,
    title,
    trackCount: tracks.length,
    tracks,
  };
}

/**
 * Compute a deterministic 32-bit FNV-1a hex hash for naming temp files
 * without exposing source URLs or tokens in filenames.
 *
 * @param {string} input
 * @returns {string}
 */
export function hashString(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
