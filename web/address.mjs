// Public Solana addresses only. No keypairs, signing or wallet connectors.
const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const utf = new TextEncoder();
const p = (1n<<255n)-19n;

function power(x, n) {
  let r = 1n;
  x = (x%p+p)%p;
  for (; n; n>>=1n) {
    if (n&1n) r = r*x%p;
    x = x*x%p;
  }
  return r;
}

function number(bytes) {
  let n = 0n;
  for (const byte of bytes) n = n*256n+BigInt(byte);
  return n;
}

export function base58(bytes) {
  let n = number(bytes), out = '';
  for (; n; n/=58n) out = alphabet[Number(n%58n)] + out;
  for (const byte of bytes) {
    if (byte) break;
    out = '1'+out;
  }
  return out;
}

export function bytes32(key) {
  let n = 0n;
  for (const c of key) {
    const v = alphabet.indexOf(c);
    if (v < 0) throw Error('Invalid address.');
    n = n*58n+BigInt(v);
  }
  const b = new Uint8Array(32);
  for (let i=31; i>=0; i--,n>>=8n) b[i] = Number(n&255n);
  if (n || base58(b)!==key) throw Error('Invalid address length.');
  return b;
}

export async function hash(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
}

const d = -121665n * power(121666n,p-2n) % p;
function onCurve(bytes) {
  // The sign bit is irrelevant for existence. x² = (y²−1)/(d y²+1).
  const y = number(bytes.slice().reverse()) & ((1n<<255n)-1n);
  const y2 = y*y%p;
  return power((y2-1n)*(d*y2+1n),(p-1n)/2n) !== p-1n;
}

export async function tickAddress(program,pool,start) {
  const seed = new Uint8Array([...utf.encode('tick_array'),...bytes32(pool),...utf.encode(String(start))]);
  const tail = [...bytes32(program), ...utf.encode('ProgramDerivedAddress')];
  for (let bump=255; bump>0; --bump) {
    const id = await hash(new Uint8Array([...seed,bump,...tail]));
    if (!onCurve(id)) return base58(id);
  }
  throw Error('Cannot derive a tick array address.');
}
