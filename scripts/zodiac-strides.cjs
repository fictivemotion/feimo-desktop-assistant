'use strict';
// Offline sculpting pass. Only the FeiMo PNG masters and the local hoof
// solver are inputs. Bake a complete continuous silhouette at every phase.
const fs=require('node:fs'),path=require('node:path');
const sharp=require('sharp');
const dir=path.resolve(__dirname,'../renderer/cursor-image');
const {solve,specs,contours}=require(path.join(dir,'gait'));
const {min,max,round,abs,sin,cos,sqrt,PI}=Math;
const N=512, AREA=N*N;
const saturate=x=>max(0,min(1,x));
const smooth=x=>(x=saturate(x),x*x*(3-2*x));
const mix=(a,b,t)=>a+(b-a)*t;
const blend=(a,b,k)=>max(a,b)+max(0,k-abs(a-b))**2/(4*k);
const pixels=()=>new Float32Array(AREA);
const field=()=>pixels().fill(-150);

function silhouette(body){
  // Subpixel 2-pass distance transform of the central mass.
  const dist=new Float32Array(AREA);
  for(let k=0;k<AREA;k++)dist[k]=body[4*k+3]>127?100:-100;
  function pass(start,end,step) {
    for(let i=start;i!==end;i+=step){
      const v=dist[i],s=v>0;
      let best=100;
      for(let q=0;q<4;q++) {
        const j=i+step*[-1,-N,-N-1,-N+1][q];
        if(j<0||j>=AREA)continue;
        const e=dist[j];
        if((e>0)!==s)best=min(best,.5);
        else best=min(best,abs(e)+(q<2?1:1.4142));
      }
      if(best<abs(v))dist[i]=s?best:-best;
    }
  }
  pass(N+1,AREA-N-1,1);pass(AREA-N-2,N,-1);

  return dist;
}

function master(data,skin,event){
  const clip=contours[skin][event],cut=new Float32Array(N);
  let x=0;
  for(let i=2;i<clip.length;i+=6)for(let n=0;n<=500;n++){
    const t=n/500,q=1-t;
    const at=j=>q**3*clip[i-2+j]+3*q*q*t*clip[i+j]+3*q*t*t*clip[i+j+2]+t**3*clip[i+j+4];
    const xx=at(0),yy=at(1);
    while(x<=xx)cut[x++]=yy;
  }
  cut.fill(clip.at(-1),x);
  const rgb=Buffer.from(data);
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const i=4*(y*N+x);
    rgb[i+3]=round(data[i+3]*saturate(cut[x]-y));
    // The chosen master has a raised foreleg in front of the chest.
    // Continue the adjacent shoulder finish under that occluded portion.
    if(event==='move' && y>250 && x<180) {
      const wood=skin==='horse';
      const w=smooth((y-(wood?276:315))/13)*smooth((175-x)/42);
      const sx=wood?159:176,sy=min(y,366);
      const j=4*(N*sy+sx+round(7*sin(y*.065+x*.013)));
      const c=wood?[135,74,39]:[199,192,177];
      for(let b=0;b<3;b++)rgb[i+b]=round(mix(rgb[i+b],.68*c[b]+.32*data[j+b],w));
    }
  }
  return {rgb,data,dist:silhouette(rgb)};
}

