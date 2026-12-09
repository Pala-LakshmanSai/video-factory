// The style-samples page: one card per style with its ~90 s sample. Shared by `vf samples` (local file, file:// links)
// and the factory worker's public GET /styles (control-plane/src/styles-page.ts, live from the synced "samples" root).
export const shortDesc = (d) => d.replace(/^Makes (an?) /, "").replace(/ over a voiceover/, "").replace(/ in (the )?"[^"]+" style( \([^)]*\))?/, "")
	.replace(/\s+Use (this skill )?whenever[\s\S]*$/, "").replace(/^./, (c) => c.toUpperCase());
// ponytail: hand-kept topic list; a style missing here lands under "Other" until added
const TOPIC = { "History & war": "agent-flappy atrium born-in-lore inside-the-ranks-usa oversimplified tactical-genius",
	"Politics & law": "meidastouch the-ruling-room the-washington-chronicle washington-minutes inside-the-ranks-usa",
	"Disaster & science": "aviation critical-latitude fathom neo flatglow",
	"Money & consumer": "consumer-exposed good-steward magnates-media paper-style steve-talks-food the-good-steward toyautopsy",
	"Pop culture & games": "doomsday gta wonny blockworld pov", "Talking head": "good-steward wonny",
	"General explainer": "explainer bold-shorts documentary discovery stickman" };
export const TOPICS = Object.keys(TOPIC).concat("Other");
export const topicsOf = (id) => { const t = TOPICS.filter((k) => TOPIC[k]?.split(" ").includes(id)); return t.length ? t : ["Other"]; };

