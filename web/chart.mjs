import {lots} from './planner.mjs';

const graph = document.querySelector('#graph');
const chart = document.querySelector('#chart');
const tip = document.querySelector('#tooltip');
const width = n=>n.toFixed(2);
const fmt = (value,digits=5)=>value.toLocaleString('en-US',{maximumFractionDigits:digits});
const sol = n=>fmt(Number(n)/1e9);
let state,select;
const statePrint = ()=>document.body.classList.contains('printing');

function inspect(n) {
  const {plan,compare,x,y} = state;
  const point = plan.rows[n];
  const px = x(n), py = y(point.bps);
  document.querySelector('#guide').setAttribute('transform','translate('+px+' 0)');
  document.querySelector('#guideDot').setAttribute('cy',py);
  document.querySelector('#guideRef').setAttribute('cy',y(compare.rows[n].bps));
  graph.setAttribute('aria-valuenow',Number(point.amount)/1e9);
  graph.setAttribute('aria-valuetext',sol(point.amount)+' SOL at '+point.bps.toFixed(2)+' basis points');
}

export function draw(plan,compare,limit,cap,selected,handler) {
  const w = statePrint() ? 432 : graph.clientWidth, h = statePrint() ? 162 : graph.clientHeight;
  if (!w || !h) return;
  select = handler;
  const min = Math.min(0,...[plan,compare].flatMap(p=>p.rows.slice(1).map(r=>r.bps)));
  const max = Math.max(limit,1,...[plan,compare].flatMap(p=>p.rows.slice(1).map(r=>r.bps)));
  const range = (max-min)/4.6;
  const magnitude = 10**Math.floor(Math.log10(range));
  const delta = [1,1.5,2,2.5,3,4,5,7.5,10].find(a=>a*magnitude>=range)*magnitude;
  const start = Math.floor(min/delta),end = Math.ceil(max/delta);
  const top = 17,bottom = h-30,left = 10+Math.max(3,...[start*delta,end*delta,limit].map(v=>fmt(v,1).length))*8,right = w-7;
  const x = n=>left+(right-left)*(n-1)/(lots-1);
  const y = bp=>top+(bottom-top)*(end-bp/delta)/(end-start);
  const Y = y(limit);
  const path = rows=>rows.slice(1).map((r,i)=>(i?'L':'M')+width(x(r.n))+' '+width(y(r.bps))).join('');
  const active = path(plan.rows);
  let lines = '';
  for (let i=start;i<=end;i++) {
    const v = i*delta, yi=y(v);
    lines += '<path d="M'+left+' '+yi+'H'+right+'" stroke="#accfce" stroke-opacity=".16"/>';
    if (Math.abs(yi-Y)>=17) lines += '<text x="'+(left-9)+'" y="'+(yi+4)+'" text-anchor="end">'+fmt(v,2)+'</text>';
  }
  const ticks = w<460?2:4;
  for (let i=0;i<=ticks;i++) {
    const n = i*lots/ticks, px = x(n||1);
    const label = i===0 ? sol(plan.lot) : sol(plan.rows[n].amount);
    const align = i===ticks ? 'end' : i===0 ? 'start' : 'middle';
    lines += '<text text-anchor="'+align+'" x="'+px+'" y="'+(h-6)+'">'+label+(i===ticks?' SOL':'')+'</text>';
  }
  const boundary = cap ? '<path d="M'+x(cap.n)+' '+y(cap.bps)+'V'+bottom+'" stroke="#a4f1c8" stroke-dasharray="3 4" opacity=".66"/><circle cx="'+x(cap.n)+'" cy="'+y(cap.bps)+'" r="5" fill="#a4f1c8" stroke="#073334" stroke-width="2"/>' : '';
  const curve = plan.rows.at(-1);
  chart.setAttribute('viewBox','0 0 '+w+' '+h);
  chart.innerHTML = '<defs><linearGradient id="wash" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#82ffc2" stop-opacity=".33"/><stop offset="1" stop-color="#82ffc2" stop-opacity=".018"/></linearGradient></defs>'+
    lines+
    '<path d="'+active+'V'+bottom+'H'+left+'Z" fill="url(#wash)"/>'+
    '<path d="'+path(compare.rows)+'" fill="none" stroke="#87b4ff" stroke-width="2.25" stroke-dasharray="7 6"/>'+
    '<path d="M'+left+' '+Y+'H'+right+'" stroke="#ffbf70" stroke-width="1.8" stroke-dasharray="2 5"/>'+
    '<text class="mark" x="'+(left-9)+'" y="'+(Y+4)+'" text-anchor="end">'+limit+'</text>'+
    '<path d="'+active+'" fill="none" stroke="#a4f1c8" stroke-width="3" stroke-linejoin="round"/>'+
    '<circle cx="'+right+'" cy="'+y(curve.bps)+'" r="3.5" fill="#a4f1c8"/>'+boundary+
    '<g id="guide"><path d="M0 '+top+'V'+bottom+'" stroke="#c4e6df" stroke-opacity=".36"/>'+
    '<circle id="guideRef" r="3.25" fill="#87b4ff"/><circle id="guideDot" r="5" stroke="#a4f1c8" stroke-width="2" fill="#073334"/></g>';
  state = {plan,compare,x,y,left,right,selected};
  graph.setAttribute('aria-valuemin',Number(plan.lot)/1e9);
  graph.setAttribute('aria-valuemax',Number(plan.amount)/1e9);
  tip.hidden=true;
  inspect(selected);
}

function underPointer(e) {
  const {left,right} = state;
  const t=(e.clientX-graph.getBoundingClientRect().left-left)/(right-left);
  return Math.max(1,Math.min(lots,Math.round(t*(lots-1))+1));
}
graph.addEventListener('pointermove',e=>{
  if (!state || e.pointerType==='touch') return;
  const n = underPointer(e),row=state.plan.rows[n], pos=state.x(n);
  inspect(n);
  tip.textContent = sol(row.amount)+' SOL\n'+row.bps.toFixed(2)+' bp  ·  '+fmt(Number(row.out)/1e6,2)+' USDC';
  tip.hidden=false;
  tip.style.left=Math.max(0,Math.min(graph.clientWidth-tip.offsetWidth,pos>graph.clientWidth/2?pos-tip.offsetWidth-15:pos+15))+'px';
  tip.style.top='15px';
});
graph.addEventListener('pointerleave',()=>{
  tip.hidden=true;
  if (state) inspect(state.selected);
});
graph.addEventListener('click',e=>{if(state) select(underPointer(e))});
graph.addEventListener('keydown',e=>{
  if (!state) return;
  const n = state.selected,inc=e.shiftKey?10:1;
  const next = {ArrowLeft:n-inc,ArrowRight:n+inc,ArrowDown:n-inc,ArrowUp:n+inc,PageUp:n+50,PageDown:n-50,Home:1,End:lots}[e.key];
  if (next!==undefined) {
    e.preventDefault();
    select(Math.max(1,Math.min(lots,next)));
  }
});
