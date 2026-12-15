// All quantities use native units (lamports in, micro-USDC out).
export const Q = 1n<<64n;
export const ceil = (a,b)=>(a+b-1n)/b;
export const nearest = (a,b)=>(a+b/2n)/b;

function root(n) {
  let x = 1n << BigInt(Math.ceil(n.toString(2).length/2));
  for (;;) {
    const y = (x+n/x)>>1n;
    if (y>=x) return x;
    x = y;
  }
}

// Rebuild floor(2^bits * sqrt(1.0001)^(±2^i)) at startup.
// Extra precision keeps the intermediate values independent of floats.
function powers(up) {
  const scale = 1n<<256n;
  let f = root(up ? scale*scale*10001n/10000n : scale*scale*10000n/10001n);
  const bits = up ? 96n : 64n;
  return Array.from({length:19},()=>{
    const term = f>>(256n-bits);
    f = f*f/scale;
    return term;
  });
}
const negative = powers(false), positive = powers(true);
export function atTick(t) {
  if (!Number.isInteger(t) || Math.abs(t)>443636) throw Error('Invalid tick.');
  const bits = t>0 ? 96n : 64n, table = t>0 ? positive : negative;
  let value = 1n<<bits;
  for (let a=Math.abs(t),i=0; a; ++i,a>>=1) {
    if (a&1) value = value*table[i]>>bits;
  }
  return value>>(bits-64n);
}

function fullFee(net,p) {
  return ceil(net*p.fee,p.scale-p.fee);
}

// A→B. Each band caches the input needed to reach a lower initialized tick.
function bands(p,retain) {
  if (p.sqrt<atTick(p.tick) || p.sqrt>atTick(p.tick+1)) throw Error('Price and tick do not agree.');
  const below = p.ticks.filter(t=>t.tick<=p.tick).reverse();
  if (below.at(-1)?.tick!==p.low) below.push({tick:p.low,net:0n});
  const segments = [];
  let liquidity = p.liquidity, sqrt = p.sqrt, cost = 0n, out = 0n, fees = 0n;
  for (const edge of below) {
    const l = liquidity*retain/100n, end = atTick(edge.tick);
    if (l<=0n) break;
    if (end>sqrt) throw Error('Ticks out of sequence.');
    const delta = sqrt-end;
    const input = ceil(l*delta*Q,sqrt*end);
    const charge = fullFee(input,p);
    segments.push({sqrt,l,cost,out,fees,limit:cost+input+charge});
    out += l*delta/Q;
    fees += charge;
    cost += input+charge;
    sqrt = end;
    liquidity -= edge.net;
    if (liquidity<0n) throw Error('Invalid cumulative liquidity.');
  }
  return {segments,cost,out,fees};
}

function whirlQuote(p,retain) {
  const {segments,cost,out,fees} = bands(p,retain);
  return amount=>{
    if (amount>cost) return null;
    if (amount===cost) return {out,fees,crossed:segments.length};
    let lo=0, hi=segments.length;
    while (lo<hi) {
      const m = (lo+hi)>>1;
      if (segments[m].limit<=amount) lo=m+1;
      else hi=m;
    }
    const b = segments[lo], remaining = amount-b.cost;
    const net = remaining*(p.scale-p.fee)/p.scale;
    // Round the next sqrt price up and token B down, against the trader.
    const next = ceil(b.l*Q*b.sqrt,b.l*Q+net*b.sqrt);
    const take = b.l*(b.sqrt-next)/Q;
    return {out:b.out+take,fees:b.fees+remaining-net,crossed:lo};
  };
}

function rayQuote(p,retain) {
  const [x,y] = p.reserves.map(r=>r*retain/100n);
  return amount=>{
    const fees = ceil(amount*p.fee,p.scale), net = amount-fees;
    return {out:net*y/(x+net),fees,crossed:0};
  };
}

export function venue(p,shock=0) {
  if (![0,25,50].includes(shock)) throw Error('Unknown depth scenario.');
  const retain = BigInt(100-shock), [x,y] = p.reserves.map(r=>r*retain/100n);
  const concentrated = p.kind==='whirl';
  const ratio = concentrated ? [p.sqrt*p.sqrt,Q*Q] : [y,x];
  const mark = raw=>nearest(raw*ratio[0],ratio[1]);
  const quote = concentrated ? whirlQuote(p,retain) : rayQuote(p,retain);
  return amount=>{
    if (amount<0n || amount>100000000000000n) throw Error('Ticket out of range.');
    const fill = quote(amount);
    if (!fill || fill.out>=y || (amount>0n && fill.out===0n)) return null;
    return {...fill,amount,mid:mark(amount),afterFee:mark(amount-fill.fees)};
  };
}
