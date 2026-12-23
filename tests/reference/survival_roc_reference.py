# Reference numbers for tests/survival-roc.test.js. Run from this directory: python3 survival_roc_reference.py (needs numpy, pandas, scipy,
# scikit-learn, statsmodels and lifelines). It reads the two simulated sample sets from js/lib/survival.js and writes ref.json; the
# values in the test file were produced by this script (lifelines 0.30.3, scipy 1.18.1, scikit-learn 1.10.0).
import json, subprocess, itertools, math
import numpy as np, pandas as pd
from lifelines import KaplanMeierFitter
from lifelines.statistics import multivariate_logrank_test, pairwise_logrank_test, logrank_test
from lifelines.utils import median_survival_times
from scipy import stats
from sklearn.metrics import roc_auc_score, roc_curve
from statsmodels.stats.proportion import proportion_confint

# ---- datasets: read the sample sets straight out of the Xook source ----
js = subprocess.check_output(["node","-e","const S=require('../../js/lib/survival.js');console.log(JSON.stringify({x:S.SAMPLES.xenograft.data,p:S.SAMPLES.pfs.data}))"]).decode()
d = json.loads(js)
def table(txt):
    rows=[r.split("\t") for r in txt.split("\n")[1:]]
    return pd.DataFrame({"t":[float(r[0]) for r in rows],"e":[int(r[1]) for r in rows],"g":[r[2] for r in rows]})
leuk = pd.DataFrame({
 "t":[6,6,6,6,7,9,10,10,11,13,16,17,19,20,22,23,25,32,32,34,35]+[1,1,2,2,3,4,4,5,5,8,8,8,8,11,11,12,12,15,17,22,23],
 "e":[1,1,1,0,1,0,1,0,0,1,1,0,0,0,1,1,0,0,0,0,0]+[1]*21,
 "g":["6-MP"]*21+["Control"]*21})
sets = {"leukemia":leuk, "xenograft":table(d["x"]), "pfs":table(d["p"])}
out = {"km":{}, "logrank":{}, "pairs":{}, "hr":{}}
def hr_manual(a,b):
    # independent log-rank O-E and V for two groups, straight from the definition
    tt = np.unique(np.concatenate([a.t[a.e==1], b.t[b.e==1]]))
    O=E=V=0.0
    for t in tt:
        na=(a.t>=t).sum(); nb=(b.t>=t).sum(); n=na+nb
        da=((a.t==t)&(a.e==1)).sum(); db=((b.t==t)&(b.e==1)).sum(); dd=da+db
        O+=db; E+=dd*nb/n
        if n>1: V+=dd*(na/n)*(nb/n)*(n-dd)/(n-1)
    lh=(O-E)/V; se=1/math.sqrt(V)
    return dict(hr=math.exp(lh),lo=math.exp(lh-1.959963984540054*se),hi=math.exp(lh+1.959963984540054*se),O=O,E=E,V=V)
for name,df in sets.items():
    groups = list(dict.fromkeys(df.g))
    out["km"][name]={}
    for g in groups:
        s=df[df.g==g]
        kmf=KaplanMeierFitter(alpha=0.05).fit(s.t,s.e)
        sf=kmf.survival_function_["KM_estimate"]
        ci=kmf.confidence_interval_
        ev=sorted(set(s.t))
        rows=[]
        # scipy: plain ("linear") and log-log intervals, and the survival function
        res=stats.ecdf(stats.CensoredData(uncensored=s.t[s.e==1].values, right=s.t[s.e==0].values))
        sfs=res.sf
        cl=sfs.confidence_interval(0.95,method="linear")
        cll=sfs.confidence_interval(0.95,method="log-log")
        for t in ev:
            S=float(sf.loc[:t].iloc[-1]) if t>=sf.index.min() else 1.0
            lo=float(ci.loc[:t].iloc[-1,0]); hi=float(ci.loc[:t].iloc[-1,1])
            sc=float(sfs.evaluate(t))
            lin=(float(cl.low.evaluate(t)),float(cl.high.evaluate(t)))
            ll=(float(cll.low.evaluate(t)),float(cll.high.evaluate(t)))
            rows.append(dict(t=float(t),S=S,sciS=sc,lifeLo=lo,lifeHi=hi,linLo=lin[0],linHi=lin[1],llLo=ll[0],llHi=ll[1]))
        mci=median_survival_times(kmf.confidence_interval_)
        med=kmf.median_survival_time_
        out["km"][name][g]=dict(rows=rows,median=None if np.isinf(med) else float(med),
            medCI=[None if np.isinf(x) else float(x) for x in mci.values[0]], n=int(len(s)), events=int(s.e.sum()))
    r=multivariate_logrank_test(df.t,df.g,df.e)
    out["logrank"][name]=dict(chi2=float(r.test_statistic),p=float(r.p_value),df=len(groups)-1)
    if len(groups)>2:
        pw=pairwise_logrank_test(df.t,df.g,df.e)
        sm=pw.summary
        def pick(a,b,c): return float(sm.loc[(a,b),c] if (a,b) in sm.index else sm.loc[(b,a),c])
        out["pairs"][name]=[dict(a=a,b=b,chi2=pick(a,b,"test_statistic"),p=pick(a,b,"p")) for a,b in itertools.combinations(groups,2)]
    out["hr"][name]=[dict(ref=groups[0],g=g,**hr_manual(df[df.g==groups[0]],df[df.g==g])) for g in groups[1:]]

