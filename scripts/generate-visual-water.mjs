import {readFile,writeFile} from 'node:fs/promises'
const directory = new URL('../src/core/maps/', import.meta.url)
const sources = JSON.parse(await readFile(new URL('visual-water.json', directory), 'utf8'))
const audits = JSON.parse(await readFile(new URL('visual-audit.json', directory), 'utf8'))
const distance = (x,y,a,b) => {
  const dx=b[0]-a[0],dy=b[1]-a[1]
  const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)))
  return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)
}
const riverDistance=(x,y,points)=>Math.min(...points.slice(1).map((p,i)=>distance(x,y,points[i],p)))
const pondContains=(x,y,p)=>((x-p.x)/p.rx)**2+((y-p.y)/p.ry)**2 < 1
const result={}
for(const id of Object.keys(audits)) {
  const river=id==='flat-v1'?sources.flat.points:id==='floodplain-v1'?sources.floodplain.points:[]
  const radius=id==='flat-v1'?.045:.095
  const ponds=id==='floodplain-v1'?sources.floodplain.ponds:id==='mining-v1'?[{x:2.37,y:1.83,rx:.32,ry:.42}]
    :id==='ravines-v1'?[{x:2.22,y:2.54,rx:.29,ry:.27},{x:8.48,y:8.71,rx:.31,ry:.21},{x:7.25,y:15.88,rx:.31,ry:.36}]:[]
  const crossings=id==='flat-v1'?sources.flat.crossings:[]
  const nearCrossing=(x,y)=>crossings.find(c=>Math.hypot(x-c.x,y-c.y)<.68)
  const insideWater=(x,y)=>river.length&&riverDistance(x,y,river)<radius||ponds.some(p=>pondContains(x,y,p))
  const blockedCells=[]
  for(let row=0;row<20;row++)for(let col=0;col<10;col++) {
    if(insideWater(col+.5,row+.5)&&!nearCrossing(col+.5,row+.5))blockedCells.push(row*10+col)
  }
  const edges=[]
  if(id==='valley-v1') {
    // A grid gate through the river's interior; the eastern visible ford is I.
    for(let col=0;col<10;col++)edges.push({a:{col,row:8},b:{col,row:9},barrier:'river',crossing:col===5?'bridge':col===1||col===8?'ford':null,knowledge:'briefing'})
  } else {
    for(let row=0;row<20;row++)for(let col=0;col<10;col++)for(const [dx,dy] of [[1,0],[0,1]]) {
      if(col+dx>=10||row+dy>=20)continue
      let crossing=null,wet=false
      for(let k=0;k<=32;k++) {
        const x=col+.5+dx*k/32,y=row+.5+dy*k/32
        if(!insideWater(x,y))continue
        wet=true
        const visible=nearCrossing(x,y)
        if(visible)crossing=visible.suggestedKind==='bridge'?'bridge':'crossing'
      }
      if(wet)edges.push({a:{col,row},b:{col:col+dx,row:row+dy},barrier:'river',crossing,knowledge:'briefing'})
    }
  }
  result[id]={blockedCells,edges}
}
await writeFile(new URL('visual-water-geometry.json',directory),JSON.stringify(result,null,2)+'\n')
console.log(Object.entries(result).map(([id,m])=>`${id}: ${m.blockedCells.length} water centers, ${m.edges.length} water edges`).join('\n'))
