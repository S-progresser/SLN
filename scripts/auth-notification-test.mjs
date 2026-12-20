import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const jwk=await webcrypto.subtle.exportKey('jwk',keys.privateKey);
const config={SUPABASE_URL:'https://fake.example.test',SUPABASE_SERVICE_ROLE_KEY:'test-service',SUPABASE_ANON_KEY:'test-pub'};
let handler;globalThis.Deno={env:{get:k=>config[k]},serve:fn=>handler=fn};
const records=new Map();let mail=[],failMail=false,account=null;
globalThis.fetch=async(input,opts={})=>{
 const u=new URL(input),method=opts.method||'GET',body=opts.body?JSON.parse(opts.body):null,h=opts.headers||{};
 if(u.host==='sln-flax.vercel.app'){
  assert.ok(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,Buffer.from(body.signature,'base64'),new TextEncoder().encode(body.payload)));
  mail.push(JSON.parse(body.payload));return failMail?new Response('',{status:502}):Response.json({ok:true});
 }
 if(u.pathname==='/auth/v1/admin/users'){account={id:'customer-1',email:body.email,email_confirmed_at:'now',app_metadata:body.app_metadata};return Response.json(account)}
 if(u.pathname==='/auth/v1/token')return body.password==='Test-password-123'&&account&&body.email===account.email?Response.json({access_token:'valid-token',user:account}):new Response('',{status:401});
 if(u.pathname==='/auth/v1/user')return h.authorization==='Bearer valid-token'&&account?Response.json(account):new Response('',{status:401});
 if(u.pathname.endsWith('/rpc/sln_mail_signing_key'))return Response.json(JSON.stringify(jwk));
 if(u.pathname.endsWith('/rpc/sln_consume_rate_limit'))return Response.json(1);
 if(u.pathname==='/rest/v1/sln_owner')return Response.json([]);
 if(u.pathname==='/rest/v1/sln_requests'){
  if(method==='POST'){records.set(body.id,body);return new Response(null,{status:204})}
  if(method==='PATCH'){const row=records.get(u.searchParams.get('id').slice(3));Object.assign(row,body);return h.Prefer==='return=representation'?Response.json([row]):new Response(null,{status:204})}
 }
 throw Error('Unexpected request '+u.pathname);
};
await import('../supabase/functions/sln-agro/index.ts');
const api=(path,body,token)=>handler(new Request('https://fake.example.test/functions/v1/sln-agro'+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})}));
const entry={kind:'contact',name:'Test customer',contact:'customer@example.test',consent:'on',topic:'General',message:'Test enquiry'};
assert.equal((await api('/api/requests',entry)).status,401);
assert.equal((await api('/api/requests',entry,'forged')).status,401);
assert.equal(records.size,0);
assert.equal((await api('/api/customer/signup',{username:'test',password:'short'})).status,400);
const login=await api('/api/customer/signup',{username:'test_customer',password:'Test-password-123'});assert.equal(login.status,200);assert.equal((await login.json()).access_token,'valid-token');
assert.equal((await api('/api/customer/login',{username:'test_customer',password:'Wrong-password-123'})).status,401);
assert.equal((await api('/api/customer/session',undefined,'valid-token')).status,200);
const created=await (await api('/api/requests',entry,'valid-token')).json();assert.equal(created.notification,'sent');assert.equal(records.get(created.id).customer_id,'customer-1');assert.ok(!records.get(created.id).verified_email);
assert.match(mail[0].textContent,/Test enquiry/);assert.equal(mail[0].idempotencyKey,'sln-enquiry/'+created.id);
assert.equal((await api('/api/admin/requests',null,'valid-token')).status,401);
failMail=true;const failure=await (await api('/api/requests',entry,'valid-token')).json();assert.equal(failure.notification,'failed');assert.equal(records.get(failure.id).notification_status,'failed');
console.log('PASS: password account creation, login, anonymous/forged requests denied, admin isolated, signed mail payload, enquiry retained on failure.');
