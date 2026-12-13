import test from 'node:test'
import assert from 'node:assert/strict'
import {getMapDefinition} from '../src/core/maps/catalog'
import {findPath} from '../src/core/maps/pathfinding'
import {getTraversalInfo} from '../src/core/maps/terrain'
import type {GridCell} from '../src/core/types'
import type {MapId} from '../src/core/maps/types'

// Dijkstra visits by actual accumulated cost, independently of A*'s goal heuristic and tie-breaking.
function distances(id:MapId,start:GridCell,blocked:Set<string>){
 const map=getMapDefinition(id),cost=Array<number>(map.cells.length).fill(Infinity),done=new Set<number>()
 cost[start.row*map.cols+start.col]=0
 for(;;){
  let index=-1,best=Infinity
  for(let n=0;n<cost.length;n++)if(!done.has(n)&&cost[n]<best){best=cost[n];index=n}
  if(index<0)return cost
  done.add(index)
  const cell={col:index%map.cols,row:Math.floor(index/map.cols)}
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++){
   const to={col:cell.col+x,row:cell.row+y}
   if((!x&&!y)||to.col<0||to.row<0||to.col>=map.cols||to.row>=map.rows||blocked.has(to.col+','+to.row))continue
   const edge=getTraversalInfo(id,cell,to)
   if(edge.passable){const n=to.row*map.cols+to.col;cost[n]=Math.min(cost[n],best+Math.hypot(x,y)/Math.max(.1,edge.speedMultiplier))}
  }
 }
}
for(const id of ['flat-v1','valley-v1','highlands-v1','ravines-v1','mining-v1','floodplain-v1'] as const){
 test('shortest walkable route and blocked destinations match Dijkstra on '+id,()=>{
  const map=getMapDefinition(id),start={col:2,row:2},blocks=new Set(['4,5','4,6','5,6','5,7']),expected=distances(id,start,blocks)
  for(const [col,row] of [[4,5],[0,19],[9,0],[7,13],[5,11],[9,19],[3,9],[9,8]]){
   const goal={col,row},path=findPath(id,start,goal,blocks),distance=expected[row*map.cols+col]
   if(!Number.isFinite(distance)){assert.equal(path,null);continue}
   assert.ok(path);assert.deepEqual(path[0],start);assert.deepEqual(path.at(-1),goal)
   let actual=0
   for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],edge=getTraversalInfo(id,a,b)
    assert.ok(edge.passable);assert.ok(!blocks.has(b.col+','+b.row))
    actual+=Math.hypot(a.col-b.col,a.row-b.row)/Math.max(.1,edge.speedMultiplier)
   }
   assert.ok(Math.abs(distance-actual)<1e-8,JSON.stringify({id,goal,actual,distance}))
  }
 })
}
