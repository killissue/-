"""Paper compositor for Director's frozen shot relationships."""
from dataclasses import dataclass, field
from math import dist
from PIL import ImageChops

@dataclass
class Layer:
    image: object = None
    xy: tuple = (0, 0)
    anchors: dict = field(default_factory=dict)
    depth: object = None  # Optional, image-aligned Pillow F; smaller is nearer.

class PaperRelations:
    def __init__(self, contract):
        if contract["schema"] != "director-render-relations/v1":
            raise ValueError("Unsupported relation contract")
        self.contract = contract
        self.checks = {r["id"]: dict(id=r["id"],tested_frames=0,overlap_frames=0,failed_frames=0,
                                    max_error_px=0,handoff_px=None) for r in contract["relations"]}
        self.frames = set()
        self.previous = None

    def active_rules(self, frame, layers):
        if not 0 <= frame < self.contract["frames"]:
            raise ValueError("Frame outside frozen shot")
        rules = [r for r in self.contract["relations"] if r["scope"]["start_frame"] <= frame < r["scope"]["end_frame"]]
        missing = {x for r in rules for x in (r["from"],r["to"]) if x not in layers}
        if missing:
            raise ValueError(f"Unmapped render IDs: {sorted(missing)} at {frame}")
        return rules

    def solve(self, frame, layers):
        rules = self.active_rules(frame, layers)
        parents = {r["from"]:r for r in rules if r["kind"]=="bound_to"}
        done, visiting = {}, set()

        def placed(key):
            if key in done:
                return done[key]
            if key in visiting:
                raise ValueError("Cyclic anchor chain")
            visiting.add(key)
            layer = layers[key]
            rule = parents.get(key)
            if rule:
                parent = placed(rule["to"])
                ka,kb=rule["anchors"]["child"],rule["anchors"]["parent"]
                if ka not in layer.anchors or kb not in parent.anchors:
                    raise ValueError(f"Unmapped anchor in {rule['id']} at {frame}")
                a,b=layer.anchors[ka],parent.anchors[kb]
                layer=Layer(layer.image,tuple(round(parent.xy[i]+b[i]-a[i]) for i in (0,1)),layer.anchors,layer.depth)
            visiting.remove(key)
            done[key]=layer
            return layer

        for key in layers:
            placed(key)
        # Collapse spatial layers only for ordering against non-spatial layers.
        # Relations between spatial layers are assertions, not sorting directives.
        ids = {key: None if layer.image is not None and layer.depth is not None else key
               for key,layer in done.items()}
        deps = {ids[key]:set() for key in layers}
        for r in rules:
            if r["kind"] in ("occludes","in_front"):
                above,below = ids[r["from"]],ids[r["to"]]
                if above is None and below is None:
                    continue
                deps[above].add(below)
        order=[]
        while deps:
            choices = [key for key,d in deps.items() if not d]
            if not choices:
                raise ValueError("Cyclic layer order or non-spatial layer interleaved with camera-depth group")
            nxt=choices[0]
            if nxt is None:
                order.extend(sorted(key for key,val in ids.items() if val is None))
            else:
                order.append(nxt)
            del deps[nxt]
            for d in deps.values():
                d.discard(nxt)
        return done,order,rules

    def draw(self, stage, frame, layers, *, record=True, viewport=None, card_effects=(), world_resolved=()):
        if card_effects:
            layers=dict(layers)
            for effect in card_effects:
                if effect.object_id in layers:
                    raise ValueError(f"Duplicate card effect object: {effect.object_id}")
                bound=any(r["kind"]=="bound_to" and r["from"]==effect.object_id
                          and r["anchors"]["child"]=="source"
                          and r["scope"]["start_frame"]<=frame<r["scope"]["end_frame"]
                          for r in self.contract["relations"])
                if not bound:
                    raise ValueError(f"Card effect needs frozen source binding: {effect.object_id} at {frame}")
                ink, anchor=effect.pixels(frame,self.contract["fps"])
                layers[effect.object_id]=Layer(ink,anchors={"source":anchor})
        placed,order,rules=self.solve(frame,layers)
        moved = [key for key in world_resolved if layers[key].xy != placed[key].xy]
        if moved:
            raise ValueError(f"Frame {frame}: solve spatial anchors in world space first: {moved}")
        return self._composite(stage, frame, placed, order, rules, record, viewport, spatial=True)

    def observe(self, stage, frame, layers, *, viewport=None):
        """Composite and audit existing final positions/order, without fixing them."""
        rules = self.active_rules(frame, layers)
        return self._composite(stage, frame, layers, list(layers), rules, True, viewport)

    def _composite(self, stage, frame, placed, order, rules, record, viewport, spatial=False):
        positions={key:i for i,key in enumerate(order)}
        if record and frame in self.frames:
            raise ValueError("Duplicate frame receipt")
        depth_keys = {key for key,layer in placed.items()
                      if spatial and layer.image is not None and layer.depth is not None}
        depth_frame = None
        if depth_keys:
            from depth_composite import depth_group
            depth_frame = depth_group(stage.size, placed, depth_keys)
        for key in order:
            if key in depth_keys:
                if depth_frame is not None:
                    stage.alpha_composite(*depth_frame)
                    depth_frame = None
                continue
            layer=placed[key]
            if layer.image is not None:
                stage.alpha_composite(layer.image,layer.xy)
        if not record:
            return placed,order
        self.frames.add(frame)
        for r in rules:
            a,b=placed[r["from"]],placed[r["to"]]
            check=self.checks[r["id"]]
            check["tested_frames"]+=1
            if r["kind"]=="bound_to":
                keys=r["anchors"]
                error=dist(tuple(a.xy[i]+a.anchors[keys["child"]][i] for i in (0,1)),
                           tuple(b.xy[i]+b.anchors[keys["parent"]][i] for i in (0,1)))
                check["max_error_px"]=max(check["max_error_px"],error)
                failed=error>keys["max_error_px"]
                if frame==r["scope"]["start_frame"] and "max_handoff_px" in keys:
                    if not self.previous or self.previous[0]!=frame-1:
                        raise ValueError("Handoff must be measured on consecutive frames")
                    jump=dist(self.previous[1][r["from"]].xy,a.xy)
                    check["handoff_px"]=jump
                    failed=failed or jump>keys["max_handoff_px"]
                check["failed_frames"]+=failed
            else:
                missing=a.image is None or b.image is None
                if r["from"] in depth_keys and r["to"] in depth_keys:
                    from depth_composite import pair_depth
                    overlap,failed = pair_depth(a,b,stage.size,viewport)
                    check["overlap_frames"]+=overlap
                    check["failed_frames"]+=failed
                else:
                    check["failed_frames"]+=missing or positions[r["from"]]<=positions[r["to"]]
                    if not missing:
                        check["overlap_frames"]+=self.overlaps(a,b,stage.size,viewport)
        self.previous=(frame,placed)
        return placed,order

    @staticmethod
    def overlaps(a,b,size,viewport):
        left,top,right,bottom=viewport or (0,0,*size)
        x=max(0,left,a.xy[0],b.xy[0]);y=max(0,top,a.xy[1],b.xy[1])
        u=min(size[0],right,a.xy[0]+a.image.width,b.xy[0]+b.image.width)
        v=min(size[1],bottom,a.xy[1]+a.image.height,b.xy[1]+b.image.height)
        if u<=x or v<=y:
            return False
        def alpha(layer):
            i,j=layer.xy
            return layer.image.crop((x-i,y-j,u-i,v-j)).getchannel("A")
        return ImageChops.darker(alpha(a),alpha(b)).getbbox() is not None

    def evidence(self):
        return dict(id=self.contract["scene_id"],digest=self.contract["digest"],checks=list(self.checks.values()))
