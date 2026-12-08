/**
 * Bidirectional HMAC-SHA256 webhook signing & verification using Web Crypto API.
 * Includes a 5-minute replay window on the X-LendLoop-Timestamp header.
 */

const REPLAY_WINDOW_SECONDS = 300; // 5 minutes

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Constant-time string comparison to prevent timing side-channel attacks.
 */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signPayload(
  secret: string,
  timestamp: string,
  rawBody: string
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const message = `${timestamp}.${rawBody}`;
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return `sha256=${toHex(sig)}`;
}

export async function verifyIncomingRequest(
  request: Request,
  rawBody: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!secret) {
    return {
      ok: false,
      status: 500,
      error: "Server misconfiguration: N8N_WEBHOOK_SECRET is not set.",
    };
  }

  const timestamp = request.headers.get("x-lendloop-timestamp");
  const signature = request.headers.get("x-lendloop-signature");

  if (!timestamp || !signature) {
    return {
      ok: false,
      status: 401,
      error: "Missing X-LendLoop-Timestamp or X-LendLoop-Signature header.",
    };
  }

  const parsedTs = Number(timestamp);
  if (!Number.isFinite(parsedTs)) {
    return { ok: false, status: 401, error: "Invalid timestamp header." };
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - parsedTs) > REPLAY_WINDOW_SECONDS) {
    return {
      ok: false,
      status: 401,
      error: "Request timestamp outside allowed replay window.",
    };
  }

  const expected = await signPayload(secret, timestamp, rawBody);
  if (!timingSafeEqualHex(signature.toLowerCase(), expected.toLowerCase())) {
    return { ok: false, status: 401, error: "Invalid HMAC signature." };
  }

  return { ok: true };
}
