'use strict';

// A foreground fullscreen game starts a session. Losing foreground does not
// end it: Alt+Tab, overlays and display mode changes are common during play.
class GameMode {
  constructor({probe, change, blocked=()=>false, interval=500}) {
    Object.assign(this,{probe, change, blocked, interval});
    this.running = new Set();
    this.ignored = new Set();
    this.active = false;
    this.manual = false;
  }

  start() {
    if (this.timer || !this.probe) return;
    this.poll();
    this.timer = setInterval(()=>this.poll(), this.interval);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  toggle() {
    if (this.active) {
      // A deliberate exit takes priority for the rest of this game, even
      // when the next foreground sample is that very same window.
      for (const pid of this.running) this.ignored.add(pid);
      this.running.clear();
      this.manual = false;
    } else {
      for (const pid of this.ignored) this.running.add(pid);
      this.ignored.clear();
      this.manual = !this.running.size;
    }
    this.sync();
  }

  poll() {
    if (!this.probe || this.blocked()) return;
    try {
      const pid = this.probe.sample().gamePid;
      for (const group of [this.running,this.ignored]) {
        for (const id of group) {
          if (id !== pid && this.probe.alive(id) === false) group.delete(id);
        }
      }
      if (pid && !this.ignored.has(pid)) {
        this.running.add(pid);
        // If the player switched it on before launching, the game now
        // owns this session and quitting it should restore normal controls.
        this.manual = false;
      }
    } catch {
      // A transient shell failure must not reactivate shortcuts mid-game.
      return;
    }
    this.sync();
  }

  sync() {
    const enabled = this.manual || this.running.size > 0;
    if (enabled === this.active) return;
    this.active = enabled;
    this.change(enabled);
  }
}
module.exports = { GameMode };
