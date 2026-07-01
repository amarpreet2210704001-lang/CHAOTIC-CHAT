/*
 * Chaos-based symmetric cipher engine.
 * Ports the thesis's fractional-order (Grünwald-Letnikov) chaotic
 * master-slave synchronization concept into a practical keystream cipher:
 *
 *   - Both sides derive the SAME chaotic trajectory from a shared secret
 *     (the session key), exactly like master/slave sync locking onto the
 *     same attractor in the thesis — except here the "sync" happens
 *     instantly via a deterministic seed instead of over a physical channel.
 *   - The trajectory is quantized into a pseudo-random keystream.
 *   - Plaintext bytes are masked (XOR) with the keystream, the same
 *     "chaotic masking" idea used in Objective 5 of the thesis.
 *
 * Works identically in Node (require) and the browser (script tag),
 * so client and server (and two different clients) always agree.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChaosEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- Fractional-order GL chaotic system (simplified fractional Lorenz-type) ----
  // GL fractional derivative discretization:
  //   D^alpha x(t) ≈ (1/h^alpha) * sum_{j=0}^{k} c_j * x(t - j*h)
  // with binomial coefficients c_j = (-1)^j * C(alpha, j)
  // We keep a short memory window (L) for performance while preserving
  // the "memory effect" that makes fractional systems chaotic & sensitive.

  const ALPHA = 0.95;
  const H = 0.01;
  const MEMORY = 24;
  const MEM_WEIGHT = 0.02;
  const SIGMA = 10, RHO = 28, BETA = 8 / 3;

  function glCoefficients(alpha, length) {
    const c = new Float64Array(length);
    c[0] = 1;
    for (let j = 1; j < length; j++) {
      c[j] = c[j - 1] * (1 - (alpha + 1) / j);
    }
    return c;
  }
  const GL_COEFF = glCoefficients(ALPHA, MEMORY);

  // Derive deterministic double-precision seed floats from a passphrase (session key)
  function seedFromKey(key) {
    // simple, fast, deterministic string hash -> 3 independent doubles (x0,y0,z0)
    let h1 = 2166136261, h2 = 0x9e3779b9, h3 = 0x85ebca6b;
    for (let i = 0; i < key.length; i++) {
      const c = key.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2 ^ c, 2246822519);
      h3 = Math.imul(h3 ^ c, 3266489917);
    }
    h1 >>>= 0; h2 >>>= 0; h3 >>>= 0;
    // map to a reasonable chaotic-basin range
    const x0 = 0.1 + (h1 % 100000) / 100000; // (0.1, 1.1)
    const y0 = 0.1 + (h2 % 100000) / 100000;
    const z0 = 0.1 + (h3 % 100000) / 100000;
    return [x0, y0, z0];
  }

  function lorenzField(x, y, z) {
    return [
      SIGMA * (y - x),
      x * (RHO - z) - y,
      x * y - BETA * z
    ];
  }

  function rk4Step(x, y, z, h) {
    const k1 = lorenzField(x, y, z);
    const k2 = lorenzField(x + h / 2 * k1[0], y + h / 2 * k1[1], z + h / 2 * k1[2]);
    const k3 = lorenzField(x + h / 2 * k2[0], y + h / 2 * k2[1], z + h / 2 * k2[2]);
    const k4 = lorenzField(x + h * k3[0], y + h * k3[1], z + h * k3[2]);
    return [
      x + (h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
      y + (h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
      z + (h / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2])
    ];
  }

  function glStep(histX, histY, histZ) {
    const n = histX.length;
    const x = histX[n - 1], y = histY[n - 1], z = histZ[n - 1];

    const base = rk4Step(x, y, z, H);

    const L = Math.min(MEMORY, n);
    let sumX = 0, sumY = 0, sumZ = 0;
    for (let j = 1; j < L; j++) {
      const c = GL_COEFF[j];
      sumX += c * histX[n - j];
      sumY += c * histY[n - j];
      sumZ += c * histZ[n - j];
    }

    return [
      base[0] + MEM_WEIGHT * sumX,
      base[1] + MEM_WEIGHT * sumY,
      base[2] + MEM_WEIGHT * sumZ
    ];
  }

  // Generate `nBytes` of chaotic keystream deterministically from `key`.
  function keystream(key, nBytes) {
    const [x0, y0, z0] = seedFromKey(key);
    // warm-up iterations so trajectory leaves transient & lands on attractor
    const WARMUP = 200;
    const total = WARMUP + nBytes; // 1 chaotic sample -> 1 byte (after warmup)

    const histX = new Float64Array(total + 1);
    const histY = new Float64Array(total + 1);
    const histZ = new Float64Array(total + 1);
    histX[0] = x0; histY[0] = y0; histZ[0] = z0;

    for (let n = 1; n <= total; n++) {
      const [nx, ny, nz] = glStep(
        histX.subarray(0, n), histY.subarray(0, n), histZ.subarray(0, n)
      );
      histX[n] = nx; histY[n] = ny; histZ[n] = nz;
    }

    const out = new Uint8Array(nBytes);
    for (let i = 0; i < nBytes; i++) {
      const v = histX[WARMUP + i + 1] + histY[WARMUP + i + 1] * 1.37 + histZ[WARMUP + i + 1] * 0.71;
      // fold the double into a byte using its fractional part (sensitive to seed)
      const frac = Math.abs(v - Math.floor(v));
      out[i] = Math.floor(frac * 256) & 0xff;
    }
    return out;
  }

  // ---- byte <-> base64/utf8 helpers (work in both Node & browser) ----
  function strToBytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    return new Uint8Array(Buffer.from(str, 'utf8'));
  }
  function bytesToStr(bytes) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(bytes);
    return Buffer.from(bytes).toString('utf8');
  }
  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  function base64ToBytes(b64) {
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  function xorWithKeystream(bytes, key) {
    const ks = keystream(key, bytes.length);
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ ks[i];
    return out;
  }

  // ---- public API ----

  // Encrypt a UTF-8 string -> base64 ciphertext
  function encryptText(text, sessionKey) {
    const bytes = strToBytes(text);
    const cipher = xorWithKeystream(bytes, sessionKey);
    return bytesToBase64(cipher);
  }

  // Decrypt base64 ciphertext -> UTF-8 string
  function decryptText(b64cipher, sessionKey) {
    const cipher = base64ToBytes(b64cipher);
    const plain = xorWithKeystream(cipher, sessionKey);
    return bytesToStr(plain);
  }

  // Encrypt an already-base64 binary blob (image/audio) -> base64 ciphertext
  function encryptBase64Blob(b64plain, sessionKey) {
    const bytes = base64ToBytes(b64plain);
    const cipher = xorWithKeystream(bytes, sessionKey);
    return bytesToBase64(cipher);
  }

  // Decrypt -> returns base64 of original binary blob
  function decryptToBase64Blob(b64cipher, sessionKey) {
    const cipher = base64ToBytes(b64cipher);
    const plain = xorWithKeystream(cipher, sessionKey);
    return bytesToBase64(plain);
  }

  return {
    encryptText, decryptText,
    encryptBase64Blob, decryptToBase64Blob,
    bytesToBase64, base64ToBytes,
    _internal: { keystream, seedFromKey } // exposed for testing only
  };
});
