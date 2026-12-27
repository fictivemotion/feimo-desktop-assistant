'use strict';
// The host decides which skin may load. Retired two-sprite identifiers are
// never turned into texture paths. A custom cursor belongs to the <img>.
(() => {
  const canvas=document.querySelector('canvas');
  document.addEventListener('zodiac-input',({detail:data})=>{
    // Both rigs get every selection/fold edge so a late image completion
    // cannot paint over a newly selected dog or an imported cursor.
    const sculpted=window.FeimoAtlasView.handle(data);
    const puppy=window.FeimoPuppy.handle(data);
    if('skin' in data&&!sculpted&&!puppy){
      canvas.hidden=true;
      for(const k of ['ready','action','view','clip','frame','missing'])delete canvas.dataset[k];
    }
  });
})();
