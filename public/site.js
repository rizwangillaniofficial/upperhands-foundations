(()=>{
const q=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)]
const root=q('#site')
if(!root)return
const {base,kind,host}=root.dataset
const [error,sent,wait,invalid,taken,received,reviewed]=JSON.parse(root.dataset.text)
const menu=q('.menu'),nav=q('#nav'),details=all('header details')
function toggle(open){menu.setAttribute('aria-expanded',String(open));nav.classList.toggle('open',open)}
menu.onclick=()=>toggle(!nav.classList.contains('open'))
function close(except){details.forEach(d=>{if(d!==except)d.open=false})}
details.forEach(d=>d.addEventListener('toggle',()=>{if(d.open)close(d)}))
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return
 const active=details.find(d=>d.open)
 if(active){active.open=false;active.querySelector('summary').focus()}
 else if(nav.classList.contains('open')){toggle(false);menu.focus()}
})
document.addEventListener('click',e=>{
 if(!e.target.closest('header details'))close()
 if(!e.target.closest('.bar'))toggle(false)
})
document.addEventListener('focusin',e=>{if(!e.target.closest('header')){close();toggle(false)}})
const slides=all('.slide'),dots=all('[data-index]')
let current=0
function show(n){current=(n+slides.length)%slides.length;slides.forEach((s,i)=>{s.hidden=current!==i;dots[i].setAttribute('aria-pressed',String(i===current))})}
dots.forEach((b,i)=>b.onclick=()=>show(i))
all('[data-step]').forEach(b=>b.onclick=()=>show(current+Number(b.dataset.step)))
let start
q('.hero')?.addEventListener('touchstart',e=>{start=e.touches[0]},{passive:true})
q('.hero')?.addEventListener('touchend',e=>{if(!start)return;const end=e.changedTouches[0],delta=start.clientX-end.clientX;if(Math.abs(delta)>65&&Math.abs(delta)>Math.abs(start.clientY-end.clientY)*2)show(current+Math.sign(delta)*(document.dir==='rtl'?-1:1))})
const params=new URLSearchParams(location.search),vol=kind==='volunteer'||params.get('next')==='volunteer'
const dest=base+(vol?'/volunteer':'/account'),suffix=vol?'?next=volunteer':''
const hosted=host==='sites'
if(location.search||location.hash)for(const a of all('.langs a')){a.search=location.search;a.hash=location.hash}
if(suffix)for(const a of all('[data-auth-switch],.guest a'))a.search=suffix
const google=q('[data-google]')
if(google&&vol){const u=new URL(google.href);u.searchParams.set('next','volunteer');google.href=u.pathname+u.search}

// Show/hide eye toggle on every password field.
const eyeText={en:['Show password','Hide password'],ar:['إظهار كلمة المرور','إخفاء كلمة المرور'],bn:['পাসওয়ার্ড দেখান','পাসওয়ার্ড লুকান'],da:['Vis adgangskode','Skjul adgangskode'],de:['Passwort anzeigen','Passwort ausblenden'],es:['Mostrar contraseña','Ocultar contraseña'],fr:['Afficher le mot de passe','Masquer le mot de passe'],nb:['Vis passord','Skjul passord'],nl:['Wachtwoord tonen','Wachtwoord verbergen'],sv:['Visa lösenord','Dölj lösenord'],tr:['Şifreyi göster','Şifreyi gizle'],ur:['پاس ورڈ دکھائیں','پاس ورڈ چھپائیں']}
const eyeSvg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>'
const eyeOffSvg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>'
function addEyeToggles(scope,labels){
 for(const input of scope.querySelectorAll('input[type="password"]')){
  if(input.closest('.pw-wrap'))continue
  const wrap=document.createElement('span');wrap.className='pw-wrap'
  input.before(wrap);wrap.append(input)
  const btn=document.createElement('button')
  btn.type='button';btn.className='pw-eye';btn.innerHTML=eyeSvg
  btn.setAttribute('aria-label',labels[0]);btn.setAttribute('aria-pressed','false')
  btn.addEventListener('click',()=>{
   const show=input.type==='password'
   input.type=show?'text':'password'
   btn.innerHTML=show?eyeOffSvg:eyeSvg
   btn.setAttribute('aria-label',show?labels[1]:labels[0])
   btn.setAttribute('aria-pressed',String(show))
   input.focus({preventScroll:true})
  })
  wrap.append(btn)
 }
}

