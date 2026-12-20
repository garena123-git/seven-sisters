/* Shared photo-style viewer for diary stills and the Visual Chronicle gallery.
 * Mobile: pinch zoom and drag pan. Desktop: wheel zoom and drag pan.
 */
(()=>{
  "use strict";
  const viewer=document.getElementById("image-viewer");
  const stage=document.getElementById("image-viewer-stage");
  const image=document.getElementById("image-viewer-image");
  const caption=document.getElementById("image-viewer-caption");
  const zoomLabel=document.getElementById("image-viewer-zoom");
  if(!viewer||!stage||!image||!caption||!zoomLabel)return;

  const closeButton=document.getElementById("image-viewer-close");
  const zoomInButton=document.getElementById("image-viewer-zoom-in");
  const zoomOutButton=document.getElementById("image-viewer-zoom-out");
  const resetButton=document.getElementById("image-viewer-reset");
  const MIN_SCALE=1,MAX_SCALE=6;
  let scale=1,offsetX=0,offsetY=0,previousFocus=null;
  const pointers=new Map();
  let gesture=null;

  const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
  const stageRect=()=>stage.getBoundingClientRect();
  const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  function constrain(){
    const rect=stageRect();
    const maxX=Math.max(0,(image.clientWidth*scale-rect.width)/2);
    const maxY=Math.max(0,(image.clientHeight*scale-rect.height)/2);
    offsetX=clamp(offsetX,-maxX,maxX);
    offsetY=clamp(offsetY,-maxY,maxY);
    if(scale<=1.001){offsetX=0;offsetY=0;scale=1;}
  }
  function paint(){
    constrain();
    image.style.transform="translate3d("+offsetX+"px,"+offsetY+"px,0) scale("+scale+")";
    zoomLabel.textContent=Math.round(scale*100)+"%";
    stage.classList.toggle("is-dragging",!!gesture&&gesture.kind==="pan");
  }
  function zoomAt(nextScale,x,y){
    const rect=stageRect(),centerX=rect.left+rect.width/2,centerY=rect.top+rect.height/2;
    nextScale=clamp(nextScale,MIN_SCALE,MAX_SCALE);
    const contentX=(x-centerX-offsetX)/scale;
    const contentY=(y-centerY-offsetY)/scale;
    offsetX=x-centerX-contentX*nextScale;
    offsetY=y-centerY-contentY*nextScale;
    scale=nextScale;
    paint();
  }
  function zoomCenter(factor){
    const rect=stageRect();
    zoomAt(scale*factor,rect.left+rect.width/2,rect.top+rect.height/2);
  }
  function reset(){
    scale=1;offsetX=0;offsetY=0;gesture=null;pointers.clear();paint();
  }
  function open(button){
    const src=button.getAttribute("data-viewer-src");
    if(!src)return;
    previousFocus=document.activeElement;
    image.onload=()=>{reset();};
    image.src=src;
    image.alt=button.getAttribute("data-viewer-alt")||"拡大画像";
    caption.textContent="ピンチで拡大・縮小／ドラッグで移動 · ダブルタップで拡大";
    viewer.hidden=false;
    viewer.setAttribute("aria-hidden","false");
    document.body.style.overflow="hidden";
    reset();
    closeButton?.focus({preventScroll:true});
  }
  function close(){
    viewer.hidden=true;
    viewer.setAttribute("aria-hidden","true");
    document.body.style.overflow="";
    image.removeAttribute("src");
    reset();
    if(previousFocus&&typeof previousFocus.focus==="function")previousFocus.focus({preventScroll:true});
  }
  function currentPair(){
    const values=[...pointers.values()];
    return values.length>=2?[values[0],values[1]]:null;
  }
  function beginGesture(){
    const pair=currentPair();
    if(pair){
      const mid=midpoint(pair[0],pair[1]),rect=stageRect();
      const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
      gesture={
        kind:"pinch",
        startDistance:Math.max(1,distance(pair[0],pair[1])),
        startScale:scale,
        contentX:(mid.x-cx-offsetX)/scale,
        contentY:(mid.y-cy-offsetY)/scale
      };
    }else if(pointers.size===1){
      const point=[...pointers.values()][0];
      gesture={kind:scale>1?"pan":"idle",startX:point.x,startY:point.y,startOffsetX:offsetX,startOffsetY:offsetY};
    }else gesture=null;
    paint();
  }
  stage.addEventListener("pointerdown",event=>{
    if(event.pointerType==="mouse"&&event.button!==0)return;
    event.preventDefault();
    try{stage.setPointerCapture(event.pointerId);}catch(_){}
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY,type:event.pointerType});
    beginGesture();
  });
  stage.addEventListener("pointermove",event=>{
    if(!pointers.has(event.pointerId))return;
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY,type:event.pointerType});
    if(gesture?.kind==="pinch"){
      const pair=currentPair();
      if(!pair)return;
      const mid=midpoint(pair[0],pair[1]),rect=stageRect();
      const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
      scale=clamp(gesture.startScale*distance(pair[0],pair[1])/gesture.startDistance,MIN_SCALE,MAX_SCALE);
      offsetX=mid.x-cx-gesture.contentX*scale;
      offsetY=mid.y-cy-gesture.contentY*scale;
      paint();
    }else if(gesture?.kind==="pan"){
      const point=pointers.get(event.pointerId);
      offsetX=gesture.startOffsetX+point.x-gesture.startX;
      offsetY=gesture.startOffsetY+point.y-gesture.startY;
      paint();
    }
  });
  function endPointer(event){
    if(!pointers.has(event.pointerId))return;
    pointers.delete(event.pointerId);
    if(pointers.size)beginGesture();
    else{gesture=null;paint();}
  }
  stage.addEventListener("pointerup",endPointer);
  stage.addEventListener("pointercancel",endPointer);
  stage.addEventListener("lostpointercapture",endPointer);
  stage.addEventListener("wheel",event=>{
    event.preventDefault();
    zoomAt(scale*(event.deltaY<0?1.18:1/1.18),event.clientX,event.clientY);
  },{passive:false});
  stage.addEventListener("dblclick",event=>{
    event.preventDefault();
    const rect=stageRect();
    zoomAt(scale>1?1:2.5,event.clientX||rect.left+rect.width/2,event.clientY||rect.top+rect.height/2);
  });
  zoomInButton?.addEventListener("click",()=>zoomCenter(1.35));
  zoomOutButton?.addEventListener("click",()=>zoomCenter(1/1.35));
  resetButton?.addEventListener("click",reset);
  closeButton?.addEventListener("click",close);
  viewer.addEventListener("click",event=>{if(event.target===viewer)close();});
  document.addEventListener("click",event=>{
    const button=event.target.closest("[data-viewer-src]");
    if(button){event.preventDefault();open(button);}
  });
  document.addEventListener("keydown",event=>{
    if(viewer.hidden)return;
    if(event.key==="Escape"){event.preventDefault();close();}
    else if(event.key==="+"||event.key==="="){event.preventDefault();zoomCenter(1.25);}
    else if(event.key==="-"){event.preventDefault();zoomCenter(1/1.25);}
    else if(event.key==="0"){event.preventDefault();reset();}
  });
  window.addEventListener("resize",()=>{if(!viewer.hidden)paint();});
})();
