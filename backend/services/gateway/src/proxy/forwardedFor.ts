/**
 * Append the direct client IP to X-Forwarded-For on proxied requests, so
 * upstream services (which set trust proxy) see the real client IP.
 * Any value already present (e.g. from a load balancer in front of the
 * gateway) is kept and the new hop appended, never replaced.
 * Used as the proxyReqOptDecorator of every express-http-proxy proxy.
 */
export function appendForwardedFor(proxyReqOpts: any, srcReq: any): any {
  const headers = srcReq && srcReq.headers ? srcReq.headers : {};
  const prior = headers["x-forwarded-for"];
  const priorValue = Array.isArray(prior) ? prior.join(", ") : prior;
  const clientIp =
    (srcReq && typeof srcReq.ip === "string" && srcReq.ip) ||
    (srcReq && srcReq.socket && srcReq.socket.remoteAddress) ||
    "";
  const parts: string[] = [];
  if (typeof priorValue === "string" && priorValue.length > 0) parts.push(priorValue);
  if (typeof clientIp === "string" && clientIp.length > 0) parts.push(clientIp);
  if (parts.length === 0) return proxyReqOpts;
  const out = proxyReqOpts || {};
  out.headers = out.headers || {};
  out.headers["x-forwarded-for"] = parts.join(", ");
  return out;
}
