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
  if(st.isDirectory()){
    for(const part of fs.readdirSync(file)) {
      if(rel==='native/keyboard-cat' && part==='out')continue;
      inspect(rel+'/'+part);
    }
    return;
  }
  if(/\.(?:exe|dll|zip|asar|db|lnk)$/i.test(rel))errors.add(rel);
  if(st.size>12000000 && !rel.includes('/vendor/')) errors.add(rel);
  const raw=fs.readFileSync(file);
  if(!raw.includes(0)){
    const s=raw.toString('utf8');
    // Only the two public licensing paths may use the shared download host.
    // Keep the credential scan on the complete, unmodified source.
    let checked=s;
    if(rel==='lib/zodiac/entitlement.js')checked=s.replaceAll("'https://www.shangancard.me/feimo-api/zodiac/v1/'","''");
    if(rel==='lib/zodiac/index.js')checked=s.replaceAll("'https://www.shangancard.me/feimo-api/zodiac/group.png'","''");
    if(credentials.test(s)||privateContent.test(checked))errors.add(rel);
  }
}
for(const file of ['main.js','package.json','lib','preload','renderer','assets','native/desktop','native/capture','native/cursor-theme','native/keyboard-cat']) inspect(file);
if(pkg.build.appId!=='com.feimo.community'||pkg.name!=='feimo-community'||!(/^\d+\.\d+\.\d+$/.test(pkg.version)))errors.add('package identity');
const {verifySources,invalidBinaries}=require('./native-resources.cjs');
function check(mode) {
  if(!['--source','--package','--ensure-native'].includes(mode) || process.argv.length > 3)
    throw Error('Use --source, --package or --ensure-native.');
  if(errors.size) throw Error('Check public build inputs: '+[...errors].join(', '));
  verifySources(root,pkg.build.extraResources);
  if(mode==='--source') {
    console.log('Public source and 14 resource mappings checked. Native outputs are checked after compilation.');
    return;
  }
  let missing=invalidBinaries(root);
  if(missing.length && mode==='--ensure-native' && process.platform==='win32'){
    console.log('Building missing or invalid Windows x64 components before starting FeiMo.');
    const build=require('node:child_process').spawnSync('pwsh',['-NoProfile','-File',path.join(root,'scripts/build-native.ps1')],{cwd:root,stdio:'inherit'});
    if(build.error || build.status!==0) throw Error('Native build failed. See RELEASE.md for prerequisites and offline builds.');
    missing=invalidBinaries(root);
  }
  if(missing.length) throw Error('Missing or invalid Windows x64 components:\n  '+missing.join('\n  ')+
    '\nRun npm run check:package to compile and validate. For source-only checks run npm run check:source.');
  console.log('Public profile, credentials, 14 mappings and 11 Windows x64 components checked.');
}
try { check(process.argv[2]||'--package'); }
catch (error) { console.error(error.message); process.exitCode=1; }
