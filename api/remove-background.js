const MAX_BASE64_CHARS = 3_300_000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 5;
const recentRequests = globalThis.__pixelPassRecentRequests || (globalThis.__pixelPassRecentRequests = new Map());

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST to process a photo." });
  }

  const apiKey = process.env.LEONARDO_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      code: "BACKGROUND_SERVICE_NOT_CONFIGURED",
      error: "Server background removal is not configured yet. An account owner must add LEONARDO_API_KEY in the Vercel project settings."
    });
  }

  const forwarded = req.headers["x-forwarded-for"];
  const clientIp = String(Array.isArray(forwarded) ? forwarded[0] : forwarded || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  const now = Date.now();
  for (const [ip, bucket] of recentRequests) {
    if (bucket.resetAt <= now) recentRequests.delete(ip);
  }
  const bucket = recentRequests.get(clientIp);
  if (bucket && bucket.count >= RATE_MAX && bucket.resetAt > now) {
    res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
    return res.status(429).json({ error: "Too many photo attempts from this connection. Please wait a few minutes before trying again." });
  }
  if (!bucket || bucket.resetAt <= now) {
    recentRequests.set(clientIp, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    bucket.count += 1;
  }

  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
    const mimeType = typeof body.mimeType === "string" ? body.mimeType : "image/jpeg";

    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      return res.status(415).json({ error: "Please upload a JPG, PNG or WebP photo." });
    }
    if (!imageBase64 || imageBase64.length > MAX_BASE64_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
      return res.status(413).json({ error: "The compressed photo is too large. Choose a smaller image and try again." });
    }

    const upstreamController = new AbortController();
    const timeout = setTimeout(() => upstreamController.abort(), 55_000);

    let upstream;
    try {
      upstream = await fetch("https://cloud.leonardo.ai/api/rest/v2/generationssync", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          model: "remove-bg",
          public: false,
          ephemeral: true,
          parameters: {
            size: "auto",
            type: "person",
            format: "png",
            semitransparency: true,
            guidances: {
              image_reference: [{
                image: {
                  type: "BASE64",
                  data: imageBase64
                }
              }]
            }
          }
        }),
        signal: upstreamController.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    const payload = await upstream.json().catch(() => ({}));
    const providerError = payload?.errors?.[0]?.message || payload?.message;

    if (!upstream.ok || (Array.isArray(payload?.errors) && payload.errors.length)) {
      const status = upstream.status === 429 ? 429 : 502;
      return res.status(status).json({
        code: "BACKGROUND_PROVIDER_ERROR",
        error: providerError || "The background-removal service could not process this photo. Please try again."
      });
    }

    const result = payload?.generateSync?.results?.[0];
    if (!result?.url) {
      return res.status(422).json({
        code: "NO_CUTOUT_RETURNED",
        error: "The service did not return a transparent cutout for this photo. Please try a clearer image."
      });
    }

    const imageResponse = await fetch(result.url, { headers: { "Accept": "image/png" } });
    if (!imageResponse.ok) {
      return res.status(502).json({ error: "The transparent PNG could not be retrieved. Please try again." });
    }

    const imageBytes = Buffer.from(await imageResponse.arrayBuffer());
    if (!imageBytes.length || imageBytes.length > 12 * 1024 * 1024) {
      return res.status(502).json({ error: "The returned PNG is too large to deliver safely. Please try a smaller photo." });
    }

    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Length", String(imageBytes.length));
    res.setHeader("X-PixelPass-Processing", "server");
    return res.status(200).send(imageBytes);
  } catch (error) {
    const message = String(error?.message || "");
    if (error?.name === "AbortError") {
      return res.status(504).json({ error: "Background removal took too long. Please try again." });
    }
    console.error("PixelPass server background removal failed:", message);
    return res.status(500).json({ error: "PixelPass could not complete background removal. Please retry." });
  }
};

module.exports.config = {
  api: {
    bodyParser: {
      sizeLimit: "4mb"
    }
  }
};