function limb(body,leg,wood) {
  const {root:a,knee:b,ankle:c,toe:d,fore,near,rollToe}=leg;
  const sc=(near?1:.87)*(wood?1:1.16);
  // A continuous tube follows the rounded carpus or hock and narrows
  // towards the fetlock. The hooves have softly rounded flat soles.
  const r0=sc*(fore?36:42),r1=sc*(fore?19:21),r2=sc*(wood?15.7:17);
  const u=fore?.28:.33, v=.32;
  const p={x:mix(b.x,a.x,u),y:mix(b.y,a.y,u)};
  const q={x:mix(b.x,c.x,v),y:mix(b.y,c.y,v)};
  const points=[[a.x,a.y,r0],[p.x,p.y,mix(r1,r0,u*.70)]];
  for(let i=1;i<=5;i++){
    const t=i/5,w=1-t;
    points.push([w*w*p.x+2*t*w*b.x+t*t*q.x,w*w*p.y+2*t*w*b.y+t*t*q.y,
      w*w*points[1][2]+2*t*w*r1+t*t*mix(r1,r2,v)]);
  }
  const sn=sin(rollToe),cs=cos(rollToe);
  points.push([c.x,c.y,r2*.96],[d.x+sn*8,d.y-cs*8,r2]);
  const lower=field(),thickness=pixels();
  let loX=512,hiX=0,loY=512,hiY=0;
  for(let j=1;j<points.length;j++){
    const [x,y,r]=points[j-1],[X,Y,R]=points[j];
    const dx=X-x,dy=Y-y,ll=max(.001,dx*dx+dy*dy),m=max(r,R)+14;
    const left=max(1,Math.floor(min(x,X)-m)),right=min(510,Math.ceil(max(x,X)+m));
    const top=max(1,Math.floor(min(y,Y)-m)),bottom=min(510,Math.ceil(max(y,Y)+m));
    loX=min(loX,left);loY=min(loY,top);hiX=max(hiX,right);hiY=max(hiY,bottom);
    for(let yy=top;yy<=bottom;yy++)for(let xx=left;xx<=right;xx++){
      const i=yy*N+xx,t=saturate(((xx-x)*dx+(yy-y)*dy)/ll);
      const ux=xx-x-dx*t,uy=yy-y-dy*t,rad=r+(R-r)*t;
      let f=rad-sqrt(ux*ux+uy*uy);
      if(j>=points.length-2){
        const sole=sn*(xx-d.x)-cs*(yy-d.y);
        f=-blend(-f,-sole,wood?9:14);
      }
      if(f>lower[i]){lower[i]=f;thickness[i]=rad;}
    }
  }
  for(let y=loY;y<=hiY;y++)for(let x=loX;x<=hiX;x++){
    const i=y*N+x;
    if(lower[i]<=-16)continue;
    const fuse=smooth((d.y-y)/50)*.68+smooth((a.y+52-y)/39)*.32;
    const amount=fuse*(wood?30:36)+.1;
    const f=lower[i];
    if(f>body.d[i]){
      body.size[i]=thickness[i];body.root[i]=a.y;
      body.medial[i]=saturate((y-a.y)/max(12,d.y-a.y));
    }
    body.d[i]=blend(body.d[i],f,.1+amount*.20);
  }
}

function roundSurface(d) {
  // Smooth normals across the limb joints, leaving the outer alpha intact.
  const z=pixels();
  for(let i=N*198;i<N*490;i++) {
    let s=0;
    for(let j=-2;j<=2;j++){
      const k=i+j*N;
      s+=max(-12,d[k-2])+2*max(-12,d[k-1])+3*max(-12,d[k])+2*max(-12,d[k+1])+max(-12,d[k+2]);
    }
    z[i]=s/45;
  }
  return z;
}

