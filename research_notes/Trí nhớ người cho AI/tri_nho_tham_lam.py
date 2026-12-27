"""Trí nhớ tham lam, bản tối giản: mỗi đầu vào đều bị ghi, không có cửa chọn lọc.
W: một ma trận kích thước cố định. Đọc và ghi dùng chung tín hiệu đầu vào."""
import numpy as np, json
N, SEEDS = 500, 10
STEP = 1/np.sqrt(N)

def settle(W, x, it=20):
    s = x.copy()
    for _ in range(it):
        n = np.where(W@s >= 0, 1., -1.)
        if (n == s).all(): break
        s = n
    return s
def write(W, x, cap, k=1.):
    W += k*STEP*np.outer(x, x)
    if cap: np.clip(W, -cap, cap, out=W)
    np.fill_diagonal(W, 0)
def half(p, r):
    c = p.copy(); c[r.permutation(N)[:N//2]] = 0
    return c
def ok(W, p, r): return float(settle(W, half(p, r))@p/N > .9)
def pat(r, n=1): return r.choice([-1., 1.], (n, N))

def age_curve(cap, T=600, ages=(0,2,5,10,15,20,30,50,100,200)):
    out = np.zeros((SEEDS, len(ages)))
    for s in range(SEEDS):
        r = np.random.default_rng(s); W = np.zeros((N,N)); P = pat(r, T)
        for p in P: write(W, p, cap)
        for i,a in enumerate(ages):
            out[s,i] = np.mean([ok(W, P[T-1-a-j], r) for j in range(3)])
    return dict(zip(ages, out.mean(0).round(2).tolist()))

def exposures(cap, gaps, delays=(10,20,30,40,60), reps=30):
    """một mẫu gặp nhiều lần (các khoảng cách gaps), rồi bị chen ngang bởi delay mẫu lạ"""
    res = np.zeros(len(delays))
    for s in range(reps):
        r = np.random.default_rng(100+s); W = np.zeros((N,N))
        for p in pat(r, 200): write(W, p, cap)
        t = pat(r)[0]; write(W, t, cap)
        for g in gaps:
            for p in pat(r, g): write(W, p, cap)
            write(W, t, cap)
        d0 = 0
        for i,d in enumerate(delays):
            for p in pat(r, d-d0): write(W, p, cap)
            d0 = d; res[i] += ok(W, t, r)
    return dict(zip(delays, (res/reps).round(2).tolist()))

def stream(cap, reread, T=400, reps=10):
    """Dòng liên tục: 25% đầu vào là nửa mảnh của một mẫu cũ (cách 3-15 bước), còn lại là mẫu mới.
    'Bật ra' khi trạng thái dựng lại khớp phần nhìn thấy của đầu vào >= 0.9."""
    hit=ncue=fa=nnew=wrong=0; cued=[]; unc=[]
    for s in range(reps):
        r = np.random.default_rng(500+s); W = np.zeros((N,N)); hist=[]; last={}
        for t in range(T):
            if t>50 and r.random()<.25:
                b = r.integers(3,16); k = t-b
                if k in last:
                    p = last[k]; x = half(p, r); y = settle(W, x)
                    v = x!=0; pop = (y[v]==x[v]).mean()*2-1 >= .9
                    if t>200:
                        ncue+=1; hit += pop and y@p/N>.9; wrong += pop and y@p/N<=.9
                    if reread and pop: write(W, y, cap)
                    hist.append((k,t,p)); continue
            p = pat(r)[0]; vis = half(p, r); y = settle(W, vis); v = vis!=0
            if t>200: nnew+=1; fa += (y[v]==vis[v]).mean()*2-1 >= .9
            write(W, p, cap); last[t]=p
        c = {k for k,_,_ in hist}
        for k,p in last.items():
            if 15 <= T-1-k <= 40: (cued if k in c else unc).append(ok(W,p,r))
    return dict(bat_dung=round(hit/ncue,3), bat_sai=round(wrong/ncue,3), bat_nham_voi_mau_la=round(fa/nnew,4),
        con_nho_neu_tung_duoc_goi=round(float(np.mean(cued)),2), con_nho_neu_khong=round(float(np.mean(unc)),2), n=(ncue,nnew,len(cued),len(unc)))

if __name__ == "__main__":
    for c in (None,.2,.3,.4,.6): print('trần',c, age_curve(c))
    C=.4
    for name,g in dict(mot_lan=[],bon_lan_don=[0,0,0],bon_lan_rai5=[5,5,5],bon_lan_rai10=[10,10,10]).items():
        print(name, exposures(C,g))
    for rr in (False,True): print('đọc-rồi-ghi',rr, stream(C,rr))
