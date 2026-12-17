try{const t=localStorage.getItem('theme')??localStorage.getItem('mach_theme');if(t==='dark')document.documentElement.dataset.theme='dark';}catch{}
const form=document.querySelector('#team-login'),feedback=document.querySelector('#login-feedback');
let mode='login';
let openRegistration=false;
const identityInput=form.elements.email,identityHint=document.querySelector('#login-identity-hint');
const headingEl=document.getElementById('login-heading');
const introEl=document.getElementById('login-intro');
const switchTextEl=document.getElementById('switch-prompt-text');
const switchBtnEl=document.getElementById('switch-prompt-btn');
const emailPattern=/^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{1,50}$/;
const usernamePattern=/^[a-z0-9][a-z0-9_.-]{2,99}$/i;

function syncIdentity(){
 const value=identityInput.value.trim(),isEmail=mode==='register'||value.includes('@');
 const emptyLabel=openRegistration?'Tên đăng nhập hoặc Email':'Tài khoản hoặc email';
 document.querySelector('[data-login-identity-label]').textContent=mode==='register'?'Email':value?(isEmail?'Email':'Tên tài khoản'):emptyLabel;
 identityInput.dataset.identityType=value?(isEmail?'email':'username'):'';
 identityInput.placeholder=mode==='register'?'ten@truonghoc.edu.vn':'nguyenvana hoặc ten@truonghoc.edu.vn';
 identityHint.textContent=mode==='register'?(openRegistration?'':'Dùng email khớp với lời mời'):!value?'':isEmail?'Đăng nhập bằng email':'Đăng nhập bằng tên tài khoản';
}

identityInput.addEventListener('input',()=>{feedback.textContent='';identityInput.removeAttribute('aria-invalid');syncIdentity();});
form.elements.password.addEventListener('input',()=>{feedback.textContent='';});

document.querySelectorAll('[data-pw-toggle]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const input=document.getElementById(btn.dataset.pwToggle);
  if(!input)return;
  const revealing=input.type==='password';
  input.type=revealing?'text':'password';
  btn.setAttribute('aria-pressed',String(revealing));
  const label=revealing?'Ẩn mật khẩu':'Hiện mật khẩu';
  btn.setAttribute('aria-label',label);
  btn.setAttribute('title',label);
  const openIcon=btn.querySelector('.eye-open');
  const closedIcon=btn.querySelector('.eye-closed');
  if(openIcon&&closedIcon){
   openIcon.hidden=revealing;
   closedIcon.hidden=!revealing;
  }
 });
});

function syncInviteVisibility(){
 const inviteLabel=document.querySelector('[data-invite-only]');
 if(!inviteLabel)return;
 const showInvite=mode==='register'&&!openRegistration;
 inviteLabel.hidden=!showInvite;
 const inp=inviteLabel.querySelector('input');
 if(inp){inp.disabled=!showInvite;inp.required=showInvite;}
}

function select(value){
 mode=value;feedback.textContent='';
 const isReg=mode==='register';
 document.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
 document.querySelectorAll('[data-registration]').forEach(el=>{
  if(el.hasAttribute('data-invite-only'))return;
  el.hidden=!isReg;
  const inp=el.querySelector?.('input');
  if(inp)inp.disabled=!isReg;
 });
 syncInviteVisibility();
 form.elements.password.autocomplete=isReg?'new-password':'current-password';
 form.elements.password.minLength=10;
 form.elements.email.type=isReg?'email':'text';
 form.querySelector('[type=submit]').textContent=isReg?(openRegistration?'Tạo tài khoản':'Tạo tài khoản từ lời mời'):'Đăng nhập';
 if(headingEl)headingEl.textContent=isReg?(openRegistration?'Tạo tài khoản mới':'Kích hoạt tài khoản'):'Chào mừng trở lại';
 if(introEl)introEl.textContent=isReg?(openRegistration?'Lưu giữ kho đề và đồng bộ hồ sơ cá nhân của bạn':'Hoàn tất thông tin bên dưới cùng mã mời được cấp'):'Đăng nhập để mở kho đề và tiếp tục công việc của bạn';
 if(switchTextEl&&switchBtnEl){
  switchTextEl.textContent=isReg?'Đã có tài khoản?':'Chưa có tài khoản?';
  switchBtnEl.textContent=isReg?'Đăng nhập':(openRegistration?'Tạo tài khoản':'Nhận lời mời');
 }
 identityInput.removeAttribute('aria-invalid');
 syncIdentity();
}

