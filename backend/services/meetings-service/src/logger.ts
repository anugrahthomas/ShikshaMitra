import winston from "winston";
import { config } from "./config.js";

/** Structured console logger. morgan pipes HTTP access logs through `http`. */
export const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(
      ({ timestamp, level, message }) => `${timestamp} [meetings-service] ${level}: ${message}`,
    ),
  ),
  transports: [new winston.transports.Console()],
});