/** items: [{ id, kind: "Skill"|"Built-in", desc (raw style description), added (ms), src (video URL) }]; missing: style ids without a sample. */
export function stylesPage({ items: raw, missing }) {
	const items = raw.map((x) => ({ ...x, desc: shortDesc(x.desc ?? ""), topics: topicsOf(x.id) }));
	const json = JSON.stringify({ items, topics: TOPICS.filter((t) => items.some((x) => x.topics.includes(t))), missing }).replace(/</g, "\\u003c");
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Video Factory styles</title><meta name="description" content="Watch a sample of every Video Factory style and pick one for your next video.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&display=swap">
<style>
:root{--table:#E8EAED;--ink:#1A1D23;--mute:#555C66;--rule:#C9CED5;--marker:#FFD21F;--rec:#C8231B;--focus:#1A5FD0;--pad:clamp(16px,3vw,44px);color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:var(--table);color:var(--ink);font:15px/1.5 "Archivo",system-ui,-apple-system,sans-serif}
button,input,select{font:inherit;color:inherit}
:focus-visible{outline:3px solid var(--focus);outline-offset:3px}
.top{display:flex;align-items:baseline;gap:6px 18px;flex-wrap:wrap;padding:22px var(--pad) 0}
h1{margin:0;font-size:21px;font-weight:800;font-stretch:80%;letter-spacing:-.005em}
.lede{margin:0;color:var(--mute)}
.stage{display:grid;grid-template-columns:minmax(0,1.75fr) minmax(280px,1fr);gap:clamp(18px,3vw,44px);align-items:start;padding:18px var(--pad) 30px}
.monitor{background:#000;border-radius:8px;padding:clamp(6px,.8vw,12px);position:relative}
.monitor video{display:block;width:100%;aspect-ratio:16/9;background:#000;border-radius:2px}
.info{padding-top:4px;min-width:0}
.info h2{margin:0 0 14px;font-size:clamp(40px,5.2vw,76px);line-height:.92;font-weight:800;font-stretch:62%;letter-spacing:-.01em;overflow-wrap:anywhere}
.desc{margin:0;font-size:16px;line-height:1.55;max-width:60ch;display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}
.desc.open{display:block}
.more{all:unset;cursor:pointer;margin:4px 0 0;font-size:14px;font-weight:700;text-decoration:underline;text-underline-offset:3px}
.more[hidden]{display:none}
.tags{margin-top:16px!important}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 22px;padding:0;list-style:none;font-size:13px;color:var(--mute)}
.tags li{border:1px solid var(--rule);border-radius:999px;padding:2px 10px;background:#F4F5F7}
.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.copy{background:var(--marker);border:2px solid var(--ink);border-radius:8px;padding:11px 18px;font-weight:700;cursor:pointer}
.copy:hover{background:#FFDD4F}.copy:active{transform:translateY(1px)}
.step{background:transparent;border:2px solid var(--ink);border-radius:8px;width:46px;height:46px;cursor:pointer;font-size:18px;line-height:1}
.step:hover{background:#fff}
.pair{display:flex;gap:10px}
@media (hover:none){.keys{display:none}}
.hint{margin:14px 0 0;font-size:13px;color:var(--mute)}
kbd{font:inherit;font-size:12px;border:1px solid var(--rule);border-bottom-width:2px;border-radius:4px;padding:0 5px;background:#fff}
.tools{position:sticky;top:0;z-index:5;background:rgba(232,234,237,.94);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);padding:12px var(--pad)}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
input[type=search],select{background:#fff;border:1px solid var(--rule);border-radius:8px;padding:8px 12px}
input[type=search]{flex:1;min-width:200px;max-width:360px}
input[type=search]:focus,select:focus{border-color:var(--ink)}
.count{margin-left:auto;color:var(--mute);font-size:14px}
.chips{margin-top:10px}
.chip{background:#fff;border:1px solid var(--rule);border-radius:999px;padding:4px 13px;font-size:14px;cursor:pointer}
.chip:hover{border-color:var(--ink)}
.chip[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:#fff}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(232px,1fr));gap:26px 18px;padding:24px var(--pad) 40px}
.card{all:unset;display:block;cursor:pointer;min-width:0}
.frame{position:relative;background:#000;border-radius:6px;padding:5px;outline:3px solid transparent;outline-offset:3px}
.frame video{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#15171b;border-radius:2px}
.card:hover .frame{outline-color:var(--rule)}
.card:focus-visible .frame{outline-color:var(--focus)}
.card[aria-current=true] .frame{outline-color:var(--ink)}
.badge{position:absolute;top:12px;left:12px;font-size:12px;font-weight:700;border-radius:4px;padding:1px 7px}
.new{background:var(--rec);color:#fff}
.playing{display:none;background:var(--marker);color:var(--ink)}
.card[aria-current=true] .playing{display:block}.card[aria-current=true] .new{display:none}
.dur{position:absolute;right:12px;bottom:12px;background:rgba(0,0,0,.8);color:#fff;font-size:12px;border-radius:4px;padding:0 6px;font-variant-numeric:tabular-nums}
.dur:empty{display:none}
.name{display:block;margin-top:10px;font-weight:700;font-size:17px;font-stretch:82%;overflow-wrap:anywhere}
.sub{display:block;color:var(--mute);font-size:13px}
.empty{grid-column:1/-1;padding:56px 0;text-align:center;color:var(--mute)}
.empty button{margin-top:12px;background:#fff;border:2px solid var(--ink);border-radius:8px;padding:8px 16px;font-weight:700;color:var(--ink);cursor:pointer}
footer{padding:0 var(--pad) 36px;color:var(--mute);font-size:13px;max-width:100ch}
@media (max-width:880px){.stage{grid-template-columns:1fr}.info h2{font-size:clamp(38px,11vw,60px)}.count{margin-left:0;width:100%}}
@media (max-width:520px){.grid{grid-template-columns:1fr 1fr;gap:18px 10px}.name{font-size:15px}.sub{display:none}.badge{top:9px;left:9px}.dur{right:9px;bottom:9px}}
</style></head><body>
<header class="top"><h1>Video Factory styles</h1><p class="lede">Watch each style's sample. When one fits, copy its prompt and send it to Claude.</p></header>
<section class="stage" id="stage" aria-label="Now playing">
<div class="monitor"><video id="pv" controls playsinline preload="metadata"></video></div>
<div class="info"><h2 id="dt"></h2><p class="desc" id="dd"></p><button class="more" id="more" hidden>Show more</button><ul class="tags" id="dg"></ul>
<div class="actions"><button class="copy" id="copy"></button><span class="pair"><button class="step" id="prev" aria-label="Previous style">&larr;</button><button class="step" id="next" aria-label="Next style">&rarr;</button></span></div>
<p class="hint"><span class="keys">Browse with <kbd>&larr;</kbd> <kbd>&rarr;</kbd>, search with <kbd>/</kbd>. </span>Share the page address to show someone this style.</p></div>
</section>
<div class="tools"><div class="row"><input id="q" type="search" placeholder="Search styles" aria-label="Search styles">
<select id="kind" aria-label="Type"><option value="">All types</option><option>Skill</option><option>Built-in</option></select>
<select id="when" aria-label="Date added"><option value="0">Any date</option><option value="1">Added today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select>
<select id="sort" aria-label="Sort"><option value="new">Newest first</option><option value="az">Name A to Z</option><option value="za">Name Z to A</option></select>
<span class="count" id="count" aria-live="polite"></span></div><div class="row chips" id="chips"></div></div>
<main class="grid" id="grid"></main><footer id="foot"></footer>
<script>
const D=${json},$=(s)=>document.querySelector(s),st={topic:"",cur:null,list:[]};
const calm=matchMedia("(prefers-reduced-motion: reduce)").matches,hover=matchMedia("(hover: hover)").matches;
const fmtDate=(t)=>new Date(t).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"});
const fmtDur=(s)=>Math.floor(s/60)+":"+String(Math.round(s%60)).padStart(2,"0");
const byId=new Map(D.items.map(x=>[x.id,x]));
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
$("#chips").replaceChildren(...["All topics",...D.topics].map((t,i)=>{const b=el("button","chip",t);b.dataset.t=i?t:"";return b}));
const seen=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){const v=e.target;v.src=v.dataset.src;seen.unobserve(v)}}),{rootMargin:"300px"});
const card=(x)=>{const b=el("button","card");b.type="button";b.setAttribute("aria-label",x.id+", "+x.desc);
 const f=el("div","frame"),v=el("video");v.muted=true;v.playsInline=true;v.preload="metadata";v.dataset.src=x.src+"#t=12";
 const d=el("span","dur");f.append(v,d);
 if(Date.now()-x.added<2*864e5)f.append(el("span","badge new","New"));
 f.append(el("span","badge playing","Playing"));
 b.append(f,el("span","name",x.id),el("span","sub",x.kind+", "+x.topics[0]));
 v.onloadedmetadata=()=>{d.textContent=fmtDur(v.duration)};
 if(hover){b.onmouseenter=()=>{if(v.src)v.play().catch(()=>{})};b.onmouseleave=()=>{v.pause();if(v.duration)v.currentTime=12}}
 b.onclick=()=>select(x.id,true);seen.observe(v);return b};
const cards=new Map(D.items.map(x=>[x.id,card(x)]));
function select(id,user){const x=byId.get(id);if(!x)return;st.cur=id;const pv=$("#pv");
 pv.src=x.src;pv.muted=!user;pv.play().catch(()=>{});
 $("#dt").textContent=x.id;const dd=$("#dd");dd.textContent=x.desc||"No description yet.";dd.classList.remove("open");
 $("#more").textContent="Show more";$("#more").hidden=dd.scrollHeight<=dd.clientHeight+2;
 $("#dg").replaceChildren(...[x.kind,...x.topics,"Added "+fmtDate(x.added)].map(t=>el("li",null,t)));
 $("#copy").textContent='Copy "make a '+x.id+' video"';
 cards.forEach((c,k)=>c.setAttribute("aria-current",k===id));
 history.replaceState(null,"","#"+id);document.title=x.id+" | Video Factory styles";
 if(user&&$("#stage").getBoundingClientRect().top<-80)$("#stage").scrollIntoView({behavior:calm?"auto":"smooth"})}
function step(n){const l=st.list.length?st.list:D.items,i=l.findIndex(x=>x.id===st.cur);select(l[(i+n+l.length)%l.length].id,true)}
function clear(){$("#q").value="";$("#kind").value="";$("#when").value="0";$("#sort").value="new";st.topic="";render()}
function render(){const q=$("#q").value.trim().toLowerCase(),k=$("#kind").value,days=+$("#when").value,s=$("#sort").value;
 const since=days===1?new Date().setHours(0,0,0,0):Date.now()-days*864e5;
 st.list=D.items.filter(x=>(!q||(x.id+" "+x.desc+" "+x.topics.join(" ")).toLowerCase().includes(q))&&(!k||x.kind===k)&&(!st.topic||x.topics.includes(st.topic))&&(!days||x.added>=since))
  .sort((a,b)=>s==="new"?b.added-a.added||a.id.localeCompare(b.id):s==="az"?a.id.localeCompare(b.id):b.id.localeCompare(a.id));
 if(st.list.length)$("#grid").replaceChildren(...st.list.map(x=>cards.get(x.id)));
 else{const e=el("div","empty","No style matches these filters."),b=el("button",null,"Clear filters");b.onclick=clear;e.append(el("br"),b);$("#grid").replaceChildren(e)}
 $("#count").textContent=st.list.length===D.items.length?D.items.length+" styles":st.list.length+" of "+D.items.length+" styles";
 document.querySelectorAll(".chip").forEach(c=>c.setAttribute("aria-pressed",c.dataset.t===st.topic))}
function copyText(t){if(navigator.clipboard&&isSecureContext)return navigator.clipboard.writeText(t);
 const a=el("textarea");a.value=t;document.body.append(a);a.select();const ok=document.execCommand("copy");a.remove();return ok?Promise.resolve():Promise.reject()}
$("#copy").onclick=()=>{const b=$("#copy"),t="make a "+st.cur+" video";copyText(t).then(()=>{b.textContent="Copied. Paste it into Claude"},()=>{b.textContent='Copy failed: type "'+t+'"'})};
$("#more").onclick=()=>{const o=$("#dd").classList.toggle("open");$("#more").textContent=o?"Show less":"Show more"};
$("#prev").onclick=()=>step(-1);$("#next").onclick=()=>step(1);
$("#chips").onclick=(e)=>{if(e.target.dataset.t!==undefined){st.topic=e.target.dataset.t;render()}};
["q","kind","when","sort"].forEach(id=>$("#"+id).addEventListener("input",render));
$("#q").addEventListener("keydown",e=>{if(e.key==="Escape"){$("#q").value="";render();$("#q").blur()}});
addEventListener("keydown",e=>{const typing=/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
 if(e.key==="/"&&!typing){e.preventDefault();$("#q").focus()}
 else if(!typing&&!e.metaKey&&!e.ctrlKey&&(e.key==="ArrowRight"||e.key==="ArrowLeft")&&document.activeElement!==$("#pv")){e.preventDefault();step(e.key==="ArrowRight"?1:-1)}});
addEventListener("hashchange",()=>{const id=decodeURIComponent(location.hash.slice(1));if(id!==st.cur)select(id,true)});
if(D.missing.length)$("#foot").textContent="No sample yet: "+D.missing.join(", ")+".";
render();
if(D.items.length){const h=decodeURIComponent(location.hash.slice(1));select(byId.has(h)?h:st.list[0].id,false)}
else $("#stage").replaceChildren(el("p","lede","No samples yet. Run vf samples after a style's sample is pushed."));
</script></body></html>`;
}
