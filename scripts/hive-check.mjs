import {pathToFileURL} from 'node:url'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]
const {verifyInventory}=await import(pathToFileURL(root+'/scripts/lib/upgrade-coverage.mjs'))
const {files,rows}=JSON.parse(fs.readFileSync(root+'/scripts/upgrade-inventory.json'))
const inv=verifyInventory(root)
assert.deepEqual(inv.rows,rows)
assert.equal(rows.length,104)
console.log('已核能力',rows.length,'文件',Object.keys(inv.files).length)
