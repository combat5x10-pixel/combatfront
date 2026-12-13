import type {VerificationCheck} from './domain'

/** One-sided exact sign-test level. n=10 requires 8 improvements (p≈0.055). */
export const SIGN_TEST_ALPHA=.06
const choose=(n:number,k:number)=>{let r=1;for(let i=1;i<=k;i++)r=r*(n-k+i)/i;return r}
/** P(X ≥ k) for X ~ Binomial(n, 1/2). */
export const signTestPValue=(n:number,k:number)=>{let p=0;for(let i=Math.max(0,k);i<=n;i++)p+=choose(n,i);return p/2**n}
/** Smallest improvement count significant at SIGN_TEST_ALPHA; n+1 when impossible. */
export function signTestThreshold(n:number,alpha=SIGN_TEST_ALPHA):number{for(let k=0;k<=n;k++)if(signTestPValue(n,k)<=alpha)return k;return n+1}
export interface PairedSummary {n:number;mean:number;sd:number;se:number;improved:number;worse:number;ties:number;signRequired:number;signPValue:number}
const EPS=1e-9
export function pairedSummary(d:readonly number[]):PairedSummary{
 const n=d.length,mean=n?d.reduce((a,b)=>a+b,0)/n:0,sd=n>1?Math.sqrt(d.reduce((a,b)=>a+(b-mean)**2,0)/(n-1)):0,se=n?sd/Math.sqrt(n):0
 const improved=d.filter(v=>v>EPS).length,worse=d.filter(v=>v< -EPS).length,decisive=improved+worse
 // Exact ties carry no sign information; an all-tie series can never pass.
 return {n,mean,sd,se,improved,worse,ties:n-decisive,signRequired:decisive?signTestThreshold(decisive):1,signPValue:decisive?signTestPValue(decisive,improved):1}
}
const check=(code:string,scope:string,actual:number,required:number,comparison:VerificationCheck['comparison']):VerificationCheck=>({code,scope,actual,required,comparison,passed:comparison==='eq'?actual===required:comparison==='gte'?actual>=required-EPS:actual<=required+EPS})
/** Task-4 criterion on paired differences d of a validation series:
 * mean ≥ 2·SE, mean ≥ requiredGain, positive mean in every map family and a
 * significant sign test. Recorded as ordinary machine-readable checks. */
export function statisticalCriterion(d:readonly number[],families:Readonly<Record<string,readonly number[]>>,requiredGain:number,scope:string,expectedFamilies:readonly string[]=Object.keys(families)):{passed:boolean;summary:PairedSummary;checks:VerificationCheck[]}{
 const summary=pairedSummary(d),checks:VerificationCheck[]=[
  check('stat_pairs',scope,summary.n,1,'gte'),
  check('stat_mean',scope,summary.mean,0,'gte'),check('stat_sd',scope,summary.sd,0,'gte'),check('stat_se',scope,summary.se,0,'gte'),
  check('stat_mean_vs_2se',scope,summary.mean,2*summary.se,'gte'),
  check('stat_required_gain',scope,summary.mean,Math.max(EPS*10,requiredGain),'gte'),
 ]
 for(const family of expectedFamilies){const values=families[family]??[],mean=values.length?values.reduce((a,b)=>a+b,0)/values.length:0;checks.push({...check('stat_family_positive',`${scope}:${family}`,mean,0,'gte'),passed:values.length>0&&mean>EPS})}
 checks.push(check('stat_sign_test',scope,summary.improved,summary.signRequired,'gte'),check('stat_sign_p',scope,summary.signPValue,SIGN_TEST_ALPHA,'lte'))
 return {passed:checks.every(c=>c.passed),summary,checks}
}
