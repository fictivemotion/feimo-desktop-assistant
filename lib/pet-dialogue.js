'use strict';

const { randomUUID } = require('node:crypto');

class AltTalkGesture {
  constructor(signal, isHandsFree = () => false) {
    this.signal = signal;
    this.isHandsFree = isHandsFree;
    this.reset();
  }
  reset() {
    this.down = false;
    this.first = -Infinity;
    this.press = null;
  }
  step(down, other, now) {
    if (other) {
      if (this.press === 'talk') this.signal('cancel');
      this.first = -Infinity;
      this.press = null;
      this.down = down;
      return;
    }
    if (down === this.down) return;
    this.down = down;
    if (down) {
      this.pressedAt = now;
      if (this.isHandsFree()) {
        this.press = 'finish';
        this.first = -Infinity;
      } else if (now - this.first <= 410) {
        this.press = 'talk';
        this.first = -Infinity;
        this.signal('start');
      } else this.press = 'first';
      return;
    }
    const press = this.press;
    this.press = null;
    if (press === 'first') this.first = now - this.pressedAt <= 300 ? now : -Infinity;
    if (press === 'talk') this.signal(now - this.pressedAt < 220 ? 'hands-free' : 'finish');
    if (press === 'finish') this.signal('finish');
  }
}

class PetDialogue {
  constructor(deps) { Object.assign(this, deps); this.history = []; }
  publish(phase, text = '', extra = {}) { this.show({phase,text,...extra}); }
  async begin() {
    this.cancel();
    const turn = { id:randomUUID(), abort:new AbortController(), config:this.config(), frames:[], samples:0, prompt:'',recording:true };
    this.turn = turn;
    this.publishCapture(turn);
    turn.recognition = this.openAsr(turn).catch(error => {
      if (this.turn === turn && !turn.abort.signal.aborted) this.fail(turn, error.message);
    });
    try {
      await this.restoring;
      if (this.turn !== turn || turn.finishing) return;
      turn.muting=Promise.resolve(this.output.begin());
      await turn.muting;
      if (this.turn !== turn || turn.finishing) return;
      turn.captured = true;
      turn.micTimer=setTimeout(()=>this.fail(turn,'麦克风未响应，请检查系统麦克风权限。'),12000);
      this.capture({type:'start',id:turn.id,deviceId:turn.config.deviceId,outputMuted:true});
    } catch (error) { this.fail(turn,error.message); }
  }
  async openAsr(turn) {
    const adapter = await this.recognize(turn.config, text => {
      if (this.turn !== turn || turn.finishing) return;
      turn.prompt = String(text || '').slice(0,12000);
      this.publishCapture(turn);
    }, error => this.fail(turn,error.message));
    if (this.turn !== turn) { adapter.close(); return; }
    turn.adapter=adapter;
    await adapter.start();
    if (this.turn !== turn) return;
    turn.asrReady=true;
    for (const frame of turn.frames) adapter.accept(frame);
    turn.frames.length=0;
  }
  owns(id) { return !!this.turn && this.turn.id===id; }
  recording() { return !!this.turn?.recording || Boolean(this.recordingRelease); }
  handsFree() { return !!this.turn?.handsFree && !this.turn.finishing; }
  keepListening() {
    const turn=this.turn;
    if(!turn||turn.finishing)return;
    turn.handsFree=true;
    this.publishCapture(turn);
  }
  publishCapture(turn) {
    this.publish(turn.micReady?'listening':'starting',turn.prompt,{handsFree:!!turn.handsFree});
  }
  micReady(id) {
    const turn=this.turn;
    if(!this.owns(id)||turn.finishing||turn.micReady)return;
    clearTimeout(turn.micTimer);
    turn.micReady=true;
    turn.limit=setTimeout(()=>void this.finish(),60000);
    this.publishCapture(turn);
  }
  micError(id,message) { if(this.owns(id))this.fail(this.turn,message); }
  audio(id,samples) {
    const turn=this.turn;
    if(!this.owns(id)||turn.finishing||!(samples instanceof Float32Array)||!samples.length||samples.length>8192||!samples.every(Number.isFinite))return;
    turn.samples+=samples.length;
    try {
      if(turn.asrReady)turn.adapter.accept(samples);
      else if(turn.samples<=16000*12)turn.frames.push(samples.slice());
      else this.fail(turn,'语音识别连接过慢，请重试。');
    } catch (error) { this.fail(turn,error.message); }
  }
  async finish() {
    const turn=this.turn;
    if(!turn||turn.finishing)return;
    if(!turn.samples){
      this.fail(turn,turn.micReady?'没有听清，请重试。':'麦克风还在启动，请等气泡显示正在听后再说。');
      return;
    }
    turn.finishing=true;
    this.publish('thinking',turn.prompt);
    try {
      await this.release(turn);
      await turn.recognition;
      if(this.turn!==turn)return;
      const prompt=String(await turn.adapter.finish()||'').trim().slice(0,12000);
      if(this.turn!==turn)return;
      if(!prompt){this.fail(turn,'没有听清，请重试。');return;}
      await this.answer(turn,prompt);
    } catch (error) { this.fail(turn,error.message); }
    finally { turn.adapter?.close(); }
  }
  async answer(turn,prompt) {
    this.publish('thinking','',{prompt});
    const messages=[...this.history,{role:'user',content:prompt}];
    const signal=AbortSignal.any([turn.abort.signal,AbortSignal.timeout(50000)]);
    const reply=String(await this.ask({messages,signal,onDelta:(_delta,text)=>{
      if(this.turn===turn)this.publish('answer',text,{prompt});
    }})||'').trim();
    if(this.turn!==turn)return;
    if(!reply)throw Error('模型没有返回回复。');
    this.history=[...messages,{role:'assistant',content:reply}].slice(-20);
    this.publish('answer',reply,{prompt,complete:true});
    void this.speak(reply,turn.abort.signal).then(bytes=>{
      if(this.turn!==turn)return;
      if(bytes)this.play(bytes);
      else this.fallbackSpeech(reply);
    }).catch(()=>{
      if(this.turn===turn)this.fallbackSpeech(reply);
    });
  }
  release(turn) {
    if(turn.release)return turn.release;
    clearTimeout(turn.micTimer);clearTimeout(turn.limit);
    turn.release=Promise.resolve(turn.captured?this.capture({type:'stop',id:turn.id}):undefined)
      .then(()=>turn.muting?.catch(()=>{})).then(()=>turn.muting&&this.output.end())
      .finally(()=>{
        turn.recording=false;
        if(this.recordingRelease===turn.release)this.recordingRelease=null;
      });
    this.recordingRelease=turn.release;
    this.restoring=turn.release.catch(()=>{});
    return turn.release;
  }
  fail(turn,message) {
    if(this.turn!==turn)return;
    this.cancel(false);
    this.publish('error',message||'对话暂不可用。');
  }
  cancel(hide=true) {
    const turn=this.turn;this.turn=null;
    if(turn){turn.abort.abort();turn.adapter?.close();void this.release(turn).catch(()=>{});}
    if(hide)this.show(null);
  }
}

module.exports={AltTalkGesture,PetDialogue};
