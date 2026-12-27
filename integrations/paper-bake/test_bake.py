"""Validate the actual per-card cache, not synthetic screenshots."""
import json, hashlib, sys
from pathlib import Path
import numpy as np
from PIL import Image
p=Path(sys.argv[1]);m=json.loads((p/"manifest.json").read_text())
assert m["schema"]=="forma-paper-bake/v1"
assert m["legacyPrintFxSha256"]=="e9eaae193f8159cf55801ddfd42d8ee38253f3dc2cc4d5144fb2fd7659b6ea9d"
assert len(m["cards"])==3
for c in m["cards"]:
 src=p/(c["id"]+"-base.png");baked=p/(c["id"]+".png")
 sha=lambda x:hashlib.sha256(x.read_bytes()).hexdigest()
 assert sha(src)==c["baseSha256"] and sha(baked)==c["bakedSha256"]
 a=np.asarray(Image.open(src).convert("RGBA"));b=np.asarray(Image.open(baked).convert("RGBA"))
 assert a.shape==b.shape and np.array_equal(a[:,:,3],b[:,:,3])
 assert np.array_equal(a[a[:,:,3]==0],b[b[:,:,3]==0])
 assert c["alphaChanges"]==c["offChanges"]==c["repeatChanges"]==0
 assert c["changedRgb"]>0 and len(c["cacheKey"])==64 and c["alreadyBaked"]
 assert (c["feetY"] is not None)==c["footBandEnabled"]==(c["bandChanges"]>0)
 print(c["id"],"alpha identical, cache hash valid, independent effect channels PASS")
