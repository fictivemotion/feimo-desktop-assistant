'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{normalize}=require('../lib/bubble-appearance');
test('shared top spacing is bounded and survives other appearance edits',()=>{assert.equal(normalize({}).topGap,0);assert.equal(normalize({topGap:35.6}).topGap,36);assert.equal(normalize({topGap:300}).topGap,200);assert.equal(normalize({topGap:-1}).topGap,0);assert.equal(normalize({...normalize({topGap:48}),fontSize:20}).topGap,48);});
