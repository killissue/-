// Original demo. A fixed seed keeps the paper fibers attached to the paper.
float paperHash(float x) { return fract(sin(x*127.17+81.93)*43758.5453); }
float paperNoise(float x) {
  float i=floor(x), f=fract(x);
  return mix(paperHash(i),paperHash(i+1.0),f*f*(3.0-2.0*f));
}
float paperEdge(float y,float extent,float amp,float density) {
  float coarse=paperNoise(y*density+2.4)-0.5;
  float fiber=paperNoise(y*density*4.6+29.2)-0.5;
  return extent + amp*(1.30*coarse+0.34*fiber);
}
#pragma glslify: export(paperEdge)
