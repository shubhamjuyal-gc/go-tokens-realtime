const baseSize=expanded=>expanded ? {width:1040,height:842,max:1.75} : {width:168,height:121,max:3};
const edges=new Set(['n','s','e','w','ne','nw','se','sw']);
export function boundsFor(area, expanded, saved) {
  const base=baseSize(expanded);
  const requested=Number.isFinite(saved?.width) && saved.width>0 ? saved.width/base.width : 1;
  const max=Math.min(base.max,(area.width-4)/base.width,(area.height-4)/base.height);
  const scale=Math.min(max,Math.max(.8,requested));
  const width=Math.round(base.width*scale),height=Math.round(base.height*scale);
  const right=area.x+area.width-width-2, bottom=area.y+area.height-height-2;
  const x=Number.isFinite(saved?.x)?Math.max(area.x+2,Math.min(right,Math.round(saved.x))):right;
  const y=Number.isFinite(saved?.y)?Math.max(area.y+2,Math.min(bottom,Math.round(saved.y))):bottom;
  return {x,y,width,height};
}
export function resizeBounds(initial,edge,dx,dy,area,expanded){
  if(!edges.has(edge) || !Number.isFinite(dx) || !Number.isFinite(dy))return initial;
  const horizontal=edge.includes('w') || edge.includes('e');
  const vertical=edge.includes('n') || edge.includes('s');
  const dw=edge.includes('w') ? -dx : dx,dh=edge.includes('n') ? -dy : dy;
  const factor=horizontal && vertical
    ? 1+(dw*initial.width+dh*initial.height)/(initial.width**2+initial.height**2)
    : horizontal ? 1+dw/initial.width : 1+dh/initial.height;
  // Edges without an axis keep its bottom/right anchor, so growth stays on screen.
  const fromLeft=edge.includes('e'),fromTop=edge.includes('s');
  const anchorX=fromLeft?initial.x:initial.x+initial.width;
  const anchorY=fromTop?initial.y:initial.y+initial.height;
  const base=baseSize(expanded);
  const maxWidth=fromLeft?area.x+area.width-2-anchorX:anchorX-area.x-2;
  const maxHeight=fromTop?area.y+area.height-2-anchorY:anchorY-area.y-2;
  const max=Math.min(base.max*base.width/initial.width,maxWidth/initial.width,maxHeight/initial.height);
  const scale=Math.min(max,Math.max(.8*base.width/initial.width,factor));
  const width=Math.round(initial.width*scale),height=Math.round(initial.height*scale);
  return {x:fromLeft?anchorX:anchorX-width,y:fromTop?anchorY:anchorY-height,width,height};
}
export function containsPointer(bounds, point) {
  return point.x>=bounds.x && point.x<bounds.x+bounds.width &&
    point.y>=bounds.y && point.y<bounds.y+bounds.height;
}
