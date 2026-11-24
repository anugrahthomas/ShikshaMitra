function stamp(): string {
  return new Date().toISOString();
}

export const logger = {
  info: (...args: unknown[]) => console.log(`[${stamp()}] [media]`, ...args),
  warn: (...args: unknown[]) => console.warn(`[${stamp()}] [media] WARN`, ...args),
  error: (...args: unknown[]) => console.error(`[${stamp()}] [media] ERROR`, ...args),
};
