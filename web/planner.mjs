import {venue,nearest} from './depth.mjs';

export const lots = 1000;
export const unit = 1000000000000n; // lamports × nano-USDC/SOL → micro-USDC
export const url = 'https://api.coingecko.com/api/v3/simple/price?ids=solana,usd-coin&vs_currencies=usd&include_last_updated_at=true&precision=full';

export function ticket(input) {
  const m = /^(0|[1-9]\d{0,5})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!m) throw Error('Enter 1 to 100,000 SOL, up to two decimal places.');
  const n = BigInt(m[1])*1000000000n+BigInt((m[2]||'').padEnd(2,'0'))*10000000n;
  if (n<1000000000n || n>100000000000000n) throw Error('Use a ticket from 1 to 100,000 SOL.');
  return n;
}

export function crossRate(data) {
  const sol = data.solana, usdc = data['usd-coin'];
  const prices = [sol?.usd,usdc?.usd];
  if (!prices.every(x=>Number.isFinite(x) && x>0)) throw Error('Incomplete CoinGecko prices.');
  const rate = Math.round(prices[0]/prices[1]*1e9);
  if (!Number.isSafeInteger(rate) || rate<=0) throw Error('Invalid benchmark.');
  return {rate,solAt:sol.last_updated_at,usdcAt:usdc.last_updated_at};
}

export function checkTime(book,now) {
  const t = [book.blockTime,book.solAt,book.usdcAt];
  if (!t.every(x=>Number.isSafeInteger(x) && x>0) || !Number.isSafeInteger(now)) throw Error('Source time missing.');
  const spread = Math.max(...t)-Math.min(...t);
  if (spread>180 || Math.min(...t)<now-180 || Math.max(...t)>now+30) throw Error('Sources are more than 3 min old, too far apart or ahead of this clock.');
  return spread;
}

export async function benchmark() {
  const response = await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(11000)});
  if (!response.ok) throw Error('CoinGecko did not return a benchmark. Try again in a minute.');
  return crossRate(await response.json());
}

function best(orca,ray,n) {
  // All n+1 ways to distribute n lots. On a tie prefer the first single-pool solution.
  let out = -1n, left = -1;
  for (let i=n;i>=0;i--) {
    const a = orca[i], b = ray[n-i];
    if (!a || !b) continue;
    const sum = a.out+b.out;
    if (sum>out || (sum===out && i===0 && left!==n)) {out=sum;left=i}
  }
  if (left<0) throw Error('No complete fill inside the loaded price window.');
  return {out,a:orca[left],b:ray[n-left]};
}

export function frontier(pools,rate,amount,shock=0) {
  if (!Number.isSafeInteger(rate) || rate<=0) throw Error('Invalid benchmark.');
  if (amount<1000000000n || amount>100000000000000n || amount%BigInt(lots)!==0n) throw Error('Unsupported lot size.');
  const lot = amount/BigInt(lots), mark = lot*BigInt(rate);
  const [orca,ray] = pools.map(p=>{
    const fill = venue(p,shock);
    return Array.from({length:lots+1},(_,i)=>fill(lot*BigInt(i)));
  });
  const rows = [null];
  for (let n=1;n<=lots;n++) {
    const {a,b,out} = best(orca,ray,n);
    const single = (orca[n]?.out??-1n)>=(ray[n]?.out??-1n) ? orca[n] : ray[n];
    const value = mark*BigInt(n), cash = nearest(value,unit);
    const mid = a.mid+b.mid, after = a.afterFee+b.afterFee;
    const gap = value-out*unit;
    rows.push({
      n,amount:a.amount+b.amount,a,b,out,benchmark:cash,advantage:single ? out-single.out : null,
      basis:cash-mid,fee:mid-after,impact:after-out,
      cost:cash-out,bps:Number(10000n*gap)/Number(value),gap,value
    });
  }
  return {shock,rate,amount,lot,rows,orca,ray};
}

export function within(row,limit) {
  return !!row && 10000n*row.gap<=BigInt(limit)*row.value;
}

export function capacity(plan,limit) {
  if (!Number.isInteger(limit) || limit<0 || limit>500) throw Error('Choose a whole number from 0 to 500 bp.');
  return plan.rows.findLast(r=>within(r,limit))??null;
}
