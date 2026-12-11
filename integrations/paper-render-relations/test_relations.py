import unittest
from PIL import Image
from relations import Layer,PaperRelations

def edge(key,kind,child,parent,start=0,end=2,anchors=None):
    e=dict(id=key,kind=kind,scope=dict(start_frame=start,end_frame=end),**{"from":child,"to":parent})
    if anchors:e["anchors"]=anchors
    return e

def graph(*edges):
    return PaperRelations(dict(schema="director-render-relations/v1",scene_id="shot",frames=2,digest="fixture",relations=edges))

def canvas():return Image.new("RGBA",(10,8))
def pic(color):return Image.new("RGBA",(4,4),color)

class TestRelations(unittest.TestCase):
    def test_actual_pixel_order(self):
        r=graph(edge("girl","occludes","girl","chair"),edge("cat","occludes","chair","cat"))
        dst=canvas()
        r.draw(dst,0,{"girl":Layer(pic("yellow"),(3,0)),"cat":Layer(pic("red")),"chair":Layer(pic("blue"),(1,0))})
        self.assertEqual(dst.getpixel((3,1)),(255,255,0,255))
        self.assertEqual(dst.getpixel((2,1)),(0,0,255,255))
        self.assertEqual([x["overlap_frames"] for x in r.evidence()["checks"]],[1,1])

    def test_handoff_and_chained_light(self):
        r=graph(edge("hold","bound_to","lamp","hand",end=1,anchors=dict(child="handle",parent="grip",max_error_px=1)),
                edge("rest","bound_to","lamp","floor",start=1,anchors=dict(child="foot",parent="point",max_error_px=1,max_handoff_px=1)),
                edge("glow","bound_to","halo","lamp",anchors=dict(child="center",parent="wick",max_error_px=1)))
        items={"halo":Layer(anchors={"center":(0,0)}),"lamp":Layer(pic("gold"),anchors={"handle":(1,0),"foot":(1,3),"wick":(1,2)}),
               "hand":Layer(xy=(3,2),anchors={"grip":(0,0)}),"floor":Layer(xy=(3,5),anchors={"point":(0,0)})}
        a=canvas();first,_=r.draw(a,0,items)
        items["hand"]=Layer(xy=(8,0),anchors={"grip":(0,0)})
        b=canvas();second,_=r.draw(b,1,items)
        self.assertEqual(a.tobytes(),b.tobytes())
        self.assertEqual(first["halo"].xy,second["halo"].xy)
        self.assertEqual(r.evidence()["checks"][1]["handoff_px"],0)

    def test_missing_and_offscreen(self):
        r=graph(edge("near","occludes","a","b"))
        with self.assertRaisesRegex(ValueError,"Unmapped"):
            r.draw(canvas(),0,{"a":Layer(pic("gold"))})
        r.draw(canvas(),0,{"a":Layer(pic("gold")),"b":Layer(pic("red"))},viewport=(4,0,10,8))
        self.assertEqual(r.evidence()["checks"][0]["overlap_frames"],0)

if __name__=="__main__":unittest.main()
