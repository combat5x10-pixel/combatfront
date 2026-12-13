// Deterministic recompression of shipped raster artwork (TZ 2026-12-13, task 1).
//
//   node scripts/optimize-images.mjs            optimise src/assets in place
//   node scripts/optimize-images.mjs --check    verify budgets only (no writes)
//   node scripts/optimize-images.mjs --compare=<dir>  PSNR/SSIM against originals
//
// Every output is recorded in scripts/image-optimization.json with its SHA-256.
// A file whose bytes already match the manifest is skipped, so repeated runs do
// not stack lossy generations. Encoder settings are fixed here; libwebp with a
// single libvips thread produces byte-identical output for identical input.
// Pixel dimensions are preserved: brigade code addresses some textures by
// absolute pixel offsets (enemy rear 738 px) and by natural-size proportions.
import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {verifyAssetBudget} from './asset-budget.mjs'

sharp.concurrency(1)
sharp.cache(false)
const root=resolve(import.meta.dirname,'..')
const assets=join(root,'src/assets')
const manifestPath=join(root,'scripts/image-optimization.json')
export const QUALITY=80
export const EFFORT=6
// Images wider than this get a half-width @1x variant; the full image becomes
// @2x. Clients choose by the device-pixel size of the screen.
export const WIDE=1600
// Cropped award derivatives were tuned separately by build-award-thumbnails.py.
const skip=path=>path.includes('/awards/')
const posix=path=>relative(assets,path).split(sep).join('/')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const walk=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(directory,entry.name)):[join(directory,entry.name)])
const encode=input=>sharp(input).webp({quality:QUALITY,effort:EFFORT}).toBuffer()

async function compare(originals){
  const ssim=(a,b,width,height,channels)=>{
    // Mean SSIM over 8x8 luma windows (BT.601), standard constants.
    const luma=(data,i)=>channels<3?data[i*channels]:.299*data[i*channels]+.587*data[i*channels+1]+.114*data[i*channels+2]
    const c1=(.01*255)**2,c2=(.03*255)**2
    let sum=0,windows=0
    for(let y=0;y+8<=height;y+=8)for(let x=0;x+8<=width;x+=8){
      let ma=0,mb=0,va=0,vb=0,cov=0
      for(let j=0;j<8;j++)for(let i=0;i<8;i++){const p=(y+j)*width+x+i;ma+=luma(a,p);mb+=luma(b,p)}
      ma/=64;mb/=64
      for(let j=0;j<8;j++)for(let i=0;i<8;i++){const p=(y+j)*width+x+i,da=luma(a,p)-ma,db=luma(b,p)-mb;va+=da*da;vb+=db*db;cov+=da*db}
      va/=63;vb/=63;cov/=63
      sum+=((2*ma*mb+c1)*(2*cov+c2))/((ma*ma+mb*mb+c1)*(va+vb+c2));windows++
    }
    return sum/windows
  }
  const rows=[]
  for(const [path,entry] of Object.entries(JSON.parse(readFileSync(manifestPath,'utf8')).files)){
    const original=join(originals,entry.source)
    if(!existsSync(original))continue
    const target=join(assets,path)
    const before=await sharp(original).removeAlpha().resize(entry.width,entry.height,{kernel:'lanczos3'}).raw().toBuffer({resolveWithObject:true})
    const after=await sharp(target).removeAlpha().raw().toBuffer()
    let squared=0
    for(let i=0;i<after.length;i++){const d=before.data[i]-after[i];squared+=d*d}
    const psnr=10*Math.log10(255*255/(squared/after.length||1e-12))
    rows.push({path,source:entry.source,beforeBytes:statSync(original).size,afterBytes:statSync(target).size,psnr:+psnr.toFixed(2),ssim:+ssim(before.data,after,entry.width,entry.height,3).toFixed(4)})
  }
  return rows
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const compareArg=process.argv.find(arg=>arg.startsWith('--compare='))
  if(process.argv.includes('--check')){
    const result=verifyAssetBudget()
    console.log(JSON.stringify(result,null,2))
    if(result.failures.length)process.exitCode=1
  }else if(compareArg){
    console.log(JSON.stringify(await compare(resolve(compareArg.slice(10))),null,1))
  }else{
    const manifest=existsSync(manifestPath)?JSON.parse(readFileSync(manifestPath,'utf8')):{files:{}}
    manifest.encoder={format:'webp',quality:QUALITY,effort:EFFORT,sharp:sharp.versions.sharp,libwebp:sharp.versions.webp,wide:WIDE}
    const done=new Set(Object.entries(manifest.files).filter(([path,entry])=>existsSync(join(assets,path))&&sha(readFileSync(join(assets,path)))===entry.sha256).map(([path])=>path))
    for(const path of walk(assets).filter(path=>/\.(?:png|webp)$/.test(path)&&!skip(posix(path))).sort()){
      const name=posix(path)
      if(done.has(name))continue
      const input=readFileSync(path),meta=await sharp(input).metadata()
      const base=name.replace(/\.(?:png|webp)$/,'')
      const outputs=[]
      if(meta.width>WIDE){
        // Full resolution stays available as @2x; @1x is the half-width image.
        outputs.push([`${base}@2x.webp`,await encode(input),meta.width,meta.height])
        const width=Math.round(meta.width/2),height=Math.round(meta.height/2)
        outputs.push([`${base}@1x.webp`,await sharp(input).resize(width,height,{kernel:'lanczos3'}).webp({quality:QUALITY,effort:EFFORT}).toBuffer(),width,height])
      }else{
        const output=await encode(input)
        const metadata=input.includes(Buffer.from('c2pa'))||input.includes(Buffer.from('EXIF'))||input.includes(Buffer.from('XMP '))
        // Keep an existing webp when re-encoding saves little and nothing must be stripped.
        if(name.endsWith('.webp')&&!metadata&&output.length>input.length*.9){continue}
        outputs.push([`${base}.webp`,output.length<input.length||!name.endsWith('.webp')||metadata?output:input,meta.width,meta.height])
      }
      for(const [target,bytes,width,height] of outputs){
        writeFileSync(join(assets,target),bytes)
        manifest.files[target]={source:name,sourceSha256:sha(input),width,height,sha256:sha(bytes)}
      }
      if(!outputs.some(([target])=>target===name))rmSync(path)
      console.log(`${name}: ${input.length} -> ${outputs.map(([target,bytes])=>`${target} ${bytes.length}`).join(', ')}`)
    }
    manifest.files=Object.fromEntries(Object.entries(manifest.files).sort(([a],[b])=>a.localeCompare(b)))
    writeFileSync(manifestPath,JSON.stringify(manifest,null,1)+'\n')
    const result=verifyAssetBudget()
    console.log(JSON.stringify({files:result.files,total:result.total,failures:result.failures}))
    if(result.failures.length)process.exitCode=1
  }
}
