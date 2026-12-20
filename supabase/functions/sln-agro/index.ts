// The service key is injected by Supabase at runtime; never expose it to clients.
import { statuses, InputError, info, safeID, s, readJSON } from './validation.js'
import { enquiryMessage } from './email.js'
const url = Deno.env.get('SUPABASE_URL')!
function envKey(name:string,legacy:string) {
 try { const k=JSON.parse(Deno.env.get(name)||'{}').default;if(k)return k } catch {}
 return Deno.env.get(legacy)||''
}
const service = envKey('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY')
const pub = envKey('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY')
const originHeaders = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization, apikey, content-type','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','cache-control':'no-store','x-content-type-options':'nosniff'}
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:originHeaders})
const fail=(message:string,status=400)=>json({error:message},status)
class UpstreamError extends Error {status:number;constructor(status:number){super('Upstream request failed');this.status=status}}
async function rest(path:string,opts:RequestInit={}) {
 const headers:Record<string,string>={'apikey':service,'content-type':'application/json',...(service.startsWith('eyJ')?{authorization:'Bearer '+service}:{}),...opts.headers as Record<string,string>}
 const r=await fetch(url+'/rest/v1/'+path,{...opts,headers})
 if(!r.ok){console.error('database operation failed',r.status);throw new UpstreamError(r.status)}
 if(r.status===204)return null
 const body=await r.text();return body.trim()?JSON.parse(body):null
}
async function authRequest(path:string,body?:unknown,token?:string) {
 return fetch(url+'/auth/v1/'+path,{method:body?'POST':'GET',headers:{apikey:pub,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(!token&&pub.startsWith('eyJ')?{authorization:'Bearer '+pub}:{})},...(body?{body:JSON.stringify(body)}:{})})
}
async function digest(v:string) {
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))].map(x=>x.toString(16).padStart(2,'0')).join('')
}
async function ownerEmail(email:string) {
 if(!email||email.length>254)return false
 const hash=await digest(email.trim().toLowerCase())
 const rows=await rest('sln_owner?select=email_sha256&email_sha256=eq.'+hash)
 return rows.length===1
}
async function isAdmin(request:Request) {
 const header=request.headers.get('authorization')||''
 if(!header.startsWith('Bearer ')||header.length>12000)return false
 const r=await authRequest('user',undefined,header.slice(7))
 if(!r.ok)return false
 const user=await r.json()
 return Boolean(user.email_confirmed_at && await ownerEmail(user.email||''))
}
async function rate(request:Request,action:string,max:number) {
 const ip=(request.headers.get('cf-connecting-ip')||request.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim()
 const key=await digest(action+':'+ip)
 const minute=Math.floor(Date.now()/60000)
 const count=await rest('rpc/sln_consume_rate_limit',{method:'POST',body:JSON.stringify({p_bucket:key,p_minute:minute})})
 return Number(count)<=max
}
function customerName(user:any){
 const username=user?.app_metadata?.sln_username
 return user?.app_metadata?.sln_customer===true&&typeof username==='string'&&/^[a-z0-9][a-z0-9_]{2,31}$/.test(username)&&user.email===username+'@accounts.sln.invalid'&&user.email_confirmed_at&&!user.is_anonymous?username:null
}
async function customer(request:Request){
 const header=request.headers.get('authorization')||''
 if(!header.startsWith('Bearer ')||header.length>12000)return null
 const r=await authRequest('user',undefined,header.slice(7));if(!r.ok)return null
 const user=await r.json(),username=customerName(user);return username&&user.id?{id:user.id,username}:null
}
async function customerLimit(action:string,who:string,max:number,seconds=60){
 const count=await rest('rpc/sln_consume_rate_limit',{method:'POST',body:JSON.stringify({p_bucket:await digest(action+':'+who+':'+seconds),p_minute:Math.floor(Date.now()/(seconds*1000))*Math.floor(seconds/60)})})
 return Number(count)<=max
}
async function customerCredentials(request:Request,signup:boolean){
 const data=await readJSON(request),username=s(data,'username',true,32).toLowerCase(),password=data.password
 if(!/^[a-z0-9][a-z0-9_]{2,31}$/.test(username)||typeof password!=='string'||new TextEncoder().encode(password).length>72||password.length<12)return fail('Use a username with 3–32 letters, numbers or underscores and a password of at least 12 characters.')
 if(!await rate(request,signup?'customer-signup':'customer-login',signup?3:8)||!await customerLimit('customer-auth',username,8,600)||signup&&!await customerLimit('customer-signups','global',60,86400))return fail('Too many attempts. Please try later.',429)
 // Internal alias is never presented as a verified contact email. Supabase manages the password hash and session.
 const email=username+'@accounts.sln.invalid'
 if(signup){
  const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||service
  const created=await fetch(url+'/auth/v1/admin/users',{method:'POST',headers:{apikey:key,'content-type':'application/json',...(key.startsWith('eyJ')?{authorization:'Bearer '+key}:{})},body:JSON.stringify({email,password,email_confirm:true,app_metadata:{sln_customer:true,sln_username:username}})})
  if(!created.ok)return fail('Unable to create account. Choose a different username or try signing in.',409)
 }
 const res=await authRequest('token?grant_type=password',{email,password})
 if(!res.ok)return fail('Incorrect username or password.',401)
 const session=await res.json()
 if(customerName(session.user)!==username||!session.access_token)return fail('Invalid customer account.',401)
 return json({access_token:session.access_token,username})
}
async function notify(id:string){
 const target='sln_requests?id=eq.'+id
 const cap=await rest('rpc/sln_consume_rate_limit',{method:'POST',body:JSON.stringify({p_bucket:await digest('mail-day:'+new Date().toISOString().slice(0,10)),p_minute:Math.floor(Date.now()/86400000)*1440})})
 if(Number(cap)>40){await rest(target,{method:'PATCH',body:JSON.stringify({notification_status:'failed'})});return 'failed'}
 const rows=await rest(target+'&kind=neq.purchase&notification_status=in.(pending,failed,not_configured)',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({notification_status:'sending',notification_attempted_at:new Date().toISOString()})})
 if(!rows.length)return 'already_processed'
 try{
  const row=rows[0],signing=await rest('rpc/sln_mail_signing_key',{method:'POST',body:'{}'})
  const key=await crypto.subtle.importKey('jwk',JSON.parse(signing),{name:'ECDSA',namedCurve:'P-256'},false,['sign'])
  const payload=JSON.stringify({timestamp:Date.now(),...enquiryMessage(row)})
  const signature=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(payload)))))
  const response=await fetch('https://sln-flax.vercel.app/api/mail-relay',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({payload,signature}),signal:AbortSignal.timeout(18000)})
  if(!response.ok||!(await response.json()).ok)throw new Error('mail failed')
 }catch{console.error('Enquiry notification failed');await rest(target,{method:'PATCH',body:JSON.stringify({notification_status:'failed'})});return 'failed'}
 await rest(target,{method:'PATCH',body:JSON.stringify({notification_status:'sent',notified_at:new Date().toISOString()})})
 return 'sent'
}
async function createRecord(r:ReturnType<typeof info>,user:{id:string,username:string}|null=null){
 const id=safeID(r.kind)
 await rest('sln_requests',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({id,kind:r.kind,name:r.name,contact:r.contact,company:r.company,details:r.details,amount:r.amount,customer_id:user?.id||null,notification_status:r.kind==='purchase'?'not_applicable':'pending'})})
 return id
}
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:originHeaders})
 const raw=new URL(request.url).pathname,offset=raw.indexOf('/api/')
 const path=offset<0?raw:raw.slice(offset),method=request.method
 try{
  if(path.endsWith('/health') && method==='GET')return json({ok:true,service:'sln-agro'})
  if(!service||!pub)return fail('Backend is not configured.',503)
  if(path==='/api/requests'&&method==='POST'){
   const user=await customer(request);if(!user)return fail('Sign in to your customer account before sending an enquiry.',401)
   if(!await rate(request,'request',12)||!await customerLimit('enquiry-user',user.id,10,3600)) return fail('Too many requests. Please wait a minute.',429)
   const data=await readJSON(request)
   if(!['retail','trade','supplier','contact'].includes(data.kind))return fail('Unsupported enquiry type.')
   const id=await createRecord(info(data.kind,data),user);let notification='pending';try{notification=await notify(id)}catch{console.error('Unable to update notification status')}return json({id,notification},201)
  }
  if(path==='/api/customer/signup'&&method==='POST')return customerCredentials(request,true)
  if(path==='/api/customer/login'&&method==='POST')return customerCredentials(request,false)
  if(path==='/api/customer/session'&&method==='GET'){const user=await customer(request);return user?json({username:user.username}):fail('Please sign in.',401)}
  if(path==='/api/customer/logout'&&method==='POST'){const token=request.headers.get('authorization')||'';if(token.startsWith('Bearer ')&&await customer(request))await authRequest('logout?scope=local',{},token.slice(7));return json({ok:true})}
  if(path==='/api/admin/login-link'&&method==='POST'){
   if(!await rate(request,'login',3))return fail('Please wait before trying again.',429)
   const data=await readJSON(request),email=s(data,'email',true,254).trim().toLowerCase()
   // The Supabase Auth Site URL is configured by the owner after Vercel import.
   // Do not allow arbitrary client-controlled redirects.
   if(await ownerEmail(email)){
    const res=await authRequest('otp',{email,create_user:true})
    if(!res.ok) return fail('Could not send the sign-in email. Check the Supabase email settings or wait before retrying.',429)
   }
   return json({ok:true,message:'If this is the registered owner email, a sign-in message will be sent.'})
  }
  if(path==='/api/admin/verify-code'&&method==='POST'){
   if(!await rate(request,'verify',6))return fail('Please wait before trying again.',429)
   const data=await readJSON(request),email=s(data,'email',true,254).trim().toLowerCase(),code=s(data,'code',true,12)
   if(!await ownerEmail(email)||!/^[0-9]{6,10}$/.test(code))return fail('Invalid code.',401)
   const res=await authRequest('verify',{type:'email',email,token:code})
   if(!res.ok)return fail('Invalid or expired code.',401)
   const session=await res.json()
   return json({access_token:session.access_token})
  }
  if(path.startsWith('/api/admin/')){
   if(!await isAdmin(request))return fail('Sign in with the registered owner email to access the workspace.',401)
   if(path==='/api/admin/requests'&&method==='GET'){
    const rows=await rest('sln_requests?select=*&order=created_at.desc&limit=2000')
    return json({rows})
   }
   if(path==='/api/admin/purchases'&&method==='POST'){
    const data=await readJSON(request)
    return json({id:await createRecord(info('purchase',data,true))},201)
   }
   const retry=path.match(/^\/api\/admin\/requests\/([A-Z]{2,3}-[A-F0-9]{8})\/notify$/)
   if(retry&&method==='POST'){if(!await rate(request,'resend',5))return fail('Please wait before retrying.',429);return json({notification:await notify(retry[1])})}
   const match=path.match(/^\/api\/admin\/requests\/([A-Z]{2,3}-[A-F0-9]{8})$/)
   if(match&&method==='PATCH'){
    const data=await readJSON(request),status=s(data,'status',true,40),notes=s(data,'notes',false,2000)
    if(!statuses.includes(status))return fail('Invalid status.')
    const rows=await rest('sln_requests?id=eq.'+match[1],{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status,notes,updated_at:new Date().toISOString()})})
    return rows.length?json({ok:true}):fail('Request not found.',404)
   }
  }
  return fail('Endpoint not found.',404)
 }catch(error){
  if(error instanceof InputError)return fail(error.message)
  console.error('Request failed',error instanceof UpstreamError?error.status:'unavailable')
  return fail('Unable to complete the request. Please try again.',500)
 }
})

