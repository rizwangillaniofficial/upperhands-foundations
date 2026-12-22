(()=>{
const f=document.querySelector('#reset-form')
if(!f)return
const t=JSON.parse(f.dataset.text),out=f.querySelector('output'),btn=f.querySelector('button.btn')
// Show/hide eye toggle on every password field (new + confirm).
const eyeSvg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>'
const eyeOffSvg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>'
for(const input of f.querySelectorAll('input[type="password"]')){
 const wrap=document.createElement('span');wrap.className='pw-wrap'
 input.before(wrap);wrap.append(input)
 const eye=document.createElement('button')
 eye.type='button';eye.className='pw-eye';eye.innerHTML=eyeSvg
 eye.setAttribute('aria-label',t.show||'Show password');eye.setAttribute('aria-pressed','false')
 eye.addEventListener('click',()=>{
  const show=input.type==='password'
  input.type=show?'text':'password'
  eye.innerHTML=show?eyeOffSvg:eyeSvg
  eye.setAttribute('aria-label',show?(t.hide||'Hide password'):(t.show||'Show password'))
  eye.setAttribute('aria-pressed',String(show))
  input.focus({preventScroll:true})
 })
 wrap.append(eye)
}
// Tolerate links mangled by mail clients (trailing punctuation, upper case):
// keep only the 64-hex token itself.
const raw=new URLSearchParams(location.search).get('token')||''
let token=(raw.match(/[0-9a-fA-F]{64}/)||[''])[0].toLowerCase()
// The token is stripped from the address bar below; keep a same-tab backup so
// an accidental page reload does not lose it. Cleared after a successful reset.
try{
 if(token)sessionStorage.setItem('uhf-reset-token',token)
 else token=sessionStorage.getItem('uhf-reset-token')||''
}catch{}
if(raw)history.replaceState(null,'',location.pathname+location.search.replace(/([?&])token=[^&]*/,'$1').replace(/[?&]$/,''))
f.addEventListener('submit',async e=>{
 e.preventDefault()
 if(btn.disabled)return
 const d=Object.fromEntries(new FormData(f))
 if(f.dataset.mode==='reset'){
  if(d.password!==d.confirm){out.textContent=t.mismatch;return}
  d.action='reset-password';d.token=token;delete d.confirm
 }else d.action='forgot-password'
 btn.disabled=true
 let done=false
 try{
  const r=await fetch('/api/member',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)})
  const data=await r.json().catch(()=>({}))
  if(r.ok){
   done=true
   out.textContent=f.dataset.mode==='reset'?t.done:t.sent
   if(f.dataset.mode==='reset'){
    try{sessionStorage.removeItem('uhf-reset-token')}catch{}
    f.querySelectorAll('input,button').forEach(el=>el.hidden=true)
   }
  }else out.textContent=data.error==='weak-password'||data.error==='invalid-input'?t.weak
   :data.error==='same-password'?t.same
   :data.error==='too-many-attempts'?(t.wait||t.invalid)
   :t.invalid
 }catch{out.textContent=t.retry||t.invalid}
 // Keep the button disabled after a successful reset so the single-use
 // token cannot be submitted twice.
 if(!done||f.dataset.mode!=='reset')btn.disabled=false
})
})()
