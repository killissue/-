from unittest import TestCase,main
from PIL import Image
from card_effects import FluidInk,_alpha
from relations import PaperRelations,Layer

def compositor():
    scope=dict(start_frame=0,end_frame=144)
    edges=[
      dict(id="emit",kind="bound_to",scope=scope,anchors=dict(child="source",parent="edge",max_error_px=1),**{"from":"mist","to":"card"}),
      dict(id="cover",kind="occludes",scope=scope,**{"from":"foreground","to":"mist"}),
    ]
    return PaperRelations(dict(schema="director-render-relations/v1",scene_id="ink",digest="test",frames=144,fps=24,relations=edges))

class CardEffects(TestCase):
    def test_default_does_not_read_baked_asset(self):
        _alpha.cache_clear()
        r=PaperRelations(dict(schema="director-render-relations/v1",scene_id="ink",digest="old",frames=1,relations=[]))
        stage=Image.new("RGBA",(4,4))
        r.draw(stage,0,{"card":Layer(Image.new("RGBA",(3,3),"white"))})
        self.assertEqual(stage.getpixel((1,1)),(255,255,255,255))
        self.assertEqual(_alpha.cache_info().misses,0)

    def test_fixed_frames_and_scaled_origin(self):
        ink=FluidInk("mist",start_frame=12,width=640)
        self.assertIsNone(ink.pixels(11,24)[0])
        a,p=ink.pixels(72,24)
        ink.pixels(131,24)
        b,q=ink.pixels(120,48)  # local source frame 54, deliberately different
        c,_=ink.pixels(72,24)
        self.assertEqual(p,(207,189));self.assertEqual(p,q)
        self.assertEqual(a.tobytes(),c.tobytes());self.assertNotEqual(a.tobytes(),b.tobytes())
        self.assertTrue(a.getchannel("A").getbbox())
        self.assertFalse(ink.pixels(155,24)[0].getchannel("A").getbbox())

    def test_anchor_has_to_be_in_graph(self):
        r=compositor()
        with self.assertRaisesRegex(ValueError,"needs frozen source binding"):
            r.draw(Image.new("RGBA",(640,360)),30,{},card_effects=[FluidInk("wrong")])

    def test_actual_mask_blocks_effect_and_follows_card(self):
        r=compositor(); f=62
        bg=Image.new("RGBA",(640,360),"wheat")
        card=Layer(Image.new("RGBA",(50,60),"coral"),(69,155),{"edge":(50,35)})
        cover=Layer(Image.new("RGBA",(70,65),"sienna"),(163,169))
        stage=bg.copy();effect=FluidInk("mist",width=400)
        placed,order=r.draw(stage,f,{"foreground":cover,"card":card},card_effects=[effect])
        self.assertLess(order.index("mist"),order.index("foreground"))
        source=placed["mist"].anchors["source"]
        self.assertEqual(tuple(a+b for a,b in zip(source,placed["mist"].xy)),(119,190))
        self.assertEqual(stage.crop((163,169,233,234)).tobytes(),cover.image.tobytes())
        self.assertTrue(any(x["overlap_frames"]>0 for x in r.evidence()["checks"]))
        b=bg.copy(); moved=Layer(card.image,(105,161),card.anchors)
        p,_=r.draw(b,f,{"foreground":cover,"card":moved},record=False,card_effects=[effect])
        self.assertEqual(tuple(b-a for a,b in zip(placed["mist"].xy,p["mist"].xy)),(36,6))

if __name__=="__main__":main()