function bake(base,skin,event,phase,pace=1){
  const {rgb,data,dist}=base,wood=skin==='horse';
  const gait=solve(skin,{event,travel:phase*specs[skin][event].span,pace});
  const {x:offsetX,y:offsetY,angle}=gait;
  const parts=[0,1].map(()=>({d:field(),size:pixels(),root:pixels(),medial:pixels()}));
  for(const leg of gait.legs)limb(parts[+leg.near],leg,wood);
  for(const p of parts)p.z=roundSurface(p.d);
  const [far,near]=parts;
  const dst=Buffer.alloc(4*AREA);

  const color=new Float32Array(3),light=new Float32Array(3);
  function pigment(p,k,x,y,back) {
    const s=p.z, r=max(12,p.size[k]);
    const gradX=max(-1,min(1,(s[k+1]-s[k-1])*.5)),gradY=max(-1,min(1,(s[k+N]-s[k-N])*.5));
    const slope=saturate(1-max(0,s[k])/r);
    const normal=sqrt(max(0,1-slope*slope));
    const response=(gradX*.50+gradY*.31)*slope+normal*.54;
    const sky=smooth((response-.41)/.45)*smooth((.19+p.medial[k])/.55);
    const glint=(wood?25:16)*sky**2;
    const dark=back?(wood?-.20:-.155):0;
    // Sample the material of this character alone. Neutralise the baked
    // lighting in the sample and shade the unified surface at the new normal.
    const tx=round(227+54*sin(x*.014+1.6+y*.003)+18*sin(x*.025-y*.022));
    const ty=round((event==='dash'?290:331)+28*sin(y*.031+x*.008));
    const source=(ty*N+tx)*4;
    const high=(data[source+1]-data[source+1-4*7])*(wood?.68:.27);
    const lum=(wood?.80:.929)+dark+response*(wood?.44:.175)-p.medial[k]*(wood?.048:.012);
    const red=wood?133:198,green=wood?73:190,blue=wood?38:174;
    light[0]=red*lum+glint+high;
    light[1]=green*lum+glint+high;
    light[2]=blue*lum+glint+high;
  }
  const ca=cos(angle),sa=sin(angle);
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const i=y*N+x,j=4*i;
    const X=x-256-offsetX,Y=y-256-offsetY;
    let u=256+X*ca+Y*sa,v=256-X*sa+Y*ca;
    // The neck and tail rotate about independent sockets. The soft collar
    // belongs to the shoulder, never to the eye, ear or silhouette tip.
    const hx=wood?181:176, hy=event==='drag'?307:234, tx=wood?340:367,ty=event==='dash'?196:227;
    if(u<308 && v<hy+38) {
      const w=smooth((hy+38-v)/79)*smooth((308-u)/65);
      const a=w*gait.head,dx=u-hx,dy=v-hy;
      u=hx+dx*cos(a)+dy*sin(a);v=hy-dx*sin(a)+dy*cos(a);
    }else if(u>302 && v<ty+55){
      const w=smooth((u-302)/68)*smooth((ty+55-v)/77);
      const a=w*gait.tail,dx=u-tx,dy=v-ty;
      u=tx+dx*cos(a)+dy*sin(a);v=ty-dx*sin(a)+dy*cos(a);
    }
    const l=Math.floor(u),t=Math.floor(v);
    let body=-150, alpha=0;
    if(l>0&&l<510&&t>0&&t<510){
      const a=u-l,b=v-t,h=t*N+l;
      const wa=(1-a)*(1-b),wb=a*(1-b),wc=b*(1-a),wd=a*b;
      body=wa*dist[h]+wb*dist[h+1]+wc*dist[h+N]+wd*dist[h+N+1];
      const p=h*4;
      alpha=(wa*rgb[p+3]+wb*rgb[p+7]+wc*rgb[p+2051]+wd*rgb[p+2055])/255;
      const ix=alpha>.88?p:(round(v)*N+round(u))*4;
      for(let c=0;c<3;c++)color[c]=alpha>.88?
        wa*rgb[p+c]+wb*rgb[p+4+c]+wc*rgb[p+2048+c]+wd*rgb[p+2052+c]:
        rgb[ix+c];
    }else color.fill(0);
    const f=far.d[i],n=near.d[i];
    if(max(f,n)<=-12){
      if(alpha>0){
        for(let c=0;c<3;c++)dst[j+c]=round(color[c]);
        dst[j+3]=round(alpha*255);
      }
      continue;
    }
    const lower=smooth((y-(wood?256:263))/60);
    const distance=blend(body,n,(wood?26:35)*lower+.01);
    const contour=blend(distance,f,9);
    if(contour<-.5)continue;
    const coverage=saturate(contour+.5);
    if(n>-12){
      pigment(near,i,x,y,false);
      const volume=1-smooth((body+3)/(wood?26:30));
      const surface=smooth((n+12)/29)*smooth((y-near.root[i]+6)/55);
      const join=volume+(1-volume)*surface*(wood?.79:.82);
      const seam=smooth((n+11)/18);
      const pct=alpha<.95?1:min(1,join*max(seam,1-smooth((body+6)/18)));
      for(let c=0;c<3;c++)color[c]=mix(color[c],light[c],pct);
    }
    if(f>-12){
      pigment(far,i,x,y,true);
      const visible=(alpha<.95&&n<=-12)?1:1-smooth((distance+2.5)/5);
      for(let c=0;c<3;c++)color[c]=mix(color[c],light[c],visible);
    }
    for(let c=0;c<3;c++)dst[j+c]=min(255,max(0,round(color[c])));
    dst[j+3]=round(255*coverage);
  }
  return dst;
}

const frame=raw=>sharp(raw,{raw:{channels:4,width:N,height:N}});
async function run(skin,event,test){
  const data=await sharp(path.join(dir,'zodiac',skin,event+'.png')).ensureAlpha().raw().toBuffer();
  const base=master(data,skin,event), blocks=[];
  const size=test?254:256,cols=test?5:8,rows=test?2:8;
  for(let i=0;i<rows*cols;i++) {
    const raw=bake(base,skin,event,i/(rows*cols));
    const piece=await frame(raw).resize(size).png().toBuffer();
    blocks.push({input:piece,left:size*(i%cols),top:size*Math.floor(i/cols)});
  }
  const composite=sharp({create:{width:size*cols,height:size*rows,channels:4,
    background:test?(skin==='horse'?'#efebe2':'#475759'):'#00000000'}}).composite(blocks);
  if(test)await composite.png().toFile(path.resolve(skin+'-'+event+'-check.png'));
  else{
    const out=path.join(dir,'strides');
    fs.mkdirSync(out,{recursive:true});
    const meta=await composite.webp({quality:94,alphaQuality:100,effort:5}).toFile(path.join(out,skin+'-'+event+'.webp'));
    console.log(skin,event,meta.size);
  }
}
(async()=>{
  for(const skin of ['sheep'])for(const event of ['move','dash','drag']){
    if(process.argv[2] && !process.argv[2].startsWith('--') && process.argv[2]!==event)continue;
    await run(skin,event,process.argv.includes('--check'));
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
