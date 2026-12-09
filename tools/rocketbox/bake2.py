import numpy as np, sys, json
from PIL import Image, ImageFilter
R=np.load(sys.argv[1]); S=R.shape[0]
tex=np.asarray(Image.open(sys.argv[2]).convert('RGB').resize((S,S),Image.LANCZOS)).astype(np.float32)
cfg=json.loads(sys.argv[4]); lum=tex.mean(2)
col=lambda h: np.array([(h>>16)&255,(h>>8)&255,h&255],np.float32)
out=tex.copy()
for k,name,lo,hi in [(1,'jersey',0.80,1.06),(2,'pants',0.78,1.06),(4,'shoe',0.6,1.3)]:
    m=R==k
    if not m.any(): continue
    ref=np.percentile(lum[m],75)
    sh=np.clip(lum/ref,lo,hi)
    # soften the clipped detail so leftover badges read as fabric
    shI=Image.fromarray((np.clip(sh/1.3,0,1)*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    sh=np.asarray(shI).astype(np.float32)/255*1.3
    c=col(int(cfg[name],16))[None,None,:]*sh[...,None]
    out[m]=c[m]
Image.fromarray(out.clip(0,255).astype(np.uint8)).save(sys.argv[3],quality=88)
