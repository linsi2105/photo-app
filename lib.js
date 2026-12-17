// Pure logic, no DOM: tested in tests/photo-app.test.js

export const MAX_PIXELS = 16_777_216; // iOS Safari blanks canvases above this

// Output size: fit the long edge into maxEdge (0 = keep), and always under MAX_PIXELS.
export function fitSize(w, h, maxEdge = 0) {
  let s = maxEdge > 0 ? Math.min(1, maxEdge / Math.max(w, h)) : 1;
  s = Math.min(s, Math.sqrt(MAX_PIXELS / (w * h)));
  return { w: Math.max(1, Math.floor(w * s)), h: Math.max(1, Math.floor(h * s)) };
}

// Slider 1–100 → toBlob quality 0.01–1
export const toQuality = pct => Math.min(100, Math.max(1, Math.round(Number(pct) || 80))) / 100;

export const jpgName = name => (name.replace(/\.[^./\\]+$/, '') || 'photo') + '.jpg';

export const isHeic = file => /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

// Body for Drive's uploadType=multipart: JSON metadata part + file part.
export function multipartBody(meta, blob, boundary) {
  boundary = boundary.toLowerCase(); // Blob lowercases its type, so the header and body must agree
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`;
  return new Blob([head, blob, `\r\n--${boundary}--`], { type: `multipart/related; boundary=${boundary}` });
}

// Google OAuth implicit-flow redirect: '#access_token=…&state=…&expires_in=3600'
export function parseTokenHash(hash, expectedState, now = Date.now()) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  if (!p.get('access_token') || !expectedState || p.get('state') !== expectedState) return null;
  return { token: p.get('access_token'), expires: now + (Number(p.get('expires_in')) || 3600) * 1000 };
}
