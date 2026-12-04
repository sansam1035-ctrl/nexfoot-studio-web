#!/usr/bin/env python3
"""Analyze physical switch reference and MIDI-triggered audio recorded on one stereo clock."""
import argparse,csv,math,statistics,struct,wave
def edges(samples,threshold,refractory):
    if not 0<threshold<=32768 or refractory<1:raise ValueError("threshold/refractory")
    last=-refractory;armed=True;out=[]
    for i,v in enumerate(samples):
        if abs(v)<threshold//2:armed=True
        if armed and abs(v)>=threshold and i-last>=refractory:
            out.append(i);last=i;armed=False
    return out
def pairs(left,right,max_samples):
    """Unambiguous forward matches only; reject overlaps and extra response pulses."""
    out=[];j=0
    for i,t in enumerate(left):
        while j<len(right) and right[j]<t:j+=1
        end=min(t+max_samples,left[i+1]-1 if i+1<len(left) else t+max_samples)
        k=j
        while k<len(right) and right[k]<=end:k+=1
        if k-j==1:out.append((t,right[j]))
        j=k
    return out
def stats(values):
    a=sorted(values)
    if not a:return {}
    return {"n":len(a),"min_ms":a[0],"median_ms":statistics.median(a),"p95_ms":a[math.ceil(.95*len(a))-1],"max_ms":a[-1]}
def read_wav(path):
    with wave.open(path,"rb") as f:
        if f.getnchannels()!=2 or f.getsampwidth()!=2 or f.getcomptype()!="NONE":raise ValueError("requires stereo PCM16 WAV")
        rate=f.getframerate(); frames=f.readframes(f.getnframes())
    xy=list(struct.iter_unpack("<hh",frames));return rate,[x for x,y in xy],[y for x,y in xy]
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("wav");p.add_argument("--left-threshold",type=int,required=True);p.add_argument("--right-threshold",type=int,required=True);p.add_argument("--refractory-ms",type=float,default=80);p.add_argument("--max-ms",type=float,default=1000);p.add_argument("--csv",default="latency.csv");a=p.parse_args()
    rate,l,r=read_wav(a.wav);left=edges(l,a.left_threshold,round(rate*a.refractory_ms/1000));right=edges(r,a.right_threshold,round(rate*a.refractory_ms/1000));matched=pairs(left,right,round(rate*a.max_ms/1000));ms=[(b-c)*1000/rate for c,b in matched]
    print({"reference_events":len(left),"response_events":len(right),"unmatched_references":len(left)-len(matched),**stats(ms)})
    with open(a.csv,"w",newline="") as f:
        w=csv.writer(f);w.writerow(["reference_sample","response_sample","end_to_end_ms"]);w.writerows((c,b,(b-c)*1000/rate) for c,b in matched)
if __name__=="__main__":main()
