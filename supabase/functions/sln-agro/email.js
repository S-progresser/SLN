// Server-side transactional email only. Credentials are never shipped to the browser.
export function emailConfig(env) {
 const key=env('BREVO_API_KEY'),sender=env('SLN_EMAIL_SENDER'),recipient=env('SLN_NOTIFICATION_EMAIL');
 return key&&sender&&recipient?{key,sender,recipient}:null;
}
export function emailAddress(value) {
 return typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
export async function sendEmail(config,{to,subject,textContent,replyTo},fetcher=fetch) {
 if(!config) throw new Error('Email service is not configured');
 const body={sender:{name:'SLN Agro',email:config.sender},to:[{email:to}],subject,textContent,...(emailAddress(replyTo)?{replyTo:{email:replyTo}}:{})};
 const response=await fetcher('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':config.key,'content-type':'application/json',accept:'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
 if(!response.ok) throw new Error('Email provider rejected send ('+response.status+')');
 const data=await response.json();if(!data.messageId)throw new Error('Email provider did not return a message ID');return data.messageId;
}
export function enquiryMessage(row) {
 const labels={contact:'Contact enquiry',retail:'Retail order request',trade:'Wholesale enquiry',supplier:'Supplier registration'};
 const fields=Object.entries(row.details||{}).map(([key,value])=>key.replace(/([A-Z])/g,' $1')+': '+(Array.isArray(value)?value.map(item=>item.name+' • '+item.pack+' × '+item.qty).join('; '):String(value)));
 return {subject:'SLN Agro | '+(labels[row.kind]||'New enquiry')+' | '+row.id,textContent:['New website request','Reference: '+row.id,'Type: '+(labels[row.kind]||row.kind),'Name: '+row.name,'Contact: '+row.contact,'Verified email: '+(row.verified_email||'Legacy enquiry — not verified'),row.company?'Company: '+row.company:'',...fields,row.amount?'Indicative total: INR '+row.amount/100:'','Review in your operations workspace: https://sln-flax.vercel.app/#workspace','This is a request, not a confirmed purchase.'].filter(Boolean).join('\n'),replyTo:row.verified_email||undefined};
}
