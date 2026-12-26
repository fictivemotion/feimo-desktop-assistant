'use strict';

const path = require('node:path');
const layout = require('./widget-layout');

// The rail only receives presentation metadata. Editing and data access remain
// scoped to the individual card windows.
class WidgetRails {
  constructor(host) {
    this.host = host;
    this.windows = new Map();
    this.enabled = typeof host.electron.BrowserWindow.prototype.setShape === 'function';
  }

  start(ipc) {
    ipc.handle('widgets:railAction', (event, id, action) => {
      const rail = [...this.windows.values()].find(w => w.webContents === event.sender);
      if (!rail || !rail.tabs.some(tab => tab.id === id)) throw Error('此窗口不能操作该卡片');
      const item = this.host.store.find(id);
      if (!item.collapsed || !item.dockSide || !item.visible) return false;
      if (action === 'open') {
        this.host.update(id, {collapsed:false});
        return true;
      }
      return this.host.dragDock(id, action);
    });
  }

  bounds(id) {
    for (const rail of this.windows.values()) {
      const tab = rail.tabs.find(tab => tab.id === id);
      if (!tab) continue;
      const bounds = rail.getBounds();
      return {...bounds,y:bounds.y + tab.y,height:tab.height};
    }
  }

  sync(widgets, positions, displays, hidden, drag) {
    if (!this.enabled) return;
    const groups = new Map();
    for (const item of widgets) {
      if (hidden || !item.visible || !item.collapsed || !item.dockSide) continue;
      const position = positions.get(item.id);
      if (!position || position.occluded) continue;
      const area = layout.areaFor(item.bounds, displays);
      const {x,y,width,height} = position.bounds;
      // A non-pinned tab must never inherit another tab's always-on-top state.
      const key = [area.x,area.y,item.dockSide,item.alwaysOnTop].join('/');
      if (!groups.has(key)) groups.set(key, {
        top:item.alwaysOnTop, bounds:{x,y:area.y,width,height:area.height}, tabs:[],
      });
      const moving = drag?.id === item.id && drag.moved;
      const offset = moving ? Math.min(area.height-height, Math.max(0, drag.bounds.y+drag.dy-area.y)) : y-area.y;
      const {id,kind,title,theme,opacity,material,materialIntensity,locked,dockSide,collapseBehavior,radius} = item;
      groups.get(key).tabs.push({id,kind,title,theme,opacity,material,materialIntensity,locked,dockSide,collapseBehavior,radius,
        y:Math.round(offset),height,moving:!!moving,undock:!!(moving && drag.undock)});
    }

    for (const [key,rail] of this.windows) {
      if (groups.has(key)) continue;
      this.windows.delete(key);
      if (!rail.isDestroyed()) rail.destroy();
    }
    try {
      for (const [key,group] of groups) {
        const rail = this.windows.get(key) || this.create(key, group);
        if (JSON.stringify(group.bounds) !== rail.savedBounds) {
          rail.setBounds(group.bounds,false);
          rail.savedBounds = JSON.stringify(group.bounds);
          rail.shapeKey = null;
        }
        const shape = group.tabs.map(tab => ({x:0,y:tab.y,width:group.bounds.width,height:tab.height}));
        const shapeKey = JSON.stringify(shape);
        if (rail.shapeKey !== shapeKey) {
          rail.setShape(shape);
          rail.shapeKey = shapeKey;
        }
        rail.tabs = group.tabs;
        if (rail.ready) rail.webContents.send('widgets:rail',rail.tabs);
      }
    } catch (error) {
      this.fallback(error);
    }
  }

  fallback(error) {
    // Keep the individual native tabs usable if window shaping is unavailable.
    if (!this.enabled || this.host.stopped) return;
    this.enabled = false;
    console.warn('[桌面侧栏]',error.message);
    this.stop();
    queueMicrotask(() => this.host.reconcile());
  }

  create(key, group) {
    const rail = new this.host.electron.BrowserWindow({
      ...group.bounds, show:false, frame:false, thickFrame:false, transparent:true,
      backgroundColor:'#00000000', hasShadow:false, skipTaskbar:true, resizable:false,
      movable:false, minimizable:false, maximizable:false, fullscreenable:false,
      webPreferences:{
        preload:path.join(__dirname,'../preload/desktop-widget-rail.js'),
        sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:true,
        partition:'persist:feimo-desktop-widgets',
      },
    });
    this.windows.set(key,rail);
    rail.setMenu(null);
    rail.setAlwaysOnTop(group.top,'floating');
    rail.tabs = group.tabs;
    rail.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    rail.webContents.on('will-navigate',event=>event.preventDefault());
    rail.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    rail.on('closed',()=>{
      if (this.windows.get(key) !== rail) return;
      this.windows.delete(key);
      // Native shutdown also closes windows. Let it finish before recovering
      // an individually closed rail, so closing the app never creates a window.
      setImmediate(() => {
        if (!this.host.stopped && this.enabled && !this.windows.has(key)) this.host.reconcile();
      }).unref();
    });
    rail.webContents.once('did-finish-load',()=>{
      if (rail.isDestroyed() || this.host.stopped) return;
      rail.ready = true;
      rail.webContents.send('widgets:rail',rail.tabs);
      if(!this.host.desktopHidden&&!this.host.store.view().hidden)rail.showInactive();
    });
    rail.webContents.on('render-process-gone',()=>{
      if (!rail.isDestroyed()) this.fallback(Error('侧栏已退出'));
    });
    void rail.loadFile(path.join(__dirname,'../renderer/desktop/rail.html')).catch(error=>{
      if (!rail.isDestroyed()) this.fallback(error);
    });
    return rail;
  }

  stop() {
    const windows = [...this.windows.values()];
    this.windows.clear();
    for (const rail of windows) if (!rail.isDestroyed()) rail.destroy();
  }
}

module.exports = { WidgetRails };
