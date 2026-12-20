// The service key is injected by Supabase at runtime; never expose it to clients.
import { statuses, InputError, info, safeID, s, readJSON } from './validation.js'
import { emailConfig, emailAddress, sendEmail, enquiryMessage } from './email.js'
const url = Deno.env.get('SUPABASE_URL')!
function envKey(name:string,legacy:string) {
 try { const k=JSON.parse(Deno.env.get(name)||'{}').default;if(k)return k } catch {}
 return Deno.env.get(legacy)||''
}
const service = envKey('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY')
const pub = envKey('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY')
const mail=emailConfig((name:string)=>Deno.env.get(name))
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
async function verifiedUser(request:Request) {
 const header=request.headers.get('authorization')||''
 if(!header.startsWith('Bearer ')||header.length>12000)return null
 const r=await authRequest('user',undefined,header.slice(7))
 if(!r.ok)return null
 const user=await r.json()
 return user.id && user.email_confirmed_at && !user.is_anonymous && emailAddress(user.email) ? {id:user.id,email:user.email.trim().toLowerCase()} : null
}
async function isAdmin(request:Request) {
 const user=await verifiedUser(request)
 return Boolean(user&&await ownerEmail(user.email))
}
async function consume(action:string,key:string,max:number,seconds=60) {
 const bucket=await digest(action+':'+key)
 const minute=Math.floor(Date.now()/(seconds*1000))
 const count=await rest('rpc/sln_consume_rate_limit',{method:'POST',body:JSON.stringify({p_bucket:bucket,p_minute:minute})})
 return Number(count)<=max
}
async function rate(request:Request,action:string,max:number) {
 const ip=(request.headers.get('cf-connecting-ip')||request.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim()
 return consume(action,ip,max)
}
// Generate the native Supabase one-time code, then send through the configured provider.
// The code and service key never reach the browser or application logs.
async function sendLoginCode(email:string) {
 if(!mail)return false
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||service
 const response=await fetch(url+'/auth/v1/admin/generate_link',{method:'POST',headers:{apikey:key,'content-type':'application/json',...(key.startsWith('eyJ')?{authorization:'Bearer '+key}:{})},body:JSON.stringify({type:'magiclink',email})})
 if(!response.ok){console.error('Auth code generation failed',response.status);return false}
 const generated=await response.json()
 const code=generated.email_otp||generated.properties?.email_otp
 if(typeof code!=='string'||!/^\d{6,10}$/.test(code)){console.error('Auth code response invalid');return false}
 await sendEmail(mail,{to:email,subject:'SLN Agro — your sign-in code',textContent:'Your one-time SLN Agro sign-in code is '+code+'. Enter it only on the SLN Agro website. Do not share it. If you did not request this, ignore this email.'})
 return true
}
async function sendNotification(id:string) {
 const target='sln_requests?id=eq.'+id
 if(!mail){await rest(target+'&notification_status=in.(pending,failed,not_configured)',{method:'PATCH',body:JSON.stringify({notification_status:'not_configured'})});return 'not_configured'}
 // Claim exactly once at a time. A stale sending state can be reviewed manually.
 const rows=await rest(target+'&kind=neq.purchase&notification_status=in.(pending,failed,not_configured)',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({notification_status:'sending',notification_attempted_at:new Date().toISOString()})})
 if(!rows.length)return 'already_processed'
 try{
  await sendEmail(mail,{to:mail.recipient,...enquiryMessage(rows[0])})
 }catch(error){console.error('Enquiry notification failed',error instanceof Error?error.message:'provider failure');await rest(target,{method:'PATCH',body:JSON.stringify({notification_status:'failed'})});return 'failed'}
 await rest(target,{method:'PATCH',body:JSON.stringify({notification_status:'sent',notified_at:new Date().toISOString()})})
 return 'sent'
}
async function createRecord(r:ReturnType<typeof info>,user:{id:string,email:string}|null=null){
 const id=safeID(r.kind)
 await rest('sln_requests',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({id,kind:r.kind,name:r.name,contact:r.contact,company:r.company,details:r.details,amount:r.amount,customer_id:user?.id||null,verified_email:user?.email||null,notification_status:r.kind==='purchase'?'not_applicable':'pending'})})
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
   const user=await verifiedUser(request)
   if(!user)return fail('Sign in with a verified email before submitting an enquiry.',401)
   if(!await rate(request,'request',12)||!await consume('request-user',user.id,10,3600)) return fail('Too many requests. Please wait a minute.',429)
   const data=await readJSON(request)
   if(!['retail','trade','supplier','contact'].includes(data.kind))return fail('Unsupported enquiry type.')
   const id=await createRecord(info(data.kind,data),user)
   // The enquiry is saved first, even when the mail provider is unavailable.
   let notification='pending';try{notification=await sendNotification(id)}catch{console.error('Unable to update notification status')}
   return json({id,notification},201)
  }
  if(path==='/api/customer/session'&&method==='GET'){
   const user=await verifiedUser(request);return user?json({email:user.email}):fail('Please sign in.',401)
  }
  if(path==='/api/customer/login-code'&&method==='POST'){
   if(!mail?.publicOtp)return fail('Customer email verification is not configured yet. Please try again later.',503)
   const data=await readJSON(request),email=s(data,'email',true,254).trim().toLowerCase()
   if(!emailAddress(email))return fail('Enter a valid email address.')
   if(!await rate(request,'customer-login',3)||!await consume('email-login',email,1)||!await consume('email-login-hour',email,4,3600)||!await consume('login-global','all',40,86400))return fail('Please wait before requesting another code.',429)
   try{if(!await sendLoginCode(email))return fail('Could not send the sign-in code. Try again later.',503)}catch{console.error('Unable to deliver sign-in code');return fail('Could not send the sign-in code. Try again later.',503)}
   return json({ok:true,message:'Check your inbox for your one-time sign-in code.'})
  }
  if(path==='/api/customer/verify-code'&&method==='POST'){
   const data=await readJSON(request),email=s(data,'email',true,254).trim().toLowerCase(),code=s(data,'code',true,10)
   if(!emailAddress(email)||!/^\d{6,10}$/.test(code))return fail('Enter a valid email and code.',400)
   if(!await rate(request,'customer-verify',6)||!await consume('verify-email',email,8,600))return fail('Please wait before trying again.',429)
   const res=await authRequest('verify',{type:'email',email,token:code})
   if(!res.ok)return fail('Invalid or expired code. Request another code if needed.',401)
   const session=await res.json()
   if(!session.access_token||!session.user?.email_confirmed_at)return fail('Email verification failed.',401)
   return json({access_token:session.access_token,email:session.user.email})
  }
  if(path==='/api/customer/logout'&&method==='POST'){
   const token=request.headers.get('authorization')||''
   if(token.startsWith('Bearer '))await authRequest('logout',{scope:'local'},token.slice(7))
   return json({ok:true})
  }
  if(path==='/api/admin/login-link'&&method==='POST'){
   if(!await rate(request,'login',3))return fail('Please wait before trying again.',429)
   const data=await readJSON(request),email=s(data,'email',true,254).trim().toLowerCase()
   // The Supabase Auth Site URL is configured by the owner after Vercel import.
   // Do not allow arbitrary client-controlled redirects.
   if(await ownerEmail(email)){
    if(mail&&(mail.publicOtp||mail.recipient===email)){if(!await consume('owner-email-login',email,1))return fail('Please wait before requesting another code.',429);try{if(!await sendLoginCode(email))return fail('Unable to send sign-in code.',503)}catch{return fail('Unable to send sign-in code.',503)}}else{const res=await authRequest('otp',{email,create_user:true});if(!res.ok)return fail('Could not send the sign-in email. Check the Supabase email settings or wait before retrying.',429)}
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
   const resend=path.match(/^\/api\/admin\/requests\/([A-Z]{2,3}-[A-F0-9]{8})\/notify$/)
   if(resend&&method==='POST'){if(!await rate(request,'resend',5))return fail('Please wait before retrying.',429);return json({notification:await sendNotification(resend[1])})}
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
