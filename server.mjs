import {createServer} from 'node:http';
import {readdir,readFile} from 'node:fs/promises';
import {extname} from 'node:path';

const root = new URL('web/',import.meta.url);
const mime = {'.css':'text/css','.html':'text/html','.json':'application/json','.mjs':'text/javascript','.woff2':'font/woff2','.txt':'text/plain','.svg':'image/svg+xml'};
const files = new Set((await readdir(root,{recursive:true})).map(s=>s.replaceAll('\\','/')));
const port = Number(process.env.PORT||4096);

const server = createServer(async (req,res)=>{
  const path = req.url.split('?')[0].slice(1)||'index.html';
  const type = mime[extname(path)];
  if (!files.has(path)||!type||!['GET','HEAD'].includes(req.method)) return res.writeHead(404).end();
  try {
    const bytes = await readFile(new URL(path,root));
    res.writeHead(200,{'Cache-Control':'no-store','Content-Type':type,'X-Content-Type-Options':'nosniff'});
    res.end(req.method==='GET' ? bytes : undefined);
  } catch { res.writeHead(500).end() }
});
server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port));
