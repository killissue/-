from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import sys
src=Path(sys.argv[1]);dst=Path(sys.argv[2]);dst.mkdir(parents=True,exist_ok=True)
regular="/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc";bold="/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
def font(size,strong=False):return ImageFont.truetype(bold if strong else regular,size)
W,H=1440,1920;paper="#f5f1e5";ink="#473b33";secondary="#84766a";divider="#d4cbb9"
im=Image.new("RGB",(W,H),paper);draw=ImageDraw.Draw(im)
draw.text((56,40),"纸 墨 居 民",font=font(66,True),fill=ink)
draw.text((59,123),"FORMA  /  CHARACTER STUDIES    01 — 04",font=font(19),fill=secondary)
draw.text((1383,52),"原创人物系列  ·  三渲二",font=font(24),fill=ink,anchor="ra")
draw.text((1383,96),"真实空间与骨骼  /  无全屏纹理遮罩",font=font(21),fill=secondary,anchor="ra")
draw.line((56,170,1384,170),fill=ink,width=2)
profiles=[
 ("moss","01","苔青","书店青年","长椭圆脸 · 修长外套","苔绿 / 暖黄 / 炭灰",["#728d83","#d6ad65","#514e4a","#e0b68d"]),
 ("amber","02","麦穗","园丁","圆脸 · 梨形工作服","麦黄 / 灰青 / 棕金",["#bd9656","#657975","#d9d0ab","#c99671"]),
 ("slate","03","钟伯","钟表匠","银灰头发 · 圆眼镜","灰紫 / 深棕 / 砂金",["#777480","#544a45","#c5ae87","#e4bd9a"]),
 ("coral","04","小枣","旅行者","短发 · 双带短外套","砖红 / 靛蓝 / 奶油",["#b86f60","#626d83","#ecd8ac","#e5bb99"]),
]
for i,(id,num,name,job,shape,palette,colors) in enumerate(profiles):
 y=188+i*418
 draw.text((56,y+15),num,font=font(23,True),fill=secondary)
 draw.text((56,y+52),name,font=font(44,True),fill=ink)
 draw.text((56,y+111),job,font=font(25),fill=ink)
 draw.text((56,y+174),shape,font=font(20),fill=secondary)
 draw.text((56,y+210),palette,font=font(19),fill=secondary)
 for j,c in enumerate(colors):
  draw.rounded_rectangle((56+j*41,y+267,90+j*41,y+301),radius=5,fill=c,outline="#a99b89",width=1)
 for j,(suffix,label) in enumerate([("0","正面"),("45","3/4 侧面"),("180","背面"),("face","表情与五官")]):
  x=310+j*270;pic=Image.open(src/f"{id}-{suffix}.png").convert("RGB")
  if suffix=="face":pic=pic.crop((355,120,925,720))
  else:pic=pic.crop((375,0,905,720))
  # Preserve actual native pixels; only crop and scale to fit the board.
  pic.thumbnail((246,332),Image.Resampling.LANCZOS)
  canvas=Image.new("RGB",(246,332),"#cbd6ce")
  canvas.paste(pic,((246-pic.width)//2,(332-pic.height)//2))
  im.paste(canvas,(x,y+18));draw.rectangle((x,y+18,x+245,y+349),outline=divider,width=1)
  draw.text((x+123,y+368),label,font=font(19),fill=secondary,anchor="ma")
 draw.line((56,y+411,1384,y+411),fill=divider,width=1)
draw.text((57,1874),"形体、发型、饰物独立变体   /   共用表情曲线、骨骼动作与接触求值",font=font(19),fill=secondary)
draw.text((1384,1874),"实际 Forma 光栅渲染",font=font(19,True),fill=ink,anchor="ra")
im.save(dst/"纸墨居民-原创人物设计表.jpg",quality=94,subsampling=0)
