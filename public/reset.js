(()=>{
const f=document.querySelector('#reset-form')
if(!f)return
const t=JSON.parse(f.dataset.text),out=f.querySelector('output'),btn=f.querySelector('button')
const token=new URLSearchParams(location.search).get('token')||''
// Strip the token from the address bar/history once read; it stays in memory for the POST.
if(token)history.replaceState(null,'',location.pathname+location.search.replace(/([?&])token=[^&]*/,'$1').replace(/[?&]$/,''))
f.addEventListener('submit',async e=>{
 e.preventDefault()
 if(btn.disabled)return
 const d=Object.fromEntries(new FormData(f))
 if(f.dataset.mode==='reset'){
  if(d.password!==d.confirm){out.textContent=t.mismatch;return}
  d.action='reset-password';d.token=token;delete d.confirm
 }else d.action='forgot-password'
 btn.disabled=true
 try{
  const r=await fetch('/api/member',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)})
  const data=await r.json().catch(()=>({}))
  if(r.ok){
   out.textContent=f.dataset.mode==='reset'?t.done:t.sent
   if(f.dataset.mode==='reset')f.querySelectorAll('input,button').forEach(el=>el.hidden=true)
  }else out.textContent=data.error==='weak-password'?t.weak:data.error==='same-password'?t.same:t.invalid
 }catch{out.textContent=t.invalid}
 btn.disabled=false
})
})()
