// Minimal CBOR (RFC 8949) codec covering what the Beszel hub and agent exchange.
//
// The hub decodes with fxamacker/cbor into Go structs tagged `keyasint`, so struct
// maps must use integer keys. Use a JS `Map` with number keys for those; plain
// objects encode with string keys (Go maps like map[string]float64).
// Integers encode as CBOR integers, other numbers as float64. Go accepts an
// integer for a float field but rejects a float for an integer field, so callers
// must round values that land in integer fields.

export class Encoder {
  private buf = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  private pos = 0;

  private ensure(n: number) {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  private head(major: number, value: number | bigint) {
    const v = typeof value === "bigint" ? value : BigInt(value);
    const m = major << 5;
    this.ensure(9);
    if (v < 24n) {
      this.buf[this.pos++] = m | Number(v);
    } else if (v < 0x100n) {
      this.buf[this.pos++] = m | 24;
      this.buf[this.pos++] = Number(v);
    } else if (v < 0x10000n) {
      this.buf[this.pos++] = m | 25;
      this.view.setUint16(this.pos, Number(v));
      this.pos += 2;
    } else if (v < 0x100000000n) {
      this.buf[this.pos++] = m | 26;
      this.view.setUint32(this.pos, Number(v));
      this.pos += 4;
    } else {
      this.buf[this.pos++] = m | 27;
      this.view.setBigUint64(this.pos, v);
      this.pos += 8;
    }
  }

  write(value: unknown): void {
    if (value === null || value === undefined) {
      this.ensure(1);
      this.buf[this.pos++] = 0xf6;
      return;
    }
    switch (typeof value) {
      case "boolean":
        this.ensure(1);
        this.buf[this.pos++] = value ? 0xf5 : 0xf4;
        return;
      case "bigint":
        if (value >= 0n) this.head(0, value);
        else this.head(1, -1n - value);
        return;
      case "number":
        if (Number.isInteger(value) && Number.isSafeInteger(value)) {
          if (value >= 0) this.head(0, value);
          else this.head(1, -1 - value);
        } else {
          this.ensure(9);
          this.buf[this.pos++] = 0xfb;
          this.view.setFloat64(this.pos, value);
          this.pos += 8;
        }
        return;
      case "string": {
        const bytes = new TextEncoder().encode(value);
        this.head(3, bytes.length);
        this.ensure(bytes.length);
        this.buf.set(bytes, this.pos);
        this.pos += bytes.length;
        return;
      }
    }
    if (value instanceof Uint8Array) {
      this.head(2, value.length);
      this.ensure(value.length);
      this.buf.set(value, this.pos);
      this.pos += value.length;
      return;
    }
    if (Array.isArray(value)) {
      this.head(4, value.length);
      for (const item of value) this.write(item);
      return;
    }
    if (value instanceof Map) {
      const entries = [...value.entries()].filter(([, v]) => v !== undefined);
      this.head(5, entries.length);
      for (const [k, v] of entries) {
        this.write(k);
        this.write(v);
      }
      return;
    }
    if (typeof value === "object") {
      const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
      this.head(5, entries.length);
      for (const [k, v] of entries) {
        this.write(k);
        this.write(v);
      }
      return;
    }
    throw new Error(`cannot CBOR-encode ${typeof value}`);
  }

  bytes(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

export function encode(value: unknown): Uint8Array {
  const e = new Encoder();
  e.write(value);
  return e.bytes();
}

/** Decodes maps into `Map` so integer keys survive. */
export function decode(data: Uint8Array): unknown {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 0;

  const readArg = (info: number): number | bigint => {
    if (info < 24) return info;
    if (info === 24) return data[pos++];
    if (info === 25) {
      const v = view.getUint16(pos);
      pos += 2;
      return v;
    }
    if (info === 26) {
      const v = view.getUint32(pos);
      pos += 4;
      return v;
    }
    if (info === 27) {
      const v = view.getBigUint64(pos);
      pos += 8;
      return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
    }
    throw new Error(`unsupported CBOR length info ${info}`);
  };

  const halfToFloat = (h: number) => {
    const exp = (h >> 10) & 0x1f;
    const mant = h & 0x3ff;
    const sign = h & 0x8000 ? -1 : 1;
    if (exp === 0) return sign * 2 ** -14 * (mant / 1024);
    if (exp === 31) return mant ? NaN : sign * Infinity;
    return sign * 2 ** (exp - 15) * (1 + mant / 1024);
  };

  const item = (): unknown => {
    const initial = data[pos++];
    const major = initial >> 5;
    const info = initial & 0x1f;
    switch (major) {
      case 0:
        return readArg(info);
      case 1: {
        const n = readArg(info);
        return typeof n === "bigint" ? -1n - n : -1 - n;
      }
      case 2: {
        const len = Number(readArg(info));
        const out = data.slice(pos, pos + len);
        pos += len;
        return out;
      }
      case 3: {
        const len = Number(readArg(info));
        const out = new TextDecoder().decode(data.subarray(pos, pos + len));
        pos += len;
        return out;
      }
      case 4: {
        const len = Number(readArg(info));
        const out: unknown[] = [];
        for (let i = 0; i < len; i++) out.push(item());
        return out;
      }
      case 5: {
        const len = Number(readArg(info));
        const out = new Map<unknown, unknown>();
        for (let i = 0; i < len; i++) {
          const k = item();
          out.set(k, item());
        }
        return out;
      }
      case 6:
        readArg(info); // tag number, ignored
        return item();
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22 || info === 23) return null;
        if (info === 25) {
          const v = view.getUint16(pos);
          pos += 2;
          return halfToFloat(v);
        }
        if (info === 26) {
          const v = view.getFloat32(pos);
          pos += 4;
          return v;
        }
        if (info === 27) {
          const v = view.getFloat64(pos);
          pos += 8;
          return v;
        }
        throw new Error(`unsupported CBOR simple value ${info}`);
    }
    throw new Error(`unsupported CBOR major type ${major}`);
  };

  return item();
}

/** Builds an integer-keyed map from an object like `{0: a, 1: b}`, dropping undefined values. */
export function intMap(obj: Record<number, unknown>): Map<number, unknown> {
  const m = new Map<number, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) m.set(Number(k), v);
  }
  return m;
}
