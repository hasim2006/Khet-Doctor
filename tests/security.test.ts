import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_IMAGE_BASE64_LENGTH,
  resolveCorsHeaders,
  SlidingWindowRateLimiter,
  validateAnalyzePayload,
} from "../server/security.js";

describe("Khet-Doctor API Security Controls", () => {
  it("rejects missing images and disallowed MIME types with 400", () => {
    const missing = validateAnalyzePayload({});
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.status, 400);

    const badMime = validateAnalyzePayload({
      imageBase64: "abc123",
      mimeType: "text/html",
    });
    assert.equal(badMime.ok, false);
    if (!badMime.ok) assert.equal(badMime.status, 400);
  });

  it("rejects oversized base64 payloads with 413", () => {
    const oversized = validateAnalyzePayload({
      imageBase64: "a".repeat(MAX_IMAGE_BASE64_LENGTH + 1),
      mimeType: "image/jpeg",
    });
    assert.equal(oversized.ok, false);
    if (!oversized.ok) assert.equal(oversized.status, 413);
  });

  it("never combines wildcard origin with Access-Control-Allow-Credentials", () => {
    const unconfigured = resolveCorsHeaders("https://evil.example", "");
    assert.notEqual(unconfigured["Access-Control-Allow-Origin"], "*");
    assert.equal(unconfigured["Access-Control-Allow-Credentials"], undefined);

    const allowed = resolveCorsHeaders("https://khet-doctor.app", "https://khet-doctor.app");
    assert.equal(allowed["Access-Control-Allow-Origin"], "https://khet-doctor.app");
    assert.equal(allowed["Access-Control-Allow-Credentials"], "true");

    const blocked = resolveCorsHeaders("https://evil.example", "https://khet-doctor.app");
    assert.equal(blocked["Access-Control-Allow-Origin"], undefined);
  });

  it("enforces sliding-window per-client rate limiting", () => {
    const limiter = new SlidingWindowRateLimiter(2, 60_000);
    assert.equal(limiter.check("1.2.3.4", 1000).allowed, true);
    assert.equal(limiter.check("1.2.3.4", 2000).allowed, true);
    const third = limiter.check("1.2.3.4", 3000);
    assert.equal(third.allowed, false);
    assert.ok(third.retryAfterSeconds > 0);
  });
});
