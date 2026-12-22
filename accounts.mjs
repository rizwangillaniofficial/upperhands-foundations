import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {applicationRow,insert,params,statusQuery} from './submit.mjs'
import {createMailer} from './mailer.mjs'
const derive=promisify(scrypt)
const hash=s=>createHash('sha256').update(s).digest('hex')
const cookie='__Host-uhf'
const oauthCookie='__Host-uhf-oauth'
const lifetime=7*86400
const secret=(pass,salt)=>derive(pass,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
const cookieValue=(req,name)=>req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||''
export function accounts(db,causes,options={}){
 if(!db.mysql){
  db.exec(`PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,digest BLOB NOT NULL,created INTEGER NOT NULL,email_verified INTEGER NOT NULL DEFAULT 1,photo TEXT);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS applications(member TEXT PRIMARY KEY REFERENCES members(id),ref TEXT UNIQUE NOT NULL REFERENCES enquiries(ref));
  CREATE TABLE IF NOT EXISTS oauth_pending(state TEXT PRIMARY KEY,browser TEXT,verifier TEXT,destination TEXT,expires INTEGER);
  CREATE TABLE IF NOT EXISTS email_verifications(token_hash TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),expires INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
  CREATE INDEX IF NOT EXISTS oauth_expiry ON oauth_pending(expires);
  CREATE INDEX IF NOT EXISTS verification_expiry ON email_verifications(expires);`)
  // Idempotent migration for databases created before email verification:
  // existing members are grandfathered as verified (DEFAULT 1).
  const cols=db.prepare('PRAGMA table_info(members)').all().map(r=>r.name)
  if(!cols.includes('email_verified'))db.exec('ALTER TABLE members ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1')
  if(!cols.includes('photo'))db.exec('ALTER TABLE members ADD COLUMN photo TEXT')
 }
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
 const failures=new Map()
 const ipOf=req=>String(req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket?.remoteAddress||'unknown'
 function lockRemaining(key){
  const item=failures.get(key)
  return item&&item.lockedUntil>Date.now()?item.lockedUntil-Date.now():0
 }
 function recordFailure(key,max=5){
  const now=Date.now()
  if(failures.size>5000)for(const [k,r] of failures)if(r.lockedUntil<=now&&now-r.last>3600000)failures.delete(k)
  const item=failures.get(key)||{count:0,lockedUntil:0,last:0}
  if(now-item.last>3600000)item.count=0
  item.count++;item.last=now
  if(item.count>=max)item.lockedUntil=now+Math.min(3600000,900000*2**Math.floor((item.count-max)/5))
  failures.set(key,item)
 }
 const sessionCookie=v=>cookie+'='+v+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+(v?lifetime:0)
 async function startSession(res,user,oldToken,extraCookies=[]){
  const raw=randomBytes(32).toString('hex')
  await db.prepare('DELETE FROM sessions WHERE token=? OR expires<=?').run(oldToken,Date.now())
  await db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(raw),user.id,Date.now()+1000*lifetime)
  res.setHeader('Set-Cookie',[sessionCookie(raw),...extraCookies])
 }
 const mailer=options.mailer!==undefined?options.mailer:createMailer(options.env||process.env)
 const escHtml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 async function sendVerification(user){
  const token=randomBytes(32).toString('hex')
  await db.prepare('DELETE FROM email_verifications WHERE member=? OR expires<=?').run(user.id,Date.now())
  await db.prepare('INSERT INTO email_verifications VALUES(?,?,?)').run(hash(token),user.id,Date.now()+(options.emailVerifyTtlMs??86400000))
  if(!mailer)return false
  const link=options.origin+'/verify-email?token='+token
  try{
   await mailer({
    to:user.email,
    subject:'Verify your email — Upper Hands Foundation',
    text:'Assalam-o-Alaikum '+user.name+',\n\nWelcome to Upper Hands Foundation. Please verify your email address by opening this link (valid for 24 hours):\n'+link+'\n\nAfter verifying, sign in at '+options.origin+'/sign-in\n\nIf you did not create this account, please ignore this email.',
    html:'<!doctype html><html><body style="margin:0;background:#f4f7f7;font-family:Arial,Helvetica,sans-serif;color:#123"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden"><tr><td style="background:#062a4d;padding:28px 36px;color:#ffffff"><div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#7fd4e6">Upper Hands Foundation</div><div style="font-size:26px;font-weight:bold;margin-top:6px">Verify your email</div></td></tr><tr><td style="padding:32px 36px"><p style="margin:0 0 14px">Assalam-o-Alaikum <strong>'+escHtml(user.name)+'</strong>,</p><p style="margin:0 0 22px;line-height:1.6">Welcome to Upper Hands Foundation. Please confirm your email address to activate your account, then sign in.</p><p style="margin:0 0 26px"><a href="'+link+'" style="display:inline-block;background:#0a7ea4;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 30px;border-radius:999px">Verify my email</a></p><p style="margin:0 0 8px;font-size:13px;color:#567">Button not working? Copy this link into your browser (valid for 24 hours):</p><p style="margin:0 0 22px;font-size:13px;word-break:break-all"><a href="'+link+'" style="color:#0a7ea4">'+link+'</a></p><p style="margin:0;font-size:13px;color:#567">If you did not create this account, please ignore this email.</p></td></tr><tr><td style="padding:18px 36px;background:#eef5f7;font-size:12px;color:#567">Upper Hands Foundation · Education, Healthcare &amp; Community Welfare</td></tr></table></td></tr></table></body></html>'
   })
   return true
  }catch(e){console.error('Verification email failed:',e.message);return false}
 }
 const handler=async (req,res,send,body)=>{
  const reply=(data={},status=200)=>send(status,JSON.stringify(data),'application/json')
  const value=cookieValue(req,cookie)
  const token=hash(value)
  const set=v=>res.setHeader('Set-Cookie',sessionCookie(v))
  let user=await db.prepare('SELECT members.id AS id,members.name AS name,members.email AS email,members.email_verified AS email_verified,members.photo AS photo,members.created AS created FROM sessions JOIN members ON sessions.member=members.id WHERE token=? AND expires>?').get(token,Date.now())
  const status=async()=>user?reply({user:{name:user.name,email:user.email,verified:Boolean(user.email_verified),photo:user.photo||null,memberSince:user.created},application:await db.prepare(statusQuery).get(user.id)||null}):reply({user:null})
  if(req.method==='GET')return await status()
  if(req.method!=='POST')return reply({},405)
  if(!req.headers['content-type']?.startsWith('application/json'))return reply({},415)
  let data
  try{data=JSON.parse(body)}catch{return reply({},400)}
  const action=data?.action
  if(action==='logout-all'){
   if(user)await db.prepare('DELETE FROM sessions WHERE member=?').run(user.id)
   set('')
   return reply({ok:true})
  }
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
  if(action==='resend-verification'){
   const email=typeof data.email==='string'?data.email.toLowerCase().trim():''
   // Always the same generic response: no account enumeration.
   const generic=()=>reply({ok:true,message:'If an unverified account exists for that email, a new verification link has been sent.'})
   if(email.length>180||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))return generic()
   if(limited('resend:'+email,3)||limited('resend-ip:'+ipOf(req),10))return generic()
   const found=await db.prepare('SELECT * FROM members WHERE email=?').get(email)
   if(found&&!found.email_verified)await sendVerification(found)
   return generic()
  }
  if(!['signup','login'].includes(action))return reply({},400)
  const email=typeof data.email==='string'?data.email.toLowerCase().trim():'',pass=data.password
  const name=typeof data.name==='string'?data.name.trim():''
  if(email.length>180||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||typeof pass!=='string'||pass.length<12||pass.length>128)return reply({error:'invalid-input',message:'Please check your details and try again.'},400)
  if(action==='signup'&&(name.length<2||name.length>100||/[\u0000-\u001f]/.test(name)))return reply({error:'invalid-input',message:'Please check your details and try again.'},400)
  const common=['password1234','password12345','qwerty123456','123456789012','1234567890ab','letmein12345','admin1234567','upperhands123','pakistan1234','iloveyou1234','football1234','monkey123456','dragon123456','sunshine1234','princess1234','welcome12345','shadow123456','superman1234','charlie12345','aa1234567890']
  if(action==='signup'&&common.includes(pass.toLowerCase()))return reply({error:'weak-password',message:'That password is too common. Please choose a stronger one.'},400)
  if(active>=4||limited('email:'+email,10)||limited('all',300))return reply({error:'too-many-attempts',message:'Too many attempts. Please try again later.'},429)
  const lockKey='login:'+email+'|'+ipOf(req)
  if(action==='login'&&(lockRemaining(lockKey)||lockRemaining('login-ip:'+ipOf(req))))return reply({error:'too-many-attempts',message:'Too many failed attempts. Please wait and try again later.'},429)
  const found=await db.prepare('SELECT * FROM members WHERE email=?').get(email)
  const salt=found?.salt||randomBytes(24).toString('hex')
  active++
  let digest
  try{digest=await secret(pass,salt)}finally{active--}
  if(action==='signup'){
   user={id:randomUUID(),email,name}
   if(!(await db.prepare('INSERT OR IGNORE INTO members(id,name,email,salt,digest,created,email_verified,photo) VALUES(?,?,?,?,?,?,0,NULL)').run(user.id,name,email,salt,digest,Date.now())).changes)return reply({error:'taken',message:'An account with that email already exists.'},409)
   const emailSent=await sendVerification(user)
   return reply({ok:true,verificationRequired:true,emailSent,message:emailSent?'Account created. We sent a verification link to your email — please verify, then sign in.':'Account created, but we could not send the verification email right now. Please use Resend verification in a little while, or contact support.'})
  }
  if(!found||!timingSafeEqual(found.digest,digest)){
   recordFailure(lockKey);recordFailure('login-ip:'+ipOf(req),20)
   return reply({error:'invalid',message:'Invalid email or password.'},401)
  }
  failures.delete(lockKey)
  if(!found.email_verified)return reply({error:'unverified',canResend:true,message:'Please verify your email first. Check your inbox for the verification link, or resend it below.'},403)
  user=found
  await startSession(res,user,token)
  return await status()
 }
 // Google OAuth 2.0 authorization-code flow with PKCE. State is single-use,
 // bound to a short-lived browser cookie, and stored in oauth_pending so it
 // works identically on SQLite and on the Hostinger MySQL adapter.
 handler.google=async(req,res,send,url)=>{
  const env=options.env||process.env
  const clientId=env.GOOGLE_CLIENT_ID,clientSecret=env.GOOGLE_CLIENT_SECRET
  const redirectUri=options.origin+'/auth/google/callback'
  const clearOauth=oauthCookie+'=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
  const redirect=(location,extraCookies=[])=>{
   if(extraCookies.length)res.setHeader('Set-Cookie',extraCookies)
   res.setHeader('Location',location)
   return send(303,'')
  }
  if(!clientId||!clientSecret){
   return send(503,'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google sign-in | Upper Hands Foundation</title><link rel="stylesheet" href="/style.css"></head><body><main class="wrap space"><span class="eyebrow">Upper Hands Foundation</span><h1>Google sign-in is not available yet</h1><p>Please sign in with your email address and password for now.</p><div class="actions"><a class="btn dark" href="/sign-in">Sign in with email</a></div></main></body></html>','text/html; charset=utf-8')
  }
  if(url.pathname==='/auth/google'){
   if(limited('google-start',120))return send(429,'Too many attempts. Please try again later.')
   const lang=['ar','bn','da','de','es','fr','nb','nl','sv','tr','ur'].includes(url.searchParams.get('lang'))?'/'+url.searchParams.get('lang'):''
   const destination=lang+(url.searchParams.get('next')==='volunteer'?'/volunteer':'/account')
   const state=randomBytes(32).toString('hex')
   const browser=randomBytes(32).toString('hex')
   const verifier=randomBytes(32).toString('base64url')
   const challenge=createHash('sha256').update(verifier).digest('base64url')
   await db.prepare('DELETE FROM oauth_pending WHERE expires<=?').run(Date.now())
   await db.prepare('INSERT INTO oauth_pending VALUES(?,?,?,?,?)').run(state,hash(browser),verifier,destination,Date.now()+600000)
   const auth=new URL('https://accounts.google.com/o/oauth2/v2/auth')
   auth.search=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:'openid email profile',state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'}).toString()
   res.setHeader('Set-Cookie',oauthCookie+'='+browser+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=600')
   res.setHeader('Location',auth.toString())
   return send(302,'')
  }
  // Callback: consume the state exactly once before doing anything else.
  if(limited('google-callback',120))return redirect('/sign-in?error=google',[clearOauth])
  const state=url.searchParams.get('state')||'',code=url.searchParams.get('code')||''
  const browser=cookieValue(req,oauthCookie)
  let pending=null
  if(/^[0-9a-f]{64}$/.test(state)&&browser){
   pending=await db.prepare(`DELETE FROM oauth_pending WHERE state=? AND browser=? AND expires>${Date.now()} RETURNING destination,verifier`).get(state,hash(browser))
  }
  const destination=/^(\/(ar|bn|da|de|es|fr|nb|nl|sv|tr|ur))?\/(account|volunteer)$/.test(pending?.destination||'')?pending.destination:'/account'
  const base=destination.replace(/\/(account|volunteer)$/,'')
  const fail=()=>redirect(base+'/sign-in?error=google',[clearOauth])
  if(!pending||url.searchParams.get('error')||!code)return fail()
  const fetchImpl=options.fetch||fetch
  let profile
  try{
   const tokenRes=await fetchImpl('https://oauth2.googleapis.com/token',{
    method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,code,grant_type:'authorization_code',redirect_uri:redirectUri,code_verifier:pending.verifier||''}).toString(),
    signal:AbortSignal.timeout(10000)
   })
   if(!tokenRes.ok)return fail()
   const tokens=await tokenRes.json()
   if(!tokens?.access_token)return fail()
   const infoRes=await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo',{
    headers:{Authorization:'Bearer '+tokens.access_token},
    signal:AbortSignal.timeout(10000)
   })
   if(!infoRes.ok)return fail()
   profile=await infoRes.json()
  }catch{return fail()}
  const email=typeof profile?.email==='string'?profile.email.toLowerCase().trim():''
  const photo=typeof profile?.picture==='string'&&profile.picture.length<=500&&/^https:\/\//.test(profile.picture)?profile.picture:null
  if(!profile?.sub||profile.email_verified!==true||email.length>180||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))return fail()
  let user=await db.prepare('SELECT * FROM members WHERE email=?').get(email)
  if(!user){
   const name=(typeof profile.name==='string'?profile.name.replace(/[\u0000-\u001f]/g,' ').trim():'').slice(0,100)||email.split('@')[0].slice(0,100)
   user={id:randomUUID(),email,name:name.length>=2?name:'Member'}
   // Random digest: Google-created accounts have no usable password login.
   // Google has already verified the email, so the account starts verified.
   const created=await db.prepare('INSERT OR IGNORE INTO members(id,name,email,salt,digest,created,email_verified,photo) VALUES(?,?,?,?,?,?,1,?)').run(user.id,user.name,email,randomBytes(24).toString('hex'),randomBytes(64),Date.now(),photo)
   if(!created.changes)user=await db.prepare('SELECT * FROM members WHERE email=?').get(email)
   if(!user)return fail()
  }
  // Verified-email linking: mark verified and refresh the Google photo.
  await db.prepare('UPDATE members SET email_verified=1,photo=COALESCE(?,photo) WHERE id=?').run(photo,user.id)
  await startSession(res,user,hash(cookieValue(req,cookie)),[clearOauth])
  res.setHeader('Location',destination)
  return send(303,'')
 }
 handler.verify=async(req,res,send,url)=>{
  const page=(title,heading,text,ok)=>send(ok?200:400,'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | Upper Hands Foundation</title><link rel="stylesheet" href="/style.css"></head><body><main class="wrap space"><span class="eyebrow">Upper Hands Foundation</span><h1>'+heading+'</h1><p>'+text+'</p><div class="actions"><a class="btn dark" href="/sign-in">Sign in</a></div></main></body></html>','text/html; charset=utf-8')
  const token=url.searchParams.get('token')||''
  if(!/^[0-9a-f]{64}$/.test(token))return page('Verification link','This link is not valid','The verification link is incomplete or has already been used. Please sign in and use Resend verification to get a new link.',false)
  const row=await db.prepare('SELECT member,expires FROM email_verifications WHERE token_hash=?').get(hash(token))
  if(row)await db.prepare('DELETE FROM email_verifications WHERE token_hash=?').run(hash(token))
  if(!row||row.expires<=Date.now())return page('Verification link','This link has expired','Verification links are valid for 24 hours and can be used once. Please sign in and use Resend verification to get a new link.',false)
  await db.prepare('UPDATE members SET email_verified=1 WHERE id=?').run(row.member??row.member_id)
  return page('Email verified','✓ Email verified','Thank you — your email address is verified and your account is active. Please sign in to continue.',true)
 }
 return handler
}
