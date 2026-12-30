import pino from "pino";

const isDev = process.env.NODE_ENV === "development";

// Never write credentials to logs — pino-http logs every request's headers,
// which include the admin's bearer token and refresh-token cookie.
const redact = {
  paths: [
    "req.headers.authorization",
    "req.headers.cookie",
    'res.headers["set-cookie"]',
  ],
  censor: "[REDACTED]",
};

const logger = pino(
  isDev
    ? {
        redact,
        transport: {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:standard",
            ignore: "pid,hostname",
          },
        },
      }
    : {
        redact,
        level: "info",
      }
);

export default logger;
