'use strict';
const fs=require('node:fs');
const {version}=require('../package.json');
const section=require('../lib/release-section').sectionFor(fs.readFileSync('RELEASE_NOTES.md','utf8'),version);
if(!section)throw Error('Missing release notes for '+version);
process.stdout.write(section.trim()+'\n');
