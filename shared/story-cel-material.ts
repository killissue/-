// Interior material language for real 3D surfaces: deterministic UV texture
// plus an explicit stepped lighting ramp. No screen-space paint-over.
import * as T from "three";
export const celRoles=["plain","fur","fabric","wood","water","stone","metal"] as const;
export type CelRole=typeof celRoles[number];
export function createCelMaterialBank(){
 const gradient=new T.DataTexture(new Uint8Array([92,165,225,255]),4,1,T.RedFormat);
 gradient.minFilter=T.NearestFilter;gradient.magFilter=T.NearestFilter;gradient.generateMipmaps=false;gradient.needsUpdate=true;
 const textures=new Map<CelRole,T.DataTexture>();
 const n=128;const clamp=(x:number)=>Math.max(0,Math.min(255,Math.round(x)));
 function texture(role:CelRole){
  if(role==="plain")return null;
  const prior=textures.get(role);if(prior)return prior;
  const data=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const u=x/n,v=y/n,d=Math.abs(u-.25);let r=255,g=255,b=255;
   if(role==="fur"){
    // Warm tabby palette, chest/muzzle cream on the forward-facing patch;
    // broader bands deliberately survive reduced image sizes.
    const cream=Math.exp(-((d/.105)**2+((v-.43)/.18)**2));
    const stripe=(Math.sin(u*58+Math.sin(v*21)*1.4)>.62&&v>.59)||(Math.sin(v*33+Math.cos(u*22)*2)>.78&&d>.13);
    const mix=(a:number,c:number)=>a+(c-a)*cream*.89;
    r=mix(stripe?191:232,255);g=mix(stripe?113:170,235);b=mix(stripe?65:103,195);
   }else if(role==="fabric"){
    const warp=(x%6===0?-.09:0)+(y%6===0?-.07:0);
    const seam=(Math.abs(u-.22)<.007||Math.abs(u-.28)<.007)?-.19:0;
    const pocket=u>.18&&u<.32&&v>.40&&v<.54&&
      (Math.abs(u-.18)<.009||Math.abs(u-.32)<.009||Math.abs(v-.40)<.012)?-.22:0;
    r=g=b=255*(.96+warp+seam+pocket);
   }else if(role==="wood"){
    const grain=Math.sin(v*72+2*Math.sin(u*20)+.6*Math.sin(u*61)),thin=Math.abs(Math.sin(v*118+Math.sin(u*19)*2))<.09;
    r=g=b=255*(.92+.055*grain-(thin?.17:0));
    const seam=Math.abs(Math.sin(v*Math.PI*6))<.035;if(seam){r*=.75;g*=.74;b*=.69;}
   }else if(role==="water"){
    // Calm graphic water highlights, actual UV surface pattern.
    const w=Math.sin(v*57+Math.sin(u*16)*1.4),short=Math.cos(u*33+v*5)>.1;
    const glint=w>.91&&short,band=w<-.60;
    r=glint?255:band?185:224;g=glint?255:band?215:240;b=glint?255:band?232:251;
   }else if(role==="stone"){
    const a=Math.sin(u*21+v*8)+Math.sin(v*36-u*9),b0=Math.sin(u*93)*Math.sin(v*79);
    r=g=b=255*(.91+.035*a+.02*b0);
   }else{
    r=g=b=255*(.93+.045*Math.sin(u*155)+.02*Math.sin(u*46));
   }
   const i=(y*n+x)*4;data[i]=clamp(r);data[i+1]=clamp(g);data[i+2]=clamp(b);data[i+3]=255;
  }
  const tex=new T.DataTexture(data,n,n,T.RGBAFormat);tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;tex.needsUpdate=true;textures.set(role,tex);return tex;
 }
 return {material(color:string,role:CelRole="plain"){return new T.MeshToonMaterial({color,gradientMap:gradient,map:texture(role)});},
  dispose(){for(const t of textures.values())t.dispose();gradient.dispose();}
 };
}
