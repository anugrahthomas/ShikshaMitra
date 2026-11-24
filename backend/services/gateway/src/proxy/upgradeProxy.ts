import net from "node:net";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { config } from "../config.js";
import { logger } from "../logger.js";

const target = new URL(config.mediaServiceUrl);
const targetPort = Number(target.port) || 80;

/**
 * Socket.IO (websocket transport) connects via an HTTP Upgrade request,
 * which never reaches Express middleware — express-http-proxy can't see it.
 * Proxy the upgrade at the TCP level so signaling also sits behind the
 * gateway: the frontend points VITE_MEDIA_URL at the gateway and the
 * handshake is forwarded byte-for-byte to the media-service.
 */
export function handleUpgrade(
  req: IncomingMessage,
  clientSocket: Duplex,
  head: Buffer,
): void {
  const targetSocket = net.connect(targetPort, target.hostname);

  targetSocket.on("connect", () => {
    let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const v of value) raw += `${name}: ${v}\r\n`;
      } else {
        raw += `${name}: ${value}\r\n`;
      }
    }
    raw += "\r\n";
    targetSocket.write(raw);
    if (head.length > 0) targetSocket.write(head);
    clientSocket.pipe(targetSocket);
    targetSocket.pipe(clientSocket);
  });

  const destroy = (where: string) => (err?: Error) => {
    if (err) logger.warn(`upgrade proxy (${where}): ${err.message}`);
    clientSocket.destroy();
    targetSocket.destroy();
  };
  clientSocket.on("error", destroy("client"));
  targetSocket.on("error", destroy("target"));
  clientSocket.on("close", () => targetSocket.destroy());
  targetSocket.on("close", () => clientSocket.destroy());
}
