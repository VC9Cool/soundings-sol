import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {getAddressEncoder,getProgramDerivedAddress} from '@solana/addresses';
import {tickIndexToSqrtPrice} from '@orca-so/whirlpools-core';
import {bytes32,base58,tickAddress} from '../web/address.mjs';
import {whirl,poolKeys,decode,readPool} from '../web/accounts.mjs';
import {atTick,venue} from '../web/depth.mjs';
import {lots,frontier,capacity,ticket,checkTime,crossRate,within} from '../web/planner.mjs';
import {parseFile,reproduce,compareTransaction} from '../web/verify.mjs';
import {reference} from './reference.mjs';

const bytes=name=>readFile(new URL('../web/'+name,import.meta.url));
const source=async name=>parseFile(name,await bytes(name));
const book = await source('replay.json');
const pools = await decode(book);
const plan = frontier(pools,book.rate,ticket('8000'));

test('decimal tickets are exact and bounded',()=>{
  assert.equal(ticket(' 10.01 '),10010000000n);
  assert.equal(ticket('100000'),100000000000000n);
  for(const n of ['5e2','+1','00.1','1.019','0.01','-19','', '100000.01','NaN','2,000']) assert.throws(()=>ticket(n));
});

test('CoinGecko cross-rate accounts for USDC trading away from a dollar',()=>{
  assert.equal(crossRate({solana:{usd:90},'usd-coin':{usd:.9}}).rate,100000000000);
  for (const usd of [0,-1,Infinity,NaN,undefined]) assert.throws(()=>crossRate({solana:{usd:4},'usd-coin':{usd}}));
});

test('outdated, time-skewed and incomplete price pairs are blocked',()=>{
  assert.equal(checkTime(book,book.observed),58);
  assert.throws(()=>checkTime(book,book.observed+200));
  for(const solAt of [book.blockTime-181,book.observed+31,null]) assert.throws(()=>checkTime({...book,solAt},book.observed));
});

test('derived addresses agree with Solana Kit for past and positive ticks',async()=>{
  for (const k of book.keys) {
    assert.deepEqual([...bytes32(k)],[...getAddressEncoder().encode(k)]);
    assert.equal(base58(bytes32(k)),k);
  }
  for (const i of [-443872,-29920,-29568,-29216,-352,0,352,704,7744,12320,73920]) {
    const [expected]=await getProgramDerivedAddress({programAddress:whirl,seeds:['tick_array',getAddressEncoder().encode(poolKeys[0]),String(i)]});
    assert.equal(await tickAddress(whirl,poolKeys[0],i),expected);
  }
  assert.throws(()=>bytes32('0'));
});

test('all 887,273 tick prices agree with the pinned Apache reference',()=>{
  for (let i=-443636;i<=443636;i++) assert.equal(atTick(i),tickIndexToSqrtPrice(i));
  assert.throws(()=>atTick(443637));
});

test('decode one clock, two pools, four vaults, three tick arrays',()=>{
  assert.equal(book.keys.length,10);
  assert.equal(book.slot,481734002);
  assert.deepEqual(pools.map(p=>p.fee),[400n,25n]);
  assert.equal(pools[0].tick,-28999);
  assert.equal(pools[0].ticks.length,240);
  assert.deepEqual(pools[1].reserves,[83160412575029n,4581717834894n]);
});

function change(offset,raw) {
  const a=structuredClone(raw);
  const b=Buffer.from(a.data[0],'base64');
  b[offset]^=1;
  a.data[0]=b.toString('base64');
  return a;
}

test('reject an altered discriminator, fee tier, mint or swap permission',()=>{
  for (const i of [0,8,43,101,181]) assert.throws(()=>readPool(change(i,book.accounts[0]),0));
  for (const i of [0,32,40,400]) assert.throws(()=>readPool(change(i,book.accounts[1]),1));
});

test('reject a mismatched slot, owner, array, vault or timestamp',async()=>{
  await assert.rejects(decode({...book,slot:book.slot+1}));
  await assert.rejects(decode({...book,blockTime:book.blockTime-1}));
  const copy = structuredClone(book);
  copy.accounts[1].owner=whirl;
  await assert.rejects(decode(copy));
  for (const [i,offset] of [[6,8],[7,9956],[4,0],[2,108],[3,32]]) {
    const accounts=book.accounts.slice();
    accounts[i]=change(offset,accounts[i]);
    await assert.rejects(decode({...book,accounts}));
  }
});

test('a byte change invalidates the frozen replay',async()=>{
  const raw=await bytes('replay.json');
  raw[6]^=1;
  await assert.rejects(parseFile('replay.json',raw));
});

