// Original stylized dye advection. Supports layered cards, not physical 3D water.
function createCardInkFluid(canvas){

const W=480,H=270;canvas.width=W;canvas.height=H;
const gl=canvas.getContext('webgl2',{antialias:false,alpha:false,preserveDrawingBuffer:true});
if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw Error('WebGL2 float textures unavailable');
gl.getExtension('OES_texture_float_linear');
const vertex=`#version 300 es
out vec2 uv;
void main(){
 vec2 p = vec2(float((gl_VertexID << 1) & 2),float(gl_VertexID & 2));
 uv=p;
 gl_Position=vec4(p*2.-1.,0.,1.);
}`;
const header=`#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D src;uniform float t;
`;
const integration=`
vec2 eddy(vec2 p, vec2 center,float r,float strength){
 vec2 d=(p-center)*vec2(1.65,1.);
 return vec2(-d.y/1.65,d.x)*strength*exp(-dot(d,d)/r);
}
vec2 v(vec2 p,float time){
 float dy=p.y-.46;
 vec2 u=vec2(.143*exp(-dy*dy*9.)*(1.-.38*smoothstep(3.0,5.4,time)),
   .010+.018*sin(p.x*14.-time*.96)+.025*exp(-pow((p.x-.52)*9.,2.)));
 u+=eddy(p,vec2(.41+.069*time,.455+.037*sin(time*2.)),.024,2.08);
 u+=eddy(p,vec2(.33+.069*time,.565+.024*cos(time*2.)),.009,-2.05);
 u+=eddy(p,vec2(.48+.061*time,.395+.036*sin(time*1.7)),.007,-1.98);
 return u;
}
void main(){
 const float dt=1./48.;
 vec2 q=uv-v(uv,t)*dt*.5;
 vec2 back=uv-v(q,t-.5*dt)*dt;
 vec2 px=vec2(1./480.,1./270.);
 vec4 d=texture(src,back)*.924;
 d+=.019*(texture(src,back+vec2(px.x,0.))+texture(src,back-vec2(px.x,0.))+
 texture(src,back+vec2(0.,px.y))+texture(src,back-vec2(0.,px.y)));
 float on=smoothstep(.52,.69,t)*(1.-smoothstep(2.05,2.43,t));
 vec2 seed=vec2(.323 + .012*sin(t*7.4),.473+.030*sin(t*6.1)+.011*sin(t*19.));
 vec2 g=(uv-seed)*vec2(78.,47.);
 vec2 h=(uv-seed-vec2(-.006,.021))*vec2(54.,21.);
 float source=exp(-dot(g,g))*.40+exp(-dot(h,h))*.095;
 float edge=smoothstep(0.,.045,uv.x)*(1.-smoothstep(.93,1.,uv.x))*smoothstep(0.,.09,uv.y)*(1.-smoothstep(.88,1.,uv.y));
 color=vec4((d.r+source*on)*edge,0.,0.,1.);
}`;
const display=`
void main(){
 float raw=texture(src,uv).r;
 float ink=1.-exp(-3.7*raw);
 float fade=1.-smoothstep(3.55,5.76,t);
 color=vec4(ink*fade,0.,0.,1.);
}`;
function shader(type,source){let s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s}
function program(source){
 const p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(p,shader(gl.FRAGMENT_SHADER,header+source));gl.linkProgram(p); for (const s of gl.getAttachedShaders(p)) gl.deleteShader(s);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 return {p,time:gl.getUniformLocation(p,'t'),source:gl.getUniformLocation(p,'src')};
}
function target(){
 const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
 for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,W,H,0,gl.RGBA,gl.HALF_FLOAT,null);
 const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
 if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Incomplete fluid buffer');
 return {tex,fb};
}
const integrate=program(integration),output=program(display);
let a=target(),b=target(),index=0;
function render(prog,dst,time){
 gl.bindFramebuffer(gl.FRAMEBUFFER,dst?.fb??null);gl.viewport(0,0,W,H);gl.useProgram(prog.p);
 gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,a.tex);gl.uniform1i(prog.source,0);gl.uniform1f(prog.time,time);
 gl.drawArrays(gl.TRIANGLES,0,3);
}
const resetInk=()=>{index=0; for(const o of [a,b]){gl.bindFramebuffer(gl.FRAMEBUFFER,o.fb);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT)}};
const inkFrame=f=>{
 if(!Number.isSafeInteger(f)||f<0||f>=144)throw RangeError("Ink frame must be 0–143");
 if(f*2<index)resetInk();
 while(index<f*2){index++;render(integrate,b,index/48);[a,b]=[b,a]}
 render(output,null,f/24);
 const rgba=new Uint8Array(W*H*4);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
 const packed=new Uint8Array(W*H);
 for(let i=0;i<H;i++)for(let j=0;j<W;j++)packed[i*W+j]=rgba[((H-i-1)*W+j)*4];
 const err=gl.getError();if(err!==gl.NO_ERROR)throw Error('WebGL '+err);
 return packed;
};
const dispose=()=>{
 for(const x of [a,b]){gl.deleteTexture(x.tex);gl.deleteFramebuffer(x.fb);}
 gl.deleteProgram(integrate.p);gl.deleteProgram(output.p);
};
resetInk();
return Object.freeze({width:W,height:H,frames:144,fps:24,origin:[155,142],inkFrame,resetInk,dispose});
}
