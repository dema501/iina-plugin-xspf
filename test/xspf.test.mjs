import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  decodeXmlEntities,
  hashString,
  looksLikeXspfContent,
  looksLikeXspfUrl,
  parseXspf,
  redactUrl,
  resolveTrackLocation,
  xspfToM3u,
} from "../src/xspf.js";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sampleXml = readFileSync(resolve(rootDir, "examples/sample.xspf"), "utf8");

test("decodeXmlEntities decodes named and numeric entities safely", () => {
  assert.equal(
    decodeXmlEntities("Setup &amp; Update &lt;Rust&gt; &#39;ok&#39; &#x21;"),
    "Setup & Update <Rust> 'ok' !"
  );
  // Ensure &amp;lt; is decoded once to &lt;, not double-decoded to <
  assert.equal(decodeXmlEntities("&amp;lt;"), "&lt;");
});

test("redactUrl redacts oauth_token, u, and other sensitive query params", () => {
  const url =
    "https://api.example.com/v2/files/42/xspf?u=SECRET_SIG%3D%3D&oauth_token=MY_REAL_TOKEN&foo=bar#frag";
  const redacted = redactUrl(url);
  assert.equal(
    redacted,
    "https://api.example.com/v2/files/42/xspf?u=REDACTED&oauth_token=REDACTED&foo=bar#frag"
  );
  assert.ok(!redacted.includes("MY_REAL_TOKEN"));
  assert.ok(!redacted.includes("SECRET_SIG"));

  const withAuth = "https://alice:supersecret@example.com/playlist.xspf?access_token=abc123";
  const redactedAuth = redactUrl(withAuth);
  assert.equal(
    redactedAuth,
    "https://***@example.com/playlist.xspf?access_token=REDACTED"
  );
  assert.ok(!redactedAuth.includes("supersecret"));
  assert.ok(!redactedAuth.includes("abc123"));
});

test("looksLikeXspfUrl matches .xspf files, /xspf endpoints, and format=xspf", () => {
  assert.equal(looksLikeXspfUrl("https://example.com/playlist.xspf"), true);
  assert.equal(
    looksLikeXspfUrl("https://example.com/playlist.XSPF?oauth_token=REDACTED"),
    true
  );
  assert.equal(
    looksLikeXspfUrl("https://api.example.com/v2/files/123/xspf?oauth_token=REDACTED"),
    true
  );
  assert.equal(
    looksLikeXspfUrl("https://example.com/feed?format=xspf&id=1"),
    true
  );
  assert.equal(looksLikeXspfUrl("/Users/alice/Downloads/playlist.xspf"), true);
  assert.equal(looksLikeXspfUrl("file:///Users/alice/Downloads/playlist.xspf"), true);

  assert.equal(looksLikeXspfUrl("https://example.com/video.mp4"), false);
  assert.equal(looksLikeXspfUrl("https://example.com/stream.m3u8"), false);
});

test("looksLikeXspfContent detects XSPF XML", () => {
  assert.equal(looksLikeXspfContent(sampleXml), true);
  assert.equal(looksLikeXspfContent("#EXTM3U\nhttps://example.com/a.mp4"), false);
  assert.equal(looksLikeXspfContent("<html><body>Hello</body></html>"), false);
});

test("parseXspf & xspfToM3u parse sample.xspf with decoded URLs and titles", () => {
  const parsed = parseXspf(sampleXml, "https://api.example.com/v2/files/1000/xspf");
  assert.equal(parsed.tracks.length, 3);
  assert.equal(
    parsed.tracks[0].location,
    "https://cdn.example.com/download/1001?u=EXAMPLE_SIGNATURE_1%3D%3D&oauth_token=EXAMPLE_OAUTH_TOKEN"
  );
  assert.equal(parsed.tracks[1].title, "1.1 - Setup & Configuration.mp4");
  assert.equal(parsed.tracks[2].title, "1.2 - World’s Simplest Demo.mp4");

  const { m3u, trackCount } = xspfToM3u(sampleXml);
  assert.equal(trackCount, 3);
  assert.ok(m3u.startsWith("#EXTM3U\n"));
  assert.ok(m3u.includes("#EXTINF:-1,1.1 - Setup & Configuration.mp4\n"));
  assert.ok(
    m3u.includes(
      "https://cdn.example.com/download/1002?u=EXAMPLE_SIGNATURE_2%3D%3D&oauth_token=EXAMPLE_OAUTH_TOKEN\n"
    )
  );
});

test("parseXspf handles CDATA, duration, creator, comments, and relative paths", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <playlist version="1" xmlns="http://xspf.org/ns/0/">
    <title>My Demo Playlist</title>
    <!-- <track><location>https://ignored.example.com/nope.mp4</location></track> -->
    <trackList>
      <track>
        <location><![CDATA[media/ep1.mp4?a=1&b=2]]></location>
        <creator>Jane Doe</creator>
        <title>Episode 1</title>
        <duration>125400</duration>
      </track>
    </trackList>
  </playlist>`;

  const { m3u, title, trackCount } = xspfToM3u(
    xml,
    "https://example.com/playlists/show.xspf"
  );
  assert.equal(title, "My Demo Playlist");
  assert.equal(trackCount, 1);
  assert.ok(m3u.includes("#PLAYLIST:My Demo Playlist\n"));
  assert.ok(m3u.includes("#EXTINF:125,Jane Doe - Episode 1\n"));
  assert.ok(m3u.includes("https://example.com/playlists/media/ep1.mp4?a=1&b=2\n"));
});

test("resolveTrackLocation resolves relative local and remote paths", () => {
  assert.equal(
    resolveTrackLocation("clips/a.mp4", "/Users/alice/Videos/list.xspf"),
    "/Users/alice/Videos/clips/a.mp4"
  );
  assert.equal(
    resolveTrackLocation("/stream/1.mp4", "https://example.com/dir/list.xspf"),
    "https://example.com/stream/1.mp4"
  );
});

test("hashString produces deterministic 8-char hex hashes without leaking input", () => {
  const h1 = hashString("https://example.com/xspf?oauth_token=SECRET");
  const h2 = hashString("https://example.com/xspf?oauth_token=SECRET");
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{8}$/);
  assert.ok(!h1.includes("SECRET"));
});
