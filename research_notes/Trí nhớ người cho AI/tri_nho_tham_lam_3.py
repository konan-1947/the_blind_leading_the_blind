"""Đúng ý tưởng gốc: chỉ có MỘT đường là thông tin đi vào. Mọi đầu vào đều được ghi.
Đầu vào mới có phần giống (share) với một ký ức cũ; mạng tự phản ứng: có trôi về ký ức cũ hay không.
Ký ức bật ra KHÔNG được ghi lại."""
import sys
from tri_nho_tham_lam import *
C=.4; shares=(0,.1,.2,.3,.4,.5,.7); age=int(sys.argv[1]); R=60
wake=np.zeros(len(shares)); other=np.zeros(len(shares)); later=np.zeros(len(shares)); newok=np.zeros(len(shares))
for s in range(R):
    r=np.random.default_rng(3000+s); W=np.zeros((N,N)); P=pat(r,120)
    for p in P: write(W,p,C)
    old=P[-1-age]; after=pat(r,10)
    for i,q in enumerate(shares):
        x=pat(r)[0]; k=r.permutation(N)[:int(q*N)]; x[k]=old[k]     # thông tin mới, giống cũ một phần
        y=settle(W,x)                                               # mạng tự phản ứng
        m=np.abs(P@y/N)>.9; wake[i]+=y@old/N>.9; other[i]+=m.any() and not y@old/N>.9
        V=W.copy(); write(V,x,C); newok[i]+=ok(V,x,r)               # luôn luôn ghi
        for p in after: write(V,p,C)
        later[i]+=ok(V,old,r)
print('tuổi',age)
for n,v in (('đánh thức đúng',wake),('đánh thức ký ức khác',other),('nhớ được thông tin mới',newok),('ký ức cũ còn sau 10 mẫu nữa',later)):
    print(' ',n,dict(zip(shares,(v/R).round(2).tolist())))
