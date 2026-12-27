"""Small opt-in entry point for vendored Cinetic tools; no dependency installs."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import shutil
import tempfile
import struct

ROOT=Path(__file__).resolve().parent
UP=ROOT/'upstream'
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()

def probe(kind):
    manifest=json.loads((ROOT/'UPSTREAM.json').read_text(encoding='utf-8'))
    verified=all((UP/f['path']).is_file() and sha(UP/f['path'])==f['sha256'] for f in manifest['files'])
    if not verified: raise ValueError('Vendored Cinetic source verification failed')
    result={'schema':'forma-cinetic-probe/v1','capability':kind,'ready':True,'upstreamCommit':manifest['commit'],'filesVerified':len(manifest['files'])}
    if kind=='studio':
        guide=ROOT.parents[1]/'.agents/skills/cinetic-forma/SKILL.md'
        if not guide.is_file(): raise ValueError('Forma skill entry point missing')
        result.update(kind='human-or-agent-guidance',executesVideo=False)
    if kind in ('fx','review'):
        import numpy
        result['numpy']=numpy.__version__
    if kind=='fx':
        import cv2
        result['opencv']=cv2.__version__
    if kind=='review':
        for name in ('ffmpeg','ffprobe'):
            if not shutil.which(name): raise ValueError(name+' is missing')
        result['entrypoint']='scripts/scene-review.mjs --cinetic'
    return result

def render(a):
    readiness=probe('fx')
    import cv2
    import numpy as np
    sys.path.insert(0,str(UP/'scripts'))
    import fx
    def load(path):
        p=Path(path)
        if p.stat().st_size>16*1024*1024: raise ValueError('PNG too large')
        raw=p.read_bytes()
        if raw[:8]!=b'\x89PNG\r\n\x1a\n' or raw[12:16]!=b'IHDR': raise ValueError('PNG required')
        w,h=struct.unpack('>II',raw[16:24])
        if not 16<=w<=1920 or not 16<=h<=1080 or raw[24]!=8 or raw[25]!=2: raise ValueError('Use 8-bit opaque RGB PNG <=1920x1080')
        pix=cv2.imdecode(np.frombuffer(raw,dtype=np.uint8),cv2.IMREAD_UNCHANGED)
        if pix is None or pix.shape!=(h,w,3): raise ValueError('Invalid RGB PNG')
        return cv2.cvtColor(pix,cv2.COLOR_BGR2RGB)
    if not 2<=a.frames<=180: raise ValueError('frames must be 2..180')
    one,two=load(a.before),load(a.after)
    if one.shape!=two.shape: raise ValueError('Use equal dimensions')
    if one.shape[0]*one.shape[1]*a.frames>150_000_000: raise ValueError('Frame budget exceeded')
    out=Path(a.output).absolute()
    parent=out.parent.resolve(strict=True)
    repo=ROOT.parents[1]
    if parent.is_relative_to(repo) and parent.relative_to(repo).parts[:1] not in [('work',),('deliverables',)]: raise ValueError('Output must be new directory in work/deliverables or outside repo')
    if out.exists() or out.is_symlink(): raise ValueError('Destination exists')
    # All input data passed as arrays. Only these vetted fixed effect calls.
    def frame(t):
        if a.effect=='coarse-cut': return fx.coarse_cut(one,two,t,cell=min(32,max(one.shape[:2])))
        return fx.split(one,two,t,axis='x',pivot=.5,bend=.24,roll=.56)
    first,middle,last=frame(0),frame(.5),frame(1)
    if not np.array_equal(first,one) or not np.array_equal(last,two): raise ValueError('Endpoint invariant failed')
    if not np.array_equal(middle,frame(.5)): raise ValueError('Determinism invariant failed')
    stage=Path(tempfile.mkdtemp(prefix='cinetic-fx-',dir=parent))
    try:
        hashes=[]
        for i in range(a.frames):
            result=frame(i/(a.frames-1))
            filename=stage/f'frame-{i:04d}.png'
            if not cv2.imwrite(str(filename),cv2.cvtColor(result,cv2.COLOR_RGB2BGR)): raise ValueError('PNG write failed')
            if not np.array_equal(cv2.cvtColor(cv2.imread(str(filename)),cv2.COLOR_BGR2RGB),result): raise ValueError('PNG decode mismatch')
            hashes.append(sha(filename))
        receipt={'schema':'forma-cinetic-fx-receipt/v1','ok':True,'effect':a.effect,'frames':a.frames,'width':one.shape[1],'height':one.shape[0],'endpointPixelsExact':True,'repeatedTimeExact':True,'inputHashes':[sha(Path(a.before)),sha(Path(a.after))],'frameHashes':hashes,'engine':readiness}
        (stage/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
        # Never replace a populated output or symlink; fail closed if one appears.
        out.mkdir()
        for p in sorted(stage.iterdir()): shutil.move(str(p),str(out/p.name))
    finally: shutil.rmtree(stage,ignore_errors=True)
    return receipt

def main():
    ap=argparse.ArgumentParser()
    sub=ap.add_subparsers(dest='command',required=True)
    p=sub.add_parser('probe');p.add_argument('kind',choices=['studio','fx','review'])
    r=sub.add_parser('render')
    r.add_argument('--before',required=True);r.add_argument('--after',required=True)
    r.add_argument('--effect',required=True,choices=['coarse-cut','split'])
    r.add_argument('--frames',type=int,default=48);r.add_argument('--output',required=True)
    a=ap.parse_args()
    try:
        result=probe(a.kind) if a.command=='probe' else render(a)
        print(json.dumps(result,ensure_ascii=False))
    except Exception as e:
        print(json.dumps({'ok':False,'ready':False,'error':str(e)},ensure_ascii=False))
        return 1
    return 0
if __name__=='__main__': sys.exit(main())
