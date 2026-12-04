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
for k,name in [(1,'jersey'),(2,'pants'),(3,'socks'),(4,'shoe'),(5,'belt')]:
    m=R==k; out[m]=(col(int(cfg[name],16))*shade)[m]
# soften seams: blur mask edges
Image.fromarray(out.clip(0,255).astype(np.uint8)).save(sys.argv[4],quality=88)
