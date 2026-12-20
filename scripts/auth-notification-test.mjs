import assert from 'node:assert/strict';
const settings={SUPABASE_URL:'https://fake.example.test',SUPABASE_SERVICE_ROLE_KEY:'test-service',SUPABASE_ANON_KEY:'test-pub',RESEND_API_KEY:'test-mail',SLN_PUBLIC_EMAIL_OTP_ENABLED:'true',SLN_EMAIL_SENDER:'sender@example.test',SLN_NOTIFICATION_EMAIL:'owner@example.test'};
let handler;
globalThis.Deno={env:{get:k=>settings[k]},serve:fn=>handler=fn};
const records=new Map();let mail=[];let failMail=false;
const user={id:'test-customer',email:'customer@example.test',email_confirmed_at:'2026-12-20T00:00:00Z'};
let verified=false;
globalThis.fetch=async(input,opts={})=>{
 const url=new URL(input),method=opts.method||'GET',body=opts.body?JSON.parse(opts.body):null,headers=opts.headers||{};
 if(url.host==='api.resend.com'){
  if(failMail)return new Response('',{status:503});
  mail.push(body);return Response.json({id:'fake-id'},{status:201});
 }
 if(url.pathname==='/auth/v1/user')return headers.authorization==='Bearer test-token'&&verified?Response.json(user):new Response('',{status:401});
 if(url.pathname==='/auth/v1/admin/generate_link')return Response.json({email_otp:'123456'});
 if(url.pathname==='/auth/v1/verify'){if(body.token==='123456'){verified=true;return Response.json({access_token:'test-token',user})}return new Response('',{status:401})}
 if(url.pathname.endsWith('/rpc/sln_consume_rate_limit'))return Response.json(1);
 if(url.pathname==='/rest/v1/sln_owner')return Response.json([]);
 if(url.pathname==='/rest/v1/sln_requests'){
  if(method==='POST'){records.set(body.id,body);return new Response(null,{status:204})}
  if(method==='PATCH'){const id=url.searchParams.get('id').slice(3);const row=records.get(id);Object.assign(row,body);return headers.Prefer==='return=representation'?Response.json([row]):new Response(null,{status:204})}
 }
 throw Error('Unexpected request '+url.pathname);
};
await import('../supabase/functions/sln-agro/index.ts');
const api=(path,body,token)=>handler(new Request('https://fake.example.test/functions/v1/sln-agro'+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})}));
const entry={kind:'contact',name:'Test customer',contact:'customer@example.test',consent:'on',topic:'General',message:'Test enquiry'};
assert.equal((await api('/api/requests',entry)).status,401);
assert.equal((await api('/api/requests',entry,'forged-token')).status,401);
assert.equal(records.size,0);
const login=await api('/api/customer/login-code',{email:'customer@example.test'});assert.equal(login.status,200);assert.doesNotMatch(await login.text(),/123456/);assert.equal(mail[0].to[0],'customer@example.test');assert.match(mail[0].text,/123456/);
assert.equal((await api('/api/customer/verify-code',{email:user.email,code:'999999'})).status,401);
const loginVerified=await api('/api/customer/verify-code',{email:user.email,code:'123456'});assert.equal(loginVerified.status,200);assert.equal((await loginVerified.json()).access_token,'test-token');
const response=await api('/api/requests',entry,'test-token');assert.equal(response.status,201);const created=await response.json();assert.equal(created.notification,'sent');assert.equal(records.get(created.id).verified_email,user.email);assert.equal(mail[1].to[0],'owner@example.test');assert.equal(mail[1].reply_to,user.email);assert.match(mail[1].text,/Test enquiry/);
assert.equal((await api('/api/admin/requests',null,'test-token')).status,401);
failMail=true;const failed=await api('/api/requests',entry,'test-token');assert.equal(failed.status,201);const failure=await failed.json();assert.equal(failure.notification,'failed');assert.equal(records.get(failure.id).notification_status,'failed');
console.log('PASS: anonymous and forged sessions denied; login code not leaked; verified submission saved and notification sent; regular user denied admin; mail failure preserves request.');