test('Orca exact-in quote and fees match reference across multiple bands',()=>{
  const verify=reference(pools[0]),local=venue(pools[0]);
  let seed=49283;
  const samples = [1000000n,398486249n,1000000000n,4000000000000n,8000000000000n,12000000000000n];
  for (let i=0;i<250;i++) {
    seed=seed*16807%2147483647;
    samples.push(10000000n+BigInt(seed)*6500n);
  }
  for(const raw of samples) {
    const q=local(raw);
    assert.ok(q);
    const r=verify(raw);
    assert.equal(q.out,r.tokenEstOut);
    assert.equal(q.fees,r.tradeFee);
    assert.equal(r.tokenIn,raw);
  }
  assert.equal(local(ticket('100000')),null);
});

test('Raydium deducts PnL, charges upward and rounds proceeds down',()=>{
  const p=pools[1],q=venue(p),[x,y]=p.reserves;
  for(const input of [1000001n,1000000000n,315761412341n]) {
    const r=q(input);
    assert.equal(r.fees,(input+399n)/400n);
    const next=x+input-r.fees;
    assert.ok(next*(y-r.out)>=x*y);
    assert.ok(next*(y-r.out-1n)<x*y);
  }
});

test('1,000 sizes all conserve native units and reconcile cost',()=>{
  for (const row of plan.rows.slice(1)) {
    assert.equal(row.a.amount+row.b.amount,row.amount);
    assert.equal(row.out,row.a.out+row.b.out);
    assert.equal(row.basis+row.fee+row.impact,row.cost);
    assert.equal(row.benchmark-row.cost,row.out);
    assert.ok(row.advantage>=0n);
    assert.ok(row.fee>=0n && row.impact>=0n);
  }
});

test('compare every possible split with direct recomputation at selected sizes',()=>{
  const [a,b]=pools.map(p=>venue(p));
  for (const n of [1,22,100,225,744,999,lots]) {
    let best=0n;
    for(let i=0;i<=n;i++) {
      const v=a(plan.lot*BigInt(i)).out+b(plan.lot*BigInt(n-i)).out;
      if(v>best)best=v;
    }
    assert.equal(best,plan.rows[n].out);
  }
});

test('budget is tested before rounding, including zero and the last in-range lot',()=>{
  assert.equal(capacity(plan,0),null);
  const max=capacity(plan,60);
  assert.equal(max.amount,6176000000000n);
  assert.ok(within(max,60));
  assert.ok(plan.rows.slice(max.n+1).every(r=>!within(r,60)));
  assert.equal(capacity(plan,100).n,lots);
  assert.equal(within({gap:60001n,value:10000000n},60),false);
  assert.throws(()=>capacity(plan,501));
});

test('depth withdrawal changes output and shrinks tested capacity',()=>{
  const half=frontier(pools,book.rate,plan.amount,50);
  assert.equal(capacity(half,60).amount,3088000000000n);
  assert.ok(half.rows[lots].out<plan.rows[lots].out);
  assert.equal(plan.rows[lots].out,437187105987n);
  assert.equal(plan.rows[lots].advantage,205075831n);
  assert.throws(()=>venue(pools[0],110));
});

test('only complete fills are counted outside the concentrated window',()=>{
  const f=frontier(pools,book.rate,ticket('100000'));
  assert.equal(f.orca[lots],null);
  assert.ok(f.rows[lots].b.amount>0n);
  assert.equal(f.rows[lots].amount,ticket('100000'));
});

for (const [i,amount,out] of [[0,398486249n,21931628n],[1,272951223n,15000000n]]) {
  test('reproduce third-party swap '+i+' and fail closed on mismatched evidence',async()=>{
    const row=await source('receipt-'+i+'.json');
    const match=await reproduce(row);
    assert.equal(match.amount,amount);
    assert.equal(match.model,out);
    assert.equal(match.observed,out);
    assert.equal(compareTransaction(null,row,match.vaults),false);
    const balances=entries=>entries.map((v,accountIndex)=>({accountIndex,uiTokenAmount:{amount:v}}));
    const copy={slot:row.slot,meta:{err:null,preTokenBalances:balances(row.pre),postTokenBalances:balances(row.post)},transaction:{signatures:[row.signature],message:{accountKeys:match.vaults}}};
    assert.ok(compareTransaction(copy,row,match.vaults));
    copy.meta.postTokenBalances[1].uiTokenAmount.amount='1';
    assert.equal(compareTransaction(copy,row,match.vaults),false);
    await assert.rejects(reproduce({...row,post:row.pre}));
  });
}
