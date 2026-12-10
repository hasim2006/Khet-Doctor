export interface ValidatedCropRequest {
  imageBase64: string;
  mimeType: string;
  language?: string;
  context?: string;
  isFollowUp?: boolean;
  previousAnswers?: unknown;
}

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export const MAX_IMAGE_BASE64_LENGTH = 12 * 1024 * 1024;

export function validateAnalyzePayload(
  rawBody: unknown
): { ok: true; data: ValidatedCropRequest; status?: undefined; error?: undefined } | { ok: false; status: 400 | 413; error: string; data?: undefined } {
  if (!rawBody || typeof rawBody !== "object") {
    return { ok: false, status: 400, error: "Request body must be a valid JSON object." };
  }

  const body = rawBody as Record<string, unknown>;
  const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
  if (!imageBase64) {
    return { ok: false, status: 400, error: "No image provided. Please take or upload a crop photo." };
  }
  if (imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    return { ok: false, status: 413, error: "Image payload exceeds maximum 12MB base64 limit." };
  }

  const rawMime = typeof body.mimeType === "string" && body.mimeType.trim()
    ? body.mimeType.trim().toLowerCase()
    : "image/jpeg";
  if (!ALLOWED_MIME_TYPES.has(rawMime)) {
    return { ok: false, status: 400, error: `Unsupported image MIME type: ${rawMime}` };
  }

  const language = typeof body.language === "string" ? body.language.trim().slice(0, 32) : undefined;
  const context = typeof body.context === "string" ? body.context.trim().slice(0, 1000) : undefined;
  const isFollowUp = Boolean(body.isFollowUp);

  return {
    ok: true,
    data: {
      imageBase64,
      mimeType: rawMime === "image/jpg" ? "image/jpeg" : rawMime,
      language,
      context,
      isFollowUp,
      previousAnswers: body.previousAnswers,
    },
  };
}

export function resolveCorsHeaders(requestOrigin?: string, configuredOriginsEnv = process.env.ALLOWED_ORIGINS || ""): Record<string, string> {
  const allowList = configuredOriginsEnv
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-gemini-api-key",
    Vary: "Origin",
  };

  if (requestOrigin && allowList.includes(requestOrigin)) {
    headers["Access-Control-Allow-Origin"] = requestOrigin;
    headers["Access-Control-Allow-Credentials"] = "true";
  } else if (allowList.length === 0) {
    headers["Access-Control-Allow-Origin"] = "http://localhost:3000";
  }

  return headers;
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(maxRequests = 20, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  public check(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const cutoff = now - this.windowMs;
    const recent = (this.buckets.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= this.maxRequests) {
      const oldest = recent[0] ?? now;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)),
      };
    }
    recent.push(now);
    this.buckets.set(key, recent);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
