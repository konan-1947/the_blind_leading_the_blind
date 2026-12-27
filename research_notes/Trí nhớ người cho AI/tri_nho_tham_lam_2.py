"""Phép thử bổ sung: (gian) gặp dồn/rải kiểm tra xa hơn; (vat) một mẫu vặt lặp lại đều có chiếm chỗ mẫu khác không."""
import sys
from tri_nho_tham_lam import *
C=.4
if sys.argv[1]=='gian':
    for name,g in dict(bon_lan_don=[0,0,0],bon_lan_rai5=[5]*3,bon_lan_rai15=[15]*3).items():
        print(name, exposures(C,g,delays=(60,80,100,130,160,200),reps=30))
else:
    for every in (0,10,5,2):
        a=[];b=[];ages=(5,10,15,20)
        for s in range(20):
            r=np.random.default_rng(900+s); W=np.zeros((N,N)); v=pat(r)[0]; P=pat(r,200)
            for i,p in enumerate(P):
                write(W,p,C)
                if every and i%every==0: write(W,v,C)
            a.append([ok(W,P[-1-x],r) for x in ages]); b.append(ok(W,v,r))
        print('vặt lặp mỗi',every,dict(zip(ages,np.mean(a,0).round(2).tolist())),'nhớ mẫu vặt',np.mean(b))
