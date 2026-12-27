import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
const temp=await mkdtemp(join(tmpdir(),'forma-aura-build-')),dir=join(temp,'bundle');
let server,browser;
try {
 const run=()=>spawnSync(process.execPath,['integrations/aura-clash-ui/build.mjs',dir],{encoding:'utf8'});
 const result=run(); assert.equal(result.status,0,result.stderr);
 const bundle=await readFile(join(dir,'aura-clash.js'));
 assert.equal(JSON.parse(result.stdout).bytes,bundle.length);
 assert.ok((await readFile(join(dir,'LICENSE'),'utf8')).includes('Justin Finkelman'));
 assert.notEqual(run().status,0);
 assert.deepEqual(await readFile(join(dir,'aura-clash.js')),bundle);
 const pageHtml='<html><aura-button>Test</aura-button><script type="module" src="/aura-clash.js"></script></html>';
 server=createServer((req,res)=>{
   if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end(pageHtml);}
   else if(req.url==='/aura-clash.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(bundle);}
   else{res.writeHead(404);res.end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 browser=await chromium.launch({executablePath:process.env.AURA_TEST_BROWSER||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.waitForFunction(()=>!!customElements.get('aura-button')&&!!document.querySelector('aura-button').shadowRoot);
 assert.equal(await page.evaluate(()=>!!document.createElement('canvas').getContext('webgl2')),true);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({ok:true,bundleBytes:bundle.length,customPage:true,webgl2:true,refusesExistingDirectory:true}));
}finally{await browser?.close();server?.close();await rm(temp,{recursive:true,force:true});}
