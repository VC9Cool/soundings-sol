import {decode,rpc} from './accounts.mjs';
import {venue} from './depth.mjs';
import {hash} from './address.mjs';

export const digests = {
  'replay.json':'ac367d80a1a0cf9209756e914f1a828353aefd00db7dbdedaa933099d7962994',
  'receipt-0.json':'9e9401bf3d90dc2fc1fc3bece30b8a6885214ede3537dcf6cb73b83a5315d50f',
  'receipt-1.json':'8e2423885f5a6bad6c861a9ba00c605d21434e3b331070fe14c47d331378a3cb'
};

export async function parseFile(name,bytes) {
  const digest = Array.from(await hash(bytes),x=>x.toString(16).padStart(2,'0')).join('');
  if (digest!==digests[name]) throw Error('Snapshot integrity check failed.');
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function loadFile(name) {
  const response = await fetch(name,{credentials:'omit'});
  if (!response.ok) throw Error('Snapshot is unavailable.');
  return parseFile(name,new Uint8Array(await response.arrayBuffer()));
}

export async function reproduce(row) {
  const {i,book,pre,post,slot} = row;
  const p = (await decode(book))[i];
  if (!p || slot<=book.slot || !p.reserves.every((r,k)=>r+(p.pnl?.[k]??0n)===BigInt(pre[k]))) throw Error('Vault state does not match.');
  const amount = BigInt(post[0])-BigInt(pre[0]);
  const observed = BigInt(pre[1])-BigInt(post[1]);
  if (amount<=0n || observed<=0n) throw Error('Unexpected swap direction.');
  const result = venue(p)(amount);
  if (result?.out!==observed || String(result.fees)!==row.feeModel) throw Error('Model and receipt differ.');
  return {amount,observed,model:result.out,vaults:p.vaults};
}

export function compareTransaction(t,row,vaults) {
  if (!t || !t.meta || t.meta.err!==null || t.slot!==row.slot || t.transaction.signatures[0]!==row.signature) return false;
  const {writable=[],readonly=[]} = t.meta.loadedAddresses??{};
  const keys = t.transaction.message.accountKeys.concat(writable,readonly);
  return vaults.every((key,i)=>{
    const j = keys.indexOf(key);
    const find = entries=>entries.find(e=>e.accountIndex===j)?.uiTokenAmount.amount;
    return j>=0 && find(t.meta.preTokenBalances)===row.pre[i] && find(t.meta.postTokenBalances)===row.post[i];
  });
}

export async function verifyChain(row,vaults) {
  const t = await rpc('getTransaction',[row.signature,{commitment:'finalized',encoding:'json',maxSupportedTransactionVersion:1}]);
  return compareTransaction(t,row,vaults);
}
