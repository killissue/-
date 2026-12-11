"""Optional paper-card effects. Existing Layer and render defaults are unchanged."""
from dataclasses import dataclass
from functools import lru_cache
from math import isfinite
from pathlib import Path
from zlib import decompress
from PIL import Image

_SIZE=(240,135)
_COUNT=144
_STRIDE=_SIZE[0]*_SIZE[1]

@lru_cache(maxsize=1)
def _alpha():
    src=Path(__file__).with_name("card-effects")/"fluid-ink-240x135-24fps.alpha.zlib"
    data=decompress(src.read_bytes())
    if len(data)!=_COUNT*_STRIDE:
        raise ValueError("Invalid bundled card ink density length")
    return data

@dataclass(frozen=True)
class FluidInk:
    """Place a finite 6 s burst using the graph's 'source' anchor, never direct Z offsets."""
    object_id: str
    start_frame: int = 0
    width: int = 480
    opacity: float = 0.92
    color: tuple = (36,60,52)

    def __post_init__(self):
        if (not isinstance(self.object_id,str) or not self.object_id.strip()
                or type(self.start_frame) is not int or self.start_frame<0
                or type(self.width) is not int or not 32<=self.width<=1920
                or not isinstance(self.opacity,(int,float)) or not isfinite(self.opacity) or not 0<=self.opacity<=1
                or len(self.color)!=3 or any(type(c) is not int or not 0<=c<=255 for c in self.color)):
            raise ValueError("Invalid card ink parameters")

    def pixels(self, local_frame, fps):
        rel=local_frame-self.start_frame
        frame=int(rel*24/fps) if rel>=0 else -1
        size=(self.width,round(self.width*9/16))
        if not 0<=frame<_COUNT:
            return None, (round(size[0]*155/480),round(size[1]*142/270))
        data=_alpha()
        mask=Image.frombytes("L",_SIZE,data[frame*_STRIDE:(frame+1)*_STRIDE])
        mask=mask.resize(size,Image.Resampling.BICUBIC).point(lambda v:round(v*self.opacity))
        ink=Image.new("RGBA",size,self.color);ink.putalpha(mask)
        return ink,(round(size[0]*155/480),round(size[1]*142/270))
