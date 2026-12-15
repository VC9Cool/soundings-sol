import {capture,decode} from './accounts.mjs';
import {benchmark,checkTime,frontier,ticket,capacity,within,lots} from './planner.mjs';
import {draw} from './chart.mjs';
import {loadFile,reproduce,verifyChain} from './verify.mjs';

const $ = id=>document.getElementById(id);
const set = (id,text)=>{$(id).textContent=text};
const fmt = (n,d=2,m=d)=>Number(n).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:m});
const usd = n=>fmt(Number(n)/1e6);
const sol = a=>fmt(Number(a)/1e9,5,0);
const bp = n=>fmt(n)+' bp';
const at = n=>new Date(n*1000).toISOString().slice(11,19)+' UTC';
const now = ()=>Math.floor(Date.now()/1000);
const state = {mode:'',stock:null,pools:null,plans:new Map(),record:null,view:'all',selected:lots,busy:false};
const digital = (n,scale)=>fmt(Number(n)/scale,9,0);

function message(text='') {
  $('message').hidden=!text;
  set('message',text);
}

function source(label,value,url) {
  const row = document.createElement('div'), dd=document.createElement('dd'),dt=document.createElement('dt');
  dt.textContent = label;
  if (url) {
    const a=document.createElement('a');
    a.href=url;
    a.target='_blank';
    a.rel='noreferrer';
    a.textContent=value;
    dd.append(a);
  } else dd.textContent=value;
  row.append(dt,dd);
  $('sourcesList').append(row);
}

