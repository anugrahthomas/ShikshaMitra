import proxy from "express-http-proxy";
import { config } from "../config.js";
import { logger } from "../logger.js";

/**
 * HTTP proxy for the media-service.
 *   GET /api/media/health  →  GET {MEDIA_SERVICE_URL}/health
 * The /api/media prefix is stripped before forwarding.
 */
export const mediaProxy = proxy(config.mediaServiceUrl, {
  proxyReqPathResolver: (req: any) => req.originalUrl.replace(/^\/api\/media/, "") || "/",
  proxyErrorHandler: (err: any, res: any, next: any) => {
    logger.error(`media proxy error: ${err instanceof Error ? err.message : String(err)}`);
    if (!res.headersSent) {
      res.status(502).json({ error: "media-service unavailable" });
    } else {
      next(err);
    }
  },
});
