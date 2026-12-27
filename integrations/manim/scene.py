"""Trusted V1 scene renderer; the adapter supplies only validated JSON data.

There is no eval, dynamic imports, raw code, shell, texture/file path or LaTeX
from plan fields. All coordinates and times are authored, not inferred.
"""
import json
import math
import os
from pathlib import Path
from manim import (
    Scene, Text, Axes, Line, Dot, DashedLine, Polygon, VMobject, ParametricFunction,
    VGroup, FadeIn, Create, config, RIGHT, UP, TAU,
)

PLAN = json.loads(Path(os.environ["FORMA_MANIM_PLAN"]).read_text(encoding="utf-8"))
FONT = "Noto Sans CJK SC"


def label(text, size, color, max_width=None):
    text_obj = Text(text, font=FONT, font_size=size, color=color, disable_ligatures=True)
    if max_width and text_obj.width > max_width:
        text_obj.scale_to_fit_width(max_width)
    return text_obj


class FormaManimScene(Scene):
    def construct(self):
        p = PLAN
        self.camera.background_color = p["background"]
        fg = p["foreground"]
        fps = float(config.frame_rate)
        a = p["axes"]
        xlo,xhi = a["xRange"]
        ylo,yhi = a["yRange"]
        w,h = 11.9,4.75
        sx,sy = xhi-xlo,yhi-ylo
        if a["equalScale"]:
            scale = min(w/sx,h/sy)
            w,h = sx*scale,sy*scale
        ax = Axes(
            x_range=[xlo,xhi,sx/5],
            y_range=[ylo,yhi,sy/5],
            x_length=w,y_length=h,tips=False,
            axis_config={"color":fg,"stroke_width":2,"include_ticks":False,"include_numbers":False}
        )
        # Anchor the bounding center of the positive/negative coordinate rectangle;
        # this makes non-zero-centered / entirely negative ranges stable as well.
        ax.shift([-0.10,-0.25,0]-(ax.c2p(xlo,ylo)+ax.c2p(xhi,yhi))/2)
        c2p=lambda q:ax.c2p(q[0],q[1])
        title=label(p["title"],34,fg,11.8).move_to([0,3.38,0])
        head=VGroup(title,Line([-6.2,2.74,0],[6.2,2.74,0],color=fg,stroke_opacity=.22,stroke_width=1.5))
        if p.get("subtitle"):
            head.add(label(p["subtitle"],16,fg,11.7).move_to([0,3.00,0]))
        if p.get("footer"):
            head.add(label(p["footer"],19,fg,11.7).move_to([0,-3.44,0]))
        if a["show"]:
            grid=VGroup()
            ticks=VGroup()
            for j in range(6):
                x,y=xlo+sx*j/5,ylo+sy*j/5
                grid.add(Line(c2p([x,ylo]),c2p([x,yhi]),color=fg,stroke_opacity=.19,stroke_width=1))
                grid.add(Line(c2p([xlo,y]),c2p([xhi,y]),color=fg,stroke_opacity=.19,stroke_width=1))
                ticks.add(label(f"{x:.3g}",13,fg).move_to(c2p([x,ylo])+[0,-0.18,0]))
                if j: ticks.add(label(f"{y:.3g}",13,fg).move_to(c2p([xlo,y])+[-0.28,0,0]))
            head.add(grid,ax,ticks,label(a["xLabel"],17,fg,.7).next_to(c2p([xhi,ylo]),RIGHT,buff=.10),
                     label(a["yLabel"],17,fg,.8).next_to(c2p([xlo,yhi]),UP,buff=.10))
        self.play(FadeIn(head),run_time=p["introFrames"]/fps)
        for o in p["objects"]:
            k,color=o["kind"],o["color"]
            if k=="polynomial":
                def polynomial(x):
                    value=0.0
                    for q in reversed(o["coefficients"]): value=value*x+q
                    # Preserve the authored math exactly. Validation and the
                    # renderer use the same fixed sample grid; fail on drift.
                    if not math.isfinite(value) or value<ylo-1e-9 or value>yhi+1e-9:
                        raise ValueError("polynomial sample outside axis bounds")
                    return value
                lo,hi=o["domain"]
                points=[c2p([x,polynomial(x)]) for x in [lo+(hi-lo)*j/256 for j in range(257)]]
                mob=VMobject(color=color,stroke_width=4)
                mob.set_points_as_corners(points)
            elif k=="polyline":
                mob=VMobject(color=color,stroke_width=4)
                mob.set_points_as_corners([c2p(q) for q in o["points"]])
            elif k=="segment":
                cls=DashedLine if o["dashed"] else Line
                mob=cls(c2p(o["from"]),c2p(o["to"]),color=color,stroke_width=3.8)
            elif k=="polygon":
                mob=Polygon(*(c2p(q) for q in o["points"]),color=color,stroke_width=3.8,
                            fill_color=color,fill_opacity=o["fillOpacity"])
            elif k=="circle":
                x,y=o["center"];r=o["radius"]
                mob=ParametricFunction(lambda t:c2p([x+r*math.cos(t),y+r*math.sin(t)]),t_range=[0,TAU,TAU/128],
                                       color=color,stroke_width=3.8,fill_color=color,fill_opacity=o["fillOpacity"])
            elif k=="point":
                mob=Dot(c2p(o["at"]),color=color,radius=0.08)
            elif k=="label":
                mob=label(o["text"],o["fontSize"],color,4.7).move_to(c2p(o["at"]))
            else:
                raise ValueError("Unsupported validated object")
            animation=FadeIn(mob) if k in ("point","label") else Create(mob)
            self.play(animation,run_time=o["revealFrames"]/fps)
            if o["holdFrames"]:
                self.wait(o["holdFrames"]/fps)
        self.wait(p["finalHoldFrames"]/fps)
