'use strict';
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const commit = '75be2a95762866706d0ae72770b99a0f16c52b10';
// SHA-256 of sorted relative names and raw file hashes for windows/ and shared/.
const expected = '70c4a7146aa07d936e3652ddd9acd8863a17c278a75cfd3400e315c521c74134';
const source = path.resolve(process.argv[2]);
const git = (...args) => execFileSync('git', ['-c','core.longpaths=true','-c','core.autocrlf=false', ...args], {
  encoding: 'utf8', windowsHide: true, timeout: 180000,
  env: {...process.env, GIT_TERMINAL_PROMPT:'0', GCM_INTERACTIVE:'Never'}
});
if (fs.existsSync(source)) throw Error('Expected a new source directory');
git('clone','--quiet','--depth=1','--single-branch','--no-checkout','--filter=blob:none',
    '--branch','v1.8.0','https://github.com/chanke17/KuroCat.git', source);
if (git('-C',source,'rev-parse','HEAD').trim() !== commit) throw Error('Unexpected keyboard source revision');
git('-C',source,'sparse-checkout','set','--cone','windows','shared');
git('-C',source,'checkout','--quiet','--detach',commit);
const files = ['shared','windows'].flatMap(dir => fs.readdirSync(path.join(source,dir),{recursive:true})
  .map(file => dir + '/' + file.split(path.sep).join('/')));
const digest = createHash('sha256');
for (const file of files.sort()) {
  const full = path.join(source,file);
  const st = fs.lstatSync(full);
  if (st.isDirectory()) continue;
  if (!st.isFile()) throw Error('Unexpected keyboard source entry');
  const hash = createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  digest.update(file + '\0' + hash + '\n');
}
if (digest.digest('hex') !== expected) throw Error('Unexpected keyboard source SHA-256');
console.log('Keyboard Windows and shared sources verified at ' + commit);
