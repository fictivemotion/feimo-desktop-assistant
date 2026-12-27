'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const sharp=require('sharp');
const {ZodiacMotion}=require('../renderer/cursor-image/motion');

const folder=path.join(__dirname,'../renderer/cursor-image/views');
const tile=384, count=64, directions=24;
const pitch=tile+2, mask=new Uint8Array(pitch*pitch), queue=new Uint32Array(tile*tile);
const offsets=[-pitch-1,-pitch,-pitch+1,-1,1,pitch-1,pitch,pitch+1];
const p90=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length*.9)];
const pad=i=>String(i).padStart(2,'0');

function cell(data,n,columns){
  const pixels=Buffer.allocUnsafe(tile*tile*4);
  const width=columns*tile,left=(n%columns)*tile,top=Math.floor(n/columns)*tile;
  let area=0,mass=0,xsum=0,ysum=0,border=0,largest=0;
  for(let y=0;y<tile;y++){
    const start=4*((top+y)*width+left);
    data.copy(pixels,y*tile*4,start,start+tile*4);
    for(let x=0;x<tile;x++){
      const alpha=pixels[(y*tile+x)*4+3];
      if(!alpha)continue;
      mass+=alpha;xsum+=x*alpha;ysum+=y*alpha;
      if(!x||!y||x===tile-1||y===tile-1)border++;
      if(alpha>=32){mask[(y+1)*pitch+x+1]=1;area++;}
    }
  }
  // Flood-fill each eight-connected component, clearing the mask as we go.
  for(let i=pitch+1;i<mask.length-pitch;i++){
    if(!mask[i])continue;
    let size=1;
    queue[0]=i;mask[i]=0;
    for(let head=0;head<size;head++){
      const pixel=queue[head];
      for(const offset of offsets){
        const at=pixel+offset;
        if(mask[at]){mask[at]=0;queue[size++]=at;}
      }
    }
    largest=Math.max(largest,size);
  }
  return {pixels,mass,x:xsum/mass,y:ysum/mass,area,border,detached:area-largest};
}

// Compare premultiplied colour as well as coverage. Opposite views may have
// symmetric outlines but still reveal new surfaces and different lighting.
function difference(a,b,mirror=false){
  const p=a.pixels,q=b.pixels;
  let alpha=0,rgb=0;
  const axis=Math.round(a.x+b.x),dy=Math.round(b.y-a.y);
  for(let y=0;y<tile;y++){
    const sy=mirror?y+dy:y;
    for(let x=0;x<tile;x++){
      const sx=mirror?axis-x:x;
      const i=(y*tile+x)*4,j=(sy*tile+sx)*4;
      const u=p[i+3],v=sx>=0&&sx<tile&&sy>=0&&sy<tile?q[j+3]:0;
      if(!u&&!v)continue;
      alpha+=Math.abs(u-v);
      for(let k=0;k<3;k++)rgb+=Math.abs(p[i+k]*u-(v?q[j+k]*v:0));
    }
  }
  const mean=(a.mass+b.mass)/2;
  return {change:(alpha+rgb/(3*255))/mean,shift:Math.hypot(a.x-b.x,a.y-b.y)};
}

async function readAtlas(prefix,view,columns,source=folder){
  const width=columns*tile;
  const name=prefix+'-'+pad(view)+'.webp',atlas=sharp(path.join(source,name));
  const info=await atlas.metadata();
  assert.deepEqual([info.format,info.width,info.height,info.hasAlpha],['webp',width,width,true],name);
  const raw=await atlas.toColourspace('srgb').raw().toBuffer();
  assert.equal(raw.length,width*width*4,name);
  const frames=[];
  for(let n=0;n<columns*columns;n++){
    const f=cell(raw,n,columns),id=name+' cell '+n;
    assert.ok(f.area>tile*tile*.06,id+' nearly empty');
    assert.equal(f.border,0,id+' touches a tile edge');
    assert.ok(f.detached<=6,id+' has '+f.detached+' disconnected pixels');
    frames.push(f);
  }
  return frames;
}

async function checkAtlas(prefix,view){
  const frames=await readAtlas(prefix,view,8),name=prefix+'-'+pad(view)+'.webp';
  const steps=frames.map((f,i)=>difference(f,frames[(i+1)%count]));
  const normal=p90(steps.slice(0,-1).map(d=>d.change));
  const limit=Math.min(.37,normal*1.9+.012);
  for(const [i,{change,shift}] of steps.entries()){
    const pair=name+' '+i+'→'+((i+1)%count);
    assert.ok(change>.0001,pair+' repeated a pose');
    assert.ok(change<=limit && shift<3.5*tile/144,pair+' discontinuity '+change.toFixed(4)+', shift '+shift.toFixed(2));
  }
  // Retain three samples per heading, releasing the decoded sheet and other cells.
  return {samples:[frames[3],frames[24],frames[45]],wrap:steps.at(-1).change};
}

