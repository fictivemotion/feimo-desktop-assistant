'use strict';
// Run before packaging. Refuse unknown resources and report only filenames, never the matched values.
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const pkg=require('../package.json');
const errors=new Set();
const disallowed=/(?:^|\/)(?:\.env(?:[./]|$)|settings\.json|[^/]+\.(?:pem|key|pfx|dat|bin|sqlite|jsonl|fmc)|secrets?\.[^/]+|pets\.local\.js|private-bootstrap\.js|personal-profile\.js|study[-.]|notion\.js|support\/|CatCursor\.exe|FeimoMotion\.exe)/i;
const credentials=/(?:\b(?:sk[-_]|gh[pousr]_|github_pat_|ntn_|xox[baprs]-)[a-z0-9_-]{20,}|-----BEGIN [\w ]*PRIVATE KEY-----|https?:\/\/[^\s/:]+:[^\s/@]+@|AKIA[A-Z0-9]{16})/i;
const privateContent=/\b(?:StudyBridge|CalendarStudySync|NotionCalendarConnector|anshang_session|shangancard|notionToken|studyToken|FEIMO_USER_DATA_DIR|privateBootstrap|system-context\.dat)\b|闪[念电]上岸|[A-Z]:[\\/]+Users[\\/]+[^\\/\s]+[\\/]+(?:AppData|Desktop|Documents)|api\.notion\.com|[.]notion[.]so|桌面宠物助手-|FeimoPersonal|credential\.interactive=never/i;
function inspect(rel) {
  const file=path.join(root,rel),st=fs.lstatSync(file);
  if(st.isSymbolicLink()||disallowed.test(rel)){errors.add(rel);return;}
  if(st.isDirectory()){for(const part of fs.readdirSync(file))inspect(rel+'/'+part);return;}
  if(/\.(?:exe|dll|zip|asar|db|lnk)$/i.test(rel))errors.add(rel);
  if(st.size>12000000 && !rel.includes('/vendor/')) errors.add(rel);
  const raw=fs.readFileSync(file);
  if(!raw.includes(0)){
    const s=raw.toString('utf8');
    if(credentials.test(s)||privateContent.test(s))errors.add(rel);
  }
}
for(const file of ['main.js','package.json','lib','preload','renderer','assets','native/desktop','native/capture','native/cursor-theme']) inspect(file);
if(pkg.build.appId!=='com.feimo.community'||pkg.name!=='feimo-community'||!(/^\d+\.\d+\.\d+$/.test(pkg.version)))errors.add('package identity');
const resources=pkg.build.extraResources;
for(const {from,to} of resources) {
  if(!/^(?:\.native-build\/[\w-]+\/Release\/Feimo\w+\.(?:dll|exe)|native\/keyboard-cat\/(?:out\/FeiMoKeyboard.exe|LICENSE)|native\/desktop\/memory|vendor\/atrium-desktop\/LICENSE)$/.test(from)||
     !/^(desktop|keyboard)\//.test(to)||to.includes('..')||!fs.existsSync(path.join(root,from))) errors.add(from);
}
if(errors.size)throw Error('Check public build inputs: '+[...errors].join(', '));
console.log('Community profile, credential patterns and '+resources.length+' resource mappings checked.');
