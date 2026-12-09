// The style-samples page: one card per style with its ~90 s sample. Shared by `vf samples` (local file, file:// links)
// and the factory worker's public GET /styles (control-plane/src/styles-page.ts, live from the synced "samples" root).
export const shortDesc = (d) => d.replace(/^Makes (an?) /, "").replace(/ over a voiceover/, "").replace(/ in (the )?"[^"]+" style( \([^)]*\))?/, "").replace(/^./, (c) => c.toUpperCase());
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
	return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Video Factory styles</title><style>
:root{--bg:#0e0f12;--panel:#17191e;--line:#262a31;--text:#eceef2;--mute:#9aa1ad;--accent:#5b8cff;color-scheme:dark}
*{box-sizing:border-box}body{font:14px/1.5 system-ui,-apple-system,sans-serif;margin:0;background:var(--bg);color:var(--text)}
header{position:sticky;top:0;z-index:5;background:rgba(14,15,18,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line);padding:18px 28px 14px}
.top{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap}h1{font-size:20px;margin:0}.sub{color:var(--mute)}
.bar{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;align-items:center}
input,select,button{font:inherit;color:var(--text);background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:7px 11px}
input[type=search]{min-width:260px;flex:1;max-width:380px}button{cursor:pointer}button:hover,select:hover{border-color:#3a404a}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.chip{border-radius:999px;padding:4px 12px;color:var(--mute)}
.chip[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}
.count{color:var(--mute);margin-left:auto}main{padding:22px 28px 40px;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden;cursor:pointer;transition:transform .15s,border-color .15s}
.card:hover,.card:focus-visible{transform:translateY(-2px);border-color:#3d4552;outline:none}
.thumb{position:relative;aspect-ratio:16/9;background:#000}.thumb video{width:100%;height:100%;object-fit:cover;display:block}
.dur{position:absolute;right:8px;bottom:8px;background:rgba(0,0,0,.75);padding:1px 7px;border-radius:5px;font-size:12px}
.new{position:absolute;left:8px;top:8px;background:#2fbf71;color:#04170c;font-weight:700;font-size:11px;padding:2px 8px;border-radius:5px}
.body{padding:12px 14px 14px}.name{font-weight:650;font-size:15px}.desc{color:var(--mute);font-size:13px;margin:3px 0 10px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:39px}
.meta{display:flex;gap:6px;flex-wrap:wrap;font-size:12px;color:var(--mute);align-items:center}.tag{border:1px solid var(--line);border-radius:5px;padding:0 6px}
.meta .date{margin-left:auto}.empty{grid-column:1/-1;text-align:center;color:var(--mute);padding:60px 0}
footer{padding:0 28px 30px;color:var(--mute);font-size:13px}
dialog{width:min(1100px,94vw);border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--text);padding:0}dialog::backdrop{background:rgba(0,0,0,.75)}
dialog video{width:100%;display:block;background:#000;max-height:70vh}.dlg{padding:16px 20px 18px;display:flex;gap:16px;align-items:flex-start}
.dlg .grow{flex:1}.dlg h2{margin:0 0 4px;font-size:18px}.primary{background:var(--accent);border-color:var(--accent);color:#fff;white-space:nowrap}
</style>
<header><div class="top"><h1>Video Factory styles</h1><span class="sub">Watch a sample, then tell Claude: "make a &lt;style&gt; video".</span></div>
<div class="bar"><input id="q" type="search" placeholder="Search styles…  ( / )" autofocus>
<select id="kind" aria-label="Type"><option value="">All types</option><option>Skill</option><option>Built-in</option></select>
<select id="when" aria-label="Date added"><option value="0">Any date</option><option value="1">Added today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select>
<select id="sort" aria-label="Sort"><option value="new">Newest first</option><option value="az">Name A–Z</option><option value="za">Name Z–A</option></select>
<button id="reset">Reset</button><span class="count" id="count"></span></div><div class="chips" id="chips"></div></header>
<main id="grid"></main><footer id="foot"></footer>
<dialog id="dlg"><video id="pv" controls></video><div class="dlg"><div class="grow"><h2 id="dt"></h2><div class="sub" id="dd"></div></div>
<button class="primary" id="copy">Copy "make a … video"</button><button id="close">Close</button></div></dialog>
<script>
const D=${json},$=(s)=>document.querySelector(s),st={topic:""};
const fmtDate=(t)=>new Date(t).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"});
const fmtDur=(s)=>Math.floor(s/60)+":"+String(Math.round(s%60)).padStart(2,"0");
$("#chips").innerHTML=["All topics",...D.topics].map((t,i)=>'<button class="chip" data-t="'+(i?t:"")+'">'+t+"</button>").join("");
const card=(x)=>{const el=document.createElement("article");el.className="card";el.tabIndex=0;
 const fresh=Date.now()-x.added<2*864e5;
 el.innerHTML='<div class="thumb"><video muted preload="metadata" playsinline src="'+x.src+'#t=12"></video>'+(fresh?'<span class="new">NEW</span>':"")+'<span class="dur"></span></div><div class="body"><div class="name"></div><div class="desc"></div><div class="meta">'+'<span class="tag">'+x.kind+"</span>"+x.topics.slice(0,2).map(t=>'<span class="tag">'+t+"</span>").join("")+'<span class="date">Added '+fmtDate(x.added)+"</span></div></div>";
 el.querySelector(".name").textContent=x.id;el.querySelector(".desc").textContent=x.desc;el.title=x.desc;
 const v=el.querySelector("video");v.onloadedmetadata=()=>el.querySelector(".dur").textContent=fmtDur(v.duration);
 el.onmouseenter=()=>v.play().catch(()=>{});el.onmouseleave=()=>{v.pause();v.currentTime=12};
 el.onclick=()=>open(x);el.onkeydown=(e)=>{if(e.key==="Enter")open(x)};return el};
const cards=new Map(D.items.map(x=>[x.id,card(x)]));
function render(){const q=$("#q").value.trim().toLowerCase(),k=$("#kind").value,days=+$("#when").value,s=$("#sort").value;
 const since=days===1?new Date().setHours(0,0,0,0):Date.now()-days*864e5;
 const list=D.items.filter(x=>(!q||(x.id+" "+x.desc+" "+x.topics.join(" ")).toLowerCase().includes(q))&&(!k||x.kind===k)&&(!st.topic||x.topics.includes(st.topic))&&(!days||x.added>=since))
  .sort((a,b)=>s==="new"?b.added-a.added||a.id.localeCompare(b.id):s==="az"?a.id.localeCompare(b.id):b.id.localeCompare(a.id));
 $("#grid").replaceChildren(...(list.length?list.map(x=>cards.get(x.id)):[Object.assign(document.createElement("div"),{className:"empty",textContent:"No styles match these filters."})]));
 $("#count").textContent=list.length+" of "+D.items.length+" styles";
 document.querySelectorAll(".chip").forEach(c=>c.setAttribute("aria-pressed",c.dataset.t===st.topic))}
let cur;function open(x){cur=x;$("#pv").src=x.src;$("#dt").textContent=x.id;$("#dd").textContent=x.desc+" · "+x.kind+" · added "+fmtDate(x.added);$("#copy").textContent='Copy "make a '+x.id+' video"';$("#dlg").showModal();$("#pv").play().catch(()=>{})}
$("#dlg").onclose=()=>$("#pv").pause();$("#close").onclick=()=>$("#dlg").close();$("#dlg").onclick=(e)=>{if(e.target===$("#dlg"))$("#dlg").close()};
$("#copy").onclick=()=>navigator.clipboard.writeText("make a "+cur.id+" video").then(()=>{$("#copy").textContent="Copied ✓"});
$("#chips").onclick=(e)=>{if(e.target.dataset.t!==undefined){st.topic=e.target.dataset.t;render()}};
["q","kind","when","sort"].forEach(id=>$("#"+id).addEventListener("input",render));
$("#reset").onclick=()=>{$("#q").value="";$("#kind").value="";$("#when").value="0";$("#sort").value="new";st.topic="";render()};
addEventListener("keydown",e=>{if(e.key==="/"&&document.activeElement!==$("#q")){e.preventDefault();$("#q").focus()}});
if(D.missing.length)$("#foot").textContent="No sample yet: "+D.missing.join(", ");
render();
</script></html>`;
}
