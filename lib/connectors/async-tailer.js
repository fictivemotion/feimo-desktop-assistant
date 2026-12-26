'use strict';
const fs = require('node:fs');
const path = require('node:path');
const CHUNK = 256 * 1024;
const MAX_LINE = 8 * 1024 * 1024;
const yieldLoop = () => new Promise(resolve => setImmediate(resolve));
// Bounded history replay keeps Electron's tray, windows and IPC responsive.
class FileTailer {
  constructor({root, include, onLines, debounceMs = 400, acceptRecord}) {
    Object.assign(this, {root, include:include || (()=>true), onLines, debounceMs, acceptRecord});
    this.offsets = new Map(); this.pending = new Map(); this.reading = new Set();
    this.again = new Set(); this.available = false; this.stopped = false;
  }
  start() {
    this.stopped = false;
    try {
      fs.mkdirSync(this.root, {recursive:true});
      // Use the long canonical path: Windows recursive watchers can abort on 8.3 aliases.
      this.root = fs.realpathSync.native(this.root);
      this.watcher = fs.watch(this.root, {recursive:true}, (_event, name) => {
        if(name){const file=path.join(this.root,String(name));if(this.include(file))this._debounce(file);}
      });
      this.watcher.on('error',()=>{this.available=false;}); this.available=true;
      this.ready=this._scanExisting().catch(()=>{this.available=false;});
    } catch {this.ready=Promise.resolve();}
    return this;
  }
  async _scanExisting() {
    const dirs=[this.root];
    while(dirs.length&&!this.stopped){
      const dir=dirs.shift();let entries;
      try{entries=await fs.promises.readdir(dir,{withFileTypes:true});}catch{continue;}
      for(const e of entries){
        if(this.stopped)return;
        const file=path.join(dir,e.name);
        if(e.isDirectory())dirs.push(file);else if(this.include(file))await this._readNew(file,true);
        await yieldLoop();
      }
    }
  }
  _debounce(file){clearTimeout(this.pending.get(file));this.pending.set(file,setTimeout(()=>{this.pending.delete(file);void this._readNew(file,!this.offsets.has(file));},this.debounceMs));}
  async _readNew(file,first=false){
    if(this.stopped)return;
    if(this.reading.has(file)){this.again.add(file);return;}
    this.reading.add(file);let handle;
    try{
      handle=await fs.promises.open(file,'r');const st=await handle.stat();
      let from=this.offsets.get(file)??0;if(st.size<from){from=0;first=true;}
      const end=st.size,buf=Buffer.allocUnsafe(CHUNK);
      // A screenshot/tool result can be tens of MiB long. Discard just that
      // record through its newline, never the remaining usage events in a file.
      let parts=[],length=0,skip=false;
      while(from<end&&!this.stopped){
        const {bytesRead}=await handle.read(buf,0,Math.min(CHUNK,end-from),from);
        if(!bytesRead)break;
        const block=buf.subarray(0,bytesRead),lines=[];
        for(let pos=0;pos<bytesRead;){
          const nl=block.indexOf(10,pos);
          const part=block.subarray(pos,nl<0?bytesRead:nl);
          length+=part.length;
          if(length>MAX_LINE){skip=true;parts=[];}
          if(!skip&&this.acceptRecord){
            const head=parts[0]||part;
            if(!this.acceptRecord(head.subarray(0,256),length)){skip=true;parts=[];}
          }
          if(nl<0){
            if(!skip)parts.push(Buffer.from(part));
            break;
          }
          if(!skip&&length){
            const line=(parts.length?Buffer.concat([...parts,part],length):part).toString('utf8').trim();
            if(line)lines.push(line);
          }
          parts=[];length=0;skip=false;pos=nl+1;
          // Commit only complete records. A partial final line is read again
          // with its continuation, even across a split UTF-8 code point.
          this.offsets.set(file,from+pos);
        }
        from+=bytesRead;
        if(lines.length){
          this.replaying=first;
          try{this.onLines(file,lines,first);}
          finally{this.replaying=false;}
        }
        await yieldLoop();
      }
      if(!this.offsets.has(file))this.offsets.set(file,0);
    }catch(error){if(error.code==='ENOENT')this.offsets.delete(file);}
    finally{await handle?.close().catch(()=>{});this.reading.delete(file);if(this.again.delete(file)&&!this.stopped)this._debounce(file);}
  }
  stop(){this.stopped=true;this.watcher?.close();for(const t of this.pending.values())clearTimeout(t);this.pending.clear();}
}
module.exports={FileTailer};
