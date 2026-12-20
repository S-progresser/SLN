const catalog={
 powder:{name:'Sugarcane Jaggery Powder',packs:{'500 g':75,'1 kg':139,'2 kg':269}},
 cubes:{name:'Jaggery Cubes',packs:{'500 g':79,'1 kg':149,'2 kg':279}},
 blocks:{name:'Traditional Jaggery Blocks',packs:{'1 kg':129,'2 kg':249,'5 kg':599}}
};
const statuses=['New','Reviewing','Quoted','Approved','In progress','Completed','Closed','Declined'];
const requestTypes={
 trade:{required:['buyerType','product','quantity','packaging','frequency','location'],optional:['delivery','requirements'],company:true},
 supplier:{required:['category','location','offering','capacity'],optional:['available','price','registration','requirements']},
 contact:{required:['topic','message'],optional:[]},
 retail:{required:['location','pincode'],optional:['address']},
 purchase:{required:['category','item','quantity','total'],optional:['requiredBy','terms']}
};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.jpg':'image/jpeg'};
function json(data,status=200){return Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})}
function fail(message,status=400){return json({error:message},status)}
class InputError extends Error {}
function s(data,key,required=false,max=2000){const v=data[key];if(v==null||v===''){if(required)throw new InputError(key+' is required.');return ''}if(typeof v!=='string')throw new InputError('Invalid '+key+'.');const value=v.trim();if(required&&!value)throw new InputError(key+' is required.');if(value.length>max)throw new InputError(key+' is too long.');return value}
function numeric(val,low,high,key){let n=Number(val);if(!Number.isFinite(n)||n<low||n>high)throw new InputError('Enter a valid '+key+'.');return n}
async function readJSON(request){const contentType=request.headers.get('content-type')||'';if(!contentType.startsWith('application/json'))throw new InputError('JSON request required.');const body=await request.text();if(body.length>25000)throw new InputError('Request too large.');let data;try{data=JSON.parse(body)}catch{throw new InputError('Invalid request data.')}if(!data||Array.isArray(data)||typeof data!=='object')throw new InputError('Invalid request data.');return data}
function safeID(kind){return ({retail:'ORD',trade:'RFQ',supplier:'SUP',purchase:'PO',contact:'ENQ'}[kind])+'-'+crypto.randomUUID().split('-')[0].toUpperCase()}
function info(kind,data,internal=false){let schema=requestTypes[kind];if(!schema)throw new InputError('Unsupported request type.');if(!internal&&data.consent!=='on')throw new InputError('Please consent to enquiry processing.');const name=s(data,'name',true,120),contact=s(data,'contact',true,160),company=s(data,'company',!!schema.company,160);if(contact.length<5)throw new InputError('Please enter a valid contact detail.');
let details={};for(const key of schema.required)details[key]=s(data,key,true,2000);for(const key of schema.optional){const val=s(data,key);if(val)details[key]=val}let amount=0;
if(kind==='trade')details.quantity=String(numeric(details.quantity,1,10000000,'quantity (kg)'));
if(kind==='retail'){
 if(!/^\d{6}$/.test(details.pincode))throw new InputError('Please enter a valid six-digit Indian PIN code.');
 if(!Array.isArray(data.items)||!data.items.length||data.items.length>9)throw new InputError('Choose products before submitting.');
 let seen=new Set();details.items=data.items.map(x=>{if(!x||typeof x!=='object'||typeof x.id!=='string'||typeof x.pack!=='string'||!Object.hasOwn(catalog,x.id)||!Object.hasOwn(catalog[x.id].packs,x.pack)||!Number.isInteger(x.qty)||x.qty<1||x.qty>99)throw new InputError('Invalid basket item.');let k=x.id+'|'+x.pack;if(seen.has(k))throw new InputError('Duplicate basket item.');seen.add(k);let p=catalog[x.id],unitPrice=p.packs[x.pack];amount+=unitPrice*x.qty*100;return {id:x.id,name:p.name,pack:x.pack,qty:x.qty,unitPrice}});
}
if(kind==='purchase'){amount=Math.round(numeric(details.total,1,100000000,'purchase amount')*100);details.total=String(amount/100)}
return {kind,name,company,contact,details,amount}
}
export { catalog,statuses,requestTypes,InputError,info,safeID,s,readJSON,numeric };
