from unittest import TestCase, main
from PIL import Image
from relations import PaperRelations, Layer
from depth_composite import projected_depth

def graph(*rules):
    return PaperRelations(dict(schema="director-render-relations/v1",scene_id="depth",frames=2,digest="test",relations=rules))

def edge(id,kind,a,b,**kw):
    return dict(id=id,kind=kind,scope=dict(start_frame=0,end_frame=2),**{"from":a,"to":b},**kw)

def layer(color,z,xy=(0,0),anchors=None):
    return Layer(Image.new("RGBA",(8,4),color),xy,anchors or {},Image.new("F",(8,4),z))

def depth_ramp(front,back):
    a,b,c,d=(0,0,front),(8,0,back),(8,4,back),(0,4,front)
    return projected_depth((8,4),[(a,b,c),(a,c,d)])

class CameraDepth(TestCase):
    def test_same_pair_crosses_at_pixels_not_object_sort(self):
        a,b=layer("gold",0),layer("blue",0)
        for f in range(2):
            a.depth=depth_ramp(-.8,.8) if f==0 else depth_ramp(.8,-.8)
            ab,ba=Image.new("RGBA",(8,4)),Image.new("RGBA",(8,4))
            graph().draw(ab,f,{"person":a,"bench":b})
            graph().draw(ba,f,{"bench":b,"person":a})
            self.assertEqual(ab.tobytes(),ba.tobytes())
            self.assertEqual((ab.getpixel((1,2)),ab.getpixel((6,2))),
                             ((255,215,0,255),(0,0,255,255))[::1 if f==0 else -1])

    def test_alpha_openings_and_partial_blend(self):
        a,b=layer((255,0,0,128),-.5),layer("blue",0)
        a.image.putpixel((3,1),(255,0,0,0))
        a.depth.putpixel((3,1),float("inf"))
        out=Image.new("RGBA",(8,4))
        graph().draw(out,0,{"bench":b,"cutout":a})
        self.assertEqual(out.getpixel((3,1)),(0,0,255,255))
        self.assertEqual(out.getpixel((4,1)),(128,0,127,255))
        a.depth.putpixel((4,1),float("inf"))
        with self.assertRaisesRegex(ValueError, "without finite"):
            graph().draw(out,0,{"bench":b,"cutout":a})

    def test_frozen_relation_audits_but_does_not_override_geometry(self):
        a,b=layer("gold",0),layer("blue",0)
        a.depth=depth_ramp(-.8,.8)
        r=graph(edge("intent","occludes","person","bench"))
        im=Image.new("RGBA",(8,4))
        r.draw(im,0,{"person":a,"bench":b})
        self.assertEqual(im.getpixel((6,1)),(0,0,255,255))
        self.assertEqual(r.evidence()["checks"][0]["failed_frames"],1)
        self.assertEqual(r.evidence()["checks"][0]["overlap_frames"],1)
        r.draw(Image.new("RGBA",(8,4)),1,{"person":a,"bench":b},viewport=(0,0,4,4))
        self.assertEqual(r.evidence()["checks"][0]["failed_frames"],1)

    def test_anchor_moves_depth_with_image_and_legacy_band_stays_on_top(self):
        r=graph(edge("hold","bound_to","lamp","hand",anchors=dict(child="handle",parent="grip",max_error_px=0)),
                edge("title","in_front","title","lamp"))
        lamp=layer("gold",-.5,anchors={"handle":(1,1)})
        placed,_=r.draw(out:=Image.new("RGBA",(16,8)),0,{"title":Layer(Image.new("RGBA",(2,1),"white"),(4,2)),
             "lamp":lamp,"bench":layer("blue",0),"hand":Layer(xy=(4,2),anchors={"grip":(1,1)})})
        self.assertEqual(placed["lamp"].xy,(4,2))
        self.assertIs(placed["lamp"].depth,lamp.depth)
        self.assertEqual(out.getpixel((5,2)),(255,255,255,255))
        self.assertEqual(out.getpixel((5,3)),(255,215,0,255))
        self.assertTrue(all(not x["failed_frames"] for x in r.evidence()["checks"]))

    def test_do_not_silently_guess_interleaved_unknown_depth(self):
        r=graph(edge("above","in_front","a","middle"),edge("below","in_front","middle","b"))
        with self.assertRaisesRegex(ValueError, "interleaved"):
            r.draw(Image.new("RGBA",(8,4)),0,{"a":layer("gold",-.5),"b":layer("blue",.5),"middle":Layer()})

if __name__=="__main__":
    main()
