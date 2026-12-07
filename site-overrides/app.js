(() => {
  'use strict';
  const C=window.MAP_CONFIG, $=id=>document.getElementById(id);
  if(!C){$('map-error').hidden=false;$('map-error').textContent='圖資尚未準備完成，請稍後重新開啟。';return;}
  const viewport=$('viewport'), keys=['aerial','google','nlsc2024','parcels'];
  const layerState=Object.fromEntries(keys.map(k=>[k,{...C.defaults[k]}]));
  const canvases=Object.fromEntries(keys.map(k=>[k,$(k+'-canvas')]));
  const contexts=Object.fromEntries(keys.map(k=>[k,canvases[k].getContext('2d')]));
  const webpTiles=new Set(C.webpTiles||[]);
  const tileSets=Object.fromEntries(Object.entries(C.levels).map(([k,v])=>[k,new Set(v.tiles)]));
  const camera={scale:1,x:0,y:0}, cache=new Map(), pointers=new Map();
  let annotation=null;
  const alignmentControllers={};
  const parcelSources={pdf:'assets/parcels-pdf.png?v=pdf-v7',original:C.parcelImage};
  const parcelSourceKey='tiaohe-parcel-source-panorama-v2:'+C.bounds.join(',');
  let parcelSource='original';
  try{const saved=localStorage.getItem(parcelSourceKey);if(Object.hasOwn(parcelSources,saved))parcelSource=saved;}catch{}
  let width=0,height=0,dpr=1,fitScale=1,scheduled=false,tick=0,firstResize=true;
  const images={};let pending=0,failedVisible=false;
  function imageAsset(name,path){
    if(images[name])return images[name];
    const r={image:new Image(),ready:false,failed:false};images[name]=r;
    r.image.onload=()=>{r.ready=true;requestDraw();};r.image.onerror=()=>{r.failed=true;requestDraw();};r.image.src=path;return r;
  }
  function getTile(level,key){
    const id=level+'/'+key;
    if(cache.has(id)){const r=cache.get(id);r.used=tick;return r;}
    const r={image:new Image(),ready:false,failed:false,used:tick};cache.set(id,r);
    r.image.onload=()=>{r.ready=true;requestDraw();};r.image.onerror=()=>{r.failed=true;requestDraw();};
    const tilePath=(C.tilePathPrefix?C.tilePathPrefix+level+'_'+key:'data/aerial_files/'+level+'/'+key)+(webpTiles.has(id)?'.webp':'.jpg')+(C.version?'?v='+encodeURIComponent(C.version):'');r.image.src=tilePath;
    if(cache.size>96){const old=[...cache.entries()].filter(([k,v])=>k!==id&&v.used<tick-1).sort((a,b)=>a[1].used-b[1].used);for(const [k,v] of old.slice(0,cache.size-96)){v.image.onload=null;v.image.onerror=null;if(!v.ready)v.image.src='';cache.delete(k);}}
    return r;
  }
  function requestDraw(){if(!scheduled){scheduled=true;requestAnimationFrame(draw);}}
  function clamp(){
    const sw=C.width*camera.scale,sh=C.height*camera.scale;
    camera.x=sw<width-48?(width-sw)/2:Math.min(24,Math.max(width-sw-24,camera.x));
    camera.y=sh<height-48?(height-sh)/2:Math.min(24,Math.max(height-sh-24,camera.y));
  }
  function fit(){camera.scale=fitScale;camera.x=(width-C.width*camera.scale)/2;camera.y=(height-C.height*camera.scale)/2;requestDraw();}
  function zoomTo(scale,x=width/2,y=height/2){
    const wx=(x-camera.x)/camera.scale,wy=(y-camera.y)/camera.scale;
    camera.scale=Math.min(2,Math.max(fitScale,scale));camera.x=x-wx*camera.scale;camera.y=y-wy*camera.scale;clamp();requestDraw();
  }
  function resize(){
    const rect=viewport.getBoundingClientRect(),oldFit=fitScale,wasFit=Math.abs(camera.scale-oldFit)<1e-6;
    const centerX=(width/2-camera.x)/camera.scale,centerY=(height/2-camera.y)/camera.scale;
    width=rect.width;height=rect.height;dpr=Math.min(window.devicePixelRatio||1,2);fitScale=Math.max(.001,Math.min((width-48)/C.width,(height-48)/C.height));
    for(const canvas of Object.values(canvases)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);}
    if(firstResize||wasFit){firstResize=false;fit();}else{camera.scale=Math.max(fitScale,camera.scale);camera.x=width/2-centerX*camera.scale;camera.y=height/2-centerY*camera.scale;clamp();requestDraw();}
  }
  function prepare(k){const ctx=contexts[k];ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvases[k].width,canvases[k].height);ctx.setTransform(dpr*camera.scale,0,0,dpr*camera.scale,dpr*camera.x,dpr*camera.y);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';return ctx;}
  function drawAerial(ctx){
    const overview=imageAsset('overview',C.overview);if(overview.ready)ctx.drawImage(overview.image,0,0,C.width,C.height);else if(overview.failed)failedVisible=true;
    const level=Math.max(0,Math.min(C.maxLevel,Math.ceil(C.maxLevel+Math.log2(camera.scale*dpr))));
    const meta=C.levels[level],fx=C.width/meta.width,fy=C.height/meta.height,T=C.tileSize;
    const x0=Math.max(0,Math.floor((-camera.x/camera.scale)/fx/T)),y0=Math.max(0,Math.floor((-camera.y/camera.scale)/fy/T));
    const x1=Math.min(Math.ceil(meta.width/T)-1,Math.floor(((width-camera.x)/camera.scale)/fx/T)),y1=Math.min(Math.ceil(meta.height/T)-1,Math.floor(((height-camera.y)/camera.scale)/fy/T));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const key=x+'_'+y,tw=Math.min(T,meta.width-x*T),th=Math.min(T,meta.height-y*T),dx=x*T*fx,dy=y*T*fy,dw=tw*fx,dh=th*fy;
      if(!tileSets[level].has(key)){ctx.fillStyle='#fff';ctx.fillRect(dx,dy,dw+.1,dh+.1);continue;}
      const r=getTile(level,key);if(r.ready)ctx.drawImage(r.image,dx,dy,dw+.04,dh+.04);else if(r.failed)failedVisible=true;else pending++;
    }
  }
  function draw(){
    scheduled=false;tick++;pending=0;failedVisible=false;
    for(const k of keys){const ctx=prepare(k),state=layerState[k];canvases[k].style.opacity=String(1-state.transparency/100);canvases[k].hidden=!state.enabled;if(!state.enabled||state.transparency===100)continue;ctx.save();ctx.beginPath();ctx.rect(0,0,C.width,C.height);ctx.clip();
      if(k==='aerial')drawAerial(ctx);else{const r=imageAsset(k==='parcels'?'parcels:'+parcelSource:k,k==='google'?C.googleImage:k==='nlsc2024'?C.nlsc2024Image:parcelSources[parcelSource]);if(r.ready){const adjustment=alignmentControllers[k].adjust;ctx.translate(C.width/2+adjustment.east/C.metersPerPixel,C.height/2-adjustment.north/C.metersPerPixel);ctx.rotate(adjustment.rotation*Math.PI/180);ctx.scale(adjustment.scale/100,adjustment.scale/100);const imageRect=k==='google'&&C.googleImageRect?C.googleImageRect:{x:0,y:0,width:C.width,height:C.height};ctx.drawImage(r.image,imageRect.x-C.width/2,imageRect.y-C.height/2,imageRect.width,imageRect.height);}else if(r.failed)failedVisible=true;else pending++;}ctx.restore();
    }
    annotation?.draw();
    $('loading-status').hidden=pending===0;$('map-error').hidden=!failedVisible;if(failedVisible)$('map-error').textContent='部分圖資未能載入，請重新整理此頁。';
    $('zoom-label').textContent=Math.abs(camera.scale-fitScale)<1e-5?'全圖':Math.round(camera.scale*100)+'%';
    $('google-credit').hidden=!layerState.google.enabled||layerState.google.transparency===100;
    $('nlsc2024-credit').hidden=!layerState.nlsc2024.enabled||layerState.nlsc2024.transparency===100;
    const target=100*C.metersPerPixel/camera.scale,power=10**Math.floor(Math.log10(target));let meters=power;for(const factor of [1,2,5])if(factor*power<=target)meters=factor*power;
    $('scale-text').textContent=meters>=1000?meters/1000+' 公里':meters+' 公尺';$('scale-bar').style.width=(meters/C.metersPerPixel*camera.scale)+'px';
    for(const controller of Object.values(alignmentControllers))controller.updateScale();
  }
  function syncControls(){for(const k of keys){$(k+'-toggle').checked=layerState[k].enabled;$(k+'-transparency').value=layerState[k].transparency;$(k+'-transparency').style.setProperty('--fill',layerState[k].transparency+'%');$(k+'-value').value=layerState[k].transparency+'%';$(k+'-value').textContent=layerState[k].transparency+'%';}const n=keys.filter(k=>layerState[k].enabled).length;$('enabled-count').textContent=n+' 個開啟';requestDraw();}
  for(const k of keys){$(k+'-toggle').addEventListener('change',e=>{layerState[k].enabled=e.target.checked;syncControls();});$(k+'-transparency').addEventListener('input',e=>{layerState[k].transparency=Number(e.target.value);syncControls();});}
  $('reset-layers').addEventListener('click',()=>{for(const k of keys)Object.assign(layerState[k],C.defaults[k]);syncControls();});
  $('fit-view').addEventListener('click',fit);$('zoom-in').addEventListener('click',()=>zoomTo(camera.scale*1.5));$('zoom-out').addEventListener('click',()=>zoomTo(camera.scale/1.5));$('native-view').addEventListener('click',()=>zoomTo(1));
  function local(e){const r=viewport.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};}
  viewport.addEventListener('wheel',e=>{e.preventDefault();const p=local(e);zoomTo(camera.scale*Math.exp(-Math.sign(e.deltaY)*.2),p.x,p.y);},{passive:false});
  viewport.addEventListener('dblclick',e=>{if(annotation?.isDrawing())return;const p=local(e);zoomTo(camera.scale*2,p.x,p.y);});
  viewport.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&![0,1,2].includes(e.button))return;viewport.focus({preventScroll:true});const p=local(e);if(annotation?.down(e,p))return;pointers.set(e.pointerId,p);viewport.setPointerCapture(e.pointerId);viewport.classList.add('dragging');});
  viewport.addEventListener('pointermove',e=>{const p=local(e);annotation?.move(e,p);if(!pointers.has(e.pointerId))return;const before=[...pointers.values()];const old=pointers.get(e.pointerId);pointers.set(e.pointerId,p);if(pointers.size===1){camera.x+=p.x-old.x;camera.y+=p.y-old.y;}else{const after=[...pointers.values()],mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2}),oldMid=mid(before[0],before[1]),newMid=mid(after[0],after[1]),dist=a=>Math.hypot(a[1].x-a[0].x,a[1].y-a[0].y),ratio=dist(after)/Math.max(1,dist(before)),wx=(oldMid.x-camera.x)/camera.scale,wy=(oldMid.y-camera.y)/camera.scale;camera.scale=Math.min(2,Math.max(fitScale,camera.scale*ratio));camera.x=newMid.x-wx*camera.scale;camera.y=newMid.y-wy*camera.scale;}clamp();requestDraw();});
  const end=e=>{annotation?.up(e,local(e),e.type==='pointercancel');pointers.delete(e.pointerId);if(!pointers.size)viewport.classList.remove('dragging');};for(const name of ['pointerup','pointercancel'])viewport.addEventListener(name,end);
  viewport.addEventListener('lostpointercapture',e=>{pointers.delete(e.pointerId);if(!pointers.size)viewport.classList.remove('dragging');});
  viewport.addEventListener('contextmenu',e=>{if(annotation?.isDrawing())e.preventDefault();});
  viewport.addEventListener('keydown',e=>{let handled=true;switch(e.key){case '+':case '=':zoomTo(camera.scale*1.5);break;case '-':zoomTo(camera.scale/1.5);break;case 'Home':fit();break;case 'ArrowLeft':camera.x+=40;break;case 'ArrowRight':camera.x-=40;break;case 'ArrowUp':camera.y+=40;break;case 'ArrowDown':camera.y-=40;break;default:handled=false;}if(handled){e.preventDefault();clamp();requestDraw();}});
  const dialog=$('info-dialog');$('open-info').addEventListener('click',()=>dialog.showModal());$('close-info').addEventListener('click',()=>dialog.close());dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  const compactLayout=window.matchMedia('(max-width:1100px)'),sidebar=$('sidebar'),layersBackdrop=$('layers-backdrop');
  function mobilePanel(open,{restoreFocus=false}={}){
    const show=Boolean(open&&compactLayout.matches);
    if(show){sidebar.scrollTop=0;$('tool-options').hidden=true;}
    sidebar.classList.toggle('open',show);layersBackdrop.hidden=!show;
    $('mobile-layers').setAttribute('aria-expanded',String(show));
    if(show){sidebar.setAttribute('role','dialog');sidebar.setAttribute('aria-modal','true');$('close-layers').focus({preventScroll:true});}
    else{sidebar.removeAttribute('role');sidebar.removeAttribute('aria-modal');if(restoreFocus&&compactLayout.matches)$('mobile-layers').focus({preventScroll:true});}
  }
  $('mobile-layers').addEventListener('click',()=>mobilePanel(!sidebar.classList.contains('open')));
  $('close-layers').addEventListener('click',()=>mobilePanel(false,{restoreFocus:true}));
  layersBackdrop.addEventListener('click',()=>mobilePanel(false,{restoreFocus:true}));
  document.addEventListener('map-close-layers',()=>mobilePanel(false));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open)mobilePanel(false,{restoreFocus:sidebar.classList.contains('open')});});
  sidebar.addEventListener('keydown',e=>{
    if(e.key!=='Tab'||!compactLayout.matches||!sidebar.classList.contains('open'))return;
    const items=[...sidebar.querySelectorAll('button,input,select,summary,a[href]')].filter(el=>!el.disabled&&el.getClientRects().length);
    if(!items.length)return;const first=items[0],last=items.at(-1);
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  });
  const updateLayoutBounds=()=>document.documentElement.style.setProperty('--map-controls-bottom',document.querySelector('.drawing-toolbar').getBoundingClientRect().bottom+'px');
  const chromeObserver=new ResizeObserver(updateLayoutBounds);chromeObserver.observe(document.querySelector('.header'));chromeObserver.observe(document.querySelector('.drawing-toolbar'));
  compactLayout.addEventListener('change',()=>{mobilePanel(false);updateLayoutBounds();});
  window.addEventListener('resize',updateLayoutBounds);window.visualViewport?.addEventListener('resize',updateLayoutBounds);updateLayoutBounds();
  $('google-map-link').href='https://www.google.com/maps/@'+C.center.lat+','+C.center.lng+',17z/data=!3m1!1e3';
  function syncParcelSource(){
    $('parcel-source').value=parcelSource;
    $('parcel-source-note').textContent=parcelSource==='pdf'?'PDF 原圖 · 去白底':'橘黃地界 · 紅色斜線標記';
    $('parcel-source-caption').textContent=parcelSource==='pdf'?'保留 PDF 原有黑線、地號與橘色標示；未涵蓋的區域留空。':'橘黃色地界與地號；紅色斜線對應 PDF 黃色標記範圍。';
    $('parcel-legend-line').style.background=parcelSource==='pdf'?'#303030':'#ffb82c';
    $('pdf-highlight-legend').hidden=false;$('pdf-highlight-label').textContent=parcelSource==='pdf'?'PDF 原有黃色標記':'PDF 標記地塊（紅色斜線）';$('pdf-highlight-swatch').style.background=parcelSource==='pdf'?'#f5b640':'repeating-linear-gradient(135deg,transparent 0 4px,#ff3b30 4px 6px,transparent 6px 10px)';requestDraw();
  }
  $('parcel-source').addEventListener('change',e=>{if(!Object.hasOwn(parcelSources,e.target.value))return;parcelSource=e.target.value;try{localStorage.setItem(parcelSourceKey,parcelSource);}catch{}layerState.parcels.enabled=true;syncParcelSource();syncControls();});
  for(const layer of ['google','nlsc2024','parcels'])alignmentControllers[layer]=window.createLayerAlignment({layer,prefix:layer==='google'?'':layer==='nlsc2024'?'nlsc-':'parcel-',rootId:layer+'-alignment',defaults:layer==='nlsc2024'?C.nlsc2024Alignment:window.MAP_ALIGNMENT_DEFAULTS?.[layer],bounds:C.bounds,metersPerPixel:C.metersPerPixel,getScale:()=>camera.scale,onChange:requestDraw,onNudge:()=>{layerState[layer].enabled=true;syncControls();}});
  annotation=window.createMapAnnotations({viewport,config:C,getCamera:()=>camera,getSize:()=>({width,height,dpr}),requestDraw});
  syncParcelSource();
  new ResizeObserver(resize).observe(viewport);syncControls();
})();
