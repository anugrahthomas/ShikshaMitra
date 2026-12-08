import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import fs from "node:fs";

// HTTPS only when the certs exist — a missing cert must never crash `vite dev`.
// Generate trusted local certs with:
//   brew install mkcert && mkcert -install
//   mkcert -cert-file certs/cert.pem -key-file certs/key.pem 192.168.0.103 localhost 127.0.0.1
const certKey = "./certs/key.pem";
const certCrt = "./certs/cert.pem";
const httpsOptions =
  fs.existsSync(certKey) && fs.existsSync(certCrt)
    ? { key: fs.readFileSync(certKey), cert: fs.readFileSync(certCrt) }
    : undefined;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    ...(httpsOptions ? { https: httpsOptions } : {}),
  },
});