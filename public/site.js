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
const form=q('#enquiry'),auth=q('#auth')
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
   a.target='_top';a.className='btn dark';a.textContent=auth.querySelector('button').textContent+' · ChatGPT'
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
 if(!res.ok)throw res.status
 return res.json()
}
for(const f of [auth,form].filter(Boolean)){
 f.addEventListener('submit',async e=>{
  e.preventDefault()
  const out=f.querySelector('output'),button=f.querySelector('button')
  if(button.disabled)return
  button.disabled=true
  out.textContent=wait
  const data=Object.fromEntries(new FormData(f))
  if(f===form&&kind==='volunteer')data.action='volunteer'
  try{
   const result=await post(f.getAttribute('action'),data)
   if(f===auth){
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
  }catch(code){
   if(code===401&&data.action==='volunteer')location.assign(base+'/sign-in?next=volunteer')
   out.textContent=f===auth&&code===401?invalid:f===auth&&code===409?taken:error
   button.disabled=false
  }
  out.tabIndex=-1;out.focus()
 })
}
if(q('#logout'))q('#logout').onclick=async()=>{
 try{await post(api,{action:'logout'});location.replace(base||'/')}catch{q('#logout').textContent=error}
}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
})()
