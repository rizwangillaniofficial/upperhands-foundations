import {application} from './server.js'
import {connect} from './mysql.mjs'
async function testApp(file,options){
 const mysql=process.env.UHF_MYSQL_TEST==='1'?await connect('mysql://testapp:disposable_local_only@127.0.0.1:3306/uhf_ci'):null
 return application(file,pass,origin,mysql,options)
}
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Readable} from 'node:stream'
const origin='https://www.upperhandsfoundation.com',pass=randomUUID()
const auth='Basic '+Buffer.from('admin:'+pass).toString('base64')
function invoke(server,url,body,authorization,from=origin,cookie){
 return new Promise(resolve=>{
 const req=Readable.from(body?[typeof body==='string'?body:JSON.stringify(body)]:[])
 Object.assign(req,{method:body?'POST':'GET',url,headers:{cookie,origin:from,authorization,'content-type':'application/json'}})
 const res={headers:{},setHeader(k,v){this.headers[k]=v;if(k==='Set-Cookie'){this.cookies=[].concat(v);this.cookie=this.cookies.find(c=>c.startsWith('__Host-uhf='))?.split(';')[0]}},writeHead(code){this.code=code},end(data){resolve({cookie:this.cookie,cookies:this.cookies,headers:this.headers,code:this.code,body:String(data)})}}
 server.emit('request',req,res)
 })
}
test('Pages, language alternatives, site links and SEO',async()=>{
 const s=await testApp(':memory:',pass,origin)
 const urls=[...readFileSync('public/sitemap.xml','utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(x=>new URL(x[1]).pathname)
 assert.equal(new Set(urls).size,204)
 const links=new Set()
 for(const url of urls){
 const {code,body}=await invoke(s,url)
 assert.equal(code,200,url)
 assert.ok(body.includes('rel="canonical" href="'+origin+url+'"'))
 assert.ok(body.includes('name="description"')&&body.includes('application/ld+json'))
 assert.equal(body.match(/<h1[ >]/g)?.length,1,url)
 for(const m of body.matchAll(/(?:href|src|srcSet)="(\/[^"]+)"/g))links.add(m[1].split('?')[0].split('#')[0])
 }
 for(const url of links)assert.equal((await invoke(s,url)).code,200,url)
 assert.equal((await invoke(s,'/schema.sql')).code,404)
 assert.equal((await invoke(s,'/admin')).code,401)
 s.emit('close')
})
test('Enquiries, inbox access, retained messages after restart and review',async()=>{
 const d=mkdtempSync(join(tmpdir(),'uhf-')),db=join(d,'qa.db')
 let s=await testApp(db,pass,origin)
 try{
 const url='/api/enquiries'
 const data={kind:'question',name:'QA test',email:'x@example.invalid',cause:'general',lang:'ur',message:'خدمت <b>test</b>',consent:'on'}
 assert.equal((await invoke(s,url,{...data,consent:''})).code,400)
 assert.equal((await invoke(s,url,{...data,cause:'unknown'})).code,400)
 assert.equal((await invoke(s,url,data,null,'https://wrong.invalid')).code,403)
 let ref
 for(const kind of ['question','partner','donation','support','question']){
 const r=await invoke(s,url,{...data,kind,...(kind==='donation'?{amount:'5000'}:{})})
 assert.equal(r.code,201,r.body);ref=JSON.parse(r.body).ref
 }
 assert.equal((await invoke(s,url,data)).code,429)
 s.emit('close');s=await testApp(db)
 assert.equal((await invoke(s,'/admin',null,'wrong')).code,401)
 const inbox=await invoke(s,'/admin',null,auth)
 assert.equal(inbox.code,200)
 assert.ok(inbox.body.includes(ref)&&inbox.body.includes('PKR 5000')&&inbox.body.includes('خدمت &lt;b&gt;test&lt;/b&gt;'))
 assert.equal((await invoke(s,'/admin','ref='+ref+'&status=reviewed',auth)).code,303)
 assert.ok(!(await invoke(s,'/admin?status=new',null,auth)).body.includes(ref))
 }finally{s.emit('close');rmSync(d,{force:true,recursive:true})}
})
test('Founder identity, Facebook links, archive and bilingual metadata',async()=>{
 const app=await testApp(':memory:',pass,origin)
 for(const lang of ['en','ur']){
  const prefix=lang==='ur'?'/ur':''
  const page=prefix+'/about/founder'
  const {body}=await invoke(app,page)
  assert.ok(body.includes('lang="'+lang+'" dir="'+(lang==='ur'?'rtl':'ltr')+'"'))
  for(const code of ['en','ur','x-default'])assert.ok(body.includes('hrefLang="'+code+'"'))
  assert.equal((body.match(/href="https:\/\/www.facebook.com\/mazhar.saleem.3954\/posts\//g)||[]).length,3)
  assert.ok(body.includes('a.1587382001303179'))
  assert.ok(body.includes('og:type" content="profile'))
  assert.ok(body.includes('id="archive"'))
  const entities=JSON.parse(body.split('application/ld+json">')[1].split('</script>')[0])['@graph']
  const person=entities.find(o=>o['@type']==='Person')
  assert.equal(person.sameAs[0],'https://www.facebook.com/mazhar.saleem.3954')
  assert.equal(entities.find(o=>o['@type']==='ProfilePage').mainEntity['@id'],person['@id'])
  assert.equal(entities.find(o=>o['@type']==='Organization').founder['@id'],person['@id'])
  for(const link of [prefix||'/',prefix+'/about',page,prefix+'/programs']){
   const html=(await invoke(app,link)).body
   assert.ok(html.includes('href="'+page+'"'))
   assert.ok(html.includes('href="'+person.sameAs[0]+'"'))
   assert.ok(html.includes('src="/facebook.svg"'))
   assert.ok(html.includes('href="https://www.facebook.com/upperhandsfoundation"'))
  }
 }
 app.emit('close')
})
test('Volunteer account, persistence, isolation, duplicate protection and sign-out',async()=>{
 const d=mkdtempSync(join(tmpdir(),'uhf-')),db=join(d,'qa.db')
 const sentMail=[]
 const mailer=async m=>{sentMail.push(m)}
 let s=await testApp(db,{mailer})
 const member=(body,cookie)=>invoke(s,'/api/member',body,null,origin,cookie)
 async function signupVerified(data){
  const r=await member(data)
  assert.equal(r.code,200,r.body)
  assert.equal(JSON.parse(r.body).verificationRequired,true)
  assert.ok(!r.cookie)
  const mail=sentMail.find(m=>m.to===data.email)
  assert.ok(mail,'verification email sent')
  const token=mail.text.match(/token=([0-9a-f]{64})/)[1]
  assert.equal((await invoke(s,'/verify-email?token='+token)).code,200)
  const login=await member({...data,action:'login'})
  assert.equal(login.code,200,login.body)
  return login
 }
 const data={action:'signup',name:'QA Volunteer',email:'volunteer@example.invalid',password:randomUUID()}
 const apply={action:'volunteer',city:'Lahore',cause:'general',lang:'ar',message:'Training on Saturdays',consent:'on'}
 try{
 assert.equal((await member(apply)).code,401)
 assert.equal((await member({...data,password:'abc'})).code,400)
 const pending=await member(data)
 assert.equal(pending.code,200)
 assert.equal(JSON.parse(pending.body).emailSent,true)
 assert.ok(!pending.cookie)
 assert.equal((await member({...data,action:'login'})).code,403)
 assert.equal((await member(data)).code,409)
 const token=sentMail.find(m=>m.to===data.email).text.match(/token=([0-9a-f]{64})/)[1]
 const verified=await invoke(s,'/verify-email?token='+token)
 assert.equal(verified.code,200)
 assert.ok(verified.body.includes('Email verified')&&verified.body.includes('href="/sign-in"'))
 assert.ok(!verified.cookie)
 const first=await member({...data,action:'login'})
 assert.equal(first.code,200)
 assert.ok(first.cookie.startsWith('__Host-uhf='))
 assert.equal((await member({...apply,consent:''},first.cookie)).code,400)
 const result=JSON.parse((await member(apply,first.cookie)).body)
 assert.equal(result.application.status,'new')
 assert.equal(JSON.parse((await member(apply,first.cookie)).body).application.ref,result.application.ref)
 const other=await signupVerified({...data,email:'other@example.invalid'})
 assert.equal(JSON.parse((await member(null,other.cookie)).body).application,null)
 assert.equal((await member({action:'logout'},first.cookie)).code,200)
 assert.equal(JSON.parse((await member(null,first.cookie)).body).user,null)
 s.emit('close');s=await testApp(db)
 const ref=result.application.ref
 assert.ok((await invoke(s,'/admin',null,auth)).body.includes('Training on Saturdays'))
 assert.equal((await invoke(s,'/admin','ref='+ref+'&status=reviewed',auth)).code,303)
 assert.equal((await member({...data,action:'login',password:randomUUID()})).code,401)
 const back=await member({...data,action:'login'})
 assert.equal(JSON.parse(back.body).application.status,'reviewed')
 assert.equal((await invoke(s,'/api/enquiries',{...data,...apply,kind:'volunteer'})).code,400)
 }finally{s.emit('close');rmSync(d,{force:true,recursive:true})}
})
test('Every language has 20 pages and 13 hreflang references with no private URLs in sitemap',async()=>{
 const s=await testApp(':memory:',pass,origin)
 const urls=readFileSync('public/sitemap.xml','utf8')
 const titles=new Set()
 for(const lang of 'en ar bn da nl fr de nb es sv tr ur'.split(' ')){
 const prefix=lang==='en'?'':'/'+lang
 const pages=[...urls.matchAll(/<loc>([^<]+)<\/loc>/g)].map(x=>new URL(x[1]).pathname).filter(x=>lang==='en'?!/^\/[a-z]{2}(\/|$)/.test(x):x===prefix||x.startsWith(prefix+'/'))
 assert.equal(pages.length,17)
 for(const url of [...pages,...['account','sign-in','sign-up'].map(a=>prefix+'/'+a)]){
 const {body,code}=await invoke(s,url)
 assert.equal(code,200)
 assert.ok(body.includes('lang="'+lang+'" dir="'+(['ar','ur'].includes(lang)?'rtl':'ltr')+'"'))
 assert.ok(!body.includes('undefined'))
 assert.equal((body.match(/rel="alternate" hrefLang=/g)||[]).length,13)
 assert.equal(body.includes('noindex'),!pages.includes(url))
 assert.ok(body.includes('https://www.rizwangillani.blog'))
 titles.add(body.match(/<title>(.+?)<\/title>/)[1])
 }
 }
 assert.equal(titles.size,240)
 s.emit('close')
})
test('Google sign-in: unconfigured 503, state/PKCE redirect, mocked callback creates session once',async()=>{
 const email='google-'+randomUUID()+'@example.invalid'
 let profile={sub:'google-sub-1',email,email_verified:true,name:'Google Volunteer',picture:'https://lh3.googleusercontent.com/photo.jpg'}
 const calls=[]
 const fetchMock=async(url,opts={})=>{
  calls.push([url,opts])
  if(url==='https://oauth2.googleapis.com/token'){
   const body=new URLSearchParams(opts.body)
   assert.equal(body.get('grant_type'),'authorization_code')
   assert.equal(body.get('client_id'),'dummy-client-id')
   assert.equal(body.get('client_secret'),'dummy-client-secret')
   assert.equal(body.get('redirect_uri'),origin+'/auth/google/callback')
   assert.ok(body.get('code_verifier')?.length>=43)
   return {ok:true,json:async()=>({access_token:'dummy-access-token'})}
  }
  assert.equal(url,'https://openidconnect.googleapis.com/v1/userinfo')
  assert.equal(opts.headers.Authorization,'Bearer dummy-access-token')
  return {ok:true,json:async()=>profile}
 }
 const env={GOOGLE_CLIENT_ID:'dummy-client-id',GOOGLE_CLIENT_SECRET:'dummy-client-secret'}
 const s=await testApp(':memory:',{env,fetch:fetchMock})
 const bare=await testApp(':memory:',{env:{}})
 try{
  const unconfigured=await invoke(bare,'/auth/google')
  assert.equal(unconfigured.code,503)
  assert.ok(unconfigured.body.includes('Google sign-in is not available yet'))
  assert.equal((await invoke(bare,'/auth/google/callback?code=x&state=y')).code,503)
  // Auth pages show the unified card.
  for(const page of ['/sign-in','/sign-up','/ur/sign-in']){
   const {code,body}=await invoke(s,page)
   assert.equal(code,200,page)
   assert.ok(body.includes('class="auth-tabs"')&&body.includes('href="/auth/google'),page)
   assert.ok(body.includes('id="auth" action="/api/member"'),page)
  }
  async function googleFlow(path='/auth/google?next=volunteer'){
   const start=await invoke(s,path)
   assert.equal(start.code,302)
   const auth=new URL(start.headers.Location)
   assert.equal(auth.origin+auth.pathname,'https://accounts.google.com/o/oauth2/v2/auth')
   assert.equal(auth.searchParams.get('client_id'),'dummy-client-id')
   assert.equal(auth.searchParams.get('redirect_uri'),origin+'/auth/google/callback')
   assert.equal(auth.searchParams.get('response_type'),'code')
   assert.equal(auth.searchParams.get('scope'),'openid email profile')
   assert.equal(auth.searchParams.get('code_challenge_method'),'S256')
   assert.ok(auth.searchParams.get('code_challenge')?.length>=43)
   const state=auth.searchParams.get('state')
   assert.match(state,/^[0-9a-f]{64}$/)
   const oauth=start.cookies.find(c=>c.startsWith('__Host-uhf-oauth=')).split(';')[0]
   return {state,oauth}
  }
  const first=await googleFlow()
  // Wrong browser cookie cannot consume the state.
  const wrong=await invoke(s,'/auth/google/callback?code=dummy&state='+first.state,null,null,origin,'__Host-uhf-oauth='+randomUUID())
  assert.equal(wrong.code,303)
  assert.ok(wrong.headers.Location.includes('/sign-in?error=google'))
  const done=await invoke(s,'/auth/google/callback?code=dummy-code&state='+first.state,null,null,origin,first.oauth)
  assert.equal(done.code,303,done.body)
  assert.equal(done.headers.Location,'/volunteer')
  assert.ok(done.cookie?.startsWith('__Host-uhf='))
  const me=JSON.parse((await invoke(s,'/api/member',null,null,origin,done.cookie)).body)
  assert.equal(me.user.email,email)
  assert.equal(me.user.name,'Google Volunteer')
  assert.equal(me.user.verified,true)
  assert.equal(me.user.photo,'https://lh3.googleusercontent.com/photo.jpg')
  assert.ok(me.user.memberSince>0)
  const profileApi=JSON.parse((await invoke(s,'/api/profile',null,null,origin,done.cookie)).body)
  assert.equal(profileApi.user.photo,'https://lh3.googleusercontent.com/photo.jpg')
  // State is single-use.
  const replay=await invoke(s,'/auth/google/callback?code=dummy-code&state='+first.state,null,null,origin,first.oauth)
  assert.equal(replay.code,303)
  assert.ok(replay.headers.Location.includes('/sign-in?error=google'))
  assert.ok(!replay.cookie)
  // Google-created account has no usable password login.
  assert.equal((await invoke(s,'/api/member',{action:'login',email,password:randomUUID()})).code,401)
  // Second Google sign-in finds the same member and lands on /account.
  const second=await googleFlow('/auth/google')
  const again=await invoke(s,'/auth/google/callback?code=dummy-code&state='+second.state,null,null,origin,second.oauth)
  assert.equal(again.headers.Location,'/account')
  assert.equal(JSON.parse((await invoke(s,'/api/member',null,null,origin,again.cookie)).body).user.email,email)
  // Unverified Google email is rejected without a session.
  profile={sub:'google-sub-2',email:'unverified@example.invalid',email_verified:false,name:'Unverified'}
  const third=await googleFlow('/auth/google')
  const rejected=await invoke(s,'/auth/google/callback?code=dummy-code&state='+third.state,null,null,origin,third.oauth)
  assert.equal(rejected.code,303)
  assert.ok(rejected.headers.Location.includes('/sign-in?error=google'))
  assert.ok(!rejected.cookie)
  assert.ok(calls.length>=6)
 }finally{s.emit('close');bare.emit('close')}
})

test('Email verification, resend, lockout, generic errors, headers and CSRF',async()=>{
 const sentMail=[]
 const mailer=async m=>{sentMail.push(m)}
 const s=await testApp(':memory:',{mailer})
 const bare=await testApp(':memory:',{mailer:null})
 const expired=await testApp(':memory:',{mailer,emailVerifyTtlMs:-1000})
 try{
  const data={action:'signup',name:'Verify Me',email:'verify-'+randomUUID()+'@example.invalid',password:randomUUID()}
  assert.equal((await invoke(s,'/api/member',{...data,password:'password1234'})).code,400)
  assert.equal((await invoke(s,'/api/member',data,null,'https://evil.invalid')).code,403)
  assert.equal((await invoke(s,'/api/member',{action:'resend-verification',email:data.email},null,'https://evil.invalid')).code,403)
  const signup=await invoke(s,'/api/member',data)
  assert.equal(signup.code,200,signup.body)
  const signupBody=JSON.parse(signup.body)
  assert.equal(signupBody.verificationRequired,true)
  assert.equal(signupBody.emailSent,true)
  assert.ok(!signup.cookie)
  assert.equal(sentMail.length,1)
  assert.ok(sentMail[0].html.includes('Verify my email'))
  const firstToken=sentMail[0].text.match(/token=([0-9a-f]{64})/)[1]
  assert.ok(!signup.body.includes(firstToken))
  const blocked=await invoke(s,'/api/member',{...data,action:'login'})
  assert.equal(blocked.code,403)
  assert.equal(JSON.parse(blocked.body).error,'unverified')
  const resend=await invoke(s,'/api/member',{action:'resend-verification',email:data.email})
  assert.equal(resend.code,200)
  assert.equal(sentMail.length,2)
  const secondToken=sentMail[1].text.match(/token=([0-9a-f]{64})/)[1]
  assert.notEqual(secondToken,firstToken)
  assert.equal((await invoke(s,'/verify-email?token='+firstToken)).code,400)
  const unknownResend=await invoke(s,'/api/member',{action:'resend-verification',email:'nobody-'+randomUUID()+'@example.invalid'})
  assert.equal(unknownResend.code,200)
  assert.equal(unknownResend.body,resend.body)
  assert.equal(sentMail.length,2)
  assert.equal((await invoke(s,'/verify-email?token=bad')).code,400)
  const ok=await invoke(s,'/verify-email?token='+secondToken)
  assert.equal(ok.code,200)
  assert.ok(ok.body.includes('Email verified'))
  assert.equal((await invoke(s,'/verify-email?token='+secondToken)).code,400)
  const login=await invoke(s,'/api/member',{...data,action:'login'})
  assert.equal(login.code,200,login.body)
  const me=JSON.parse((await invoke(s,'/api/profile',null,null,origin,login.cookie)).body)
  assert.equal(me.user.name,'Verify Me')
  assert.equal(me.user.email,data.email)
  assert.equal(me.user.verified,true)
  assert.equal(me.user.photo,null)
  assert.ok(me.user.memberSince>0)
  const account=await invoke(s,'/account')
  assert.ok(account.body.includes('profile-card')&&account.body.includes('data-member-since')&&account.body.includes('verified-badge'))
  const urAccount=await invoke(s,'/ur/account')
  assert.ok(urAccount.body.includes('تصدیق شدہ'))
  const wrongPass=await invoke(s,'/api/member',{action:'login',email:data.email,password:randomUUID()})
  const unknownUser=await invoke(s,'/api/member',{action:'login',email:'ghost-'+randomUUID()+'@example.invalid',password:randomUUID()})
  assert.equal(wrongPass.code,401)
  assert.equal(unknownUser.code,401)
  assert.equal(unknownUser.body,wrongPass.body)
  for(let i=0;i<4;i++)assert.equal((await invoke(s,'/api/member',{action:'login',email:data.email,password:randomUUID()})).code,401)
  assert.equal((await invoke(s,'/api/member',{...data,action:'login'})).code,429)
  const page=await invoke(s,'/sign-in')
  assert.equal(page.code,200)
  assert.ok(page.headers['Content-Security-Policy'].includes("default-src 'self'"))
  assert.ok(page.headers['Content-Security-Policy'].includes("frame-ancestors 'none'"))
  assert.equal(page.headers['X-Content-Type-Options'],'nosniff')
  assert.equal(page.headers['X-Frame-Options'],'DENY')
  assert.ok(page.headers['Strict-Transport-Security'].includes('max-age='))
  assert.ok(page.headers['Permissions-Policy'].includes('camera=()'))
  assert.ok(page.headers['Referrer-Policy'])
  const noSmtp=await invoke(bare,'/api/member',{...data,email:'nosmtp-'+randomUUID()+'@example.invalid'})
  assert.equal(noSmtp.code,200)
  assert.equal(JSON.parse(noSmtp.body).emailSent,false)
  assert.ok(JSON.parse(noSmtp.body).message.includes('could not send'))
  assert.ok(!/[0-9a-f]{64}/.test(noSmtp.body))
  const expData={...data,email:'expired-'+randomUUID()+'@example.invalid'}
  assert.equal((await invoke(expired,'/api/member',expData)).code,200)
  const expToken=sentMail.at(-1).text.match(/token=([0-9a-f]{64})/)[1]
  assert.equal((await invoke(expired,'/verify-email?token='+expToken)).code,400)
 }finally{s.emit('close');bare.emit('close');expired.emit('close')}
})

test('Forgot/reset password, sign-in alerts, welcome mail and localized reset pages',async()=>{
 const sentMail=[]
 const mailer=async m=>{sentMail.push(m)}
 const s=await testApp(':memory:',{mailer})
 const expired=await testApp(':memory:',{mailer,passwordResetTtlMs:-1000})
 const flakyMail=[]
 const flaky=await testApp(':memory:',{mailer:async m=>{if(m.subject.includes('New sign-in'))throw Error('smtp down');flakyMail.push(m)}})
 try{
  const data={action:'signup',name:'Reset Me',email:'reset-'+randomUUID()+'@example.invalid',password:randomUUID()}
  assert.equal((await invoke(s,'/api/member',data)).code,200)
  const verifyToken=sentMail.find(m=>m.subject.startsWith('Verify')).text.match(/token=([0-9a-f]{64})/)[1]
  assert.equal((await invoke(s,'/verify-email?token='+verifyToken)).code,200)
  const welcome=sentMail.find(m=>m.subject.startsWith('Welcome'))
  assert.ok(welcome&&welcome.to===data.email,'welcome email after verification')
  const login=await invoke(s,'/api/member',{...data,action:'login'})
  assert.equal(login.code,200,login.body)
  const alert=sentMail.find(m=>m.subject.startsWith('New sign-in'))
  assert.ok(alert&&alert.to===data.email,'sign-in alert email')
  assert.ok(alert.text.includes('Pakistan time')&&alert.text.includes(origin+'/forgot-password'))
  assert.ok(alert.text.includes('email and password'))
  // Forgot: identical generic response whether or not the account exists.
  const unknown=await invoke(s,'/api/member',{action:'forgot-password',email:'ghost-'+randomUUID()+'@example.invalid'})
  const known=await invoke(s,'/api/member',{action:'forgot-password',email:data.email})
  assert.equal(unknown.code,200);assert.equal(known.code,200)
  assert.equal(unknown.body,known.body)
  const resetMail=sentMail.filter(m=>m.subject.startsWith('Reset your')).at(-1)
  assert.ok(resetMail&&resetMail.html.includes('Choose a new password'))
  const firstToken=resetMail.text.match(/token=([0-9a-f]{64})/)[1]
  assert.ok(!known.body.includes(firstToken))
  // A second request replaces the token; the first link is dead.
  assert.equal((await invoke(s,'/api/member',{action:'forgot-password',email:data.email})).code,200)
  const token=sentMail.filter(m=>m.subject.startsWith('Reset your')).at(-1).text.match(/token=([0-9a-f]{64})/)[1]
  assert.notEqual(token,firstToken)
  const newPassword=randomUUID()
  assert.equal((await invoke(s,'/api/member',{action:'reset-password',token:firstToken,password:newPassword})).code,400)
  assert.equal((await invoke(s,'/api/member',{action:'reset-password',token,password:'password1234'})).code,400)
  const same=await invoke(s,'/api/member',{action:'reset-password',token,password:data.password})
  assert.equal(same.code,400);assert.equal(JSON.parse(same.body).error,'same-password')
  // Mail clients may upper-case the link or append punctuation; token still works.
  const done=await invoke(s,'/api/member',{action:'reset-password',token:token.toUpperCase()+'.',password:newPassword})
  assert.equal(done.code,200,done.body)
  assert.equal(done.cookie,'__Host-uhf=','no auto-login after reset')
  assert.ok(sentMail.some(m=>m.subject.includes('password was changed')),'password-changed notification')
  // Token single-use, old sessions invalidated, old password dead.
  assert.equal((await invoke(s,'/api/member',{action:'reset-password',token,password:randomUUID()})).code,400)
  assert.equal(JSON.parse((await invoke(s,'/api/member',null,null,origin,login.cookie)).body).user,null)
  assert.equal((await invoke(s,'/api/member',{...data,action:'login'})).code,401)
  const back=await invoke(s,'/api/member',{action:'login',email:data.email,password:newPassword})
  assert.equal(back.code,200,back.body)
  assert.equal(sentMail.filter(m=>m.subject.startsWith('New sign-in')).length,2)
  // Expired reset token is rejected.
  const expData={...data,email:'reset-exp-'+randomUUID()+'@example.invalid'}
  assert.equal((await invoke(expired,'/api/member',expData)).code,200)
  assert.equal((await invoke(expired,'/api/member',{action:'forgot-password',email:expData.email})).code,200)
  const expToken=sentMail.filter(m=>m.subject.startsWith('Reset your')).at(-1).text.match(/token=([0-9a-f]{64})/)[1]
  const expReset=await invoke(expired,'/api/member',{action:'reset-password',token:expToken,password:randomUUID()})
  assert.equal(expReset.code,400)
  assert.equal(JSON.parse(expReset.body).error,'invalid-token')
  // Localized forgot/reset pages + client script + protective headers.
  const forgotPage=await invoke(s,'/forgot-password?lang=ur')
  assert.equal(forgotPage.code,200)
  assert.ok(forgotPage.body.includes('پاس ورڈ بھول گئے؟')&&forgotPage.body.includes('dir="rtl"'))
  assert.equal(forgotPage.headers['Referrer-Policy'],'no-referrer')
  assert.equal(forgotPage.headers['Cache-Control'],'no-store')
  const resetPage=await invoke(s,'/reset-password?lang=de&token='+token)
  assert.equal(resetPage.code,200)
  assert.ok(resetPage.body.includes('Neues Passwort wählen')&&resetPage.body.includes('/reset.js'))
  assert.ok(!resetPage.body.includes(token),'token not embedded in page')
  const resetJs=await invoke(s,'/reset.js')
  assert.equal(resetJs.code,200)
  assert.ok(resetJs.body.includes('pw-eye')&&resetJs.body.includes('sessionStorage'),'eye toggle + reload-safe token')
  assert.ok(resetPage.body.includes('Passwort anzeigen'),'localized show-password label')
  const styleCss=await invoke(s,'/style.css')
  assert.ok(styleCss.body.includes('.pw-eye'),'eye toggle styles')
  const signIn=await invoke(s,'/sign-in')
  assert.equal(signIn.headers['Cache-Control'],'no-store')
  const siteJs=await invoke(s,'/site.js')
  assert.ok(siteJs.body.includes('forgot-password')&&siteJs.body.includes('پاس ورڈ بھول گئے؟'))
  assert.ok(siteJs.body.includes('pw-eye')&&siteJs.body.includes('پاس ورڈ دکھائیں'),'eye toggle on auth pages, localized')
  // A failing alert email never breaks sign-in.
  const flakyData={...data,email:'flaky-'+randomUUID()+'@example.invalid'}
  assert.equal((await invoke(flaky,'/api/member',flakyData)).code,200)
  const flakyToken=flakyMail.find(m=>m.subject.startsWith('Verify')).text.match(/token=([0-9a-f]{64})/)[1]
  assert.equal((await invoke(flaky,'/verify-email?token='+flakyToken)).code,200)
  assert.equal((await invoke(flaky,'/api/member',{...flakyData,action:'login'})).code,200)
 }finally{s.emit('close');expired.emit('close');flaky.emit('close')}
})

test('Google welcome/alert emails and Google identity binding',async()=>{
 const sentMail=[]
 const email='google-sec-'+randomUUID()+'@example.invalid'
 let profile={sub:'sub-original',email,email_verified:true,name:'Google Sec'}
 const fetchMock=async(url)=>{
  if(url==='https://oauth2.googleapis.com/token')return {ok:true,json:async()=>({access_token:'dummy'})}
  return {ok:true,json:async()=>profile}
 }
 const s=await testApp(':memory:',{env:{GOOGLE_CLIENT_ID:'dummy-client-id',GOOGLE_CLIENT_SECRET:'dummy-client-secret'},fetch:fetchMock,mailer:async m=>{sentMail.push(m)}})
 try{
  async function googleLogin(){
   const start=await invoke(s,'/auth/google')
   const state=new URL(start.headers.Location).searchParams.get('state')
   const oauth=start.cookies.find(c=>c.startsWith('__Host-uhf-oauth=')).split(';')[0]
   return invoke(s,'/auth/google/callback?code=dummy&state='+state,null,null,origin,oauth)
  }
  const first=await googleLogin()
  assert.equal(first.headers.Location,'/account')
  assert.ok(sentMail.some(m=>m.subject.startsWith('Welcome')&&m.to===email),'welcome on first Google sign-up')
  assert.ok(!sentMail.some(m=>m.subject.startsWith('New sign-in')),'no duplicate alert with welcome')
  const second=await googleLogin()
  assert.equal(second.headers.Location,'/account')
  const alert=sentMail.find(m=>m.subject.startsWith('New sign-in'))
  assert.ok(alert&&alert.text.includes('Google')&&alert.text.includes('Pakistan time'),'Google sign-in alert')
  // A different Google identity presenting the same email is rejected.
  profile={sub:'sub-attacker',email,email_verified:true,name:'Attacker'}
  const hijack=await googleLogin()
  assert.equal(hijack.code,303)
  assert.ok(hijack.headers.Location.includes('/sign-in?error=google'))
  assert.ok(!hijack.cookie)
 }finally{s.emit('close')}
})
