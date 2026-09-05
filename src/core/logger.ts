/**
 * Sanitized logging utility.
 * Enforces centralized logging and redacts sensitive PII/health data.
 * Aligned with Rules.md §1 and §4.
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogContext {
  [key: string]: unknown;
}

const SENSITIVE_KEYS = [
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'secret',
  'vitals',
  'symptoms',
  'prescription',
  'demographics',
  'contactNumber',
  'phone',
  'abhaId',
];

/**
 * Recursively sanitize context objects to scrub PII and health information.
 */
function sanitize(obj: unknown, depth = 0): unknown {
  if (depth > 4) return '[MaxDepthReached]';
  if (!obj || typeof obj !== 'object') return obj;

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitize(item, depth + 1));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.some((sensitive) => key.toLowerCase().includes(sensitive.toLowerCase()))) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitize(value, depth + 1);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

function output(level: LogLevel, tag: string, message: string, context?: LogContext): void {
  const timestamp = new Date().toISOString();
  const sanitizedContext = context ? sanitize(context) : undefined;
  const prefix = `[${timestamp}] [${level.toUpperCase()}] [${tag}]`;

  const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';
  if (isDev) {
    // In development mode, route through standard console methods with sanitized context
    if (level === 'error') {
      console.error(prefix, message, sanitizedContext ?? '');
    } else if (level === 'warn') {
      console.warn(prefix, message, sanitizedContext ?? '');
    } else if (level === 'info') {
      console.info(prefix, message, sanitizedContext ?? '');
    } else {
      console.debug(prefix, message, sanitizedContext ?? '');
    }
  }
}

/**
 * Centralized logger instance for application modules.
 */
export const logger = {
  debug(tag: string, message: string, context?: LogContext): void {
    output('debug', tag, message, context);
  },
  info(tag: string, message: string, context?: LogContext): void {
    output('info', tag, message, context);
  },
  warn(tag: string, message: string, context?: LogContext): void {
    output('warn', tag, message, context);
  },
  error(tag: string, message: string, context?: LogContext): void {
    output('error', tag, message, context);
  },
};