const form=q('#enquiry'),auth=q('#auth')
addEyeToggles(document,eyeText[document.documentElement.lang]||eyeText.en)
if(auth&&auth.querySelector('input[name="action"]')?.value==='login'){
 const forgotText={en:'Forgot password?',ar:'هل نسيت كلمة المرور؟',bn:'পাসওয়ার্ড ভুলে গেছেন?',da:'Glemt adgangskode?',de:'Passwort vergessen?',es:'¿Olvidó su contraseña?',fr:'Mot de passe oublié ?',nb:'Glemt passord?',nl:'Wachtwoord vergeten?',sv:'Glömt lösenord?',tr:'Şifrenizi mi unuttunuz?',ur:'پاس ورڈ بھول گئے؟'}
 const lang=document.documentElement.lang||'en'
 const a=document.createElement('a')
 a.id='forgot-password';a.className='textlink'
 a.href='/forgot-password'+(lang!=='en'?'?lang='+lang:'')
 a.textContent=forgotText[lang]||forgotText.en
 auth.querySelector('button.btn').before(a)
}
if(auth&&params.get('error')==='google')auth.querySelector('output').textContent=error
if(form){
 for(const [key,par] of [['cause','cause'],['kind','type']]){
 const el=form.elements[key],v=params.get(par)
 if(el.options&&[...el.options].some(o=>o.value===v))el.value=v
 }
 const amount=params.get('amount')
 if(form.elements.amount&&/^[1-9]\d{0,7}$/.test(amount))form.elements.amount.value=amount
}
const api='/api/member'
function display(data){
 if(!data.user)return
 q('.guest').hidden=true;q('.member').hidden=false
 if(!auth)return
 q('#visitor').hidden=true;q('#welcome').hidden=false
 q('[data-name]').textContent=data.user.name
 q('[data-email]').textContent=data.user.email
 const photo=q('[data-photo]'),initials=q('[data-initials]'),badge=q('[data-verified]'),since=q('[data-member-since]')
 if(photo&&initials){
  if(data.user.photo){photo.src=data.user.photo;photo.hidden=false;initials.hidden=true}
  else{photo.hidden=true;initials.hidden=false;initials.textContent=data.user.name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?'}
 }
 if(badge)badge.hidden=!data.user.verified
 if(since&&data.user.memberSince)since.textContent=since.dataset.label+' '+new Intl.DateTimeFormat(document.documentElement.lang||'en',{day:'numeric',month:'long',year:'numeric'}).format(new Date(data.user.memberSince))
 q('#apply').hidden=kind==='volunteer'||Boolean(data.application)
 if(data.application){
  if(form)form.hidden=true
  q('#application').hidden=false;q('[data-status]').textContent=data.application.status==='reviewed'?reviewed:received
  q('[data-ref]').textContent=data.application.ref
 }
}
async function init(){
 const res=await fetch(api,{cache:'no-store'})
 if(hosted&&res.status===401){
  if(auth){
   const a=document.createElement('a')
   a.href='/signin-with-chatgpt?return_to='+encodeURIComponent(location.pathname+location.search)
   a.target='_top';a.className='btn dark';a.textContent=auth.querySelector('button.btn').textContent+' · ChatGPT'
   auth.replaceChildren(a)
  }
  return
 }
 if(!res.ok)throw Error()
 const data=await res.json()
 if(data.user&&['sign-in','sign-up'].includes(kind)){location.replace(dest);return}
 display(data)
}
init().catch(()=>{if(auth)auth.querySelector('output').textContent=error})
async function post(url,body){
 const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const data=await res.json().catch(()=>({}))
 if(!res.ok)throw {status:res.status,data}
 return data
}
const ur=document.documentElement.lang==='ur'
const verifyText={
 sent:ur?'اکاؤنٹ بن گیا ہے۔ ہم نے آپ کی ای میل پر تصدیقی لنک بھیجا ہے — پہلے تصدیق کریں، پھر سائن اِن کریں۔':'Account created. We sent a verification link to your email — please verify, then sign in.',
 failed:ur?'اکاؤنٹ بن گیا ہے لیکن تصدیقی ای میل ابھی نہیں بھیجی جا سکی۔ کچھ دیر بعد دوبارہ بھیجیں یا سپورٹ سے رابطہ کریں۔':'Account created, but we could not send the verification email right now. Please resend in a little while, or contact support.',
 unverified:ur?'پہلے اپنی ای میل کی تصدیق کریں۔ ان باکس میں تصدیقی لنک دیکھیں یا نیچے سے دوبارہ بھیجیں۔':'Please verify your email first. Check your inbox for the verification link, or resend it below.',
 resend:ur?'تصدیقی ای میل دوبارہ بھیجیں':'Resend verification email',
 resent:ur?'اگر اس ای میل پر غیر تصدیق شدہ اکاؤنٹ موجود ہے تو نیا تصدیقی لنک بھیج دیا گیا ہے۔':'If an unverified account exists for that email, a new verification link has been sent.'
}
function showResend(out,email){
 let btn=q('#resend-verify')
 if(!btn){btn=document.createElement('button');btn.type='button';btn.id='resend-verify';btn.className='btn';out.after(btn)}
 btn.textContent=verifyText.resend;btn.disabled=false
 btn.onclick=async()=>{btn.disabled=true;try{await post(api,{action:'resend-verification',email});out.textContent=verifyText.resent}catch{out.textContent=error}btn.disabled=false}
}
for(const f of [auth,form].filter(Boolean)){
 f.addEventListener('submit',async e=>{
  e.preventDefault()
  const out=f.querySelector('output'),button=f.querySelector('button.btn')
  if(button.disabled)return
  button.disabled=true
  out.textContent=wait
  const data=Object.fromEntries(new FormData(f))
  if(f===form&&kind==='volunteer')data.action='volunteer'
  try{
   const result=await post(f.getAttribute('action'),data)
   if(f===auth){
    if(result.verificationRequired){
     out.textContent=result.emailSent?verifyText.sent:verifyText.failed
     showResend(out,data.email)
     button.disabled=false
     out.tabIndex=-1;out.focus()
     return
    }
    if(hosted&&!result.user){location.assign(base+'/sign-up'+suffix);return}
    if(!result.user)throw Error()
    location.assign(dest);return
   }
   if(data.action==='volunteer'){
    if(!result.application){location.assign(base+'/sign-in?next=volunteer');return}
    display(result);q('#application').scrollIntoView({block:'center'});return
   }
   if(!result.ok)throw Error()
   f.replaceChildren(out);out.textContent=sent+' · '+result.ref
  }catch(err){
   const code=err?.status||err
   if(code===401&&data.action==='volunteer')location.assign(base+'/sign-in?next=volunteer')
   if(f===auth&&code===403&&err?.data?.error==='unverified'){out.textContent=verifyText.unverified;showResend(out,data.email)}
   else out.textContent=f===auth&&err?.data?.message&&document.documentElement.lang==='en'?err.data.message:f===auth&&code===401?invalid:f===auth&&code===409?taken:error
   button.disabled=false
  }
  out.tabIndex=-1;out.focus()
 })
}
if(q('#logout'))q('#logout').onclick=async()=>{
 try{await post(api,{action:'logout'});location.replace(base||'/')}catch{q('#logout').textContent=error}
}
if(q('#logout-all'))q('#logout-all').onclick=async()=>{
 try{await post(api,{action:'logout-all'});location.replace(base||'/')}catch{q('#logout-all').textContent=error}
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
})()
