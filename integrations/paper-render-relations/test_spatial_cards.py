import unittest
from PIL import Image
from relations import PaperRelations
from spatial_cards import PaperPlane, SolidBox, SpatialPaperShot, collision_samples, project_plane


def card(z, color="red", anchor=None):
    return PaperPlane(Image.new("RGBA", (8, 8), color), (-1, -1, z),
                      (2, 0, 0), (0, 2, 0), {} if anchor is None else {"grip": anchor})


def project(p):
    return (8 + 4*p[0], 8 + 4*p[1], p[2])


def reverse(p):
    return (8 - 4*p[0], 8 + 4*p[1], -p[2])


def scene(frames=2, rules=()):
    return PaperRelations(dict(schema="director-render-relations/v1", frames=frames, fps=24,
                               scene_id="counter", digest="test", relations=rules))


def stage():
    return Image.new("RGBA", (16, 16))


class SpatialCards(unittest.TestCase):
    def setUp(self):
        self.solids = {"desk": SolidBox((-.75, -.75, -.2), (.75, .75, .2))}

    def test_camera_flips_occlusion_not_collision(self):
        seq = SpatialPaperShot(scene(), [("arm", "desk")])
        planes = {"arm": card(.4), "counter-face": card(.2, "blue")}
        left, right = stage(), stage()
        seq.draw(left, 0, planes, project, solids=self.solids)
        self.assertEqual(seq.collision_report()["status"], "unverified")
        seq.draw(right, 1, planes, reverse, solids=self.solids)
        self.assertEqual(left.getpixel((8, 8))[:3], (0, 0, 255))
        self.assertEqual(right.getpixel((8, 8))[:3], (255, 0, 0))
        self.assertEqual(seq.collision_report()["status"], "pass")

    def test_overlap_does_not_hide_real_penetration(self):
        seq = SpatialPaperShot(scene(), [("arm", "desk")])
        planes = {"arm": card(0), "counter-face": card(-.2, "blue")}
        dest = stage()
        with self.assertRaisesRegex(ValueError, "Frame 0.*arm.*desk"):
            seq.draw(dest, 0, planes, project, solids=self.solids)
        self.assertIsNone(dest.getbbox())
        seq.draw(dest, 0, planes, project, solids=self.solids, reject=False)
        self.assertEqual(dest.getpixel((8, 8))[:3], (0, 0, 255))
        report = seq.collision_report()
        self.assertEqual(report["status"], "fail")
        self.assertEqual(report["failures"][0]["frame"], 0)
        self.assertGreater(report["failures"][0]["samples"], 0)

    def test_surface_contact_and_transparent_cutout_not_penetration(self):
        box = self.solids["desk"]
        self.assertEqual(collision_samples(card(.2), box), 0)
        img = Image.new("RGBA", (8, 8))
        img.putpixel((0, 0), (255, 0, 0, 255))  # outside the solid
        plane = PaperPlane(img, (-1, -1, 0), (2, 0, 0), (0, 2, 0))
        self.assertEqual(collision_samples(plane, box), 0)

    def test_missing_geometry_is_not_a_pass(self):
        seq = SpatialPaperShot(scene(), [("arm", "desk")])
        with self.assertRaisesRegex(ValueError, "unmapped collision"):
            seq.draw(stage(), 0, {}, project, solids=self.solids)
        self.assertEqual(seq.collision_report()["status"], "unverified")
        self.assertEqual(SpatialPaperShot(scene(), []).collision_report()["status"], "not_applicable")

    def test_screen_alignment_cannot_override_checked_world_geometry(self):
        r = dict(id="grip", kind="bound_to", scope=dict(start_frame=0, end_frame=1),
                 anchors=dict(child="grip", parent="grip", max_error_px=0),
                 **{"from": "book", "to": "hand"})
        seq = SpatialPaperShot(scene(1, [r]), [])
        planes = {"book": card(1, anchor=(0, 0, 1)), "hand": card(1, anchor=(1, 0, 1))}
        with self.assertRaisesRegex(ValueError, "world space first"):
            seq.draw(stage(), 0, planes, project, solids={})

    def test_edge_on_preserves_world_anchor(self):
        plane = PaperPlane(card(0).image, (0, 0, 0), (0, 0, 1), (0, 1, 0), {"root": (0, 0, 0)})
        layer = project_plane(plane, (16, 16), project)
        self.assertIsNone(layer.image)
        self.assertEqual(layer.anchors["root"], (8, 8))


if __name__ == "__main__":
    unittest.main()
