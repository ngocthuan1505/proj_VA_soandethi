try{const t=localStorage.getItem('theme')??localStorage.getItem('mach_theme');if(t==='dark')document.documentElement.dataset.theme='dark';}catch{}
const form=document.querySelector('#team-login'),feedback=document.querySelector('#login-feedback');
let mode='login';
const identityInput=form.elements.email,identityHint=document.querySelector('#login-identity-hint');
const emailPattern=/^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{1,50}$/;
const usernamePattern=/^[a-z0-9][a-z0-9_.-]{2,99}$/i;
function syncIdentity(){
 const value=identityInput.value.trim(),isEmail=mode==='register'||value.includes('@');
 document.querySelector('[data-login-identity-label]').textContent=mode==='register'?'Email':value?(isEmail?'Email':'Tên tài khoản'):'Tài khoản hoặc email';
 identityInput.dataset.identityType=value?(isEmail?'email':'username'):'';
 identityHint.textContent=mode==='register'?'Dùng email khớp với lời mời.':!value?'Nhập tên tài khoản hoặc email đã được cấp.':isEmail?'Đăng nhập bằng email.':'Đăng nhập bằng tên tài khoản.';
}
identityInput.addEventListener('input',()=>{feedback.textContent='';identityInput.removeAttribute('aria-invalid');syncIdentity();});
form.elements.password.addEventListener('input',()=>{feedback.textContent='';});
function select(value){
 mode=value;feedback.textContent='';
 document.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
 document.querySelectorAll('[data-registration]').forEach(label=>{label.hidden=mode!=='register';label.querySelector('input').disabled=mode!=='register';});
 form.elements.password.autocomplete=mode==='register'?'new-password':'current-password';
 form.elements.password.minLength=10;
 form.elements.email.type=mode==='register'?'email':'text';
 document.querySelector('[data-login-identity-label]').textContent=mode==='register'?'Email':'Tài khoản hoặc email';
 form.querySelector('[type=submit]').textContent=mode==='register'?'Tạo tài khoản từ lời mời':'Đăng nhập';
 identityInput.removeAttribute('aria-invalid');syncIdentity();
}
document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>select(button.dataset.mode)));
function acceptInvite(){
 const invite=new URLSearchParams(location.hash.slice(1)).get('invite');
 if(invite){select('register');form.elements.inviteCode.value=invite;history.replaceState(null,'',location.pathname+location.search);}
}
syncIdentity();acceptInvite();window.addEventListener('hashchange',acceptInvite);
form.addEventListener('submit',async event=>{
 event.preventDefault();
 const value=identityInput.value.trim(),isEmail=mode==='register'||value.includes('@');
 if(!(isEmail?emailPattern:usernamePattern).test(value)){
  feedback.textContent=!value?'Nhập tên tài khoản hoặc email.':isEmail?'Nhập email hợp lệ.':'Tên tài khoản cần từ 3 đến 100 ký tự, bắt đầu bằng chữ hoặc số; chỉ dùng chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.';
  identityInput.setAttribute('aria-invalid','true');identityInput.focus();return;
 }
 identityInput.removeAttribute('aria-invalid');
 const submit=form.querySelector('[type=submit]');submit.disabled=true;form.setAttribute('aria-busy','true');document.querySelectorAll('[data-mode]').forEach(button=>button.disabled=true);feedback.textContent='';
 try{
  const response=await fetch('/api/account/'+mode,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...Object.fromEntries(new FormData(form)),email:value.toLowerCase()})});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Chưa đăng nhập được. Kiểm tra thông tin rồi thử lại.');
  form.reset();const copy=new URLSearchParams(location.search).get('copy');location.replace(copy&&/^[A-Za-z0-9_-]{43}$/.test(copy)?'/?copy='+encodeURIComponent(copy):'/');
 }catch(error){feedback.textContent=error.message||'Không kết nối được app. Thử lại khi máy chủ sẵn sàng.';}
 finally{submit.disabled=false;form.removeAttribute('aria-busy');document.querySelectorAll('[data-mode]').forEach(button=>button.disabled=false);}
});
