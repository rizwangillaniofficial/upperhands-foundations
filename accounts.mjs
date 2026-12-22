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
  CREATE TABLE IF NOT EXISTS password_resets(token_hash TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES members(id),expires INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
  CREATE INDEX IF NOT EXISTS oauth_expiry ON oauth_pending(expires);
  CREATE INDEX IF NOT EXISTS verification_expiry ON email_verifications(expires);
  CREATE INDEX IF NOT EXISTS reset_expiry ON password_resets(expires);`)
  // Idempotent migration for databases created before email verification:
  // existing members are grandfathered as verified (DEFAULT 1).
  const cols=db.prepare('PRAGMA table_info(members)').all().map(r=>r.name)
  if(!cols.includes('email_verified'))db.exec('ALTER TABLE members ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1')
  if(!cols.includes('photo'))db.exec('ALTER TABLE members ADD COLUMN photo TEXT')
  if(!cols.includes('google_sub'))db.exec('ALTER TABLE members ADD COLUMN google_sub TEXT')
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS members_google_sub ON members(google_sub)')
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
 const ipOf=req=>String(req.headers['x-forwarded-for']||'').split(',').map(x=>x.trim()).filter(Boolean).at(-1)||req.socket?.remoteAddress||'unknown'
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
 const commonPasswords=['password1234','password12345','qwerty123456','123456789012','1234567890ab','letmein12345','admin1234567','upperhands123','pakistan1234','iloveyou1234','football1234','monkey123456','dragon123456','sunshine1234','princess1234','welcome12345','shadow123456','superman1234','charlie12345','aa1234567890']
 const passwordProblem=pass=>typeof pass!=='string'||pass.length<12||pass.length>128?'invalid':commonPasswords.includes(pass.toLowerCase())?'weak':null
 const pkt=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',day:'numeric',month:'long',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date())+' (Pakistan time)'
 const shell=(title,inner)=>'<!doctype html><html><body style="margin:0;background:#f4f7f7;font-family:Arial,Helvetica,sans-serif;color:#123"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden"><tr><td style="background:#062a4d;padding:28px 36px;color:#ffffff"><div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#7fd4e6">Upper Hands Foundation</div><div style="font-size:26px;font-weight:bold;margin-top:6px">'+title+'</div></td></tr><tr><td style="padding:32px 36px">'+inner+'</td></tr><tr><td style="padding:18px 36px;background:#eef5f7;font-size:12px;color:#567">Upper Hands Foundation · Education, Healthcare &amp; Community Welfare</td></tr></table></td></tr></table></body></html>'
 const btn=(link,label)=>'<p style="margin:0 0 26px"><a href="'+link+'" style="display:inline-block;background:#0a7ea4;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 30px;border-radius:999px">'+label+'</a></p>'
 const para=t=>'<p style="margin:0 0 14px;line-height:1.6">'+t+'</p>'
 const small=t=>'<p style="margin:0 0 8px;font-size:13px;color:#567;line-height:1.6">'+t+'</p>'
 // Fire-and-forget: a mail failure must never break sign-in/sign-up/reset.
 function notify(mail){
  if(!mailer)return
  try{const r=mailer(mail);if(r&&r.catch)r.catch(e=>console.error('Notification email failed:',e.message))}
  catch(e){console.error('Notification email failed:',e.message)}
 }
 function sendWelcome(user,viaGoogle){
  const link=options.origin+'/sign-in'
  notify({
   to:user.email,
   subject:'Welcome to Upper Hands Foundation — your account is active',
   text:'Assalam-o-Alaikum '+user.name+',\n\nWelcome to Upper Hands Foundation. Your account is now active'+(viaGoogle?' and you have just signed in with Google':'')+'.\nSign in at '+link+'\n\nSecurity tip: never share your password with anyone. We will never ask for it by email or phone.\n\nخوش آمدید! آپ کا اکاؤنٹ فعال ہو گیا ہے۔ اپنا پاس ورڈ کسی کے ساتھ شیئر نہ کریں۔',
   html:shell('Welcome',para('Assalam-o-Alaikum <strong>'+escHtml(user.name)+'</strong>,')+para('Welcome to Upper Hands Foundation. Your account is now active'+(viaGoogle?' and you have just signed in with Google':'')+'.')+btn(link,'Sign in')+small('Security tip: never share your password with anyone. We will never ask for it by email or phone.')+small('خوش آمدید! آپ کا اکاؤنٹ فعال ہو گیا ہے۔ اپنا پاس ورڈ کسی کے ساتھ شیئر نہ کریں۔'))
  })
 }
 function sendSignInAlert(user,method,ip){
  const when=pkt(),link=options.origin+'/forgot-password'
  notify({
   to:user.email,
   subject:'New sign-in to your Upper Hands Foundation account',
   text:'Assalam-o-Alaikum '+user.name+',\n\nYour Upper Hands Foundation account was just signed in to using '+method+'.\nDate and time: '+when+(ip&&ip!=='unknown'?'\nIP address: '+ip:'')+'\n\nIf this was you, no action is needed.\nIf this was not you, reset your password immediately: '+link+'\n\nآپ کے اکاؤنٹ میں سائن اِن ہوا ہے ('+when+')۔ اگر یہ آپ نہیں تھے تو فوراً اپنا پاس ورڈ تبدیل کریں: '+link,
   html:shell('New sign-in',para('Assalam-o-Alaikum <strong>'+escHtml(user.name)+'</strong>,')+para('Your Upper Hands Foundation account was just signed in to using <strong>'+escHtml(method)+'</strong>.')+para('Date and time: <strong>'+when+'</strong>'+(ip&&ip!=='unknown'?'<br>IP address: '+escHtml(ip):''))+para('If this was you, no action is needed. <strong>If this was not you, reset your password immediately.</strong>')+btn(link,'Reset my password')+small('آپ کے اکاؤنٹ میں سائن اِن ہوا ہے۔ اگر یہ آپ نہیں تھے تو فوراً اپنا پاس ورڈ تبدیل کریں۔'))
  })
 }
 function sendPasswordChanged(user){
  const when=pkt(),link=options.origin+'/forgot-password'
  notify({
   to:user.email,
   subject:'Your Upper Hands Foundation password was changed',
   text:'Assalam-o-Alaikum '+user.name+',\n\nThe password for your Upper Hands Foundation account was changed on '+when+'. All existing sessions have been signed out.\n\nIf you did not make this change, reset your password immediately: '+link+'\n\nآپ کا پاس ورڈ تبدیل ہو گیا ہے ('+when+')۔ اگر یہ تبدیلی آپ نے نہیں کی تو فوراً پاس ورڈ دوبارہ تبدیل کریں: '+link,
   html:shell('Password changed',para('Assalam-o-Alaikum <strong>'+escHtml(user.name)+'</strong>,')+para('The password for your Upper Hands Foundation account was changed on <strong>'+when+'</strong>. All existing sessions have been signed out.')+para('<strong>If you did not make this change, reset your password immediately.</strong>')+btn(link,'Reset my password')+small('آپ کا پاس ورڈ تبدیل ہو گیا ہے۔ اگر یہ تبدیلی آپ نے نہیں کی تو فوراً پاس ورڈ دوبارہ تبدیل کریں۔'))
  })
 }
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
    text:'Assalam-o-Alaikum '+user.name+',\n\nWelcome to Upper Hands Foundation. Please verify your email address by opening this link (valid for 24 hours):\n'+link+'\n\nAfter verifying, sign in at '+options.origin+'/sign-in\n\nIf you did not create this account, please ignore this email.\n\nبراہ کرم اپنے ای میل ایڈریس کی تصدیق کریں۔ یہ لنک 24 گھنٹے کے لیے کارآمد ہے۔',
    html:shell('Verify your email',para('Assalam-o-Alaikum <strong>'+escHtml(user.name)+'</strong>,')+para('Welcome to Upper Hands Foundation. Please confirm your email address to activate your account, then sign in.')+btn(link,'Verify my email')+small('Button not working? Copy this link into your browser (valid for 24 hours):')+'<p style="margin:0 0 22px;font-size:13px;word-break:break-all"><a href="'+link+'" style="color:#0a7ea4">'+link+'</a></p>'+small('If you did not create this account, please ignore this email.')+small('براہ کرم اپنے ای میل ایڈریس کی تصدیق کریں۔ یہ لنک 24 گھنٹے کے لیے کارآمد ہے۔'))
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
  if(action==='forgot-password'){
   const email=typeof data.email==='string'?data.email.toLowerCase().trim():''
   // Always the same generic response: no account enumeration, even when rate limited.
   const generic=()=>reply({ok:true,message:'If an account exists for that email, a password reset link has been sent.'})
   if(email.length>180||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))return generic()
   if(limited('forgot:'+email,3)||limited('forgot-ip:'+ipOf(req),10))return generic()
   const found=await db.prepare('SELECT * FROM members WHERE email=?').get(email)
   if(found){
    const token=randomBytes(32).toString('hex')
    await db.prepare('DELETE FROM password_resets WHERE member=? OR expires<=?').run(found.id,Date.now())
    await db.prepare('INSERT INTO password_resets VALUES(?,?,?)').run(hash(token),found.id,Date.now()+(options.passwordResetTtlMs??3600000))
    const link=options.origin+'/reset-password?token='+token
    notify({
     to:found.email,
     subject:'Reset your Upper Hands Foundation password',
     text:'Assalam-o-Alaikum '+found.name+',\n\nWe received a request to reset the password for your Upper Hands Foundation account. Open this link to choose a new password (valid for 1 hour, can be used once):\n'+link+'\n\nAfter resetting, sign in at '+options.origin+'/sign-in\n\nIf you did not request this, please ignore this email — your password will not change.\n\nپاس ورڈ دوبارہ مقرر کرنے کے لیے یہ لنک کھولیں۔ یہ لنک ایک گھنٹے کے لیے کارآمد ہے اور صرف ایک بار استعمال ہو سکتا ہے۔ اگر آپ نے یہ درخواست نہیں کی تو اس ای میل کو نظر انداز کریں۔',
     html:shell('Reset your password',para('Assalam-o-Alaikum <strong>'+escHtml(found.name)+'</strong>,')+para('We received a request to reset the password for your Upper Hands Foundation account. Choose a new password using the button below. The link is valid for <strong>1 hour</strong> and can be used once.')+btn(link,'Choose a new password')+small('Button not working? Copy this link into your browser:')+'<p style="margin:0 0 22px;font-size:13px;word-break:break-all"><a href="'+link+'" style="color:#0a7ea4">'+link+'</a></p>'+small('If you did not request this, please ignore this email — your password will not change.')+small('پاس ورڈ دوبارہ مقرر کرنے کے لیے اوپر والا بٹن دبائیں۔ یہ لنک ایک گھنٹے کے لیے کارآمد ہے۔'))
    })
   }
   return generic()
  }
  if(action==='reset-password'){
   const token=(typeof data.token==='string'?(data.token.match(/[0-9a-fA-F]{64}/)||[''])[0]:'').toLowerCase(),pass=data.password
   const invalid=()=>reply({error:'invalid-token',message:'This reset link is invalid or has expired. Please request a new one.'},400)
   if(limited('reset-ip:'+ipOf(req),20))return reply({error:'too-many-attempts',message:'Too many attempts. Please try again later.'},429)
   const problem=passwordProblem(pass)
   if(problem==='weak')return reply({error:'weak-password',message:'That password is too common. Please choose a stronger one.'},400)
   if(problem)return reply({error:'invalid-input',message:'Please choose a password of at least 12 characters.'},400)
   if(!/^[0-9a-f]{64}$/.test(token))return invalid()
   const row=await db.prepare('SELECT password_resets.expires AS expires,members.id AS uid,members.name AS name,members.email AS email,members.salt AS salt,members.digest AS digest FROM password_resets JOIN members ON password_resets.member=members.id WHERE password_resets.token_hash=?').get(hash(token))
   if(!row||row.expires<=Date.now()){
    if(row)await db.prepare('DELETE FROM password_resets WHERE token_hash=?').run(hash(token))
    return invalid()
   }
   if(active>=4)return reply({error:'too-many-attempts',message:'Too many attempts. Please try again later.'},429)
   active++
   let sameDigest,newDigest
   const newSalt=randomBytes(24).toString('hex')
   try{sameDigest=await secret(pass,row.salt);newDigest=await secret(pass,newSalt)}finally{active--}
   if(row.digest&&row.digest.length===sameDigest.length&&timingSafeEqual(row.digest,sameDigest))return reply({error:'same-password',message:'Your new password must be different from your old password.'},400)
   // Consume the token atomically: single use even under concurrent requests.
   if(!(await db.prepare('DELETE FROM password_resets WHERE token_hash=?').run(hash(token))).changes)return invalid()
   // The emailed link proves mailbox ownership, so the account is verified too.
   await db.prepare('UPDATE members SET salt=?,digest=?,email_verified=1 WHERE id=?').run(newSalt,newDigest,row.uid)
   await db.prepare('DELETE FROM sessions WHERE member=?').run(row.uid)
   await db.prepare('DELETE FROM email_verifications WHERE member=?').run(row.uid)
   await db.prepare('DELETE FROM password_resets WHERE member=?').run(row.uid)
   failures.delete('login:'+row.email+'|'+ipOf(req))
   sendPasswordChanged({name:row.name,email:row.email})
   set('')
   return reply({ok:true,message:'Your password has been changed. Please sign in with your new password.'})
  }
  if(!['signup','login'].includes(action))return reply({},400)
  const email=typeof data.email==='string'?data.email.toLowerCase().trim():'',pass=data.password
  const name=typeof data.name==='string'?data.name.trim():''
  if(email.length>180||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||typeof pass!=='string'||pass.length<12||pass.length>128)return reply({error:'invalid-input',message:'Please check your details and try again.'},400)
  if(action==='signup'&&(name.length<2||name.length>100||/[\u0000-\u001f]/.test(name)))return reply({error:'invalid-input',message:'Please check your details and try again.'},400)
  const common=commonPasswords
  if(action==='signup'&&common.includes(pass.toLowerCase()))return reply({error:'weak-password',message:'That password is too common. Please choose a stronger one.'},400)
  if(active>=4||limited('email:'+email,10)||limited('auth-ip:'+ipOf(req),60))return reply({error:'too-many-attempts',message:'Too many attempts. Please try again later.'},429)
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
  if(!found||!found.digest||found.digest.length!==digest.length||!timingSafeEqual(found.digest,digest)){
   recordFailure(lockKey);recordFailure('login-ip:'+ipOf(req),20)
   return reply({error:'invalid',message:'Invalid email or password.'},401)
  }
  failures.delete(lockKey)
  if(!found.email_verified)return reply({error:'unverified',canResend:true,message:'Please verify your email first. Check your inbox for the verification link, or resend it below.'},403)
  user=found
  await startSession(res,user,token)
  sendSignInAlert(user,'email and password',ipOf(req))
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
   await db.prepare('INSERT INTO oauth_pending VALUES(?,?,?,?,?)').run(hash(state),hash(browser),verifier,destination,Date.now()+600000)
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
   pending=await db.prepare(`DELETE FROM oauth_pending WHERE state=? AND browser=? AND expires>${Date.now()} RETURNING destination,verifier`).get(hash(state),hash(browser))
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
  let isNew=false
  if(!user){
   const name=(typeof profile.name==='string'?profile.name.replace(/[\u0000-\u001f]/g,' ').trim():'').slice(0,100)||email.split('@')[0].slice(0,100)
   user={id:randomUUID(),email,name:name.length>=2?name:'Member'}
   // Random digest: Google-created accounts have no usable password login.
   // Google has already verified the email, so the account starts verified.
   const created=await db.prepare('INSERT OR IGNORE INTO members(id,name,email,salt,digest,created,email_verified,photo) VALUES(?,?,?,?,?,?,1,?)').run(user.id,user.name,email,randomBytes(24).toString('hex'),randomBytes(64),Date.now(),photo)
   isNew=Boolean(created.changes)
   if(!created.changes)user=await db.prepare('SELECT * FROM members WHERE email=?').get(email)
   if(!user)return fail()
  }
  // Bind the account to this Google identity: a different Google account
  // presenting the same email later must not take the account over.
  if(user.google_sub&&user.google_sub!==profile.sub)return fail()
  // Verified-email linking: mark verified and refresh the Google photo.
  await db.prepare('UPDATE members SET email_verified=1,photo=COALESCE(?,photo),google_sub=COALESCE(google_sub,?) WHERE id=?').run(photo,profile.sub,user.id)
  await startSession(res,user,hash(cookieValue(req,cookie)),[clearOauth])
  if(isNew)sendWelcome(user,true);else sendSignInAlert(user,'Google',ipOf(req))
  res.setHeader('Location',destination)
  return send(303,'')
 }
 handler.verify=async(req,res,send,url)=>{
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cache-Control','no-store')
  const page=(title,heading,text,ok)=>send(ok?200:400,'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | Upper Hands Foundation</title><link rel="stylesheet" href="/style.css"></head><body><main class="wrap space"><span class="eyebrow">Upper Hands Foundation</span><h1>'+heading+'</h1><p>'+text+'</p><div class="actions"><a class="btn dark" href="/sign-in">Sign in</a></div></main></body></html>','text/html; charset=utf-8')
  const token=url.searchParams.get('token')||''
  if(!/^[0-9a-f]{64}$/.test(token))return page('Verification link','This link is not valid','The verification link is incomplete or has already been used. Please sign in and use Resend verification to get a new link.',false)
  const row=await db.prepare('SELECT member,expires FROM email_verifications WHERE token_hash=?').get(hash(token))
  if(row)await db.prepare('DELETE FROM email_verifications WHERE token_hash=?').run(hash(token))
  if(!row||row.expires<=Date.now())return page('Verification link','This link has expired','Verification links are valid for 24 hours and can be used once. Please sign in and use Resend verification to get a new link.',false)
  const member=await db.prepare('SELECT * FROM members WHERE id=?').get(row.member??row.member_id)
  await db.prepare('UPDATE members SET email_verified=1 WHERE id=?').run(row.member??row.member_id)
  if(member&&!member.email_verified)sendWelcome(member,false)
  return page('Email verified','✓ Email verified','Thank you — your email address is verified and your account is active. Please sign in to continue.',true)
 }
 // Forgot/reset pages, localized in all 12 site languages. The reset token
 // is only consumed by the POST, never by opening the page, so email
 // scanners that prefetch links cannot burn it.
 const resetText={"en": {"fh": "Forgot your password?", "fi": "Enter your email address and we will send you a link to choose a new password.", "email": "Email address", "send": "Send reset link", "sent": "If an account exists for that email, a password reset link has been sent. Please check your inbox.", "rh": "Choose a new password", "ri": "Enter a new password of at least 12 characters.", "np": "New password (12+ characters)", "cp": "Confirm new password", "rb": "Reset password", "done": "Your password has been changed. Please sign in with your new password.", "invalid": "This reset link is invalid or has expired. Please request a new one. If you requested more than one link, please use the newest email.", "weak": "That password is too common or too short. Please choose a stronger one of at least 12 characters.", "mismatch": "The two passwords do not match.", "same": "Your new password must be different from your old password.", "signin": "Sign in", "show": "Show password", "hide": "Hide password", "wait": "Too many attempts. Please wait a few minutes and try again.", "retry": "Something went wrong. Please check your connection and try again."}, "ar": {"fh": "هل نسيت كلمة المرور؟", "fi": "أدخل بريدك الإلكتروني وسنرسل لك رابطًا لاختيار كلمة مرور جديدة.", "email": "البريد الإلكتروني", "send": "إرسال رابط إعادة التعيين", "sent": "إذا كان هناك حساب لهذا البريد، فقد تم إرسال رابط إعادة تعيين كلمة المرور. يرجى التحقق من صندوق الوارد.", "rh": "اختر كلمة مرور جديدة", "ri": "أدخل كلمة مرور جديدة من 12 حرفًا على الأقل.", "np": "كلمة المرور الجديدة (12 حرفًا أو أكثر)", "cp": "تأكيد كلمة المرور الجديدة", "rb": "إعادة تعيين كلمة المرور", "done": "تم تغيير كلمة المرور. يرجى تسجيل الدخول بكلمة المرور الجديدة.", "invalid": "رابط إعادة التعيين هذا غير صالح أو منتهي الصلاحية. يرجى طلب رابط جديد. إذا طلبت أكثر من رابط، فاستخدم أحدث بريد إلكتروني.", "weak": "كلمة المرور هذه شائعة جدًا أو قصيرة جدًا. اختر كلمة أقوى من 12 حرفًا على الأقل.", "mismatch": "كلمتا المرور غير متطابقتين.", "same": "يجب أن تختلف كلمة المرور الجديدة عن القديمة.", "signin": "تسجيل الدخول", "show": "إظهار كلمة المرور", "hide": "إخفاء كلمة المرور", "wait": "محاولات كثيرة جدًا. انتظر بضع دقائق وحاول مرة أخرى.", "retry": "حدث خطأ ما. تحقق من اتصالك وحاول مرة أخرى."}, "bn": {"fh": "পাসওয়ার্ড ভুলে গেছেন?", "fi": "আপনার ইমেল ঠিকানা দিন, আমরা নতুন পাসওয়ার্ড বেছে নেওয়ার লিঙ্ক পাঠাব।", "email": "ইমেল ঠিকানা", "send": "রিসেট লিঙ্ক পাঠান", "sent": "এই ইমেলে অ্যাকাউন্ট থাকলে পাসওয়ার্ড রিসেট লিঙ্ক পাঠানো হয়েছে। ইনবক্স দেখুন।", "rh": "নতুন পাসওয়ার্ড বেছে নিন", "ri": "কমপক্ষে ১২ অক্ষরের নতুন পাসওয়ার্ড দিন।", "np": "নতুন পাসওয়ার্ড (১২+ অক্ষর)", "cp": "নতুন পাসওয়ার্ড আবার দিন", "rb": "পাসওয়ার্ড রিসেট করুন", "done": "আপনার পাসওয়ার্ড পরিবর্তন হয়েছে। নতুন পাসওয়ার্ড দিয়ে সাইন ইন করুন।", "invalid": "এই রিসেট লিঙ্কটি অবৈধ বা মেয়াদোত্তীর্ণ। নতুন লিঙ্ক চান। একাধিক লিঙ্ক চেয়ে থাকলে সবচেয়ে নতুন ইমেলটি ব্যবহার করুন।", "weak": "এই পাসওয়ার্ড খুব সাধারণ বা খুব ছোট। কমপক্ষে ১২ অক্ষরের শক্তিশালী পাসওয়ার্ড বেছে নিন।", "mismatch": "দুটি পাসওয়ার্ড মিলছে না।", "same": "নতুন পাসওয়ার্ড পুরনোটির থেকে আলাদা হতে হবে।", "signin": "সাইন ইন করুন", "show": "পাসওয়ার্ড দেখান", "hide": "পাসওয়ার্ড লুকান", "wait": "অনেক বেশি চেষ্টা হয়েছে। কয়েক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।", "retry": "কিছু ভুল হয়েছে। সংযোগ দেখে আবার চেষ্টা করুন।"}, "da": {"fh": "Glemt din adgangskode?", "fi": "Indtast din e-mailadresse, så sender vi dig et link til at vælge en ny adgangskode.", "email": "E-mailadresse", "send": "Send nulstillingslink", "sent": "Hvis der findes en konto med den e-mail, er der sendt et link til nulstilling. Tjek din indbakke.", "rh": "Vælg en ny adgangskode", "ri": "Indtast en ny adgangskode på mindst 12 tegn.", "np": "Ny adgangskode (12+ tegn)", "cp": "Bekræft ny adgangskode", "rb": "Nulstil adgangskode", "done": "Din adgangskode er ændret. Log ind med din nye adgangskode.", "invalid": "Dette nulstillingslink er ugyldigt eller udløbet. Anmod om et nyt. Hvis du har bedt om flere links, skal du bruge den nyeste e-mail.", "weak": "Den adgangskode er for almindelig eller for kort. Vælg en stærkere på mindst 12 tegn.", "mismatch": "De to adgangskoder er ikke ens.", "same": "Din nye adgangskode skal være forskellig fra den gamle.", "signin": "Log ind", "show": "Vis adgangskode", "hide": "Skjul adgangskode", "wait": "For mange forsøg. Vent et par minutter og prøv igen.", "retry": "Noget gik galt. Tjek din forbindelse og prøv igen."}, "de": {"fh": "Passwort vergessen?", "fi": "Geben Sie Ihre E-Mail-Adresse ein und wir senden Ihnen einen Link, um ein neues Passwort zu wählen.", "email": "E-Mail-Adresse", "send": "Link zum Zurücksetzen senden", "sent": "Falls ein Konto mit dieser E-Mail existiert, wurde ein Link zum Zurücksetzen gesendet. Bitte prüfen Sie Ihr Postfach.", "rh": "Neues Passwort wählen", "ri": "Geben Sie ein neues Passwort mit mindestens 12 Zeichen ein.", "np": "Neues Passwort (12+ Zeichen)", "cp": "Neues Passwort bestätigen", "rb": "Passwort zurücksetzen", "done": "Ihr Passwort wurde geändert. Bitte melden Sie sich mit Ihrem neuen Passwort an.", "invalid": "Dieser Link ist ungültig oder abgelaufen. Bitte fordern Sie einen neuen an. Falls Sie mehrere Links angefordert haben, verwenden Sie bitte die neueste E-Mail.", "weak": "Dieses Passwort ist zu häufig oder zu kurz. Wählen Sie ein stärkeres mit mindestens 12 Zeichen.", "mismatch": "Die beiden Passwörter stimmen nicht überein.", "same": "Ihr neues Passwort muss sich vom alten unterscheiden.", "signin": "Anmelden", "show": "Passwort anzeigen", "hide": "Passwort ausblenden", "wait": "Zu viele Versuche. Bitte warten Sie einige Minuten und versuchen Sie es erneut.", "retry": "Etwas ist schiefgelaufen. Bitte prüfen Sie Ihre Verbindung und versuchen Sie es erneut."}, "es": {"fh": "¿Olvidó su contraseña?", "fi": "Introduzca su correo electrónico y le enviaremos un enlace para elegir una nueva contraseña.", "email": "Correo electrónico", "send": "Enviar enlace de restablecimiento", "sent": "Si existe una cuenta con ese correo, se ha enviado un enlace para restablecer la contraseña. Revise su bandeja de entrada.", "rh": "Elija una nueva contraseña", "ri": "Introduzca una nueva contraseña de al menos 12 caracteres.", "np": "Nueva contraseña (12+ caracteres)", "cp": "Confirmar nueva contraseña", "rb": "Restablecer contraseña", "done": "Su contraseña ha sido cambiada. Inicie sesión con su nueva contraseña.", "invalid": "Este enlace no es válido o ha caducado. Solicite uno nuevo. Si solicitó más de un enlace, utilice el correo más reciente.", "weak": "Esa contraseña es demasiado común o demasiado corta. Elija una más segura de al menos 12 caracteres.", "mismatch": "Las dos contraseñas no coinciden.", "same": "Su nueva contraseña debe ser diferente de la anterior.", "signin": "Iniciar sesión", "show": "Mostrar contraseña", "hide": "Ocultar contraseña", "wait": "Demasiados intentos. Espere unos minutos e inténtelo de nuevo.", "retry": "Algo salió mal. Compruebe su conexión e inténtelo de nuevo."}, "fr": {"fh": "Mot de passe oublié ?", "fi": "Saisissez votre adresse e-mail et nous vous enverrons un lien pour choisir un nouveau mot de passe.", "email": "Adresse e-mail", "send": "Envoyer le lien de réinitialisation", "sent": "Si un compte existe pour cet e-mail, un lien de réinitialisation a été envoyé. Vérifiez votre boîte de réception.", "rh": "Choisissez un nouveau mot de passe", "ri": "Saisissez un nouveau mot de passe d'au moins 12 caractères.", "np": "Nouveau mot de passe (12 caractères ou plus)", "cp": "Confirmer le nouveau mot de passe", "rb": "Réinitialiser le mot de passe", "done": "Votre mot de passe a été modifié. Connectez-vous avec votre nouveau mot de passe.", "invalid": "Ce lien est invalide ou expiré. Veuillez en demander un nouveau. Si vous avez demandé plusieurs liens, utilisez le courriel le plus récent.", "weak": "Ce mot de passe est trop courant ou trop court. Choisissez-en un plus fort d'au moins 12 caractères.", "mismatch": "Les deux mots de passe ne correspondent pas.", "same": "Votre nouveau mot de passe doit être différent de l'ancien.", "signin": "Se connecter", "show": "Afficher le mot de passe", "hide": "Masquer le mot de passe", "wait": "Trop de tentatives. Veuillez patienter quelques minutes et réessayer.", "retry": "Une erreur s'est produite. Vérifiez votre connexion et réessayez."}, "nb": {"fh": "Glemt passordet?", "fi": "Skriv inn e-postadressen din, så sender vi deg en lenke for å velge et nytt passord.", "email": "E-postadresse", "send": "Send lenke for tilbakestilling", "sent": "Hvis det finnes en konto med denne e-posten, er det sendt en lenke for å tilbakestille passordet. Sjekk innboksen din.", "rh": "Velg et nytt passord", "ri": "Skriv inn et nytt passord på minst 12 tegn.", "np": "Nytt passord (12+ tegn)", "cp": "Bekreft nytt passord", "rb": "Tilbakestill passord", "done": "Passordet ditt er endret. Logg inn med det nye passordet.", "invalid": "Denne lenken er ugyldig eller utløpt. Be om en ny. Hvis du har bedt om flere lenker, bruk den nyeste e-posten.", "weak": "Det passordet er for vanlig eller for kort. Velg et sterkere på minst 12 tegn.", "mismatch": "De to passordene er ikke like.", "same": "Det nye passordet må være forskjellig fra det gamle.", "signin": "Logg inn", "show": "Vis passord", "hide": "Skjul passord", "wait": "For mange forsøk. Vent noen minutter og prøv igjen.", "retry": "Noe gikk galt. Sjekk tilkoblingen og prøv igjen."}, "nl": {"fh": "Wachtwoord vergeten?", "fi": "Voer uw e-mailadres in en wij sturen u een link om een nieuw wachtwoord te kiezen.", "email": "E-mailadres", "send": "Link voor opnieuw instellen verzenden", "sent": "Als er een account bestaat voor dat e-mailadres, is er een link verzonden om het wachtwoord opnieuw in te stellen. Controleer uw inbox.", "rh": "Kies een nieuw wachtwoord", "ri": "Voer een nieuw wachtwoord van minimaal 12 tekens in.", "np": "Nieuw wachtwoord (12+ tekens)", "cp": "Bevestig nieuw wachtwoord", "rb": "Wachtwoord opnieuw instellen", "done": "Uw wachtwoord is gewijzigd. Log in met uw nieuwe wachtwoord.", "invalid": "Deze link is ongeldig of verlopen. Vraag een nieuwe aan. Als u meerdere links heeft aangevraagd, gebruik dan de nieuwste e-mail.", "weak": "Dat wachtwoord is te algemeen of te kort. Kies een sterker wachtwoord van minimaal 12 tekens.", "mismatch": "De twee wachtwoorden komen niet overeen.", "same": "Uw nieuwe wachtwoord moet anders zijn dan het oude.", "signin": "Inloggen", "show": "Wachtwoord tonen", "hide": "Wachtwoord verbergen", "wait": "Te veel pogingen. Wacht enkele minuten en probeer het opnieuw.", "retry": "Er is iets misgegaan. Controleer uw verbinding en probeer het opnieuw."}, "sv": {"fh": "Glömt lösenordet?", "fi": "Ange din e-postadress så skickar vi en länk för att välja ett nytt lösenord.", "email": "E-postadress", "send": "Skicka återställningslänk", "sent": "Om det finns ett konto med den e-postadressen har en länk för att återställa lösenordet skickats. Kontrollera din inkorg.", "rh": "Välj ett nytt lösenord", "ri": "Ange ett nytt lösenord på minst 12 tecken.", "np": "Nytt lösenord (12+ tecken)", "cp": "Bekräfta nytt lösenord", "rb": "Återställ lösenord", "done": "Ditt lösenord har ändrats. Logga in med ditt nya lösenord.", "invalid": "Den här länken är ogiltig eller har gått ut. Begär en ny. Om du har begärt flera länkar, använd det senaste e-postmeddelandet.", "weak": "Det lösenordet är för vanligt eller för kort. Välj ett starkare på minst 12 tecken.", "mismatch": "De två lösenorden matchar inte.", "same": "Ditt nya lösenord måste skilja sig från det gamla.", "signin": "Logga in", "show": "Visa lösenord", "hide": "Dölj lösenord", "wait": "För många försök. Vänta några minuter och försök igen.", "retry": "Något gick fel. Kontrollera din anslutning och försök igen."}, "tr": {"fh": "Şifrenizi mi unuttunuz?", "fi": "E-posta adresinizi girin, size yeni bir şifre seçmeniz için bir bağlantı gönderelim.", "email": "E-posta adresi", "send": "Sıfırlama bağlantısı gönder", "sent": "Bu e-posta için bir hesap varsa, şifre sıfırlama bağlantısı gönderildi. Lütfen gelen kutunuzu kontrol edin.", "rh": "Yeni bir şifre seçin", "ri": "En az 12 karakterli yeni bir şifre girin.", "np": "Yeni şifre (12+ karakter)", "cp": "Yeni şifreyi onaylayın", "rb": "Şifreyi sıfırla", "done": "Şifreniz değiştirildi. Lütfen yeni şifrenizle giriş yapın.", "invalid": "Bu sıfırlama bağlantısı geçersiz veya süresi dolmuş. Lütfen yeni bir tane isteyin. Birden fazla bağlantı istediyseniz lütfen en yeni e-postayı kullanın.", "weak": "Bu şifre çok yaygın veya çok kısa. En az 12 karakterli daha güçlü bir şifre seçin.", "mismatch": "İki şifre eşleşmiyor.", "same": "Yeni şifreniz eskinden farklı olmalıdır.", "signin": "Giriş yap", "show": "Şifreyi göster", "hide": "Şifreyi gizle", "wait": "Çok fazla deneme. Lütfen birkaç dakika bekleyip tekrar deneyin.", "retry": "Bir şeyler ters gitti. Bağlantınızı kontrol edip tekrar deneyin."}, "ur": {"fh": "پاس ورڈ بھول گئے؟", "fi": "اپنا ای میل ایڈریس لکھیں، ہم آپ کو نیا پاس ورڈ منتخب کرنے کا لنک بھیجیں گے۔", "email": "ای میل ایڈریس", "send": "ری سیٹ لنک بھیجیں", "sent": "اگر اس ای میل پر اکاؤنٹ موجود ہے تو پاس ورڈ ری سیٹ لنک بھیج دیا گیا ہے۔ براہ کرم اپنا ان باکس دیکھیں۔", "rh": "نیا پاس ورڈ منتخب کریں", "ri": "کم از کم 12 حروف کا نیا پاس ورڈ لکھیں۔", "np": "نیا پاس ورڈ (12+ حروف)", "cp": "نیا پاس ورڈ دوبارہ لکھیں", "rb": "پاس ورڈ ری سیٹ کریں", "done": "آپ کا پاس ورڈ تبدیل ہو گیا ہے۔ براہ کرم نئے پاس ورڈ سے سائن اِن کریں۔", "invalid": "یہ ری سیٹ لنک درست نہیں یا اس کی مدت ختم ہو گئی ہے۔ براہ کرم نیا لنک منگوائیں۔ اگر آپ نے ایک سے زیادہ لنک منگوائے ہیں تو سب سے نئی ای میل والا لنک استعمال کریں۔", "weak": "یہ پاس ورڈ بہت عام یا بہت چھوٹا ہے۔ کم از کم 12 حروف کا مضبوط پاس ورڈ منتخب کریں۔", "mismatch": "دونوں پاس ورڈ آپس میں نہیں ملتے۔", "same": "نیا پاس ورڈ پرانے سے مختلف ہونا چاہیے۔", "signin": "سائن اِن کریں", "show": "پاس ورڈ دکھائیں", "hide": "پاس ورڈ چھپائیں", "wait": "بہت زیادہ کوششیں ہو گئیں۔ براہ کرم چند منٹ انتظار کر کے دوبارہ کوشش کریں۔", "retry": "کچھ غلط ہو گیا۔ براہ کرم اپنا کنکشن دیکھ کر دوبارہ کوشش کریں۔"}}
 handler.resetPage=async(req,res,send,url)=>{
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Robots-Tag','noindex, nofollow')
  const lang=resetText[url.searchParams.get('lang')]?url.searchParams.get('lang'):'en',t=resetText[lang]
  const reset=url.pathname==='/reset-password'
  const dir=['ar','ur'].includes(lang)?'rtl':'ltr'
  const signIn=(lang==='en'?'':'/'+lang)+'/sign-in'
  const texts=escHtml(JSON.stringify({sent:t.sent,done:t.done,invalid:t.invalid,weak:t.weak,mismatch:t.mismatch,same:t.same,show:t.show,hide:t.hide,wait:t.wait,retry:t.retry}))
  const fields=reset
   ?'<label>'+t.np+'<input type="password" name="password" required minlength="12" maxlength="128" autocomplete="new-password" dir="auto"></label><label>'+t.cp+'<input type="password" name="confirm" required minlength="12" maxlength="128" autocomplete="new-password" dir="auto"></label>'
   :'<label>'+t.email+'<input type="email" name="email" required maxlength="180" autocomplete="username" dir="auto"></label>'
  return send(200,'<!doctype html><html lang="'+lang+'" dir="'+dir+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>'+(reset?t.rh:t.fh)+' | Upper Hands Foundation</title><link rel="stylesheet" href="/style.css"><script src="/reset.js" defer></script></head><body><main class="wrap space"><span class="eyebrow">Upper Hands Foundation</span><h1>'+(reset?t.rh:t.fh)+'</h1><p>'+(reset?t.ri:t.fi)+'</p><form class="panel" id="reset-form" data-mode="'+(reset?'reset':'forgot')+'" data-text="'+texts+'">'+fields+'<button class="btn dark">'+(reset?t.rb:t.send)+'</button><output aria-live="polite"></output></form><div class="actions"><a class="btn" href="'+signIn+'">'+t.signin+'</a></div></main></body></html>','text/html; charset=utf-8')
 }
 return handler
}