document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>select(button.dataset.mode)));
switchBtnEl?.addEventListener('click',()=>select(mode==='login'?'register':'login'));

function acceptInvite(){
 const invite=new URLSearchParams(location.hash.slice(1)).get('invite');
 if(invite){openRegistration=false;select('register');if(form.elements.inviteCode)form.elements.inviteCode.value=invite;history.replaceState(null,'',location.pathname+location.search);}
}

const requestedMode=new URLSearchParams(location.search).get('mode');
if(requestedMode==='register')mode='register';

(async()=>{
 if(location.pathname!=='/login')return;
 try{
  const res=await fetch('/api/account/bootstrap-status',{credentials:'same-origin'});
  if(!res.ok)return;
  const info=await res.json();
  if(info&&info.openRegistration===true&&!new URLSearchParams(location.hash.slice(1)).get('invite')){
   openRegistration=true;
   const regBtn=document.getElementById('register-tab-btn');
   if(regBtn)regBtn.textContent='Tạo tài khoản';
   const note=document.getElementById('login-note');
   if(note)note.textContent='Thông tin tài khoản của bạn luôn được bảo vệ an toàn và riêng tư';
   const guestLink=document.getElementById('guest-continue-link');
   if(guestLink)guestLink.hidden=false;
   select(mode);
  }else if(info&&info.openRegistration===false){
   document.querySelectorAll('#aside-back-link, .mobile-back').forEach(el=>{el.hidden=true;});
   document.querySelectorAll('.aside-brand, .auth-card .brand').forEach(el=>el.removeAttribute('href'));
  }
 }catch{}
})();

if(mode==='register')select('register');
else syncIdentity();
acceptInvite();window.addEventListener('hashchange',acceptInvite);

