'use strict';
const {ipcRenderer} = require('electron');
let bounce;
const update=detail=>document.dispatchEvent(new CustomEvent('zodiac-input',{detail}));
ipcRenderer.on('cursor-image:receipt',(_,receipt)=>update({receipt}));
ipcRenderer.on('cursor-image:wheel',(_,wheel)=>update({wheel}));
ipcRenderer.on('cursor-image:fold', (_event, fold, hiding) => {
  const root = document.documentElement;
  update({hidden:fold>=1, folding:fold>0||hiding});
  if (fold || hiding) bounce?.cancel();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.style.transform = '';
    root.style.opacity = hiding ? '0' : '1';
    return;
  }
  // Rotate and shrink about the exact centre; the host moves this centre
  // to the system pointer hotspot, including at display edges.
  const t = 1-fold;
  // Settle through a small overshoot as the skin rebounds.
  const size = t + .43*Math.sin(t*Math.PI)*t*t;
  const angle = document.body.dataset.coat ? 0 : 360*fold;
  root.style.transform = fold ? 'rotate('+angle+'deg) scale('+size+')' : '';
  root.style.opacity = String(Math.min(1,t*3));
});
let sound=false, audio=null;


// Short, locally synthesized click feedback. Keep the audio device closed
// until the user enables sound and clicks. No sound files or network.
function tap(right) {
  if (!sound) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(()=>{});
    const osc=audio.createOscillator(), gain=audio.createGain(), t=audio.currentTime;
    osc.type='sine';
    osc.frequency.setValueAtTime(right ? 620 : 970,t);
    osc.frequency.exponentialRampToValueAtTime(right ? 268 : 445,t+.054);
    gain.gain.setValueAtTime(.0001,t);
    gain.gain.exponentialRampToValueAtTime(.044,t+.004);
    gain.gain.exponentialRampToValueAtTime(.0001,t+.078);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);osc.stop(t+.08);
  } catch { /* Continue visually on a device without an audio output. */ }
}

ipcRenderer.on('cursor-image:skin', (_event, {image, coat, yarn, toy, sound:enable}) => {
  const custom=document.querySelector('img'), body=document.body;
  body.dataset.coat=coat;
  body.dataset.yarn=yarn ? 'on' : 'off';
  body.dataset.toy=toy ? 'on' : 'off';
  sound=enable;
  if (!sound && audio) { void audio.close().catch(()=>{}); audio=null; }
  bounce?.cancel();custom.hidden=!!coat;
  update({skin:coat,yarn:!!yarn});
  if (image) custom.src=image;
  else custom.removeAttribute('src');
});
ipcRenderer.on('cursor-image:pose', (_event, data) => {
  const {pose,compact,facing,click,hop}=data;
  const body=document.body;
  body.dataset.pose=pose;
  body.dataset.dragging=data.dragging?'yes':'no';
  body.dataset.facing=facing;
  body.dataset.compact=compact ? 'yes' : 'no';
  if (click) tap(!!(click&2));
  if (body.dataset.coat) { update(data);return; }
  if ((!click && !hop) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  bounce?.cancel();
  bounce=body.animate([
    {transform:'scale(1)'},
    {transform:'scale(1.05,.86)', offset:.22},
    {transform:'translateY(-3%) scale(.96,1.04)', offset:.6},
    {transform:'scale(1)'},
  ], {duration:hop?300:270,easing:'ease-out'});
});
