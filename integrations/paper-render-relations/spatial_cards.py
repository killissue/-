"""Optional offline paper-shot adapter. Geometry stays in world coordinates."""
from dataclasses import dataclass, field
import numpy as np
from PIL import Image
from relations import Layer


def _vec3(value):
    p = np.asarray(value, dtype=float)
    if p.shape != (3,) or not np.isfinite(p).all():
        raise ValueError("Expected a finite world-space XYZ vector")
    return p


@dataclass(frozen=True)
class PaperPlane:
    image: Image.Image
    origin: object
    u: object
    v: object
    anchors: dict = field(default_factory=dict)  # Named world-space points.

    def __post_init__(self):
        if self.image.mode != "RGBA":
            raise ValueError("Paper plane requires RGBA")
        for key in ("origin", "u", "v"):
            object.__setattr__(self, key, _vec3(getattr(self, key)))
        if np.linalg.norm(np.cross(self.u, self.v)) < 1e-12:
            raise ValueError("Paper plane has no area")

    def sample(self, alpha_min=155):
        y, x = np.where(np.asarray(self.image.getchannel("A")) >= alpha_min)
        return self.origin + (
            (x + .5)[:, None] / self.image.width * self.u +
            (y + .5)[:, None] / self.image.height * self.v
        )


@dataclass(frozen=True)
class SolidBox:
    lo: object
    hi: object

    def __post_init__(self):
        object.__setattr__(self, "lo", _vec3(self.lo))
        object.__setattr__(self, "hi", _vec3(self.hi))
        if (self.lo >= self.hi).any():
            raise ValueError("Obstacle must have positive size on each axis")


def project_plane(plane, size, project):
    """Project one planar card with an orthographic world-to-pixel callback.

    Callback returns screen x, screen y, and depth (smaller = closer). Input
    vectors u/v span the entire texture, not a world-unit direction.
    """
    p = _vec3(project(plane.origin))
    u = _vec3(project(plane.origin + plane.u)) - p
    v = _vec3(project(plane.origin + plane.v)) - p
    anchors = {key: tuple(round(x) for x in _vec3(project(_vec3(world)))[:2])
               for key, world in plane.anchors.items()}
    basis = np.stack([u[:2], v[:2]], axis=1)
    if abs(np.linalg.det(basis)) < 1e-8:  # Edge-on: invisible, but anchor still exists.
        return Layer(anchors=anchors)
    corners = np.stack([p, p + u, p + v, p + u + v])
    left, top = np.maximum(0, np.floor(corners[:, :2].min(axis=0)).astype(int))
    right, bottom = np.minimum(size, np.ceil(corners[:, :2].max(axis=0)).astype(int))
    if right <= left or bottom <= top:
        return Layer(anchors=anchors)
    inv = np.linalg.inv(basis)
    tx = inv @ ([left, top] - p[:2])
    iw, ih = plane.image.size
    affine = (*list(inv[0] * iw), tx[0] * iw, *list(inv[1] * ih), tx[1] * ih)
    rgba = plane.image.transform((right - left, bottom - top), Image.Transform.AFFINE,
                                 affine, Image.Resampling.BICUBIC)
    y, x = np.ogrid[top:bottom, left:right]
    x, y = x + .5 - p[0], y + .5 - p[1]
    depth = p[2] + (inv[0, 0]*x + inv[0, 1]*y)*u[2] + (inv[1, 0]*x + inv[1, 1]*y)*v[2]
    return Layer(rgba, (int(left), int(top)),
                 {key: (x - int(left), y - int(top)) for key, (x, y) in anchors.items()},
                 Image.fromarray(depth.astype(np.float32)))


def collision_samples(plane, box, *, alpha_min=155, contact_tolerance=1e-4):
    """Count occupied texture samples strictly inside an explicit solid box."""
    if not 1 <= alpha_min <= 255 or not np.isfinite(contact_tolerance) or contact_tolerance < 0:
        raise ValueError("Invalid collision sampling options")
    corners = np.stack([plane.origin, plane.origin+plane.u, plane.origin+plane.v,
                        plane.origin+plane.u+plane.v])
    lo, hi = box.lo + contact_tolerance, box.hi - contact_tolerance
    if (corners.max(axis=0) <= lo).any() or (corners.min(axis=0) >= hi).any():
        return 0
    p = plane.sample(alpha_min)
    return int(((p > lo) & (p < hi)).all(axis=1).sum())


class SpatialPaperShot:
    """Opt-in shot entry; spatial checks cannot silently pass on missing geometry."""

    def __init__(self, relations, pairs):
        self.relations = relations
        self.pairs = tuple(sorted(set(pairs)))
        self.samples = {}

    def inspect(self, frame, planes, solids):
        if not 0 <= frame < self.relations.contract["frames"]:
            raise ValueError("Frame outside frozen shot")
        missing = [(card, solid) for card, solid in self.pairs
                   if card not in planes or solid not in solids]
        if missing:
            raise ValueError(f"Frame {frame}: unmapped collision geometry {missing}")
        return {(card, solid): collision_samples(planes[card], solids[solid])
                for card, solid in self.pairs}

    def draw(self, stage, frame, planes, project, *, solids, flat_layers=None,
             record=True, reject=True, **draw_options):
        stats = self.inspect(frame, planes, solids)
        hits = {pair: count for pair, count in stats.items() if count}
        if hits and reject:
            raise ValueError(f"Frame {frame}: paper collision samples {hits}")
        if record and frame in self.samples:
            raise ValueError("Duplicate spatial frame receipt")
        layers = dict(flat_layers or {})
        if layers.keys() & planes.keys():
            raise ValueError("Duplicate flat/spatial object ID")
        layers.update({key: project_plane(plane, stage.size, project)
                       for key, plane in planes.items()})
        # For spatial bindings, the 3D pose must already be resolved. Applying
        # a later screen correction would render geometry we did not check.
        result = self.relations.draw(stage, frame, layers, record=record,
                                     world_resolved=planes, **draw_options)
        if record:
            self.samples[frame] = hits
        return result

    def collision_report(self):
        expected = self.relations.contract["frames"]
        failures = [{"frame": frame, "card": card, "obstacle": solid, "samples": n}
                    for frame, hits in sorted(self.samples.items())
                    for (card, solid), n in hits.items()]
        status = ("fail" if failures else "not_applicable" if not self.pairs
                  else "pass" if len(self.samples) == expected else "unverified")
        return {"status": status, "inspected_frames": len(self.samples),
                "expected_frames": expected, "failures": failures}
