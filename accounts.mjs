import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {applicationRow,insert,params,statusQuery} from './submit.mjs'
const derive=promisify(scrypt)
const hash=s=>createHash('sha256').update(s).digest('hex')
const cookie='__Host-uhf'
const lifetime=7*86400
const secret=(pass,salt)=>derive(pass,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
export function accounts(db,causes){
 if(!db.mysql)db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,digest BLOB NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS applications(member TEXT PRIMARY KEY REFERENCES members(id),ref TEXT UNIQUE NOT NULL REFERENCES enquiries(ref));
 CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);`)
 const attempts=new Map()
 let active=0
 function limited(key,max){
  const now=Date.now()
  if(attempts.size>2000)for(const [k,r] of attempts)if(r.end<=now)attempts.delete(k)
  const item=attempts.get(key)
  if(item&&item.end>now)return ++item.count>max
  if(attempts.size>5000)return true
  attempts.set(key,{count:1,end:now+600000})
  return false
 }
 return async (req,res,send,body)=>{
  const reply=(data={},status=200)=>send(status,JSON.stringify(data),'application/json')
  const value=req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1)||''
  const token=hash(value)
  const set=v=>res.setHeader('Set-Cookie',cookie+'='+v+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+(v?lifetime:0))
  let user=await db.prepare('SELECT id,name,email FROM sessions JOIN members ON sessions.member=members.id WHERE token=? AND expires>?').get(token,Date.now())
  const status=async()=>user?reply({user:{name:user.name,email:user.email},application:await db.prepare(statusQuery).get(user.id)||null}):reply({user:null})
  if(req.method==='GET')return await status()
  if(req.method!=='POST')return reply({},405)
  if(!req.headers['content-type']?.startsWith('application/json'))return reply({},415)
  let data
  try{data=JSON.parse(body)}catch{return reply({},400)}
  const action=data?.action
  if(action==='logout'){
   await db.prepare('DELETE FROM sessions WHERE token=?').run(token)
   set('')
   return reply({ok:true})
  }
  if(action==='volunteer'){
   if(!user)return reply({},401)
   if(await db.prepare(statusQuery).get(user.id))return await status()
   const row=applicationRow(user,data,causes)
   if(!row)return reply({},400)
   if(db.mysql){
    try{if(!await db.apply(params(row),user.id))return reply({},429)}catch{return reply({},409)}
   }else{
    db.exec('BEGIN IMMEDIATE')
    try{
     if(!db.prepare(insert).run(...params(row)).changes){db.exec('ROLLBACK');return reply({},429)}
     db.prepare('INSERT INTO applications VALUES(?,?)').run(user.id,row[0])
     db.exec('COMMIT')
    }catch{db.exec('ROLLBACK');return reply({},409)}
   }
   return await status()
  }
  if(!['signup','login'].includes(action))return reply({},400)
  const email=typeof data.email==='string'?data.email.toLowerCase().trim():'',pass=data.password
  const name=typeof data.name==='string'?data.name.trim():''
  if(email.length>180||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||typeof pass!=='string'||pass.length<12||pass.length>128)return reply({},400)
  if(action==='signup'&&(name.length<2||name.length>100||/[\u0000-\u001f]/.test(name)))return reply({},400)
  if(active>=4||limited('email:'+email,10)||limited('all',300))return reply({},429)
  const found=await db.prepare('SELECT * FROM members WHERE email=?').get(email)
  const salt=found?.salt||randomBytes(24).toString('hex')
  active++
  let digest
  try{digest=await secret(pass,salt)}finally{active--}
  if(action==='signup'){
   user={id:randomUUID(),email,name}
   if(!(await db.prepare('INSERT OR IGNORE INTO members VALUES(?,?,?,?,?,?)').run(user.id,name,email,salt,digest,Date.now())).changes)return reply({},409)
  }else{
   if(!found||!timingSafeEqual(found.digest,digest))return reply({},401)
   user=found
  }
  const raw=randomBytes(32).toString('hex')
  await db.prepare('DELETE FROM sessions WHERE token=? OR expires<=?').run(token,Date.now())
  await db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(raw),user.id,Date.now()+1000*lifetime)
  set(raw)
  return await status()
 }
}
