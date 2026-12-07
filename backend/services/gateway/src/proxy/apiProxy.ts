import proxy from "express-http-proxy";
import { logger } from "../logger.js";
import { appendForwardedFor } from "./forwardedFor.js";

/**
 * Pass-through proxy factory for services that own their full public path
 * (e.g. auth-service serves /api/auth/*, email-service serves /api/email/*).
 * The path is forwarded unchanged; upstream failures become 502 JSON.
 */
export function apiProxy(target: string, serviceName: string) {
  return proxy(target, {
    // Express strips the mount path from req.url; forward the original URL
    // so upstream services receive their full public path (/api/auth/*).
    proxyReqPathResolver: (req: any) => req.originalUrl,
    // Upstream services set trust proxy: give them the real client IP.
    proxyReqOptDecorator: appendForwardedFor,
    proxyErrorHandler: (err: any, res: any, next: any) => {
      logger.error(`${serviceName} proxy error: ${err instanceof Error ? err.message : String(err)}`);
      if (!res.headersSent) {
        res.status(502).json({ error: `${serviceName} unavailable` });
      } else {
        next(err);
      }
    },
  });
}
