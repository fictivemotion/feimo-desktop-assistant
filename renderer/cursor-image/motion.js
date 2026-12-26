'use strict';
// Clocks in ms; locomotion and facial animation share a continuous phase.
// No input history is retained outside a short direction-change detector.
(function(root){
  const {hypot,abs,min,max,PI,sin,cos,atan2,exp}=Math;
  const sat=x=>min(1,max(0,x));
  const smooth=x=>{x=sat(x);return x*x*(3-2*x)};
  const span=(t,a,b)=>smooth((t-a)/(b-a));
  const arc=x=>atan2(sin(x),cos(x));
  const step=(a,b,ms,tau)=>a+(b-a)*(1-exp(-ms/tau));
  const rhythms={
    tabby:{cadence:1.07,wait:1770,nap:6640,blink:3090,lean:-.095},
    blue:{cadence:.91,wait:1540,nap:5890,blink:3860,lean:.072},
    tangerine:{cadence:1,wait:2050,nap:7240,blink:3450,lean:.12}
  };
  class Motion {
    constructor(coat,now=0) {
      this.mood=rhythms[coat]||rhythms.tabby;
      this.start=this.last=this.active=now;
      this.pace=this.run=this.speed=this.phase=this.compact=this.gaze=this.gazeY=this.vx=this.vy=0;
      this.ball=0;this.angle=-.05;this.neck=-.06;this.turn=0;
      this.tap=this.jump=this.wheel=this.wake=this.shake=this.moved=-Infinity;
      this.reversals=[];this.buttons=0;this.looking=0;
    }
    move(data,now) {
      const {vx=0,vy=0,buttons=0,hop,click,wheel,compact}=data;
      this.shrink=!!compact;
      const v=hypot(vx,vy);
      if(v>12||click||hop||wheel||buttons!==this.buttons){
        if(now-this.active>this.mood.nap+700)this.wake=now;
        this.active=now;
      }
      this.buttons=buttons;
      if(v>12){
        this.moved=now;
        this.vx=vx;this.vy=vy;
        if(abs(vx)>160&&abs(vx)>abs(vy)*1.28){
          const sign=Math.sign(vx);
          if(this.sign!==sign){
            this.sign=sign;
            const list=this.reversals;
            if(!list.length||now-list.at(-1).time>56)list.push({time:now,speed:abs(vx)});
            while(list.length&&now-list[0].time>1100)list.shift();
            if(list.length>=5&&now-this.shake>2250){
              this.dizzy=list.reduce((sum,e)=>sum+e.speed,0)/list.length>1410;
              this.shake=now;list.length=0;
            }
          }
        }
      }
      if(click){this.tap=now;this.pawSide=click&4?0:click&2?1:-1}
      if(hop)this.jump=now;
      if(wheel&&now-this.wheel>710){this.wheel=now;this.rollSign=Math.sign(wheel)}
    }
    rest(now){return now-this.active}
    sample(now,reduced=false) {
      const dt=min(84,max(0,now-this.last)),m=this.mood;
      this.last=now;
      if(reduced)return {angle:-.08,neck:-.12,tilt:m.lean*.7,compact:+!!this.shrink};
      const time=(now-this.start)*.001,age=this.buttons?0:this.rest(now);
      const speed=hypot(this.vx,this.vy)*(1-span(now-this.moved,33,115));
      this.speed=step(this.speed,speed,dt,speed>this.speed?31:55);
      const gaze=atan2(this.vx,this.vy);
      if(this.speed>35)this.looking=gaze;
      const watch=sin(time*1.42)*.14;
      const still=span(age,120,380);
      const sit=span(age,m.wait,m.wait+590),sleep=span(age,m.nap,m.nap+1510);
      const approachSeat=sit>this.seat?112:135;
      this.seat=step(this.seat||0,sit,dt,approachSeat);
      this.sleep=step(this.sleep||0,sleep,dt,sleep>this.sleep?170:110);
      this.pace=step(this.pace,span(this.speed,6,116),dt,66);
      this.fast=this.speed>(this.fast?240:346);
      this.run=step(this.run,+this.fast,dt,98);
      this.phase=(this.phase+dt*.001*2*PI*m.cadence*(1.15+min(1,this.speed/300)*1.61+this.run*1.36)*this.pace)%(2*PI);
      const {run,phase,pace}=this;
      this.ball=arc(this.ball+dt*.014*pace*sin(this.angle));
      const idleTarget=watch*.27+this.seat*m.lean*1.2;
      const restAngle=arc(this.looking+arc(idleTarget-this.looking)*still);
      const tapAge=now-this.tap,shakeAge=now-this.shake;
      const dazzle=span(shakeAge,0,155)*(1-span(shakeAge,1670,2110));
      const hug=this.dizzy?0:dazzle,stun=this.dizzy?dazzle:0;
      const glance=watch+this.seat*(.45*sin(time*1.55)+m.lean*1.9);
      const neckGoal=arc(restAngle+arc(glance-restAngle)*(.058+still*.79+.14*hug));
      const old=this.angle;
      this.neck=arc(this.neck+arc(neckGoal-this.neck)*(1-exp(-dt/54)));
      this.angle=arc(this.angle+arc(restAngle-this.angle)*(1-exp(-dt/100)));
      this.turn=step(this.turn,arc(this.angle-old)*45/max(8,dt),dt,154);
      this.gaze=step(this.gaze,sin(this.looking)*pace+(1-pace)*sin(1.62*time)*.7,dt,58);
      this.gazeY=step(this.gazeY,cos(this.neck)*.7,dt,95);
      this.compact=step(this.compact,+this.shrink,dt,55);
      const blinkTick=(time*1000+1580)%(m.blink+223);
      const blink=max(1-span(abs(blinkTick-102),20,94),.89*(1-span(abs(blinkTick-378),0,78))*(sin(time*.47)>.5));
      const flick=(time*1000+440)%(m.blink+950);
      const ear=.20*sin(flick*.022)*(1-span(flick,50,435));
      const hopAge=now-this.jump,wakeAge=now-this.wake;
      const hop=span(hopAge,26,115)*(1-span(hopAge,139,262));
      const stretch=span(wakeAge,0,180)*(1-span(wakeAge,285,810))*(1-pace);
      const paw=span(tapAge,0,98)*(1-span(tapAge,99,186))+.16*span(tapAge,238,345)*(1-span(tapAge,345,425));
      const batting=span(tapAge,112,185)*(1-span(tapAge,234,410));
      const drag=(this.buttons&1)?span(tapAge,191,295):0;
      const press=max(span(tapAge,93,175)*(1-span(tapAge,226,395)),span(hopAge,199,238)*(1-span(hopAge,241,312)),this.buttons ? .34 : 0);
      const spinPct=span(now-this.wheel,0,660);
      const roll=sin(PI*spinPct),spin=spinPct===1?0:2*PI*spinPct*(this.rollSign||1);
      const tilt=m.lean*(1-pace)+sin(time*2.16)*.043+this.turn*.18+sin(time*10)*hug*.135+paw*.085*(this.pawSide||1);
      return {time,ball:this.ball,angle:this.angle,neck:this.neck,phase,pace,run,ear,blink,tilt,lookX:this.gaze,lookY:this.gazeY,
        paw,batting,drag,side:this.pawSide,hop,hug,heart:sat(shakeAge/1720),roll,spin,lag:this.turn,stretch,press,stun,
        nap:this.sleep,seat:this.seat,compact:this.compact,breath:sin(time*2.5*m.cadence)*(1+this.sleep*.56)};
    }
  }
  if(typeof module!=='undefined')module.exports={Motion};else root.FeimoMotion=Motion;
})(globalThis);
