import {accounts} from './accounts.mjs'
import { createServer } from 'node:http'
import {createRequire} from 'node:module'
import {connect} from './mysql.mjs'
import { readFileSync, mkdirSync, readdirSync, realpathSync } from 'node:fs'
import { extname, join, resolve, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { timingSafeEqual,createHash } from 'node:crypto'
import { validate,params,insert } from './submit.mjs'

const base=dirname(fileURLToPath(import.meta.url)), web=join(base,'public')
const causes=JSON.parse(readFileSync(join(base,'causes.json'),'utf8'))
const types={'.ttf':'font/ttf','.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.webp':'image/webp','.woff2':'font/woff2','.svg':'image/svg+xml','.txt':'text/plain','.xml':'application/xml'}
const files=new Map()
function scan(d){
 for(const entry of readdirSync(d,{withFileTypes:true})){
  const fn=join(d,entry.name)
  if(entry.isDirectory())scan(fn)
  if(entry.isFile()&&types[extname(fn)])files.set(fn.slice(web.length).split(sep).join('/').replace(/\/index\.html$/,'')||'/',fn)
 }
}
scan(web)
const hash=s=>createHash('sha256').update(s).digest()
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
async function inbox(db,url){
 const page=Math.min(100000,Math.max(1,parseInt(url.searchParams.get('page'),10)||1))
 const open=url.searchParams.get('status')==='new'
 const rows=await db.prepare('SELECT * FROM enquiries '+(open?"WHERE status='new' ":'')+'ORDER BY created DESC LIMIT 26 OFFSET ?').all((page-1)*25)
 const link=p=>'/admin?page='+p+(open?'&amp;status=new':'')
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Enquiries | Upper Hands</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/inbox.css"></head><body>
 <main class="wrap space"><span class="eyebrow">Upper Hands Foundation</span><h1>Enquiries</h1><p>Donation amounts are expressions of interest. No payments are collected.</p><div class="actions"><a class="btn" href="/admin">All messages</a><a class="textlink" href="/admin?status=new">New only</a></div>
 ${!rows.length?'<p>No messages here.</p>':''}
 ${rows.slice(0,25).map(r=>`<article><small>${new Date(r.created).toISOString()} · ${esc(r.status)} · ${esc(r.ref)}</small><h3>${esc(r.name)} · ${esc(r.kind)}</h3><a class="textlink" href="mailto:${encodeURIComponent(r.email).replace('%40','@')}">${esc(r.email)}</a><p>${esc(r.cause)} ${r.amount?' · PKR '+r.amount:''}</p><p dir="auto">${esc(r.message)}</p>
 <form method="post" action="/admin"><input type="hidden" name="ref" value="${esc(r.ref)}"><input type="hidden" name="status" value="${r.status==='new'?'reviewed':'new'}"><button class="btn">${r.status==='new'?'Mark reviewed':'Reopen'}</button></form></article>`).join('')}
 <div class="actions">${page>1?'<a href="'+link(page-1)+'">Previous</a>':''}${rows.length>25?'<a href="'+link(page+1)+'">Next</a>':''}</div></main></body></html>`
}
export function application(dbPath,pass,origin,mysql,options={}){
 if(!mysql&&dbPath!==':memory:'){
  if(!dbPath||!dbPath.startsWith('/')||resolve(dbPath).startsWith(web+sep))throw Error('Set UHF_DB_PATH to a persistent absolute file path outside public.')
  mkdirSync(dirname(dbPath),{recursive:true,mode:0o700})
 }
 if(!pass||pass.length<20)throw Error('Set UHF_ADMIN_PASSWORD to a long random secret of at least 20 characters.')
 if(!/^https:\/\/[a-z0-9.-]+$/i.test(origin||''))throw Error('Set UHF_ORIGIN to your HTTPS origin without a trailing slash.')
 const db=mysql||new (createRequire(import.meta.url)('node:sqlite').DatabaseSync)(dbPath)
 if(!mysql){
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;')
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='enquiries'").get()){
   db.exec('BEGIN;'+readFileSync(join(base,'schema.sql'),'utf8')+'; COMMIT;')
  }
 }
 const member=accounts(db,causes,{origin,...options})
 const expected=hash('Basic '+Buffer.from('admin:'+pass).toString('base64'))
 const adminFailures=new Map()
 const server=createServer(async(req,res)=>{
  const send=(code,body,type='text/plain; charset=utf-8')=>{res.writeHead(code,{'Content-Type':type});res.end(body)}
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()')
  res.setHeader('Cross-Origin-Opener-Policy','same-origin')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains')
  // No inline scripts/styles on the site; Google profile photos need https: images.
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  res.setHeader('Cache-Control','no-store')
  try{
   const url=new URL(req.url,origin),p=url.pathname
   if((p==='/api/member'||p==='/api/profile')&&req.method==='GET')return await member(req,res,send)
   if(p==='/verify-email'&&req.method==='GET')return await member.verify(req,res,send,url)
   if((p==='/forgot-password'||p==='/reset-password')&&req.method==='GET')return await member.resetPage(req,res,send,url)
   if((p==='/auth/google'||p==='/auth/google/callback')&&req.method==='GET')return await member.google(req,res,send,url)
   const admin=p==='/admin'
   if(admin){
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    const adminIp=String(req.headers['x-forwarded-for']||'').split(',').map(x=>x.trim()).filter(Boolean).at(-1)||req.socket?.remoteAddress||'unknown'
    const adminItem=adminFailures.get(adminIp)
    if(adminItem&&adminItem.lockedUntil>Date.now())return send(429,'Too many attempts. Please try again later.')
    if(!timingSafeEqual(hash(req.headers.authorization||''),expected)){
     const item=adminItem||{count:0,lockedUntil:0,last:0}
     if(Date.now()-item.last>600000)item.count=0
     item.count++;item.last=Date.now()
     if(item.count>=10)item.lockedUntil=Date.now()+900000
     adminFailures.set(adminIp,item)
     res.setHeader('WWW-Authenticate','Basic realm="Upper Hands Inbox", charset="UTF-8"')
     return send(401,'Authentication required')
    }
    adminFailures.delete(adminIp)
   }
   if(req.method==='POST'){
    if(req.headers.origin!==origin)return send(403,'Invalid origin')
    if(!admin&&p!=='/api/enquiries'&&p!=='/api/member')return send(404,'Not found')
    let body='',bytes=0
    req.setEncoding('utf8')
    for await(const s of req){bytes+=Buffer.byteLength(s);if(bytes>12000)return send(413,'Too large');body+=s}
    if(p==='/api/member')return await member(req,res,send,body)
    if(admin){
     const data=new URLSearchParams(body),s=data.get('status')
     if(!['new','reviewed'].includes(s)||!data.get('ref'))return send(400,'Invalid status')
     await db.prepare('UPDATE enquiries SET status=? WHERE ref=?').run(s,data.get('ref'))
     res.writeHead(303,{Location:'/admin'});return res.end()
    }
    if(!req.headers['content-type']?.startsWith('application/json'))return send(415,'JSON required')
    let row
    try{row=validate(JSON.parse(body),causes)}catch{}
    if(!row||row[1]==='volunteer')return send(400,'{"ok":false}','application/json')
    const {changes}=await db.prepare(insert).run(...params(row))
    return send(changes?201:429,JSON.stringify(changes?{ok:true,ref:row[0]}:{ok:false}),'application/json')
   }
   if(!['GET','HEAD'].includes(req.method))return send(405,'Unsupported method')
   if(admin)return send(200,await inbox(db,url),types['.html'])
   const clean=p.replace(/\/index\.html$/,'').replace(/\/+$/,'')||'/'
   const file=files.get(clean)
   if(!file)return send(404,'Page not found. <a href="/">Upper Hands Foundation</a>',types['.html'])
   if(clean!==p){res.writeHead(301,{Location:clean+url.search});return res.end()}
   res.setHeader('Cache-Control',/(^|\/)(sign-in|sign-up|account|volunteer)$/.test(clean)?'no-store':extname(file)==='.html'?'no-cache':'public, max-age=86400')
   return send(200,readFileSync(file),types[extname(file)])
  }catch{return send(500,'Unable to complete request')}
 })
 server.once('close',()=>db.close())
 return server
}
const entryPath=fileURLToPath(import.meta.url)
let isMain=false
try{isMain=!!process.argv[1]&&realpathSync(process.argv[1])===realpathSync(entryPath)}catch{}
if(isMain||process.env.UHF_DB_PATH||process.env.UHF_USE_MYSQL==='1'){
 process.umask(0o077)
 const port=Number(process.env.PORT)||3000
 const start=mysql=>application(process.env.UHF_DB_PATH,process.env.UHF_ADMIN_PASSWORD,process.env.UHF_ORIGIN,mysql).listen(port,'0.0.0.0',()=>console.log('Upper Hands Foundation listening on port '+port))
 if(process.env.UHF_USE_MYSQL==='1'){
  if(!process.env.DATABASE_URL)throw Error('UHF_USE_MYSQL=1 but DATABASE_URL is not set. Refusing to fall back to SQLite.')
  connect(process.env.DATABASE_URL).then(start).catch(e=>{console.error('MySQL connection failed, not starting:',e.message);process.exit(1)})
 }else start()
}
