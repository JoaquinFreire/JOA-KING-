const $=s=>document.querySelector(s);
const map={google:"GoogleImageClient",bing:"BingImageClient",ddg:"DuckduckgoImageClient",yahoo:"YahooImageClient",yandex:"YandexImageClient",sogou:"SogouImageClient"};
$("#form").addEventListener("submit",async e=>{
 e.preventDefault();const q=$("#q").value.trim();const adult=$("#adult").checked;
 let sources=adult?["GelbooruImageClient","DanbooruImageClient","YandeImageClient"]:Object.entries(map).filter(([k])=>$("#"+k).checked).map(([,v])=>v);
 if(!sources.length){$("#status").textContent="Selecciona al menos un motor.";return}
 $("#go").disabled=true;$("#results").replaceChildren();$("#status").textContent="Buscando en "+sources.length+" motores. Puede tardar un poco...";
 try{
  const r=await fetch("/api/search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({query:q,limit:Number($("#limit").value),sources,adult_mode:adult,confirm_adult:$("#adult").checked})});
  const d=await r.json();if(!r.ok)throw new Error(d.detail||"Error de búsqueda");
  $("#status").textContent=`${d.count} imágenes encontradas. Motores: ${d.sources.join(", ")}`;
  d.results.forEach(item=>$("#results").append(card(item)));
 }catch(err){$("#status").textContent=err.message}
 finally{$("#go").disabled=false}
});
function card(item){
 const el=document.createElement("article");el.className="card";
 const img=document.createElement("img");img.src=item.image;img.loading="lazy";img.referrerPolicy="no-referrer";img.alt=item.title;img.onerror=()=>{img.style.display="none"};
 const meta=document.createElement("div");meta.className="meta";
 const title=document.createElement("div");title.className="title";title.textContent=item.title;
 const source=document.createElement("div");source.className="source";source.textContent=item.source;
 const actions=document.createElement("div");actions.className="actions";
 const origin=document.createElement("a");origin.href=item.page;origin.target="_blank";origin.rel="noopener noreferrer";origin.textContent="Abrir origen";
 const dl=document.createElement("button");dl.textContent="Descargar";dl.onclick=async()=>{dl.disabled=true;dl.textContent="...";try{const r=await fetch("/api/download",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:item.image})});const d=await r.json();if(!r.ok)throw new Error(d.detail);const a=document.createElement("a");a.href=d.url;a.download=d.filename;a.click();dl.textContent="Descargada"}catch(e){alert(e.message);dl.textContent="Reintentar"}finally{dl.disabled=false}};
 actions.append(origin,dl);meta.append(title,source,actions);el.append(img,meta);return el;
}
