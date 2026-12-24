/* DUXXLER STORE — restricted staff workspace; loaded only for profiles.role=staff */
(()=>{'use strict';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let P={},V='home',T=[],O=[],ID=null,B=false;
const roles={support_agent:'Support Agent',order_viewer:'Order Viewer',catalog_manager:'Catalog Manager',delivery_viewer:'Delivery Manager',finance_viewer:'Finance Viewer'};
function msg(s,bad=false){const x=$('#staffNotice');if(x){x.textContent=s;x.className='staff-notice '+(bad?'bad':'');x.hidden=false;}}
async function load(){
 const {data:p,error}=await sb.rpc('staff_my_access');if(error||!p||!p.active){msg('Staff access is inactive. Contact the owner.',true);paint();return;}
 P=p.permissions||{};T=[];O=[];
 if(P['support.view']){const r=await sb.from('support_tickets').select('*').order('updated_at',{ascending:false}).limit(100);if(!r.error)T=r.data||[];}
 if(P['orders.view']){const r=await sb.from('orders').select('id,num,name,email,status,payment_status,delivery_status,total,created_at').order('created_at',{ascending:false}).limit(100);if(!r.error)O=r.data||[];}
 paint();
}
function nav(){return [['home','Overview'],...(P['orders.view']?[['orders','Orders']]:[]),...(P['support.view']?[['support','Support']]:[])].map(([k,n])=>'<button class="'+(V===k?'on':'')+'" onclick="STAFF.go(\''+k+'\')">'+n+'</button>').join('');}
function home(){return '<section class="staff-card"><h2>Your workspace</h2><p>Access is limited to permissions assigned by the store owner.</p><div class="staff-stats"><div><b>'+O.length+'</b><span>Recent orders visible</span></div><div><b>'+T.length+'</b><span>Support tickets visible</span></div></div></section>';}
function orders(){return '<section class="staff-card"><h2>Recent orders · read only</h2>'+O.map(o=>'<article class="staff-item"><b>#'+esc(o.num)+'</b><span>'+esc(o.name||o.email)+'</span><span>'+esc(o.status)+' / '+esc(o.payment_status)+'</span><b>৳'+Number(o.total||0).toLocaleString('en-BD')+'</b></article>').join('')+'</section>';}
function support(){return '<section class="staff-card"><h2>Support tickets</h2>'+T.map(t=>'<article class="staff-item"><b>'+esc(t.subject)+'</b><span>'+esc(t.status)+'</span><p>'+esc(t.customer_name||t.customer_email)+'</p><p>'+esc(t.message)+'</p><button onclick="STAFF.open(\''+t.id+'\')">Open conversation</button></article>').join('')+'</section>';}
async function open(id){const t=T.find(x=>x.id===id);if(!t)return;ID=id;const {data,error}=await sb.from('ticket_replies').select('*').eq('ticket_id',id).order('created_at');if(error){msg(error.message,true);return;}
 $('#staffOverlay').innerHTML='<div class="staff-modal"><button onclick="STAFF.close()">Back</button><h2>'+esc(t.subject)+'</h2><p>'+esc(t.message)+'</p><h3>Conversation</h3>'+(data||[]).map(r=>'<article class="staff-item"><b>'+esc(r.sender_role)+'</b><p>'+esc(r.body)+'</p></article>').join('')+'<textarea id="staffReply" placeholder="Reply to customer"></textarea><button onclick="STAFF.reply()">Send reply</button></div>';}
async function reply(){if(!ID||B)return;const body=$('#staffReply')?.value.trim();if(!body)return msg('Write a reply first.',true);B=true;const {error}=await sb.from('ticket_replies').insert({ticket_id:ID,sender_id:U.id,sender_role:'staff',body});B=false;if(error)return msg(error.message,true);msg('Reply sent.');await open(ID);await load();}
function close(){$('#staffOverlay').innerHTML='';ID=null;}
function paint(){const a=$('#app');if(!a)return;a.innerHTML='<div class="staff-app"><header><b>DUXXLER STORE · STAFF</b><span>'+esc(roles[window.STAFF_ROLE]||'Team member')+'</span><button onclick="STAFF.reload()">Refresh</button></header><nav>'+nav()+'</nav><div id="staffNotice" class="staff-notice" hidden></div><main>'+(V==='orders'?orders():V==='support'?support():home())+'</main><div id="staffOverlay"></div></div>';}
function go(v){if(v==='orders'&&!P['orders.view']||v==='support'&&!P['support.view'])return;V=v;paint();}
window.STAFF={mount:load,reload:load,go,open,close,reply};
})();