test('the direction folder contains all and only the shipped views',()=>{
  assert.ok(ZodiacMotion.skins.length);
  const expected=[];
  for(const skin of ZodiacMotion.skins)for(const key of ['keys','move','dash','drag']){
    for(let view=0;view<directions;view++)expected.push(skin+'-'+key+'-'+pad(view)+'.webp');
  }
  assert.deepEqual(fs.readdirSync(folder).filter(f=>f.endsWith('.webp')).sort(),expected.sort());
});

for(const skin of ZodiacMotion.skins){
  test(skin+' has 16 connected, unclipped key poses in every direction',async()=>{
    for(let view=0;view<directions;view++)await readAtlas(skin+'-keys',view,4);
  });
}

for(const skin of ZodiacMotion.skins)for(const gait of ['move','dash','drag']){
  const prefix=skin+'-'+gait;
  test(prefix+' covers 24 distinct views with connected, unclipped 64-frame cycles',async t=>{
    const views=[];
    for(let i=0;i<directions;i++)views.push(await checkAtlas(prefix,i));
    const neighbours=[];
    let nearest=Infinity,reflection=Infinity;
    for(let i=0;i<directions;i++)for(let j=i+1;j<directions;j++){
      const a=views[i].samples,b=views[j].samples;
      const mean=mirror=>a.reduce((sum,f,k)=>sum+difference(f,b[k],mirror).change,0)/a.length;
      const direct=mean(false),flipped=mean(true);
      const pair=prefix+' '+pad(i)+' / '+pad(j);
      assert.ok(direct>.006,pair+' duplicate views');
      assert.ok(flipped>.006,pair+' reflected copies');
      nearest=Math.min(nearest,direct);reflection=Math.min(reflection,flipped);
      if(j===i+1)neighbours[i]=direct;
      if(i===0 && j===directions-1)neighbours[j]=direct;
    }
    const limit=2*p90(neighbours.slice(0,-1))+.035;
    for(const [i,change] of neighbours.entries()){
      assert.ok(change<=limit,prefix+' direction jump '+i+'→'+((i+1)%directions)+': '+change.toFixed(3));
    }
    t.diagnostic('1536 poses, closest pair '+nearest.toFixed(3)+', closest mirror '+reflection.toFixed(3)+
      ', maximum 63→0 change '+Math.max(...views.map(v=>v.wrap)).toFixed(3)+
      ', 23→0 change '+neighbours.at(-1).toFixed(3));
  });
}

test('both hoof taps, pushing and the fall use intact full-body poses at all 24 angles',async()=>{
  for(const skin of ZodiacMotion.skins)for(let view=0;view<24;view++){
    const play=await readAtlas(skin,view,5,path.join(folder,'../play'));
    const fall=await readAtlas(skin,view,4,path.join(folder,'../fall'));
    assert.ok(difference(play[0],fall[0]).change<.02,'neutral anchor differs at '+view);
    for(const pair of [[0,8],[0,16],[8,16],[0,24]]){
      assert.ok(difference(play[pair[0]],play[pair[1]]).change>.01,'identical play poses '+pair+' at '+view);
    }
    assert.ok(difference(fall[0],fall[15]).change>.15,'missing fall at '+view);
  }
});

test('compact turning sheets include every 192 px gait frame at every angle',async()=>{
  const compact=path.join(folder,'../compact'),side=192;
  const expected=[];
  for(const skin of ZodiacMotion.skins)for(const gait of ['move','dash','drag']){
    for(let v=0;v<directions;v++){
      const name=skin+'-'+gait+'-'+pad(v)+'.webp';
      expected.push(name);
      const atlas=sharp(path.join(compact,name));
      const info=await atlas.metadata();
      assert.deepEqual([info.format,info.width,info.height,info.hasAlpha],['webp',8*side,8*side,true],name);
      const mask=await atlas.extractChannel('alpha').raw().toBuffer();
      const area=new Uint32Array(count);
      for(let y=0;y<8*side;y++)for(let x=0;x<8*side;x++){
        if(mask[y*8*side+x]>=32)area[Math.floor(y/side)*8+Math.floor(x/side)]++;
      }
      for(const [index,ink] of area.entries())assert.ok(ink>side*side*.06,name+' nearly empty cell '+index);
    }
  }
  assert.deepEqual(fs.readdirSync(compact).sort(),expected.sort());
});
