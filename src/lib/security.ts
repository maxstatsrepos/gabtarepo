const PIN_ITERATIONS = 100_000;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function derivePin(pin: string, salt: Uint8Array): Promise<Uint8Array> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("El dispositivo no permite proteger el PIN en este navegador.");
  }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const saltBuffer = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer;
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBuffer, iterations: PIN_ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function hashPin(pin: string): Promise<string> {
  if (!/^\d{4,8}$/.test(pin)) throw new Error("El PIN debe tener entre 4 y 8 digitos.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const digest = await derivePin(pin, salt);
  return `pbkdf2$${PIN_ITERATIONS}$${toBase64(salt)}$${toBase64(digest)}`;
}

export async function verifyPin(pin: string, encoded: string): Promise<boolean> {
  const [algorithm, iterationText, saltText, digestText] = encoded.split("$");
  if (algorithm !== "pbkdf2" || !iterationText || !saltText || !digestText || !/^\d{4,8}$/.test(pin)) {
    return false;
  }
  try {
    const iterations = Number(iterationText);
    if (iterations !== PIN_ITERATIONS) return false;
    const digest = await derivePin(pin, fromBase64(saltText));
    const expected = fromBase64(digestText);
    if (digest.length !== expected.length) return false;
    let difference = 0;
    digest.forEach((byte, index) => {
      difference |= byte ^ (expected[index] ?? 0);
    });
    return difference === 0;
  } catch {
    return false;
  }
}