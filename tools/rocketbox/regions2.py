import numpy as np, sys
from PIL import Image
d=np.load(sys.argv[1]); S=int(sys.argv[3]); tex=np.asarray(Image.open(sys.argv[2]).convert('RGB').resize((S,S),Image.LANCZOS)).astype(np.float32)
names=list(d['names']); uv=d['uv']; pos=d['pos']; bone=d['bone']; mat=d['mat']
Z=np.full((S,S),np.nan,np.float32); X=np.full((S,S),np.nan,np.float32); BN=np.full((S,S),-1,np.int16)
for t in np.where(mat==0)[0]:
    p=uv[t]*[S,S]; p[:,1]=S-p[:,1]
    x0,y0=np.floor(p.min(0)).astype(int); x1,y1=np.ceil(p.max(0)).astype(int)
    x0=max(x0-1,0);y0=max(y0-1,0);x1=min(x1+1,S-1);y1=min(y1+1,S-1)
    xs,ys=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5)
    a,b,c=p; den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
    if abs(den)<1e-9: continue
    w0=((b[1]-c[1])*(xs-c[0])+(c[0]-b[0])*(ys-c[1]))/den; w1=((c[1]-a[1])*(xs-c[0])+(a[0]-c[0])*(ys-c[1]))/den; w2=1-w0-w1
    e=-0.6/S*3  # small dilation
    m=(w0>=-0.02)&(w1>=-0.02)&(w2>=-0.02)
    z=w0*pos[t,0,2]+w1*pos[t,1,2]+w2*pos[t,2,2]; xx=w0*pos[t,0,0]+w1*pos[t,1,0]+w2*pos[t,2,0]
    W=np.stack([w0,w1,w2]); bi=bone[t][np.argmax(W,0)]
    Y=(ys[m]-.5).astype(int); Xp=(xs[m]-.5).astype(int)
    Z[Y,Xp]=z[m]; X[Y,Xp]=xx[m]; BN[Y,Xp]=bi[m]
r,g,b=tex[...,0],tex[...,1],tex[...,2]
skin=(r>g+8)&(g>b)&(r>90)&((r-b)>25)&((r-b)<130)&(g>0.55*r)
bn=np.array(names+[''])[BN]
leg=np.char.find(bn,'Thigh')>=0; leg|=np.char.find(bn,'Calf')>=0
foot=(np.char.find(bn,'Foot')>=0)|(np.char.find(bn,'Toe')>=0)
arm=np.char.find(bn,'Arm')>=0; arm|=np.char.find(bn,'Hand')>=0; arm|=np.char.find(bn,'Finger')>=0; arm|=np.char.find(bn,'Clavicle')>=0
valid=~np.isnan(Z)
if len(sys.argv)>6 and sys.argv[6]=='armskin': skin&=(np.abs(np.nan_to_num(X))>0.30)|(np.nan_to_num(Z)>1.50)|(np.nan_to_num(Z)<0.6)
R=np.zeros((S,S),np.uint8)  # 0 keep,1 jersey,2 pants,3 socks,4 shoe,5 belt
KNEE=float(sys.argv[5]) if len(sys.argv)>5 else 0.40
R[valid&~skin]=1
R[valid&(leg|(BN==names.index('Bip01 Pelvis')))&~skin]=2
R[valid&leg&skin&(Z>KNEE)]=2
R[valid&leg&(Z<=KNEE)&(Z>0.13)]=3
R[valid&foot]=4
if not (len(sys.argv)>6): R[valid&(Z<0.13)&~skin]=4
R[valid&skin&~(leg&(Z>0.13))]=0
R[valid&arm&skin]=0
if len(sys.argv)>6:
    Xn=np.nan_to_num(X); Zn=np.nan_to_num(Z)
    headish=(np.char.find(bn,'Head')>=0)|(np.char.find(bn,'Neck')>=0)
    R[valid&(R==0)&(Zn>1.30)&(np.abs(Xn)<0.36)&~headish]=1
    R[valid&(R==4)&(Zn>0.10)]=2
np.save(sys.argv[4],R); np.save(sys.argv[4].replace('.npy','_z.npy'),Z)
pal=np.array([[0,0,0],[255,0,0],[0,255,0],[0,0,255],[255,255,0],[255,0,255]],np.uint8)
vis=(tex*0.4+pal[R]*0.6*(R>0)[...,None]+tex*0.6*(R==0)[...,None]).clip(0,255).astype(np.uint8)
Image.fromarray(vis).resize((768,768)).save('/tmp/claude-0/regions.jpg')