function sources() {
  const r = state.record;
  const date = new Date(r.blockTime*1000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  set('time',date+' · '+at(r.blockTime));
  set('mode',state.mode);
  const ratio = fmt(r.rate/1e9,5);
  set('rate',ratio+' USDC / SOL');
  $('sourcesList').replaceChildren();
  source('Solana slot · finalized request',fmt(r.slot,0)+' · '+at(r.blockTime),'https://explorer.solana.com/block/'+r.slot);
  source('CoinGecko SOL/USD',at(r.solAt),'https://www.coingecko.com/en/coins/solana');
  source('CoinGecko USDC/USD',at(r.usdcAt),'https://www.coingecko.com/en/coins/usd-coin');
  source('Source time spread',checkTime(r,r.observed)+' seconds');
  for (const [i,p] of state.pools.entries()) {
    set('fee'+i,fmt(Number(p.fee)*10000/Number(p.scale),2,0)+' bp');
    source((i?'Raydium v4':'Orca Whirlpool')+' · '+$('fee'+i).textContent,p.key.slice(0,6)+'…'+p.key.slice(-6),'https://explorer.solana.com/address/'+p.key);
  }
  source('Orca tick range',state.pools[0].low+' to '+state.pools[0].tick+' · 3 arrays');
  source('Raydium effective reserves',fmt(Number(state.pools[1].reserves[0])/1e9)+' SOL · '+usd(state.pools[1].reserves[1])+' USDC');
  source('Model source and audit tests','VC9Cool / soundings-sol','https://github.com/VC9Cool/soundings-sol');
  set('sourceNote','Cross-rate rounded to 9 decimals. Each size assumes a fresh pool state. Figures exclude network and routing fees, wrapping costs, latency and MEV. Results may differ from a live fill.');
}

function detail(plan,limit,cap) {
  let n = state.view==='all' ? lots : state.view==='cap' ? cap?.n : state.selected;
  if (!n) {n=lots;state.view='all'}
  state.selected=n;
  const row=plan.rows[n];
  const ok = within(row,limit);
  $('cap').disabled=!cap || cap.n===lots;
  $('chosen').hidden=state.view!=='chosen';
  for(const id of ['all','chosen','cap']) $(id).setAttribute('aria-pressed',String(state.view===id));
  $('badge').classList.toggle('ok',ok);
  set('badge',ok?'Within limit':'Over limit');
  set('proceeds',usd(row.out));
  set('size',sol(row.amount)+' SOL');
  const complete = !!plan.orca[n] && !!plan.ray[n];
  const edge = row.advantage;
  const gain = !complete ? 'One single-pool comparison is outside the captured range.' :
    edge===0n ? 'One pool gives the best output on this grid.' :
    (edge<10000n?'Under 0.01':usd(edge))+' USDC more than the better single pool.';
  set('gain',gain);
  $('left').style.width=Number(row.a.amount)*100/Number(row.amount)+'%';
  for (const [key,leg] of [['o',row.a],['r',row.b]]) {
    set(key+'a',sol(leg.amount)+' SOL');
    set(key+'b',usd(leg.out)+' USDC');
  }
  for (const [id,key] of Object.entries({gross:'benchmark',basis:'basis',fees:'fee',impact:'impact',total:'cost'})) set(id,usd(row[key]));
  set('detailBp',bp(row.bps));
  set('precision','One lot is '+sol(plan.lot)+' SOL. Totals use unrounded amounts. Network fees are excluded.');
  $('partial').hidden=!!plan.orca[lots];
  set('partial','The full ticket exceeds the Orca data window. Larger splits are limited to the captured ticks and may miss a better price. Reduce the ticket to compare both pools independently.');
  set('announce',sol(cap?.amount??0n)+' SOL fits. Inspecting '+sol(row.amount)+' SOL at '+bp(row.bps)+'.');
  set('rawCost','Modeled pool fees for '+sol(row.amount)+' SOL are '+digital(row.a.fees,1e9)+' SOL on Orca and '+digital(row.b.fees,1e9)+' SOL on Raydium. Fees in USDC use each pool’s starting price. Orca reached '+row.a.crossed+' band boundaries.');
}

function graph() {
  if (!state.chart || $('desk').hidden) return;
  const {plan,compare,limit,cap}=state.chart;
  draw(plan,compare,limit,cap,state.selected,n=>{
    state.view=n===lots?'all':cap?.n===n?'cap':'chosen';
    state.selected=n;
    detail(plan,limit,cap);
    graph();
  });
}

function build() {
  if(!state.pools) return;
  const input = $('amount').value.trim(), rawLimit=$('limit').value;
  const shock = Number(document.querySelector('#shocks input:checked').value);
  let amount,limit;
  try {amount=ticket(input)} catch {}
  if (/^\d{1,3}$/.test(rawLimit) && +rawLimit<=500) limit=+rawLimit;
  for (const [id,valid] of [['amount',!!amount],['limit',limit!==undefined]]) {
    $(id).parentElement.classList.toggle('invalid',!valid);
    $(id).setAttribute('aria-invalid',String(!valid));
  }
  set('inputHint',amount?fmt(Number(amount)/1e9*state.record.rate/1e9)+' USDC at reference':'Use 1–100,000 SOL, up to 2 decimals.');
  set('percent',limit!==undefined?fmt(limit/100)+'% below the reference':'Use 0–500 whole bp.');
  $('print').disabled=!amount||limit===undefined;
  $('results').hidden=$('print').disabled;
  const panel=document.querySelector('.plot');
  panel.inert=$('print').disabled;
  panel.classList.toggle('quiet',panel.inert);
  if (panel.inert) {
    set('resultTitle','Previous result');
    set('result','Check inputs');
    return;
  }
  set('resultTitle','Within your limit');
  $('limitSlider').value=String(limit);
  set('scenario',shock?'Stress test with '+shock+'% less depth in both pools.':'Uses the liquidity read from both pools.');
  if (amount!==state.stock) {
    state.plans.clear();
    state.stock=amount;
  }
  function planFor(s) {
    if(!state.plans.has(s)) state.plans.set(s,frontier(state.pools,state.record.rate,amount,s));
    return state.plans.get(s);
  }
  const plan = planFor(shock),compare=planFor(shock?0:50);
  const cap=capacity(plan,limit),full=plan.rows.at(-1);
  state.chart={plan,compare,limit,cap};
  const fits=cap?.amount??0n;
  set('fits',sol(fits));
  set('remaining',amount===fits?'The entire sale fits.':!fits?'No tested size fits.':sol(amount-fits)+' SOL left unsold');
  set('totalBp',bp(full.bps));
  $('result').classList.toggle('ok',within(full,limit));
  const margin=Math.abs(full.bps-limit);
  set('result',margin<1e-9?'At the limit':(margin<0.005?'<0.01 bp':bp(margin))+(within(full,limit)?' under':' over'));
  set('activeName',shock?shock+'% removed':'Split cost');
  set('otherName',shock?'Original depth':'50% removed');
  set('guideName',String(limit)+' bp limit');
  detail(plan,limit,cap);
  graph();
}

function refreshPlan() {
  try {build()} catch {
    state.chart=null;
    $('print').disabled=true;
    $('results').hidden=true;
    message('This snapshot could not be priced. Read a fresh one or open the replay.');
  }
}

async function refresh(live) {
  if (state.busy) return;
  state.busy=true;
  $('refresh').disabled=true;
  $('restore').disabled=true;
  $('refresh').querySelector('span').textContent='Reading…';
  message();
  try {
    let record;
    if (live) {
      const [chain,rate]=await Promise.all([capture(),benchmark()]);
      record={...chain,...rate,observed:now()};
    } else record=await loadFile('replay.json');
    checkTime(record,record.observed);
    const pools=await decode(record);
    frontier(pools,record.rate,ticket('1'));
    state.record=record;
    state.pools=pools;
    state.plans.clear();
    state.mode=live?'Live snapshot':'Historical replay';
    $('desk').hidden=false;
    $('restore').hidden=!live;
    sources();
    refreshPlan();
    expire();
  } catch (error) {
    const problem=error.name==='Error'?error.message:'A source did not respond.';
    message(problem+(state.record?' Still showing the previously loaded snapshot.':' Try reading live data.'));
    if (state.record) expire();
    else set('mode','No data');
  } finally {
    state.busy=false;
    $('refresh').disabled=false;
    $('restore').disabled=false;
    $('refresh').querySelector('span').textContent=$('restore').hidden?'Read live data':'Refresh live';
  }
}

function expire() {
  if (state.mode!=='Live snapshot') return;
  try {checkTime(state.record,now())} catch {
    state.mode='Aged snapshot';
    set('mode',state.mode);
    message('The oldest source is over 3 minutes old or this clock changed. This is now a historical comparison. Refresh for new data.');
  }
}

async function evidence(i) {
  const line=document.createElement('div');
  line.className='receipt';
  function item(name,value,link) {
    const cell=document.createElement('div'),small=document.createElement('small'),tag=document.createElement(link?'a':'strong');
    small.textContent=name;
    if(link) {tag.href=link;tag.target='_blank';tag.rel='noreferrer'}
    tag.textContent=value;
    cell.append(small,tag);
    line.append(cell);
    return tag;
  }
  const pool=i?'Raydium':'Orca';
  try {
    const row=await loadFile('receipt-'+i+'.json');
    const {amount,model,observed,vaults}=await reproduce(row);
    item(pool+' · slot '+fmt(row.slot,0),digital(amount,1e9)+' SOL','https://solscan.io/tx/'+row.signature);
    item('Model',fmt(Number(model)/1e6,6)+' USDC');
    item('Vault change',fmt(Number(observed)/1e6,6)+' USDC');
    let status='Saved match only';
    try {status=await verifyChain(row,vaults)?'On-chain match':'RPC mismatch'} catch {}
    const label=item('Comparison',status);
    label.className=status==='On-chain match'?'checked':'checkFailed';
  } catch {
    item(pool,'Could not verify').className='checkFailed';
  }
  return line;
}
$('verify').onclick=async()=>{
  $('verify').disabled=true;
  const out=$('proof');
  out.hidden=false;
  out.textContent='Recalculating both swaps and checking public Solana records…';
  const rows=await Promise.all([evidence(0),evidence(1)]);
  const note=document.createElement('p');
  note.className='auditNote';
  note.textContent='Two third-party swaps selected for matching starting vault balances. An on-chain match also checks the transaction signature, slot, success and both before/after balances by RPC. A saved match uses only the bundled records. Neither test guarantees future fills.';
  out.replaceChildren(...rows,note);
  $('verify').disabled=false;
  set('verify','Check again');
};

$('refresh').onclick=()=>refresh(true);
$('restore').onclick=()=>refresh(false);
$('reset').onclick=()=>{
  $('amount').value='8000';
  $('limit').value='60';
  document.querySelector('#shocks input').checked=true;
  state.view='all';
  refreshPlan();
};
for (const id of ['amount','limit','shocks']) $(id).oninput=refreshPlan;
$('limitSlider').oninput=e=>{$('limit').value=e.target.value;refreshPlan()};
for(const id of ['cap','all']) $(id).onclick=()=>{state.view=id;refreshPlan()};
$('how').onclick=$('math').onclick=()=>$('method').showModal();
$('print').onclick=()=>window.print();
let open;
window.addEventListener('beforeprint',()=>{expire();document.body.classList.add('printing');open=$('sources').open;$('sources').open=true;graph()});
window.addEventListener('afterprint',()=>{document.body.classList.remove('printing');$('sources').open=open;graph()});
document.addEventListener('visibilitychange',expire);
new ResizeObserver(graph).observe($('graph'));
setInterval(expire,5000);
refresh(false);
