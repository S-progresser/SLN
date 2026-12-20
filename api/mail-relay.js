// SLN Agro notification relay: accepts only short-lived requests signed by the private database backend.
import { webcrypto } from 'node:crypto';
const publicKey = {"kty":"EC","x":"sKnSS32n2k3m47P-68kxjCJ4S-qlVlRjK18oJ5Pqqgg","y":"L5k2eugEuBLgqxo7imSMp0OUPYvyTeuscRINjIw3uWs","crv":"P-256"};
const encoder = new TextEncoder();
export default async function handler(req,res) {
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body}catch{return res.status(400).json({error:'Invalid request'})}
 if(typeof body?.payload!=='string'||body.payload.length>24000||typeof body.signature!=='string'||body.signature.length>120)return res.status(400).json({error:'Invalid request'});
 try{
  const key=await webcrypto.subtle.importKey('jwk',publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const valid=await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(body.signature,'base64'),encoder.encode(body.payload));
  if(!valid)return res.status(401).json({error:'Unauthorized'});
  const message=JSON.parse(body.payload);
  if(!Number.isSafeInteger(message.timestamp)||Math.abs(Date.now()-message.timestamp)>300000||!/^sln-enquiry\/[A-Z]{2,3}-[A-F0-9]{8}$/.test(message.idempotencyKey)||typeof message.subject!=='string'||!message.subject.startsWith('SLN Agro | ')||message.subject.length>180||typeof message.textContent!=='string'||message.textContent.length>18000)return res.status(400).json({error:'Invalid message'});
  if(!process.env.RESEND_API_KEY)return res.status(503).json({error:'Mail not configured'});
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+process.env.RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':message.idempotencyKey},body:JSON.stringify({from:'SLN Agro <onboarding@resend.dev>',to:['sln407133@gmail.com'],subject:message.subject,text:message.textContent,...(typeof message.replyTo==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.replyTo)?{reply_to:message.replyTo}:{})}),signal:AbortSignal.timeout(12000)});
  if(!response.ok){console.error('Resend rejected notification',response.status);return res.status(502).json({error:'Email provider unavailable'})}
  const result=await response.json();return res.status(200).json({ok:true,id:result.id});
 }catch{console.error('Notification relay rejected request');return res.status(400).json({error:'Unable to process request'})}
}
