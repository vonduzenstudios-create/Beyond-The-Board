const fs = require('node:fs')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
process.chdir(__dirname)
function check(file, expected) {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  assert.equal(hash, expected.toLowerCase(), file)
}
for (const row of fs.readFileSync('SHA256SUMS','utf8').trim().split(/\r?\n/)) {
  check(row.slice(66),row.slice(0,64))
}
for (const row of fs.readFileSync('world/checksums.txt','utf8').trim().split(/\r?\n/)) {
  check('world/'+row.slice(66),row.slice(0,64))
}
const rows = fs.readFileSync('sfx/manifest.tsv','utf8').trim().split(/\r?\n/).slice(1)
assert.equal(rows.length,99)
for(const row of rows) {
  const [file,hash] = row.split('\t')
  check('sfx/'+file,hash)
}
const clips = fs.readdirSync('voice/aldric').filter(f=>f.endsWith('.mp3'))
assert.equal(clips.length,54)
const skills = new Set(clips.map(f=>f.split('.')[2]))
assert.equal(skills.size,18)
for(const skill of skills) for(const take of 'abc') assert(fs.statSync('voice/aldric/gm.skill.'+skill+'.'+take+'.mp3').size>0)
console.log('Snapshot verified including four world/UI pages, 99 WAVs and 54 Aldric clips')
