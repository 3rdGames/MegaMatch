const PLANS={monthly:{name:'MegaMatch PRO mensal',amount:9.90,months:1},annual:{name:'MegaMatch PRO anual',amount:79.90,months:12}};
const MP_HOST='https://api.mercadopago.com';
const noCache={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'};
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:noCache});
class ApiError extends Error{constructor(status,message){super(message);this.status=status}}
const fail=(status,message)=>{throw new ApiError(status,message)};
const mode=e=>e.MM_CHECKOUT_MODE==='live'?'live':'test';
function jwtRole(value){try{const part=value.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(part)).role||''}catch{return ''}}
function authReady(e){return Boolean(e.SUPABASE_URL&&jwtRole(e.SUPABASE_ANON_KEY)==='anon'&&jwtRole(e.SUPABASE_SERVICE_ROLE_KEY)==='service_role')}
async function diagnostic(e){
 if(mode(e)!=='test'||e.MM_DIAGNOSTICS_ENABLED!=='true')fail(404,'Recurso não encontrado.');
 const results={authConfigured:authReady(e),authKey:false,database:false,paymentApi:false,checkout:payReady(e),mode:mode(e)};
 const check=async(url,headers)=>{try{const r=await fetch(url,{headers,signal:AbortSignal.timeout(8000)});if(r.body)await r.body.cancel();return r.ok}catch{return false}};
 if(results.authConfigured){
  [results.authKey,results.database]=await Promise.all([
   check(e.SUPABASE_URL+'/auth/v1/settings',{apikey:e.SUPABASE_ANON_KEY}),
   check(e.SUPABASE_URL+'/rest/v1/mm_billing?select=user_id&limit=0',{apikey:e.SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+e.SUPABASE_SERVICE_ROLE_KEY})
  ]);
 }
 if(e.MP_ACCESS_TOKEN)results.paymentApi=await check(MP_HOST+'/preapproval/search?limit=1',{Authorization:'Bearer '+e.MP_ACCESS_TOKEN});
 return reply(results);
}
function payReady(e){return authReady(e)&&e.MM_CHECKOUT_ENABLED==='true'&&!!e.MP_ACCESS_TOKEN&&!!e.MP_WEBHOOK_SECRET&&!!e.MM_PUBLIC_ORIGIN&&(mode(e)==='live'?e.MM_LIVE_APPROVED==='true':e.MM_TEST_APPROVED==='true')}
const cents=n=>Math.round(Number(n)*100);
const cleanOrigin=e=>{try{return new URL(e.MM_PUBLIC_ORIGIN).origin}catch{return ''}};
const dollar=n=>Number.isInteger(n)&&n>=0&&n<=10000000;
function safeCheckout(url){try{const u=new URL(url);return u.protocol==='https:'&&(/(^|\.)mercadopago\.com(\.br)?$/i.test(u.hostname))&&u.username===''&&u.password===''}catch{return false}}
async function jsonResponse(r){try{return await r.json()}catch{return null}}
async function body(req){if(Number(req.headers.get('content-length')||0)>40000)fail(413,'Dados muito grandes.');const raw=await req.text();if(raw.length>40000)fail(413,'Dados muito grandes.');try{return JSON.parse(raw)}catch{fail(400,'Dados inválidos.')}}
async function auth(req,e){
 if(!authReady(e))fail(503,'Cadastro ainda não configurado.');
 const token=req.headers.get('Authorization');if(!token||!/^Bearer [^ ]+$/.test(token))fail(401,'Entre na sua conta.');
 const r=await fetch(e.SUPABASE_URL+'/auth/v1/user',{headers:{apikey:e.SUPABASE_ANON_KEY,Authorization:token}});
 const u=await jsonResponse(r);
 if(!r.ok||!u?.id||!u.email||!u.email_confirmed_at)fail(401,'Entre com um e-mail confirmado.');
 return u;
}
async function db(e,table,query='',method='GET',payload,prefer='return=representation'){
 const r=await fetch(e.SUPABASE_URL+'/rest/v1/'+table+query,{method,headers:{apikey:e.SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+e.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json',Prefer:prefer},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const data=await jsonResponse(r);if(!r.ok)fail(r.status===409?409:503,r.status===409?'Já existe uma solicitação para esta conta.':'Serviço de dados indisponível.');return data;
}
const eq=(key,value)=>key+'=eq.'+encodeURIComponent(value);
async function bill(e,user){return (await db(e,'mm_billing','?'+eq('user_id',user)))[0]||null}
const entitled=(b,e)=>!!(b&&b.environment===mode(e)&&b.paid_until&&Date.parse(b.paid_until)>Date.now());
function publicBill(b,e){return {status:b?.status||'free',plan:b?.plan||null,paidUntil:b?.paid_until||null,pro:entitled(b,e),environment:b?.environment||mode(e),pending:!!b&&!b.provider_id}}
async function mp(e,path,method='GET',payload,key){
 const r=await fetch(MP_HOST+path,{method,headers:{Authorization:'Bearer '+e.MP_ACCESS_TOKEN,'Content-Type':'application/json',...(key?{'X-Idempotency-Key':key}:{})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
 const data=await jsonResponse(r);if(!r.ok||!data)fail(502,'Mercado Pago não confirmou a operação. Nenhum acesso foi liberado.');return data;
}
function addMonths(date,months){const d=new Date(date);if(!Number.isFinite(d.getTime()))return null;const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString();}
async function reconcile(e,b){
 if(!b?.provider_id||!e.MP_ACCESS_TOKEN||b.environment!==mode(e))return b;
 const plan=PLANS[b.plan], a=await mp(e,'/preapproval/'+encodeURIComponent(b.provider_id));
 if(String(a.id)!==b.provider_id||a.external_reference!==b.reference||cents(a.auto_recurring?.transaction_amount)!==cents(plan.amount)||a.auto_recurring?.currency_id!=='BRL'||a.auto_recurring?.frequency_type!=='months'||Number(a.auto_recurring?.frequency)!==plan.months)fail(502,'Assinatura com dados divergentes.');
 // Confirm an actually credited payment, never grant access just on return URL or "authorized" status.
 const invoices=await mp(e,'/authorized_payments/search?preapproval_id='+encodeURIComponent(b.provider_id)+'&limit=15');
 let paidUntil=null;
 for(const i of invoices.results||[]){
   if(String(i.preapproval_id)!==b.provider_id||i.payment?.status!=='approved'||!i.payment?.id)continue;
   const p=await mp(e,'/v1/payments/'+encodeURIComponent(i.payment.id));
   if(p.status!=='approved'||p.currency_id!=='BRL'||cents(p.transaction_amount)!==cents(plan.amount)||Number(p.transaction_amount_refunded||0)>0)continue;
   const until=addMonths(p.date_approved,plan.months);if(until&&(!paidUntil||until>paidUntil))paidUntil=until;
 }
 // A canceled subscription retains only the already paid period; a disputed or refunded charge does not.
 return (await db(e,'mm_billing','?'+eq('user_id',b.user_id),'PATCH',{status:String(a.status||'unknown'),paid_until:paidUntil,updated_at:new Date().toISOString()}))[0]||b;
}
async function validHook(req,e){
 const url=new URL(req.url), id=url.searchParams.get('data.id'), rid=req.headers.get('x-request-id'), sig=req.headers.get('x-signature')||'';
 if(!id||!rid||!e.MP_WEBHOOK_SECRET)return false;
 const parts=Object.fromEntries(sig.split(',').map(v=>v.trim().split('=')));
 if(!/^\d+$/.test(parts.ts||'')||!/^[a-f0-9]{64}$/i.test(parts.v1||''))return false;
 // Mercado Pago sends a timestamp in milliseconds or seconds depending on delivery version.
 const n=Number(parts.ts), t=n>1e12?n:n*1000;if(Math.abs(Date.now()-t)>15*60*1000)return false;
 const data='id:'+id.toLowerCase()+';request-id:'+rid+';ts:'+parts.ts+';';
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(e.MP_WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(data)));
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');let diff=0;for(let j=0;j<64;j++)diff|=hex.charCodeAt(j)^parts.v1.toLowerCase().charCodeAt(j);return diff===0;
}
async function hook(req,e){
 if(!payReady(e))fail(503,'Webhook não configurado.');
 if(!await validHook(req,e))fail(401,'Assinatura de webhook inválida.');
 const data=await body(req), id=new URL(req.url).searchParams.get('data.id');
 let providerId;
 if(data.type==='subscription_preapproval'){providerId=id}
 else if(data.type==='subscription_authorized_payment'){const i=await mp(e,'/authorized_payments/'+encodeURIComponent(id));providerId=i.preapproval_id}
 else return reply({received:true});
 if(providerId){const b=(await db(e,'mm_billing','?'+eq('provider_id',providerId)))[0];if(b)await reconcile(e,b)}
 return reply({received:true});
}
export async function onRequest({request:req,env:e}){
 try{
 const route=new URL(req.url).pathname.replace(/^\/api\/?/,'').replace(/\/$/,'');
 if(route==='diagnostics'&&req.method==='GET'&&cleanOrigin(e)===new URL(req.url).origin)return await diagnostic(e);
 if(route==='config'&&req.method==='GET')return reply({auth:authReady(e),checkout:payReady(e),mode:mode(e),supabaseUrl:authReady(e)?e.SUPABASE_URL:null,anonKey:authReady(e)?e.SUPABASE_ANON_KEY:null,plans:PLANS});
 if(route==='webhook'&&req.method==='POST')return await hook(req,e);
 if(!['GET','POST','DELETE'].includes(req.method))fail(405,'Método inválido.');
 if(req.method!=='GET'&&req.headers.get('Origin')!==new URL(req.url).origin)fail(403,'Origem inválida.');
 const user=await auth(req,e), uid=user.id;
 let b=await bill(e,uid);
 if(route==='account'&&req.method==='GET')return reply({email:user.email,...publicBill(b,e)});
 if(route==='refresh'&&req.method==='POST'){
  if(b?.provider_id)b=await reconcile(e,b);return reply(publicBill(b,e));
 }
 if(route==='checkout'&&req.method==='POST'){
  if(!payReady(e))fail(503,'Assinaturas ainda em homologação. Nenhuma cobrança disponível.');
  if(cleanOrigin(e)!==new URL(req.url).origin)fail(403,'Checkout disponível apenas no endereço configurado.');
  const input=await body(req), plan=PLANS[input.plan];if(!plan||input.accept!==true)fail(400,'Selecione um plano e confirme a recorrência.');
  if(b?.status==='cancelled'&&!entitled(b,e)){await db(e,'mm_billing','?'+eq('user_id',uid)+'&status=eq.cancelled','DELETE',undefined,'return=minimal');b=null}
  if(b){
   if(b.status==='pending'&&b.plan===input.plan&&b.environment===mode(e)&&safeCheckout(b.checkout_url))return reply({url:b.checkout_url});
   fail(409,'Já existe uma assinatura ou solicitação nesta conta. Consulte a situação antes de criar outra.');
  }
  const reference=crypto.randomUUID();
  const created=(await db(e,'mm_billing','','POST',{user_id:uid,reference,plan:input.plan,environment:mode(e),status:'creating'}))[0];
  const a=await mp(e,'/preapproval','POST',{reason:plan.name,external_reference:reference,payer_email:user.email,auto_recurring:{frequency:plan.months,frequency_type:'months',transaction_amount:plan.amount,currency_id:'BRL'},back_url:cleanOrigin(e)+'/pro.html?return=1',status:'pending'},reference);
  if(!a.id||!safeCheckout(a.init_point))fail(502,'Checkout não confirmado; contate o suporte antes de repetir.');
  await db(e,'mm_billing','?'+eq('user_id',created.user_id),'PATCH',{provider_id:String(a.id),status:'pending',checkout_url:a.init_point});
  return reply({url:a.init_point});
 }
 if(route==='resume'&&req.method==='POST'){
  if(!payReady(e)||!b||b.environment!==mode(e)||b.status!=='pending'||!safeCheckout(b.checkout_url)||cleanOrigin(e)!==new URL(req.url).origin)fail(404,'Não há checkout pendente.');return reply({url:b.checkout_url});
 }
 if(route==='cancel'&&req.method==='POST'){
  if(!b?.provider_id||b.environment!==mode(e))fail(404,'Nenhuma assinatura vinculada.');
  await mp(e,'/preapproval/'+encodeURIComponent(b.provider_id),'PUT',{status:'cancelled'});
  b=(await db(e,'mm_billing','?'+eq('user_id',uid),'PATCH',{status:'cancelled',checkout_url:null,updated_at:new Date().toISOString()}))[0];return reply(publicBill(b,e));
 }
 if(!entitled(b,e))fail(403,'Esta função exige uma assinatura com pagamento confirmado.');
 if(route==='journal'&&req.method==='GET'){
  const entries=await db(e,'mm_journal','?'+eq('user_id',uid)+'&order=created_at.desc&limit=200');
  const budget=(await db(e,'mm_budget','?'+eq('user_id',uid)))[0];return reply({entries,budget:budget?.monthly_cents??0});
 }
 if(route==='journal'&&req.method==='POST'){
  const p=await body(req);if(typeof p.title!=='string'||!p.title.trim()||p.title.length>120||typeof p.notes!=='string'||p.notes.length>12000||!dollar(p.amount_cents))fail(400,'Revise o título, as anotações e o valor.');
  return reply({entry:(await db(e,'mm_journal','','POST',{user_id:uid,title:p.title.trim(),notes:p.notes,amount_cents:p.amount_cents}))[0]},201);
 }
 if(route==='journal'&&req.method==='DELETE'){
  const p=await body(req);if(!/^[0-9a-f-]{36}$/i.test(p.id||''))fail(400,'Identificador inválido.');
  await db(e,'mm_journal','?'+eq('user_id',uid)+'&'+eq('id',p.id),'DELETE',undefined,'return=minimal');return reply({ok:true});
 }
 if(route==='budget'&&req.method==='POST'){
  const p=await body(req);if(!dollar(p.monthly_cents))fail(400,'Valor inválido.');
  await db(e,'mm_budget','?on_conflict=user_id','POST',{user_id:uid,monthly_cents:p.monthly_cents},'resolution=merge-duplicates,return=representation');return reply({ok:true});
 }
 fail(404,'Recurso não encontrado.');
 }catch(err){return reply({error:err instanceof ApiError?err.message:'Não foi possível completar a operação. Tente novamente.'},err instanceof ApiError?err.status:500)}
}
