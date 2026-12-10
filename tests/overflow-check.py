import sys,json
from playwright.sync_api import sync_playwright
url='file://'+__import__('os').path.abspath(__import__('os').path.join(__import__('os').path.dirname(__file__),'..','index.html'))+''
views=['','#programme-learn-to-swim','#gallery','#login','#register','#admin-login','#admin-editor','#policy-privacy','#resources','#fitness','#contact']
widths=[280,300,320,360,375,390,412,430,600,768,820,1024,1180,1280]
JS='''()=>{const vw=document.documentElement.clientWidth;const bad=[];
document.querySelectorAll('body *').forEach(e=>{const r=e.getBoundingClientRect();if(r.width===0||r.height===0)return;const cs=getComputedStyle(e);if(cs.visibility==='hidden'||cs.display==='none')return;
if(r.right>vw+1||r.left<-1){let p=e,clip=false;while(p=p.parentElement){const o=getComputedStyle(p);if(p===document.body||p===document.documentElement)break;if(o.overflowX!=='visible'&&p.getBoundingClientRect().right<=vw+1){clip=true;break}}
if(!clip)bad.push((e.id?'#'+e.id:e.tagName.toLowerCase()+'.'+String(e.className).split(' ')[0])+' '+Math.round(r.left)+'→'+Math.round(r.right))}});
return {vw,sw:document.documentElement.scrollWidth,bw:document.body.scrollWidth,bad:bad.slice(0,6)}}'''
with sync_playwright() as p:
    b=p.chromium.launch()
    for w in widths:
        pg=b.new_page(viewport={'width':w,'height':800},is_mobile=w<800,device_scale_factor=2)
        pg.goto(url)
        for v in views:
            pg.evaluate("h=>{location.hash=h}",v);pg.wait_for_timeout(120)
            pg.evaluate("()=>{if(!document.getElementById('cbanner')){const d=document.createElement('div');d.id='cbanner';d.style.cssText='position:fixed;left:0;right:0;top:70px;z-index:45;padding:14px 18px;font-size:15px;background:#a33a2a;color:#fff;text-align:center';d.innerHTML='<div>This confirmation link has expired or was already used. Request a new link:</div><input type=email placeholder=Email style=\"margin:10px 6px 0;padding:8px;max-width:240px\"><button class=btn style=\"padding:8px 14px;margin-top:10px\">Send a new link</button>';document.body.appendChild(d)}}")
            r=pg.evaluate(JS)
            if r['sw']>r['vw'] or r['bad']:
                print(w,v or '#home',json.dumps(r))
        pg.close()
    b.close()
print('done')
