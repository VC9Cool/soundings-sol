import {base58,tickAddress} from './address.mjs';

export const rpcURL = 'https://solana-rpc.publicnode.com';
export const whirl = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc';
const ray = '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8';
const token = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const clock = 'SysvarC1ock11111111111111111111111111111111';
const config = '2LecshUwdy9xi7meFgHtFJQNSKk4KdTrcpvaB56dP2NQ';
const sol = 'So11111111111111111111111111111111111111112';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const poolKeys = [
  'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE',
  '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2'
];

function requireThat(ok, message) {
  if (!ok) throw Error(message);
}

function reader(account,owner,size) {
  requireThat(account && account.owner===owner && account.executable===false && account.data?.[1]==='base64','Unverified account owner or encoding.');
  const bytes = Uint8Array.from(atob(account.data[0]),c=>c.charCodeAt(0));
  requireThat(bytes.length===account.space && (!size || size===bytes.length),'Unexpected account size.');
  const v = new DataView(bytes.buffer);
  const u64 = i=>v.getBigUint64(i,true);
  return {
    bytes, len:bytes.length, key:i=>base58(bytes.subarray(i,i+32)),
    tag:v.getBigUint64(0,false), u16:i=>v.getUint16(i,true), i32:i=>v.getInt32(i,true),
    u64, u128:i=>u64(i)+(u64(i+8)<<64n), i128:i=>u64(i)+(v.getBigInt64(i+8,true)<<64n)
  };
}

export function readPool(account,i) {
  const key = poolKeys[i];
  if (i===1) {
    const b = reader(account,ray,752);
    requireThat(b.u64(0)===6n && b.u64(32)===9n && b.u64(40)===6n && b.key(400)===sol && b.key(432)===usd,'Expected a swap-only SOL/USDC AMM v4 pool.');
    const fee = b.u64(176), scale = b.u64(184);
    requireThat(fee>0n && scale===10000n && fee<scale,'Invalid AMM fee.');
    return {key,kind:'v4',fee,scale,vaults:[b.key(336),b.key(368)],pnl:[b.u64(192),b.u64(200)]};
  }
  const b = reader(account,whirl,653);
  requireThat(b.tag===0x3f95d10ce1806309n && b.key(8)===config && b.key(101)===sol && b.key(181)===usd,'Unexpected Whirlpool pair.');
  const spacing = b.u16(41), fee = BigInt(b.u16(45)), tick = b.i32(81), sqrt = b.u128(65), liquidity = b.u128(49);
  requireThat(spacing===4 && b.u16(43)===spacing && fee>0n && fee<=10000n,'Expected a classic fee tier.');
  requireThat(Math.abs(tick)<443636 && sqrt>0n && liquidity>0n,'No active liquidity.');
  return {key,kind:'whirl',spacing,fee,scale:1000000n,protocolFee:b.u16(47),tick,sqrt,liquidity,vaults:[b.key(133),b.key(213)]};
}

export function readTicks(account,pool,start) {
  const b = reader(account,whirl);
  const variable = b.tag===0x11d8f68ee1c7da38n;
  requireThat(variable || b.tag===0x4561bdbe6e0742bbn,'Unknown array type.');
  requireThat(b.i32(8)===start && b.key(variable ? 12 : 9956)===pool.key,'Array address mismatch.');
  const bitmap = variable ? b.u128(44) : 0n;
  let at = variable ? 60 : 12;
  const list = [];
  for (let n=0;n<88;n++) {
    const flag = b.bytes[at++];
    requireThat(flag===0 || flag===1,'Malformed tick.');
    if (variable) requireThat(BigInt(flag)===((bitmap>>BigInt(n))&1n),'Invalid tick bitmap.');
    if (flag) {
      const net = b.i128(at), gross = b.u128(at+16);
      requireThat(gross>0n && net>=-gross && net<=gross,'Invalid liquidity change.');
      list.push({tick:start+n*pool.spacing,net,gross});
    }
    if (flag || !variable) at+=112;
  }
  requireThat(at+(variable ? 0 : 32)===b.len,'Unexpected array length.');
  return list;
}

function balance(account,isSol,pool) {
  const b = reader(account,token,165);
  requireThat(b.key(0)===(isSol?sol:usd) && b.bytes[108]===1,'Incorrect or frozen pool vault.');
  const authority = pool.kind==='whirl' ? pool.key : '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1';
  requireThat(b.key(32)===authority,'Vault authority mismatch.');
  return b.u64(64);
}

export async function layout(pools) {
  const keys = [...poolKeys,...pools.flatMap(p=>p.vaults)];
  const rows = await Promise.all(pools.slice(0,1).map(async p=>{
    const width = p.spacing*88;
    const start = Math.floor(p.tick/width)*width;
    return Promise.all([-2,-1,0].map(async n=>{
      const index = start+n*width;
      return {index,key:await tickAddress(whirl,p.key,index)};
    }));
  }));
  keys.push(...rows.flat().map(t=>t.key),clock);
  return {keys,rows};
}

export async function decode(book) {
  const {slot,blockTime,keys,accounts} = book;
  requireThat(Number.isSafeInteger(slot) && slot>0 && Number.isSafeInteger(blockTime) && blockTime>0,'Missing slot time.');
  const pools = poolKeys.map((_,i)=>readPool(accounts[i],i));
  const spec = await layout(pools);
  requireThat(keys.length===spec.keys.length && keys.length===accounts.length && keys.every((k,i)=>k===spec.keys[i]),'A pool crossed the capture window. Refresh for a new slot.');
  const time = readClock(accounts.at(-1));
  requireThat(time.slot===slot && time.blockTime===blockTime,'Slot and clock do not agree.');
  for (const [i,p] of pools.entries()) {
    p.reserves = p.vaults.map((_,n)=>balance(accounts[poolKeys.length+2*i+n],n===0,p)-(p.pnl?.[n]??0n));
    requireThat(p.reserves.every(r=>r>0n),'Empty vault.');
    if (p.kind==='v4') continue;
    const arrays = spec.rows[i];
    p.ticks = arrays.flatMap(({index,key})=>readTicks(accounts[keys.indexOf(key)],p,index));
    p.low = arrays[0].index;
    p.high = arrays.at(-1).index+88*p.spacing-1;
  }
  return pools;
}

function readClock(raw) {
  const b = reader(raw,'Sysvar1111111111111111111111111111111111111',40);
  return {slot:Number(b.u64(0)),blockTime:Number(b.u64(32))};
}

export async function rpc(method,params) {
  const r = await fetch(rpcURL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(11000)});
  if (!r.ok) throw Error('Solana RPC is unavailable. Try again shortly.');
  const response = await r.json();
  if (!response.result) throw Error('The Solana node returned incomplete data.');
  return response.result;
}

export async function capture() {
  const config = {encoding:'base64',commitment:'finalized'};
  // The first read selects addresses. The second read replaces every account.
  const warm = await rpc('getMultipleAccounts',[poolKeys,config]);
  const {keys} = await layout(warm.value.map(readPool));
  const full = await rpc('getMultipleAccounts',[keys,{...config,minContextSlot:warm.context.slot}]);
  const slot = full.context.slot;
  const {blockTime} = readClock(full.value.at(-1));
  return {slot,blockTime,keys,accounts:full.value};
}
