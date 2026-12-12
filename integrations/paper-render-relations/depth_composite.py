"""Optional camera-space compositing for RGBA paper cutouts."""
from PIL import Image

def depth_group(stage_size, placed, keys):
    # NumPy is needed only by this offline path; no dependency for legacy shots.
    import numpy as np

    tiles = []
    W, H = stage_size
    for key in sorted(keys):
        layer = placed[key]
        image, depth = layer.image, layer.depth
        if image.mode != "RGBA" or depth.mode != "F" or image.size != depth.size:
            raise ValueError(f"Invalid RGBA/F depth pair: {key}")
        x,y = layer.xy
        l,t,r,b = max(0,x),max(0,y),min(W,x+image.width),min(H,y+image.height)
        if l < r and t < b:
            tiles.append((key, layer, l,t,r,b))
    if not tiles:
        return None
    left,top,right,bottom = (min(q[i] for q in tiles) if i<4 else max(q[i] for q in tiles) for i in range(2,6))
    w = right-left
    out = Image.new("RGBA",(w,bottom-top))
    # Keep sort/alpha scratch bounded by a band, not an entire stack of full frames.
    for y0 in range(top,bottom,48):
        y1 = min(y0+48,bottom)
        active = [q for q in tiles if q[3]<y1 and q[5]>y0]
        if not active:
            continue
        rgba = np.zeros((len(active),y1-y0,w,4),np.uint8)
        z = np.full(rgba.shape[:-1],-np.inf,np.float32)
        for i,(key,layer,l,t,r,b) in enumerate(active):
            x,y = layer.xy
            t,b = max(t,y0),min(b,y1)
            rect = (l-x,t-y,r-x,b-y)
            color = np.asarray(layer.image.crop(rect))
            depth = np.asarray(layer.depth.crop(rect))
            coverage = color[...,3]>0
            if not np.all(np.isfinite(depth[coverage])):
                raise ValueError(f"Visible pixel without finite camera depth: {key}")
            rgba[i,t-y0:b-y0,l-left:r-left] = color
            # Nearest is smaller. Negation lets stable ascending sort draw far first.
            z[i,t-y0:b-y0,l-left:r-left] = np.where(coverage,-depth,-np.inf)
        order = np.argsort(z,axis=0,kind="stable")
        acc = np.zeros(rgba.shape[1:],np.float32)
        for inds in order:
            src = np.take_along_axis(rgba,inds[None,...,None],axis=0)[0].astype(np.float32)/255
            a = src[...,3:]
            acc[...,:3] *= 1-a
            acc[...,:3] += src[...,:3]*a
            acc[...,3:] *= 1-a
            acc[...,3:] += a
        denom = acc[...,3:]
        np.divide(acc[...,:3],denom,out=acc[...,:3],where=denom>0)
        out.paste(Image.fromarray(np.rint(acc*255).clip(0,255).astype(np.uint8)), (0,y0-top))
    return out,(left,top)

def pair_depth(a,b,size,viewport):
    """Frozen front/occlusion assertions inspect the same depths and alpha as the draw."""
    import numpy as np

    left,top,right,bottom = viewport or (0,0,*size)
    x = max(0,left,a.xy[0],b.xy[0])
    y = max(0,top,a.xy[1],b.xy[1])
    u = min(size[0],right,a.xy[0]+a.image.width,b.xy[0]+b.image.width)
    v = min(size[1],bottom,a.xy[1]+a.image.height,b.xy[1]+b.image.height)
    if x>=u or y>=v:
        return False,False
    def pair(layer):
        i,j=layer.xy
        box=(x-i,y-j,u-i,v-j)
        return np.asarray(layer.image.getchannel("A").crop(box)),np.asarray(layer.depth.crop(box))
    a_alpha,a_z=pair(a)
    b_alpha,b_z=pair(b)
    cover=(a_alpha>0)&(b_alpha>0)
    # Equal depth is ambiguous for a declared strict relationship.
    return bool(np.any(cover)), bool(np.any(a_z[cover]>=b_z[cover]))

def projected_depth(size, triangles):
    """Rasterize projected triangles: (local pixel x, y, camera NDC depth) vertices.

    Projection and clipping are the caller's responsibility. For perspective meshes,
    use post-divide NDC Z, not linear world distance. Integer X/Y are pixel edges.
    """
    import numpy as np

    w,h = size
    target = np.full((h,w),np.inf,np.float32)
    for vertices in triangles:
        p = np.asarray(vertices,dtype=np.float64)
        if p.shape!=(3,3) or not np.isfinite(p).all():
            raise ValueError("Expected three finite projected vertices")
        if np.any(np.abs(p[:,2])>1+1e-7):
            raise ValueError("Clip projected triangles to the camera before rasterizing")
        l,t = np.clip(np.floor(p.min(0)[:2]),(0,0),(w,h)).astype(int)
        r,b = np.clip(np.ceil(p.max(0)[:2]),(0,0),(w,h)).astype(int)
        if l>=r or t>=b:
            continue
        a,u,v=p[0],p[1]-p[0],p[2]-p[0]
        det=u[0]*v[1]-u[1]*v[0]
        if abs(det)<1e-10:
            continue
        y,x=np.ogrid[t:b,l:r]
        x,y=x+.5-a[0],y+.5-a[1]
        b1=(x*v[1]-y*v[0])/det
        b2=(u[0]*y-u[1]*x)/det
        inside=(b1>=-1e-9)&(b2>=-1e-9)&(b1+b2<=1+1e-9)
        cmap=target[t:b,l:r]
        np.minimum(cmap,a[2]+b1*u[2]+b2*v[2],out=cmap,where=inside)
    return Image.fromarray(target)