# ---- ROC ----
rng=np.random.default_rng(7)
def delong(neg,pos):
    m=len(pos); n=len(neg)
    psi=lambda x,y: (x>y)+0.5*(x==y)
    V10=np.array([np.mean([psi(p,q) for q in neg]) for p in pos])
    V01=np.array([np.mean([psi(p,q) for p in pos]) for q in neg])
    auc=V10.mean()
    var=V10.var(ddof=1)/m+V01.var(ddof=1)/n
    return auc,math.sqrt(var)
def hm(auc,m,n):
    q1=auc/(2-auc);q2=2*auc*auc/(1+auc)
    return math.sqrt((auc*(1-auc)+(m-1)*(q1-auc**2)+(n-1)*(q2-auc**2))/(m*n))
roc={}
cases={
 "continuous":(np.round(rng.normal(10,2,40),2), np.round(rng.normal(12.2,2.4,32),2)),
 "ties":(np.array([1,1,2,2,2,3,3,4,5,5,6,7],float), np.array([2,3,3,4,4,5,6,6,7,7,8,9,9],float)),
 "small":(np.array([0.2,0.4,0.5,0.9,1.1]), np.array([0.8,1.3,1.6,2.0])),
}
for name,(neg,pos) in cases.items():
    y=np.r_[np.zeros(len(neg)),np.ones(len(pos))]; s=np.r_[neg,pos]
    auc=roc_auc_score(y,s); a2,se=delong(neg,pos)
    fpr,tpr,thr=roc_curve(y,s,drop_intermediate=False)
    mw=stats.mannwhitneyu(pos,neg,alternative="two-sided",method="asymptotic",use_continuity=False)
    j=tpr-fpr; k=int(np.argmax(j)) # sklearn lists strictest first, argmax keeps the first
    # confusion at the Youden cutoff and at a fixed cutoff
    def conf(c):
        tp=int((pos>=c).sum());fn=len(pos)-tp;fp=int((neg>=c).sum());tn=len(neg)-fp
        fe=stats.fisher_exact([[tp,fn],[fp,tn]])
        wl=proportion_confint(tp,len(pos),method="wilson");ws=proportion_confint(tn,len(neg),method="wilson")
        return dict(c=float(c),tp=tp,fn=fn,fp=fp,tn=tn,fisherP=float(fe.pvalue),OR=None if math.isinf(fe.statistic) else float(fe.statistic),sensCI=[float(x) for x in wl],specCI=[float(x) for x in ws])
    cut=float(thr[k]); mid=float(np.median(np.r_[neg,pos]))
    roc[name]=dict(neg=[float(x) for x in neg],pos=[float(x) for x in pos],auc=float(auc),delongAuc=float(a2),delongSE=se,
        lo=max(0,auc-1.959963984540054*se),hi=min(1,auc+1.959963984540054*se),hmSE=hm(auc,len(pos),len(neg)),
        mwP=float(mw.pvalue),youdenCut=cut,youdenJ=float(j[k]),
        curve=[[float(a),float(b)] for a,b in zip(fpr,tpr)],conf=[conf(cut),conf(mid)])
out["roc"]=roc
# Fisher: a few plain tables
out["fisher"]=[dict(t=t,p=float(stats.fisher_exact(t).pvalue)) for t in ([[8,2],[1,5]],[[10,0],[0,10]],[[3,7],[7,3]],[[50,20],[30,60]],[[0,5],[5,0]])]
def clean(o):
    if isinstance(o,float) and (math.isnan(o)): return None
    if isinstance(o,dict): return {k:clean(v) for k,v in o.items()}
    if isinstance(o,list): return [clean(v) for v in o]
    return o
json.dump(clean(out),open("ref.json","w"))
print("ok",{k:out["logrank"][k] for k in out["logrank"]})
print({n:(v["auc"],v["delongAuc"],v["youdenCut"]) for n,v in roc.items()})
