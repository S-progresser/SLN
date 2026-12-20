import fs from 'node:fs';
import assert from 'node:assert/strict';
for(const name of ['index.html','style.css','app.js','config.js','hero.jpg','products.jpg'])assert.ok(fs.statSync('public/'+name).size>0,name);
console.log('SLN Agro production assets ready');
