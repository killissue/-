const fs=require('node:fs'),glslify=require('glslify');
const shader=glslify.file(require('node:path').resolve('src/tear.frag'));
if (shader.includes('#pragma glslify') || !shader.includes('#define GLSLIFY')) throw Error('GLSL did not bundle');
fs.writeFileSync('demo.html',fs.readFileSync('template.html','utf8').replace('/*__FRAGMENT__*/',()=>JSON.stringify(shader).replace(/</g,'\\u003c')));
