export type Result={blob:Blob;name:string;detail?:string;editable?:'text'|'captions'};
export type Values=Record<string,string>;
export function regions(text:string){
  return text.trim()?text.trim().split(/\r?\n/).map((line,index)=>{
    const parts=line.split(',').map(v=>v.trim());
    if(parts.length!==4||parts.some(s=>!s))throw new Error('Enter four percentages in region '+(index+1)+'.');
    const [x,y,w,h]=parts.map(Number);
    if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x+w>100||y+h>100)throw new Error('Region '+(index+1)+' must fit inside the image (0–100%).');
    return {x,y,w,h};
  }):[];
}
