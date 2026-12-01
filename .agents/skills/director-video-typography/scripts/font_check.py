"""Check declared Pillow text runs for base Unicode coverage and ink bounds."""
import argparse, json, pathlib, unicodedata
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

def main():
    p=argparse.ArgumentParser(description=__doc__,epilog='JSON: {"safe":[left,top,right,bottom],"runs":[{"text":"文字","font":"path.ttf","index":0,"px":48,"x":72,"y":80}]}; x/y anchor = left baseline.')
    p.add_argument('layout',type=pathlib.Path)
    a=p.parse_args()
    cfg=json.loads(a.layout.read_text(encoding='utf-8'));safe=cfg['safe'];cache={};results=[]
    draw=ImageDraw.Draw(Image.new('L',(1,1)))
    for run in cfg['runs']:
        fp=(a.layout.parent/run['font']).resolve();idx=run.get('index',0);key=(fp,idx)
        if key not in cache:
            with TTFont(fp,fontNumber=idx,lazy=True) as f:cache[key]=set(f.getBestCmap() or {})
        missing=['U+%04X %s'%(ord(c),c) for c in sorted(set(run['text'])) if not c.isspace() and unicodedata.category(c) not in ('Cf','Cc') and ord(c) not in cache[key]]
        font=ImageFont.truetype(str(fp),run['px'],index=idx)
        bbox=draw.textbbox((run['x'],run['y']),run['text'],font=font,anchor='ls')
        inside=bbox[0]>=safe[0] and bbox[1]>=safe[1] and bbox[2]<=safe[2] and bbox[3]<=safe[3]
        results.append({'text':run['text'],'missing':missing,'ink':bbox,'inside':inside})
    ok=bool(results) and all(not r['missing'] and r['inside'] for r in results)
    print(json.dumps({'ok':ok,'runs':results},ensure_ascii=False,indent=2))
    return 0 if ok else 1
if __name__=='__main__':raise SystemExit(main())
