// The owner's usage dashboard (/admin/usage): rendered in the browser from the report() JSON embedded in the page.
// Layout: people rail (role, machines, spend; click to filter) | headline + videos with a stacked cost strip
// (render, pod steps, AI) and a details drawer | spending not tied to any video (the audit list).
import type { report } from "./usage";

type Report = Awaited<ReturnType<typeof report>>;

export function usagePage(data: Report, days: number): string {
	const payload = JSON.stringify({ ...data, days }).replace(/</g, "\\u003c");
	return `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta http-equiv=refresh content=300>
<title>Who made what · Video Factory</title>
<link rel=preconnect href="https://fonts.googleapis.com"><link rel=preconnect href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;500;600;700;800&display=swap" rel=stylesheet>
<style>
:root{--bg:#eef1f4;--panel:#fff;--ink:#17212c;--sub:#5a6672;--line:#dbe1e7;--render:#0f6e74;--steps:#7a5cc4;--ai:#c4870f;--flag:#b3261e;--focus:#2e6be6}
*{box-sizing:border-box}html{background:var(--bg)}body{margin:0;font:15px/1.5 "Schibsted Grotesk",system-ui,sans-serif;color:var(--ink);font-variant-numeric:tabular-nums}
a{color:var(--render)}button{font:inherit;color:inherit}:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.app{display:grid;grid-template-columns:320px 1fr;min-height:100vh}
.rail{background:var(--ink);color:#e9eef3;padding:28px 18px;position:sticky;top:0;height:100vh;overflow:auto}
.rail h2{font-size:13px;font-weight:600;color:#9fb0bf;margin:0 0 10px 8px}
.brand{font-weight:800;font-size:17px;margin:0 8px 26px;letter-spacing:-.01em}.brand small{display:block;font-weight:400;font-size:12.5px;color:#9fb0bf}
.who{display:block;width:100%;text-align:left;background:none;border:0;border-radius:10px;padding:11px 10px;margin-bottom:4px;cursor:pointer;color:inherit}
.who:hover{background:#223040}.who[aria-pressed=true]{background:#2b3c4f}
.who .n{display:flex;align-items:center;gap:8px;font-weight:600}.who .m{font-size:12.5px;color:#a9b8c6;margin-top:2px}
.role{font-size:11.5px;font-weight:600;padding:1px 7px;border-radius:999px;background:#33475c;color:#dbe6f0}
.role.va{background:#5b479a;color:#fff}.role.team{background:#0f6e74;color:#fff}.role.owner{background:#e9eef3;color:var(--ink)}.role.removed{background:none;border:1px solid #5d6e80;color:#a9b8c6}
.spend{display:flex;height:4px;border-radius:2px;overflow:hidden;background:#2b3c4f;margin-top:8px}.spend i{display:block}
main{padding:34px clamp(18px,4vw,56px) 80px;max-width:1180px}
.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:22px}
h1{font-size:clamp(26px,3.2vw,38px);line-height:1.12;letter-spacing:-.02em;margin:0;font-weight:700;max-width:22ch}
.periods{display:flex;gap:4px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:3px}
.periods a{padding:6px 12px;border-radius:7px;text-decoration:none;color:var(--sub);font-weight:500}.periods a[aria-current]{background:var(--ink);color:#fff}
.facts{display:flex;flex-wrap:wrap;gap:10px 28px;color:var(--sub);margin:-6px 0 26px}.facts b{color:var(--ink);font-weight:700}
.key{display:inline-flex;align-items:center;gap:6px}.key i{width:10px;height:10px;border-radius:2px;display:inline-block}
section{margin-top:34px}section>h2{font-size:19px;margin:0 0 4px;letter-spacing:-.01em}section>p{margin:0 0 14px;color:var(--sub);max-width:70ch}
.list{background:var(--panel);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.row{border-top:1px solid var(--line)}.row:first-child{border-top:0}
.row>button{display:grid;grid-template-columns:minmax(0,1fr) 230px 92px;gap:18px;align-items:center;width:100%;text-align:left;background:none;border:0;padding:16px 20px;cursor:pointer}
.row>button:hover{background:#f7f9fb}
.t{font-weight:600;font-size:15.5px;overflow-wrap:anywhere}.b{color:var(--sub);font-size:13.5px;margin-top:2px;max-width:72ch}
.meta{display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--sub);font-size:12.5px;margin-top:6px}
.state{font-weight:600}.state.done{color:var(--render)}.state.failed,.state.cancelled{color:var(--flag)}
.strip{display:flex;height:10px;border-radius:5px;overflow:hidden;background:#edf0f3}.strip i{display:block;min-width:2px}
.usd{text-align:right;font-weight:700;font-size:16px}
.drawer{display:none;padding:2px 20px 20px;background:#fafbfc}.row.open .drawer{display:block}
.cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.box{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 14px}.box h3{margin:0 0 6px;font-size:13.5px;display:flex;justify-content:space-between}
.box ul{list-style:none;margin:0;padding:0;font-size:13px}.box li{display:flex;justify-content:space-between;gap:10px;padding:3px 0;border-top:1px dashed var(--line)}.box li:first-child{border-top:0}
.box li span:first-child{flex:1 1 auto;min-width:4.5em;overflow-wrap:break-word;color:var(--sub)}.box li span:last-child{flex:0 1 auto;max-width:60%;text-align:right}.empty{color:var(--sub);font-size:13px}
.flagged .list{border-color:#e7b9b5}.flagged .row>button{grid-template-columns:minmax(0,1fr) 230px 92px}
.flagged .t::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--flag);margin-right:8px;vertical-align:1px}
.none{padding:22px 20px;color:var(--sub)}
.out{color:#9fb0bf}.who .warn{font-size:12.5px;color:#ff9b93;margin-top:2px}
@media (max-width:900px){.app{grid-template-columns:1fr}.rail{position:static;height:auto;padding:18px}.people{display:flex;gap:8px;overflow-x:auto}.who{min-width:230px}
.row>button,.flagged .row>button{grid-template-columns:1fr 80px}.row .strip{grid-column:1/-1;grid-row:2}.cols{grid-template-columns:1fr}}
@media (prefers-reduced-motion:no-preference){.row.open .drawer{animation:d .18s ease-out}@keyframes d{from{opacity:0;transform:translateY(-4px)}}}
</style>
<div class=app>
<nav class=rail aria-label=People><div class=brand>Video Factory<small>Who made what · <a class=out href="/admin/usage/logout">Sign out</a></small></div>
<h2>People</h2><div class=people id=people></div></nav>
<main><div class=top><h1 id=headline></h1><nav class=periods aria-label=Period id=periods></nav></div>
<div class=facts id=facts></div>
<section><h2 id=vh>Videos</h2><p>Each bar splits a video's cost into its render, the pod steps from its job folder, and the AI pictures, clips and music made for it. Open a row for the details.</p><div class=list id=videos></div></section>
<section class=flagged><h2>Spending not tied to a video</h2><p>Pod steps and AI generations whose job folder matches no video yet: work in progress, or work for something else. Check anything that stays here.</p><div class=list id=loose></div></section>
</main></div>
<script type=application/json id=data>${payload}</script>
<script>
const D=JSON.parse(document.getElementById("data").textContent);
const $=(t,a={},...k)=>{const e=document.createElement(t);for(const[n,v]of Object.entries(a))n==="class"?e.className=v:n.startsWith("on")?e.addEventListener(n.slice(2),v):e.setAttribute(n,v);for(const c of k.flat())if(c!=null&&c!==false)e.append(c.nodeType?c:String(c));return e};
const usd=n=>"$"+(n||0).toFixed(2);
const when=ms=>new Date(ms).toLocaleString([],{dateStyle:"medium",timeStyle:"short"});
const ROLE={owner:"Owner",team:"Team",va:"VA",removed:"Removed",github:"GitHub",unknown:"Not recorded"};
const name=id=>(D.people.find(p=>p.id===id)||{}).name||id.replace(/^key:/,"");
let who=new URLSearchParams(location.hash.slice(1)).get("who")||"";
const strip=(parts,max)=>$("div",{class:"strip",role:"img","aria-label":parts.map(([l,v])=>l+" "+usd(v)).join(", ")},...parts.filter(([,v])=>v>0).map(([l,v,c])=>$("i",{style:"width:"+(100*v/max)+"%;background:var(--"+c+")",title:l+" "+usd(v)})));
const aiText=a=>a.count?a.count+" AI item"+(a.count>1?"s":"")+(a.credits?" · "+Math.round(a.credits)+" credits":"")+(a.unpriced?" ("+a.unpriced+" not priced yet)":""):"no AI items";
function box(title,total,items){return $("div",{class:"box"},$("h3",{},title,$("span",{},total)),items.length?$("ul",{},...items.map(([a,b])=>$("li",{},$("span",{},a),$("span",{},b)))):$("div",{class:"empty"},"None"))}
function row(x,max,flag){
  const parts=[["Render",x.render_usd||0,"render"],["Pod steps",x.steps.reduce((a,s)=>a+s.usd,0),"steps"],["AI",x.ai.usd,"ai"]];
  const r=$("div",{class:"row"});
  const head=$("button",{"aria-expanded":"false",onclick:()=>{const o=r.classList.toggle("open");head.setAttribute("aria-expanded",o)}},
    $("div",{},$("div",{class:"t"},flag?"Job folder "+x.folder:x.title),
      !flag&&x.brief?$("div",{class:"b"},x.brief):null,
      $("div",{class:"meta"},$("span",{},name(x.by)),$("span",{},flag?when(x.first)+" to "+when(x.last):when(x.at)),!flag?$("span",{},x.style):null,!flag?$("span",{class:"state "+x.state},x.state):null,
        (flag?x.hosts.join(", "):x.client)?$("span",{},"on "+(flag?x.hosts.join(", "):x.client)):null,!flag&&x.folder?$("span",{},"folder "+x.folder):null)),
    strip(parts,max),$("div",{class:"usd"},usd(x.total_usd)));
  const models=Object.entries(x.ai.models).map(([m,n])=>[m,n+" item"+(n>1?"s":"")]);
  const drawer=$("div",{class:"drawer"},$("div",{class:"cols"},
    box("Render",flag?"—":usd(x.render_usd),flag?[]:[["Job",x.id],["Started",when(x.at)],...(x.link?[["Video",$("a",{href:x.link,target:"_blank",rel:"noopener"},"Open")]]:[])]),
    box("Pod steps",usd(x.steps.reduce((a,s)=>a+s.usd,0)),x.steps.map(s=>[s.title+" · "+s.state,usd(s.usd)])),
    box("AI pictures, clips, music",usd(x.ai.usd),[...models,["Total",aiText(x.ai)]])));
  r.append(head,drawer);return r}
function render(){
  const mine=x=>!who||x.by===who;
  const vids=D.videos.filter(mine),loose=D.loose.filter(mine);
  const max=Math.max(0.01,...vids.map(v=>v.total_usd),...loose.map(l=>l.total_usd));
  const spent=[...vids,...loose].reduce((a,x)=>a+x.total_usd,0);
  const span=D.days===1?"the last day":"the last "+D.days+" days";
  document.getElementById("headline").textContent=(who?name(who):"Everyone")+" spent "+usd(spent)+" on "+vids.length+" video"+(vids.length===1?"":"s")+" in "+span;
  const ai=vids.reduce((a,v)=>a+v.ai.usd,0)+loose.reduce((a,l)=>a+l.ai.usd,0),steps=vids.reduce((a,v)=>a+v.steps.reduce((b,s)=>b+s.usd,0),0)+loose.reduce((a,l)=>a+l.steps.reduce((b,s)=>b+s.usd,0),0);
  const f=document.getElementById("facts");f.replaceChildren(
    $("span",{class:"key"},$("i",{style:"background:var(--render)"}),"Renders ",$("b",{},usd(vids.reduce((a,v)=>a+v.render_usd,0)))),
    $("span",{class:"key"},$("i",{style:"background:var(--steps)"}),"Pod steps ",$("b",{},usd(steps))),
    $("span",{class:"key"},$("i",{style:"background:var(--ai)"}),"AI ",$("b",{},usd(ai))),
    $("span",{},"Not tied to a video ",$("b",{style:loose.length?"color:var(--flag)":""},usd(loose.reduce((a,l)=>a+l.total_usd,0)))),
    D.totals.unpriced?$("span",{},D.totals.unpriced+" AI items still waiting for their price"):null);
  document.getElementById("vh").textContent="Videos ("+vids.length+")";
  const v=document.getElementById("videos");v.replaceChildren(...(vids.length?vids.map(x=>row(x,max,false)):[$("div",{class:"none"},"No videos in this period.")]));
  const l=document.getElementById("loose");l.replaceChildren(...(loose.length?loose.map(x=>row(x,max,true)):[$("div",{class:"none"},"Nothing: every pod step and AI item belongs to a video.")]));
  const all=$("button",{class:"who","aria-pressed":String(!who),onclick:()=>pick("")},$("div",{class:"n"},"Everyone"),$("div",{class:"m"},D.people.filter(p=>p.videos||p.steps||p.gens).length+" active in "+span));
  const ppl=D.people.map(p=>{const tot=p.gpu_usd+p.ai_usd;return $("button",{class:"who","aria-pressed":String(who===p.id),onclick:()=>pick(p.id)},
    $("div",{class:"n"},p.name,$("span",{class:"role "+p.role},ROLE[p.role]||p.role)),
    $("div",{class:"m"},p.videos+" video"+(p.videos===1?"":"s")+", "+p.gens+" AI items, "+usd(tot)),
    $("div",{class:"m"},p.machines.length?"on "+p.machines.join(", "):(p.created_at?"key made "+new Date(p.created_at).toLocaleDateString():"")),
    p.last?$("div",{class:"m"},"last active "+when(p.last)):p.role!=="owner"?$("div",{class:"m"},"not used yet"):null,
    (lz=>lz?$("div",{class:"warn"},usd(lz)+" not tied to a video"):null)(D.loose.filter(l=>l.by===p.id).reduce((a,l)=>a+l.total_usd,0)),
    tot?$("div",{class:"spend"},$("i",{style:"width:"+100*p.gpu_usd/tot+"%;background:#3fa4aa"}),$("i",{style:"width:"+100*p.ai_usd/tot+"%;background:var(--ai)"})):null)});
  document.getElementById("people").replaceChildren(all,...ppl);
}
function pick(id){who=id;history.replaceState(null,"",id?"#who="+encodeURIComponent(id):location.pathname+location.search);render()}
document.getElementById("periods").append(...[[1,"Day"],[7,"7 days"],[30,"30 days"],[90,"90 days"]].map(([d,t])=>$("a",d===D.days?{href:"?days="+d+location.hash,"aria-current":"page"}:{href:"?days="+d+location.hash},t)));
render();
</script></html>`;
}
