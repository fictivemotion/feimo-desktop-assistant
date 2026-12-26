'use strict';
const phases={starting:1,listening:2,paused:3,finishing:4,polishing:4};

// Only send scalar presentation data to the Dock. The original hidden voice
// renderer continues to own the exact same microphone stream across transitions.
class DockPresence{
  constructor({getHub,showCapsule,blocked}){
    Object.assign(this,{getHub,showCapsule,blocked});
    this.music=false;this.phase=0;this.seconds=0;this.level=0;
    this.route='';this.last='';
  }
  setMusic(state){
    const active=!!(state?.anyPlaying??state?.playing);
    if(active===this.music)return;
    this.music=active;this.paint();
    const panel=this.getHub()?.panel;
    if(panel?.id==='home')panel.refresh();
  }
  paint(){
    const driver=this.getHub()?.driver;
    if(!driver?.avatar)return;
    const args=[+this.music,this.phase,this.seconds,this.level];
    const key=args.join(':');
    if(this.last===key&&driver===this.driver)return;
    this.driver=driver;this.last=key;
    driver.avatar(...args);
  }
  surface(){
    const hub=this.getHub();
    if(this.blocked()||hub?.suspended)return 'off';
    return !hub?.closed&&(hub?.only||hub?.config.enabled)&&hub.driver?.visible?.()?'dock':'capsule';
  }
  sync(){
    if(!this.phase)return;
    const next=this.surface();
    if(next===this.route)return;
    this.route=next;
    this.showCapsule(next==='capsule');
  }
  update(state){
    this.phase=state.active?(phases[state.phase]||1):0;
    this.seconds=this.phase?Math.max(0,Math.floor(state.elapsed||0)):0;
    this.level=this.phase===2?Math.round(Math.max(0,Math.min(1,state.level||0))*1000):0;
    this.paint();
    if(this.phase){
      this.sync();
      if(!this.timer){
        this.timer=setInterval(()=>this.sync(),65);
        this.timer.unref?.();
      }
      return this.route;
    }
    const route=this.route||this.surface();
    this.stop();
    return route;
  }
  stop(){
    clearInterval(this.timer);this.timer=null;this.phase=0;this.route='';
  }
}
module.exports={DockPresence};
