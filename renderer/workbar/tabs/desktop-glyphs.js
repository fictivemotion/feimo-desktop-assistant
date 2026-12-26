'use strict';
(() => {
  // One set of original vector plates for the native tray and the workbench.
  // Nine individual enamel tiles on one frosted, cool glass plate.
  function libraryGrid(){
    const colors=[
      ['#ff879a','#ed3059'],['#ffdf76','#ff810a'],['#82efca','#03ad74'],
      ['#74d4ff','#207cf8'],['#a097ff','#5847ea'],['#f998e0','#e044a4'],
      ['#7ae2ed','#02acbc'],['#87baff','#465ce2'],['#cc9eff','#8848db'],
    ];
    const stops=colors.map(([a,b],i)=>'<linearGradient id="app'+i+'" x1=".15" y1="0" x2=".75" y2="1">'+
      '<stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient>').join('');
    return '<defs>'+stops+'</defs>'+colors.map((_,i)=>
      '<g transform="translate('+(3.1+i%3*6.3)+' '+(3.1+Math.floor(i/3)*6.3)+')">'+
      '<rect y=".16" width="5.2" height="5.2" rx="1.65" fill="#2e437b" opacity=".18"/>'+
      '<rect width="5.2" height="5.2" rx="1.65" fill="url(#app'+i+')" stroke="#fff" stroke-opacity=".7" stroke-width=".19"/>'+
      '<path d="M.56 1.43Q.82.42 1.97.42h1.51" fill="none" stroke="#fff" stroke-opacity=".61" stroke-linecap="round" stroke-width=".24"/></g>'
    ).join('');
  }
  const glyphs={
    library:['#ffffff','#c1d0e8',libraryGrid()],
    home:['#08090a','#08090a','<circle cx="12" cy="12" r="11" fill="#08090a"/><path d="M9.7 10.7v2.5m4.6-2.5v2.5" stroke="white" stroke-width="1.25" stroke-linecap="round"/>'],
    apps:['#83a1fa','#4656cf','<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'],
    files:['#ffe796','#f98211',
      '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10H3Z" fill="#e58414"/>'+
      '<rect x="5" y="7.5" width="14" height="10" rx="1.7" transform="rotate(-7 12 12)" fill="#fff6bb"/>'+
      '<rect x="5" y="8" width="14" height="10" rx="1.7" fill="#fff"/>'+
      '<path d="M3.5 11.7q0-1.6 1.6-1.6h6.2l1.9-1.4h5.7q1.6 0 1.6 1.65l-.73 7.7q-.15 1.65-1.9 1.65H6.06q-1.68 0-1.86-1.65Z" fill="url(#paper)" stroke="#fff" stroke-width=".3"/>'],
    notes:['#fffdfa','#d3e1f2',
      '<path d="M0 1h24v6.5H0Z" fill="#ffba27"/><path d="M1 6h22" stroke="#fff0be" stroke-width=".3"/>'+
      '<path d="M5.1 11h12M5.1 14.3h8.7M5.1 17.6h6.7" stroke="#8290a8" stroke-width="1.1" stroke-linecap="round"/>'+
      '<g transform="rotate(34 17 15)"><path d="M15.45 10a1.55 1.55 0 0 1 3.1 0v8.1L17 21l-1.55-2.9Z" fill="#ee8b18"/><path d="M15.7 11h1.3v7h-1.3Z" fill="#ffd669"/><path d="m16.2 19.5.8 1.5.8-1.5Z" fill="#283754"/></g>'],
    clipboard:['#73e8ef','#068580',
      '<rect x="5.1" y="4.8" width="13.8" height="15.1" rx="2.7"/><rect x="8.1" y="3.5" width="7.8" height="3.6" rx="1.7" fill="#227e91" stroke="#ccfffe" stroke-width=".4"/><path d="m8.6 13 2.1 2.1 4.7-4.7" fill="none" stroke="#0c9594" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>'],
    capture:['#9fddff','#3752e9',
      '<path d="M3.6 8.2a2.3 2.3 0 0 1 2.3-2.3h2.4l1.25-1.6h4.9l1.25 1.6h2.4a2.3 2.3 0 0 1 2.3 2.3v8.4a2.3 2.3 0 0 1-2.3 2.3H5.9a2.3 2.3 0 0 1-2.3-2.3Z"/>'+
      '<circle cx="12" cy="12.35" r="5.65" fill="#abc6fb"/><circle cx="12" cy="12.35" r="4.8" fill="url(#lens)"/><circle cx="10.6" cy="10.9" r="1.25" fill="#d4f4ff"/><circle cx="13.9" cy="14.2" r=".67" fill="#b1a9ff"/><circle cx="18.1" cy="8.4" r=".86" fill="#3173f8"/>'],
    focus:['#ffb37f','#e5345e',
      '<circle cx="12" cy="12" r="8.3"/><circle cx="12" cy="12" r="6.1" fill="#ffddda"/><path d="M12 5.9a6.1 6.1 0 1 1-5.28 9.15L12 12Z" fill="#f65154"/><path d="M12 12V5" stroke="#9f233f" stroke-linecap="round" stroke-width=".94"/><circle cx="12" cy="12" r="1.3" fill="#fff"/>'],
    talk:['#b8a9ff','#5e32d8',
      '<rect x="9" y="3.45" width="6" height="11.6" rx="3"/><path d="M6.1 10.8V12a5.9 5.9 0 1 0 11.8 0v-1.2M12 18v2.2m-2.4 0h4.8" fill="none" stroke="#fff" stroke-width="1.55" stroke-linecap="round"/><path d="M10.8 6.8h2.4m-2.4 2h2.4" stroke="#bcb1ff" stroke-width=".72" stroke-linecap="round"/>'],
    widgets:['#80d9fb','#2674ad','<rect x="3.8" y="4.4" width="16.4" height="5.7" rx="1.65"/><rect x="3.8" y="11.8" width="6.1" height="7.9" rx="1.65" opacity=".7"/><rect x="11.6" y="11.8" width="8.6" height="7.9" rx="1.65"/>'],
    icons:['#96e2f7','#2065bf',
      '<path d="M10.5 16.2h3l.8 3h-4.6Z" fill="#c7e4fa"/><path d="M8.8 19.4h6.4" stroke="#fff" stroke-linecap="round" stroke-width="1.1"/><rect x="2.6" y="4.9" width="18.8" height="12.3" rx="2.3"/><rect x="4" y="6.3" width="16" height="9.1" rx="1" fill="url(#sky)"/><path d="M4 14q5.6-7 10.6-.9l5.4-3.6v4.9q0 1-1 1H5q-1 0-1-1Z" fill="#4c55d6"/><path d="M6 15.4q4-2.8 6.8-2.1t7.2-1.9v3q0 1-1 1Z" fill="#aa90ff"/>'],
    calendar:['#fff','#d6e1f4','<path fill="#f34d54" d="M0 0h24v7H0z"/><path d="M5.8 12.3 9 10v8.7M18 9.8c-4 0-5 3.2-5 6a2.8 2.8 0 1 0 .2-1.1" fill="none" stroke="#242f48" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>'],
    chat:['#87ec95','#02aa63','<path d="M20.5 11.3c0 4-3.8 7.4-8.5 7.4l-2.5-.3-4.7 1.8L6 16a7 7 0 0 1-2.5-4.7C3.5 7 7.2 4 12 4s8.5 3 8.5 7.3Z"/><g fill="#2aba77"><circle cx="8.3" cy="11.5" r="1.1"/><circle cx="12" cy="11.5" r="1.1"/><circle cx="15.7" cy="11.5" r="1.1"/></g>'],
    music:['#ff87a7','#e81f4e','<path d="M8.2 6 19 3.4v12.2c0 4-6.3 4.6-6.3 1 0-2.1 2.1-2.8 4.2-2.8V8l-6.6 1.6v8.2c0 3.6-6.3 4.2-6.3.65 0-2 1.8-2.8 4.2-2.8Z"/>'],
    desktop:['#e0edfa','#677b96','<g fill="#526581"><circle cx="12" cy="12" r="7"/>'+
      Array.from({length:10},(_,n)=>'<rect x="10.6" y="3.5" width="2.8" height="4.5" rx=".68" transform="rotate('+n*36+' 12 12)"/>').join('')+
      '</g><circle cx="12" cy="12" r="5.2"/><circle cx="12" cy="12" r="3.5" fill="#60748f"/><circle cx="12" cy="12" r="2.8" fill="url(#base)"/>'],
  };
  function svg(id){
    const [top,bottom,shape]=glyphs[id]||glyphs.apps;
    return '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 24 24"><defs>'+
      '<linearGradient id="base" x2=".26" y2="1"><stop stop-color="'+top+'"/><stop offset="1" stop-color="'+bottom+'"/></linearGradient>'+
      '<linearGradient id="paper" x2=".23" y2="1"><stop stop-color="#fff"/><stop offset=".61" stop-color="#f5fbff"/><stop offset="1" stop-color="#d9e6f7"/></linearGradient>'+
      '<linearGradient id="light" x2=".1" y2="1"><stop stop-color="#fff" stop-opacity=".45"/><stop offset=".43" stop-color="#fff" stop-opacity="0"/><stop offset=".89" stop-color="#172258" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".17"/></linearGradient>'+
      '<linearGradient id="sky" x2=".56" y2="1"><stop stop-color="#63ddeb"/><stop offset=".61" stop-color="#6495ff"/><stop offset="1" stop-color="#775eea"/></linearGradient>'+
      '<radialGradient id="lens" cx=".35" cy=".25" r=".83"><stop stop-color="#42bdf8"/><stop offset=".35" stop-color="#273f98"/><stop offset=".69" stop-color="#141740"/><stop offset="1" stop-color="#7764ef"/></radialGradient>'+
      '<clipPath id="plate"><rect x=".45" y=".45" width="23.1" height="23.1" rx="5.8"/></clipPath></defs>'+
      '<g clip-path="url(#plate)"><rect width="24" height="24" fill="url(#base)"/>'+
      '<path d="M0 16Q7 5 24 9V0H0Z" fill="#fff" opacity=".116"/>'+
      '<g fill="url(#paper)">'+shape+'</g><rect width="24" height="24" fill="url(#light)"/></g>'+
      '<rect x=".64" y=".64" width="22.72" height="22.72" rx="5.6" fill="none" stroke="#fff" stroke-opacity=".54" stroke-width=".35"/>'+
      '<path d="M2.1 3.1Q3.7.8 7 .9h9" fill="none" stroke="#fff" stroke-opacity=".52" stroke-linecap="round" stroke-width=".35"/></svg>';
  }
  Object.defineProperty(glyphs,'svg',{value:svg});
  if(typeof module==='object'&&module.exports)module.exports=glyphs;
  if(typeof window!=='undefined')window.DesktopGlyphs=glyphs;
})();
