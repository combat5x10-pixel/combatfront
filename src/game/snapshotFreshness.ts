/** Never derive this age by subtracting clocks on different devices. */
export const ONLINE_PREDICTION_WINDOW_MS=1000
export class SnapshotFreshness {
 private received:number|null=null
 constructor(private clock:()=>number=()=>performance.now()){}
 confirm():void {this.received=this.clock()}
 reset():void {this.received=null}
 get age():number {return this.received===null?Infinity:Math.max(0,this.clock()-this.received)}
 get fresh():boolean {return this.age<=ONLINE_PREDICTION_WINDOW_MS}
}
