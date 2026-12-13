import assert from 'node:assert/strict'
import fs from 'node:fs'
const definitions=JSON.parse(fs.readFileSync(new URL('../src/game/brigade/terrain-authored.json',import.meta.url),'utf8'))

const key=(x,y)=>y*10+x
const strategic=[
  [4,2],[5,2],[6,2],[5,3],[4,17],[5,17],[6,17],[5,16],
  ...[0,9].flatMap(x=>[[x,3],[x,16]]),
  ...Array.from({length:10},(_,x)=>[[x,0],[x,19]]).flat(),
]
const report=[],maps=[]
for(const map of definitions){
  const blockedEdges=new Set(map.edges.filter(e=>!e.crossing).flatMap(e=>[
    `${key(e.a.col,e.a.row)}:${key(e.b.col,e.b.row)}`,
    `${key(e.b.col,e.b.row)}:${key(e.a.col,e.a.row)}`,
  ]))
  const reached=new Set([175]),queue=[175]
  while(queue.length){
    const p=queue.shift(),x=p%10,y=Math.floor(p/10)
    for(const[nx,ny]of[[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){
      const q=key(nx,ny)
      if(nx<0||nx>9||ny<0||ny>19||reached.has(q)||!map.cells[q].layers.passable||blockedEdges.has(`${p}:${q}`))continue
      reached.add(q);queue.push(q)
    }
  }
  const unconnected=map.cells.flatMap((c,i)=>c.layers.passable&&!reached.has(i)?[i]:[])
  const strategicFailures=strategic.filter(([x,y])=>!reached.has(key(x,y)))
  const heightRange=Math.max(...map.cells.map(c=>c.elevationM))-Math.min(...map.cells.map(c=>c.elevationM))
  const featureFamilies=new Set(map.cells.map(c=>`${c.layers.vegetation}/${c.layers.structures}/${c.layers.water}/${c.layers.surface}`))
  assert.equal(map.cells.length,200)
  assert.equal(strategicFailures.length,0,`${map.id}: base/gate/artillery disconnected ${JSON.stringify(strategicFailures)}`)
  assert.equal(unconnected.length,0,`${map.id}: land pocket disconnected ${JSON.stringify(unconnected)}`)
  assert.ok(heightRange>=30,`${map.id}: relief must be meaningful`)
  assert.ok(featureFamilies.size>=6,`${map.id}: terrain needs distinct tactical roles`)
  assert.ok(map.cells.some(c=>c.layers.cover==='strong'),`${map.id}: a defensible ruin/industrial position`)
  assert.ok(map.cells.some(c=>c.layers.road==='road'&&c.effects.movement>=1),`${map.id}: roads should accelerate movement`)
  assert.ok(map.cells.some(c=>c.effects.directDamage<.8),`${map.id}: cover must reduce damage`)
  for(const edge of map.edges){
    assert.equal(Math.abs(edge.a.col-edge.b.col)+Math.abs(edge.a.row-edge.b.row),1)
    if(edge.crossing){assert.ok(map.cells[key(edge.a.col,edge.a.row)].layers.passable);assert.ok(map.cells[key(edge.b.col,edge.b.row)].layers.passable)}
  }
  const row={district:Number(map.id.split('-')[1])+1,blockedCells:map.cells.filter(c=>!c.layers.passable).length,barriers:map.edges.length,crossings:map.edges.filter(e=>e.crossing).length,unconnected,strategicFailures,heightRange,featureFamilies:featureFamilies.size}
  report.push(row);maps.push(map)
}
console.log(JSON.stringify(report,null,2))
