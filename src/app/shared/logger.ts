/* eslint-disable no-console */

type Level = "info" | "warn" | "error";

const write = (level: Level, message: string, meta?: unknown) => {
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}`;
  if (meta === undefined) console[level](line);
  else console[level](line, meta);
};

export const logger = {
  info: (message: string, meta?: unknown) => write("info", message, meta),
  warn: (message: string, meta?: unknown) => write("warn", message, meta),
  error: (message: string, meta?: unknown) => write("error", message, meta),
};
