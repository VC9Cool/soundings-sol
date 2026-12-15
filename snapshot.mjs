import {capture,decode} from './web/accounts.mjs';
import {benchmark,checkTime,frontier,ticket} from './web/planner.mjs';
import {readFile} from 'node:fs/promises';
import {parseFile,reproduce,verifyChain} from './web/verify.mjs';

const [raw,reference] = await Promise.all([capture(),benchmark()]);
const book = {...raw,...reference,observed:Math.floor(Date.now()/1000)};
checkTime(book,book.observed);
const pools = await decode(book);
const p = frontier(pools,book.rate,ticket('8000'));
console.log('Slot',book.slot,'at',new Date(book.blockTime*1000).toISOString(),'· Data powered by CoinGecko https://www.coingecko.com/en/api');
console.log('8,000 SOL · projected USDC',Number(p.rows.at(-1).out)/1e6);
for (const name of ['receipt-0.json','receipt-1.json']) {
  const data = await parseFile(name,await readFile(new URL('web/'+name,import.meta.url)));
  const match = await reproduce(data);
  if (!await verifyChain(data,match.vaults)) throw Error('Transaction check failed at '+data.slot);
  console.log('Verified slot',data.slot,'·',String(match.model),'micro-USDC');
}
