// Smoke test: runs index.html + js/backend.js against a fake page and fake Supabase.
// Usage (Node 18+): node tests/smoke-test.js   Expect: every "saved" line shows a value and ERRORS: none
const fs=require('fs'),vm=require('vm');
const root=require('path').join(__dirname,'..')+'/';
const html=fs.readFileSync(root+'index.html','utf8');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const ids=new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]));
const errors=[];
// ---- universal element stub
const store={};const els=new Proxy(store,{get:(o,k)=>el(k)});
function el(id){
  if(store[id])return store[id];
  const t={value:'',checked:false,hidden:false,textContent:'',innerHTML:'',files:[],dataset:{},style:{},children:[],className:'',
    classList:{toggle(){},add(){},remove(){}},id,
    append(){},appendChild(c){return c},insertBefore(){},remove(){},setAttribute(){},removeAttribute(){},getAttribute(){return null},
    addEventListener(){},querySelector(){return el('q')},querySelectorAll(){return []},closest(){return null},focus(){},showModal(){},close(){},reset(){}};
  store[id]=new Proxy(t,{get:(o,k)=>k in o?o[k]:undefined,set:(o,k,v)=>{o[k]=v;return true}});
  return store[id];
}
const created=()=>{const e=el('c'+Math.random());return e};
let timers=[];const listeners={};
const doc={getElementById:id=>{ if(!ids.has(id)&&!['toast','sync','cbanner','adminLink'].includes(id)){errors.push('getElementById missing id: '+id);} return el(id)},
  createElement:created,querySelector:()=>el('qs'),querySelectorAll:()=>[],body:el('body'),head:el('head'),documentElement:el('html'),title:'',
  addEventListener(){}, };
// ---- fake supabase
const db={user_roles:[{user_id:'u1',role:'super_admin'}],site_settings:[{key:'site',value:{wa:'254706920328',open:false,bundle:0,info:{},founder:{name:'Coach Martin Muturi',role:'Founder',bio:'x',photo:'assets/founder.jpg'}}}],
  programmes:[{slug:'learn-to-swim',category:'swim',name:'Learn to Swim',level:'Beginner',format:'Group lessons',description:'d',price_kes:0,months:0,published:false,sort_order:1}],
  coaches:[],events:[],gallery_items:[],resource_posts:[]};
const writes=[];
function table(name){const st={op:'select',f:{},single:false,p:null,key:'id'};
  const api={select(){return api},order(){return api},eq(k,v){st.f[k]=v;return api},in(k,v){st.inn=[k,v];return api},maybeSingle(){st.single=true;return api},
   upsert(p,o){st.op='upsert';st.p=Array.isArray(p)?p:[p];st.key=(o&&o.onConflict)||(name==='site_settings'?'key':'id');return api},delete(){st.op='delete';return api},
   then(res,rej){try{res(run())}catch(e){rej(e)}}};
  function run(){const rows=db[name]=db[name]||[];
    if(st.op==='select'){let r=rows.filter(x=>Object.entries(st.f).every(([k,v])=>x[k]===v));return st.single?{data:r[0]||null,error:null}:{data:r.map(x=>({...x})),error:null}}
    if(st.op==='upsert'){writes.push(name);st.p.forEach(p=>{const i=rows.findIndex(x=>x[st.key]===p[st.key]);if(i>-1)rows[i]={...rows[i],...p};else rows.push({...p})});return{data:null,error:null}}
    if(st.op==='delete'){writes.push(name+':delete');const [k,v]=st.inn;db[name]=rows.filter(x=>!v.includes(x[k]));return{data:null,error:null}}}
  return api}
const rpcCalls=[];
const sbClient={from:table,rpc:async(n,a)=>{rpcCalls.push(n+':'+JSON.stringify(a));return n==='list_staff'?{data:[{email:'a@b.co',role:'admin'}],error:null}:{error:null}},auth:{getSession:async()=>({data:{session:{user:{id:'u1',email:'owner@x.com',user_metadata:{full_name:'Owner Test'}}}}}),onAuthStateChange(){},signOut:async()=>({}),signInWithPassword:async()=>({data:{user:{user_metadata:{}}}}),resend:async()=>({})},
  storage:{from:()=>({upload:async()=>({}),getPublicUrl:()=>({data:{publicUrl:'https://x/y.jpg'}})})}};
