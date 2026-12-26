// Build targets FeimoDevices and FeimoMixerTest, then run this script on Windows.
'use strict';
const {spawn,execFileSync}=require('node:child_process');
const {createInterface}=require('node:readline');
const assert=require('node:assert/strict');
const path=require('node:path');
const folder=path.resolve(__dirname,'../../../tools/desktop-devices-build/Release');
const run=(...args)=>JSON.parse(execFileSync(path.join(folder,'FeimoDevices.exe'),args,{
  windowsHide:true,encoding:'utf8',timeout:5000
}));
async function verify(){
  const before=run('mixer').items;
  const fixture=spawn(path.join(folder,'FeimoMixerTest.exe'),[],{windowsHide:true,stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:fixture.stdout})[Symbol.asyncIterator]();
  try{
    // The fixture computes its own endpoint-bound ID independently. Never
    // select an existing user's session, even when application labels collide.
    const id=(await lines.next()).value;
    assert.match(id,/^[a-f0-9]{32}$/);
    assert(!before.some(row=>row.id===id));
    const row=()=>{
      const list=run('mixer');
      assert(list.ok&&list.endpoint);
      const group=list.items.filter(x=>x.id===id);
      assert.equal(group.length,1);
      assert.equal(group[0].label,'FeimoMixerTest');
      assert.equal(group[0].active,true);
      return group[0];
    };
    assert.match(row().icon,/^data:image\/png;base64,iVBOR/);
    const update=async(key,value,level,muted)=>{
      assert.equal(run(key,id,String(value)).ok,true);
      fixture.stdin.write('?');
      const actual=(await lines.next()).value.trim().split(' ').map(Number);
      assert.deepEqual(actual,[level,muted,level,muted]);
      const shown=row();
      assert.equal(shown.volume,level);
      assert.equal(shown.muted,!!muted);
    };
    assert.equal(run('mixVolume',id,'101').ok,false);
    assert.equal(run('mixMute',id,'2').ok,false);
    await update('mixVolume',37,37,Number(row().muted));
    await update('mixMute',1,37,1);
    await update('mixVolume',0,0,1);
    await update('mixVolume',100,100,1);
    await update('mixMute',0,100,0);
    console.log('Silent active + paused sessions grouped. Volume, mute, PNG and validation passed.');
  }finally{
    fixture.stdin.end();
  }
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
