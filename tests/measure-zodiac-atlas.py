"""Derive non-visual padding and contact measurements from delivered RGBA sheets.

Run against the artist's export root without copying textures into source control.
Only alpha coverage, never source RGB, participates in the measurements.
"""
import argparse
import json
import math
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

KEYS = 'idle walk run dragWalk turn left right both stretch drop roll wheelDown sit lie sleep wake purr dizzy meow loading delete undo copy paste'.split()
IDS = 'mouse ox tiger rabbit dragon snake horse sheep monkey rooster dog pig'.split()
OUT = Path(__file__).resolve().parents[1] / 'renderer/cursor-image/atlas'
CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
CONTACT = ('left', 'right', 'dragWalk', 'stretch')


def measure(metadata):
    file, view, clip = metadata
    with Image.open(file) as image:
        assert image.mode == 'RGBA' and image.size == (2048, clip['rows']*256), file
        alpha = np.asarray(image.getchannel('A')).reshape(clip['rows'],256,8,256)
    # Trim only margins whose pixels are zero at *every* point in the
    # animation, including both bridges. Keep a two-pixel transparent gutter.
    mask = alpha.max(axis=(0,2))
    y,x = np.where(mask)
    assert x.size > 0, file
    bounds = (x.min(), y.min(), 255-x.max(), 255-y.max())
    l,t,r,b = margins = [max(0,int(v)-2)//4 for v in bounds]
    keep = (1-(l+r)/64)*(1-(t+b)/64)
    word = ''.join(CHARS[v] for v in margins)
    key = clip['key']
    if key not in CONTACT:
        return word, keep, None
    angle = view*math.pi/12
    # Front feet occupy opposite sides in a head-on view. In profile the
    # forward extremity is a better target than the foreleg behind the nose.
    side = {'left':1,'right':-1}.get(key,0)
    goal = np.array([128-118*math.cos(angle)+side*math.sin(angle)*30,
                     128+118*math.sin(angle)+(35+side*12*math.cos(angle))*(side!=0)])
    samples=[]
    n=clip['framesMain']
    for i in range(8+n//4,8+3*n//4,2):
        a=alpha[i//8,:,i%8,:]
        yy,xx=np.where(a>=160)
        assert xx.size, file
        j=np.argmin((xx-goal[0])**2+(yy-goal[1])**2)
        xy=np.array([xx[j],yy[j]])
        diff=goal-xy
        samples.append(xy+diff/max(1,np.linalg.norm(diff))*6)
    return word,keep,np.median(samples,axis=0)


def run():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('--jobs',type=int,default=3)
    parser.add_argument('--partial',action='store_true')
    parser.add_argument('--only',nargs='+',choices=IDS,default=IDS)
    args=parser.parse_args()
    partial=args.partial or args.only!=IDS
    result,crop={},{}
    paths=OUT/'contacts.json',OUT/'margins.js'
    if partial and all(p.exists() for p in paths):
        result=json.loads(paths[0].read_text('utf8'))
        crop=json.loads(paths[1].read_text('utf8').split('Object.freeze(',1)[1].split(');',1)[0])
    def save():
        paths[0].write_text('{\n'+',\n'.join('  '+json.dumps(key)+': '+json.dumps(result[key],separators=(',',':')) for key in IDS if key in result)+'\n}\n',encoding='utf8')
        records={k:crop[k] for k in IDS if k in crop}
        paths[1].write_text("'use strict';\n// Zero-alpha margins, four six-bit counts per view. See tests/measure-zodiac-atlas.py.\n((root)=>{\n  const margins=Object.freeze("+json.dumps(records,indent=2)+");\n  if(typeof module==='object')module.exports=margins;\n  else root.FeimoAtlasMargins=margins;\n})(globalThis);\n",encoding='utf8')
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        for species in args.only:
            d=args.source/species
            if args.partial and len(list(d.glob('*/v??.png')))!=576:
                print('pending',species,flush=True)
                continue
            jobs=[]
            for key in KEYS:
                md=json.loads((d/key/'index.json').read_text('utf-8-sig'))
                assert md['key']==key and md['profile']==species and md['fps']==24
                assert md['frames']==md['framesMain']+16 and md['mainStart']==8 and md['cols']==8 and md['tile']==256 and len(md['views'])==24
                for v in range(24):jobs.append((d/key/('v%02d.png'%v),v,md))
            values=list(pool.map(measure,jobs))
            out=[]
            for v in range(24):
                tap,alt,push,brace=[values[KEYS.index(key)*24+v][2] for key in CONTACT]
                out.append(np.rint(np.r_[tap,alt,push*.67+brace*.33]).astype(int).tolist())
            result[species]=out
            crop[species]=[''.join(s[0] for s in values[i:i+24]) for i in range(0,len(values),24)]
            print(species,len(values),'sheets',round(100*np.mean([v[1] for v in values]),1),'% kept',flush=True)
            if partial:save()
    if not partial:assert len(result)==12
    save()


if __name__=='__main__':run()