const sandbox={document:doc,location:{hash:'',search:'',origin:'https://x.github.io',pathname:'/r/'},history:{replaceState(){}},
  localStorage:{getItem(){return null},setItem(){}},matchMedia:()=>({matches:false}),console:{log(){},error:(...a)=>errors.push('console.error: '+a.map(x=>x&&x.message||x).join(' '))},
  setTimeout:(f,ms)=>{timers.push(f);return timers.length},clearTimeout(){},Date,URL,URLSearchParams,JSON,Math,Number,Object,Array,String,Promise,RegExp,
  crypto:{randomUUID:()=>'id-'+Math.random().toString(16).slice(2)},addEventListener(){},FileReader:function(){},Image:function(){},
  fetch:async()=>({blob:async()=>({}),json:async()=>({}),ok:true}),BC_LIVE:true,
  BC_CONFIG:{SUPABASE_URL:'https://abc.supabase.co/',SUPABASE_ANON_KEY:'eyJx',TURNSTILE_SITE_KEY:''},
  supabase:{createClient:()=>sbClient},Intl,isNaN,parseInt,encodeURIComponent};
sandbox.scrollTo=()=>{};sandbox.window=sandbox;vm.createContext(sandbox);
const flush=async()=>{for(let i=0;i<8;i++){const t=timers;timers=[];for(const f of t){try{await f()}catch(e){errors.push('timer: '+e.message)}}await new Promise(r=>setImmediate(r))}};
(async()=>{
  scripts.forEach((c,i)=>{try{vm.runInContext(c,sandbox)}catch(e){errors.push('inline script '+i+': '+e.message)}});
  try{vm.runInContext(fs.readFileSync(root+'js/backend.js','utf8'),sandbox)}catch(e){errors.push('backend load: '+e.message)}
  await flush();
  const run=c=>{try{return vm.runInContext(c,sandbox)}catch(e){errors.push('RUN '+c.slice(0,50)+' -> '+e.message)}};
  if(errors.length)console.log('LOAD ERRORS:',errors);errors.length=0;
  // plain render must not throw
  run('renderSite()');
  // 1. toggle open/closed as admin
  els['e-open'].checked=true; (els['e-open'].onchange||(()=>errors.push('no e-open handler'))).call(els['e-open']);
  await flush();
  console.log('open saved to DB:',db.site_settings[0].value.open);
  // 2. add package
  Object.assign(els['k-name'],{value:'Test Pilates Pack'});els['k-cat'].value='fit';els['k-desc'].value='desc here';els['k-price'].value='3500';els['k-months'].value='3';els['k-pub'].checked=true;
  (els['k-save'].onclick||(()=>errors.push('no k-save handler')))();
  await flush();
  const row=db.programmes.find(p=>p.slug==='test-pilates-pack');console.log('package saved:',row&&[row.name,row.price_kes,row.months,row.published].join('|'));
  // 3. bundle discount
  els['b-pct'].value='15';els['b-save'].onclick();await flush();console.log('bundle saved:',db.site_settings[0].value.bundle);
  // 4. event
  els['ev-title'].value='Community Swim';els['ev-when'].value='2026-12-20T09:00';els['ev-venue'].value='Pool';els['ev-desc'].value='fun';els['ev-save'].onclick();await flush();console.log('event saved:',db.events.length&&db.events[0].title,db.events[0]&&db.events[0].starts_at);
  // 5. contact info
  els['i-email'].value='hello@club.co.ke';els['i-addr'].value='Juja';els['i-hours'].value='6-8';els['i-save'].onclick();await flush();console.log('info saved:',JSON.stringify(db.site_settings[0].value.info));
  // 6. unpublish via state
  run("P[0].pub=true;renderSite()");await flush();console.log('learn-to-swim published in DB:',db.programmes.find(p=>p.slug==='learn-to-swim').published);
  // 7. hero text
  els['h-title'].value='Dive in with BlueCurrent';els['h-text'].value='New hero text';els['h-video'].value='https://cdn.example.com/pool.mp4';els['h-alt'].value='Swimmer in a pool';els['h-save'].onclick();await flush();
  console.log('hero saved:',JSON.stringify(db.site_settings[0].value.hero));
  els['h-video'].value='http://bad.com/x.mov';els['h-save'].onclick();console.log('bad video rejected:',els['h-msg'].textContent);
  // 8. staff role assignment (super admin)
  els['st-email'].value='coach@club.co.ke';els['st-role'].value='admin';await els['st-add'].onclick();await flush();console.log('rpc calls:',rpcCalls.join(' | '));
  console.log('ERRORS:',errors.length?errors:'none');
})();
