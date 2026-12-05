import numpy as np, sys, json
from PIL import Image, ImageFilter
R=np.load(sys.argv[1]); S=R.shape[0]
tex=np.asarray(Image.open(sys.argv[2]).convert('RGB').resize((S,S),Image.LANCZOS)).astype(np.float32)
nrm=np.asarray(Image.open(sys.argv[3]).convert('RGB').resize((S,S),Image.LANCZOS)).astype(np.float32)/255
cfg=json.loads(sys.argv[5])
nz=nrm[...,2]; nx=nrm[...,0]-.5; ny=nrm[...,1]-.5
ao=np.clip(1-1.4*(np.sqrt(nx**2+ny**2)),0.55,1)
rng=np.random.default_rng(1); noise=np.asarray(Image.fromarray((rng.random((S,S))*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7))).astype(np.float32)/255
shade=(ao*(0.94+0.12*noise))[...,None]
col=lambda h: np.array([(h>>16)&255,(h>>8)&255,h&255],np.float32)
out=tex.copy()
import os
Zp=sys.argv[1].replace('.npy','_z.npy')
if os.path.exists(Zp):
    Z=np.load(Zp); Z=np.nan_to_num(Z,nan=1.0)
    nb=np.asarray(Image.open(sys.argv[3]).convert('RGB').resize((S,S),Image.LANCZOS).filter(ImageFilter.GaussianBlur(5))).astype(np.float32)/255
    aob=np.clip(1-1.2*np.sqrt((nb[...,0]-.5)**2+(nb[...,1]-.5)**2),0.75,1)
    flat=(0.93+0.06*aob+0.06*(noise-.5))
    # below the old shorts hem the source shading is bare leg (hair, knee folds): use calm fabric shading instead
    k=np.clip((0.95-Z)/0.30,0,1)*0.85+0.15*(Z<0.6)
    pshade=(shade[...,0]*(1-k)+flat*k)[...,None]
else: pshade=shade
for k,name in [(1,'jersey'),(2,'pants'),(3,'socks'),(4,'shoe'),(5,'belt')]:
    m=R==k; out[m]=(col(int(cfg[name],16))*(pshade if k==2 else shade))[m]
# soften seams: blur mask edges
Image.fromarray(out.clip(0,255).astype(np.uint8)).save(sys.argv[4],quality=88)
