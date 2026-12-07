import proxy from "express-http-proxy";
import { config } from "../config.js";
import { logger } from "../logger.js";
import { appendForwardedFor } from "./forwardedFor.js";

/**
 * HTTP proxy for the Socket.IO polling transport. (Websocket upgrades are
 * handled separately at TCP level — see upgradeProxy.ts.) The path is
 * forwarded unchanged: /socket.io/?EIO=4… → media-service as-is.
 * Not rate-limited: polling holds long-lived requests per socket.
 */
export const socketIoProxy = proxy(config.mediaServiceUrl, {
  proxyReqPathResolver: (req: any) => req.originalUrl,
  // Upstream services set trust proxy: give them the real client IP.
  proxyReqOptDecorator: appendForwardedFor,
  proxyErrorHandler: (err: any, res: any, next: any) => {
    logger.error(`socket.io proxy error: ${err instanceof Error ? err.message : String(err)}`);
    if (!res.headersSent) {
      res.status(502).json({ error: "media-service unavailable" });
    } else {
      next(err);
    }
  },
});