/* Đặt ngẫu nhiên 4 thẻ kính nổi trong vùng thoáng quanh thẻ đăng nhập (chống đè 100%) */
function scatterBlueprintChips(){
 const chips=[...document.querySelectorAll('.bp-chip')];
 if(!chips.length)return;
 const vw=window.innerWidth,vh=window.innerHeight;
 if(vw<1280||vh<720){
  chips.forEach(el=>{el.classList.remove('is-placed');el.style.display='none';});
  return;
 }
 const stack=document.querySelector('.auth-stack');
 if(!stack)return;
 const sr=stack.getBoundingClientRect();
 // Vùng cấm quanh thẻ chính + 2 tờ giấy lấp ló nghiêng 3deg
 const haloX=28,haloY=24;
 const forbid={left:sr.left-haloX,right:sr.right+haloX,top:sr.top-haloY,bottom:sr.bottom+haloY};
 const marginX=20,marginTop=22,marginBottom=44;
 // Trộn thứ tự thẻ để mỗi lần tải có bố cục tự nhiên khác nhau
 const shuffled=chips.slice();
 for(let i=shuffled.length-1;i>0;i--){
  const j=Math.floor(Math.random()*(i+1));
  [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
 }
 const placed=[];
 const hits=(a,b)=>!(a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom);
 const rand=(min,max)=>min>=max?min:min+Math.random()*(max-min);

 // 4 vùng tự nhiên: trên-trái, trên-phải, dưới-trái, dưới-phải (ưu tiên cột thoáng hai bên, dự phòng dải trên/dưới)
 shuffled.forEach((chip,idx)=>{
  chip.style.display='';
  chip.classList.remove('is-placed');
  const cw=chip.offsetWidth||210,ch=chip.offsetHeight||54;
  const isLeft=idx%2===0,isTop=idx<2;
  const sideMinX=isLeft?marginX:forbid.right;
  const sideMaxX=isLeft?forbid.left-cw:vw-marginX-cw;
  const bandMinY=isTop?marginTop:Math.max(vh*0.52,marginTop);
  const bandMaxY=isTop?Math.min(vh*0.46-ch,vh-marginBottom-ch):vh-marginBottom-ch;
  const topBandMaxY=forbid.top-ch;
  const botBandMinY=forbid.bottom;
  const candidates=[];
  if(sideMaxX>=sideMinX&&bandMaxY>=bandMinY){
   candidates.push({minX:sideMinX,maxX:sideMaxX,minY:bandMinY,maxY:bandMaxY});
  }
  if(isTop&&topBandMaxY>=marginTop){
   const hxMin=isLeft?marginX:vw*0.52;
   const hxMax=isLeft?vw*0.48-cw:vw-marginX-cw;
   if(hxMax>=hxMin)candidates.push({minX:hxMin,maxX:hxMax,minY:marginTop,maxY:topBandMaxY});
  }
  if(!isTop&&vh-marginBottom-ch>=botBandMinY){
   const hxMin=isLeft?marginX:vw*0.52;
   const hxMax=isLeft?vw*0.48-cw:vw-marginX-cw;
   if(hxMax>=hxMin)candidates.push({minX:hxMin,maxX:hxMax,minY:botBandMinY,maxY:vh-marginBottom-ch});
  }

  let chosen=null;
  for(const zone of candidates){
   for(let attempt=0;attempt<28;attempt++){
    const x=Math.round(rand(zone.minX,zone.maxX));
    const y=Math.round(rand(zone.minY,zone.maxY));
    const box={left:x-10,right:x+cw+10,top:y-10,bottom:y+ch+10};
    if(hits(box,forbid))continue;
    if(placed.some(other=>hits(box,other)))continue;
    chosen={x,y,box};
    break;
   }
   if(chosen)break;
  }
  if(!chosen){
   chip.style.display='none';
   return;
  }
  placed.push(chosen.box);
  chip.style.left=chosen.x+'px';
  chip.style.top=chosen.y+'px';
  const tilt=((Math.random()*3.6)-1.8).toFixed(2)+'deg';
  const amp=(Math.random()>0.5?-1:1)*(12+Math.floor(Math.random()*5))+'px';
  const dur=(5.4+Math.random()*2.0).toFixed(2)+'s';
  const delay=(-Math.random()*4.5).toFixed(2)+'s';
  chip.style.setProperty('--chip-tilt',tilt);
  chip.style.setProperty('--chip-amp',amp);
  chip.style.setProperty('--chip-dur',dur);
  chip.style.setProperty('--chip-delay',delay);
  chip.classList.add('is-placed');
 });
}
let scatterTimer=null;
requestAnimationFrame(()=>scatterBlueprintChips());
window.addEventListener('resize',()=>{
 clearTimeout(scatterTimer);
 scatterTimer=setTimeout(scatterBlueprintChips,120);
});

form.addEventListener('submit',async event=>{
 event.preventDefault();
 const value=identityInput.value.trim(),isEmail=mode==='register'||value.includes('@');
 if(!(isEmail?emailPattern:usernamePattern).test(value)){
  feedback.textContent=!value?'Nhập tên tài khoản hoặc email.':isEmail?'Nhập email hợp lệ.':'Tên tài khoản cần từ 3 đến 100 ký tự, bắt đầu bằng chữ hoặc số; chỉ dùng chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.';
  identityInput.setAttribute('aria-invalid','true');identityInput.focus();return;
 }
 identityInput.removeAttribute('aria-invalid');
 const submit=form.querySelector('[type=submit]');
 const prevLabel=submit.textContent;
 submit.disabled=true;submit.textContent='Đang xử lý…';
 form.setAttribute('aria-busy','true');
 document.querySelectorAll('[data-mode]').forEach(button=>button.disabled=true);
 feedback.textContent='';
 try{
  const bodyObj={...Object.fromEntries(new FormData(form)),email:value.toLowerCase()};
  if(openRegistration)delete bodyObj.inviteCode;
  const response=await fetch('/api/account/'+mode,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(bodyObj)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(result.error||(typeof result.detail==='string'?result.detail:'')||'Chưa đăng nhập được, vui lòng kiểm tra lại thông tin');
  form.reset();
  const copy=new URLSearchParams(location.search).get('copy');
  location.replace(copy&&/^[A-Za-z0-9_-]{43}$/.test(copy)?'/?copy='+encodeURIComponent(copy):'/#home');
 }catch(error){
  const raw=String(error?.message||'').trim();
  const friendly=!raw||/failed to fetch|networkerror|unexpected token|json/i.test(raw)?'Không kết nối được máy chủ, vui lòng thử lại sau':raw;
  feedback.textContent=friendly;
 }finally{
  submit.disabled=false;submit.textContent=prevLabel;
  form.removeAttribute('aria-busy');
  document.querySelectorAll('[data-mode]').forEach(button=>button.disabled=false);
 }
});
