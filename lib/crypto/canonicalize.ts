const MAX_DEFAULT_DEPTH = 32;
const MAX_DEFAULT_UTF8_BYTES = 1024 * 1024;
const FORBIDDEN_KEYS = new Set(["__proto__"]);

export class CanonicalizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CanonicalizationError";
  }
}

export class CanonicalizationByteLimitError extends CanonicalizationError {
  constructor(maxBytes: number) {
    super(`Canonicalized JSON exceeds maximum allowed byte length (${maxBytes} bytes)`);
    this.name = "CanonicalizationByteLimitError";
  }
}

export interface CanonicalizeOptions {
  maxDepth?: number;
  maxBytes?: number;
}

interface ByteBudget {
  usedBytes: number;
  maxBytes: number;
}

function addBytes(budget: ByteBudget, fragment: string): void {
  budget.usedBytes += Buffer.byteLength(fragment, "utf8");
  if (budget.usedBytes > budget.maxBytes) {
    throw new CanonicalizationByteLimitError(budget.maxBytes);
  }
}

/**
 * Compares two strings strictly by UTF-16 code units (RFC 8785 section 3.2.3),
 * avoiding locale collation and UTF-8/code-point ordering differences above U+FFFF.
 */
export function compareUtf16CodeUnits(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  for (let i = 0; i < limit; i += 1) {
    const diff = a.charCodeAt(i) - b.charCodeAt(i);
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

function serializeCanonicalString(value: string): string {
  let out = "\"";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);

    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= value.length) {
        throw new CanonicalizationError("String contains an unpaired high surrogate");
      }
      const low = value.charCodeAt(i + 1);
      if (low < 0xdc00 || low > 0xdfff) {
        throw new CanonicalizationError("String contains an unpaired high surrogate");
      }
      out += value[i] + value[i + 1];
      i += 1;
      continue;
    }

    if (code >= 0xdc00 && code <= 0xdfff) {
      throw new CanonicalizationError("String contains an unpaired low surrogate");
    }

    switch (code) {
      case 0x08:
        out += "\\b";
        break;
      case 0x09:
        out += "\\t";
        break;
      case 0x0a:
        out += "\\n";
        break;
      case 0x0c:
        out += "\\f";
        break;
      case 0x0d:
        out += "\\r";
        break;
      case 0x22:
        out += "\\\"";
        break;
      case 0x5c:
        out += "\\\\";
        break;
      default:
        if (code < 0x20) {
          out += `\\u00${code.toString(16).padStart(2, "0")}`;
        } else {
          out += value[i];
        }
    }
  }
  out += "\"";
  return out;
}

function serializeCanonicalNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new CanonicalizationError("Non-finite numbers are not valid in JSON");
  }
  if (Object.is(value, -0) || value === 0) {
    return "0";
  }
  return value.toString();
}

function serializeValue(
  value: unknown,
  depth: number,
  maxDepth: number,
  ancestors: Set<object>,
  budget: ByteBudget,
): string {
  if (value === null) {
    addBytes(budget, "null");
    return "null";
  }

  switch (typeof value) {
    case "boolean": {
      const lit = value ? "true" : "false";
      addBytes(budget, lit);
      return lit;
    }
    case "number": {
      const num = serializeCanonicalNumber(value);
      addBytes(budget, num);
      return num;
    }
    case "string": {
      const str = serializeCanonicalString(value);
      addBytes(budget, str);
      return str;
    }
    case "object":
      break;
    default:
      throw new CanonicalizationError(`Unsupported value type "${typeof value}" in JSON canonicalization`);
  }

  const obj = value as object;
  if (depth > maxDepth) {
    throw new CanonicalizationError("Maximum JSON nesting depth exceeded");
  }
  if (ancestors.has(obj)) {
    throw new CanonicalizationError("Circular object reference is not valid in JSON");
  }

  if (Array.isArray(obj)) {
    ancestors.add(obj);
    try {
      addBytes(budget, "[]");
      const items: string[] = [];
      for (let i = 0; i < obj.length; i += 1) {
        if (!Object.prototype.hasOwnProperty.call(obj, i)) {
          throw new CanonicalizationError("Sparse arrays are not valid in JSON");
        }
        if (i > 0) addBytes(budget, ",");
        items.push(serializeValue(obj[i], depth + 1, maxDepth, ancestors, budget));
      }
      return `[${items.join(",")}]`;
    } finally {
      ancestors.delete(obj);
    }
  }

  const proto = Object.getPrototypeOf(obj);
  if (proto !== Object.prototype && proto !== null) {
    throw new CanonicalizationError("Only plain JSON objects are permitted");
  }

  if (Object.getOwnPropertySymbols(obj).length > 0) {
    throw new CanonicalizationError("Symbol properties are not permitted");
  }

  const keys = Object.keys(obj);
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new CanonicalizationError(`Forbidden property key "${key}"`);
    }
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || !("value" in desc)) {
      throw new CanonicalizationError(`Accessor property "${key}" is not permitted`);
    }
    serializeCanonicalString(key);
  }
  keys.sort(compareUtf16CodeUnits);

  ancestors.add(obj);
  try {
    addBytes(budget, "{}");
    const entries: string[] = [];
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      if (!desc || !("value" in desc)) {
        throw new CanonicalizationError(`Accessor property "${key}" is not permitted`);
      }
      const propValue = desc.value;
      if (propValue === undefined) {
        throw new CanonicalizationError(`Property "${key}" has undefined value`);
      }
      const serializedKey = serializeCanonicalString(key);
      addBytes(budget, `${i > 0 ? "," : ""}${serializedKey}:`);
      entries.push(`${serializedKey}:${serializeValue(propValue, depth + 1, maxDepth, ancestors, budget)}`);
    }
    return `{${entries.join(",")}}`;
  } finally {
    ancestors.delete(obj);
  }
}

/**
 * Serializes a validated JSON value according to RFC 8785 (JCS).
 * Preserves Unicode code points without normalization and rejects non-JSON constructs.
 */
export function canonicalizeJson(value: unknown, options: CanonicalizeOptions = {}): string {
  const maxDepth = options.maxDepth ?? MAX_DEFAULT_DEPTH;
  const maxBytes = options.maxBytes ?? MAX_DEFAULT_UTF8_BYTES;
  const budget: ByteBudget = { usedBytes: 0, maxBytes };
  return serializeValue(value, 0, maxDepth, new Set(), budget);
}

export function canonicalizeToUtf8Bytes(value: unknown, options: CanonicalizeOptions = {}): Uint8Array {
  const text = canonicalizeJson(value, options);
  return Buffer.from(text, "utf8");
}
