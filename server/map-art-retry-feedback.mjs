import {validLayoutReview,validPhotoReview} from '../shared/workshop-art-grid.ts';

async function storedJson(object,maxBytes){
  if(!object||object.size>maxBytes)return null;
  try{const text=await object.text();return text.length<=maxBytes?JSON.parse(text):null;}catch{return null;}
}

// Feedback is read only for an explicit new variant. The client supplies an
// image key, never an assessment or arbitrary correction prompt. No provider
// call, review, mutation or paid retry occurs here.
export async function readMapArtRetryFeedback(bucket,uid,previousKey,description){
  if(!uid||typeof previousKey!=='string'||!/^[a-f0-9]{64}$/.test(previousKey)||typeof description!=='string')return undefined;
  const path='workshop-art/v1/'+encodeURIComponent(uid)+'/'+previousKey;
  const image=await bucket.get(path),meta=image?.customMetadata;
  if(!image||meta?.state||meta?.layout!=='landscape-photo-v5'||typeof meta.attempt!=='string'||!meta.attempt)return undefined;
  const source=await bucket.get(path+'.blueprint-v5');
  if(source?.customMetadata?.attempt!==meta.attempt||source.customMetadata.layout!=='landscape-photo-v5')return undefined;
  const blueprint=await storedJson(source,1400000);
  if(blueprint?.layout!=='landscape-photo-v5'||blueprint.description!==description)return undefined;
  const cached=await bucket.get(path+'.terrain-v5');
  if(cached?.customMetadata?.attempt!==meta.attempt||cached.customMetadata.state!=='ready')return undefined;
  const review=await storedJson(cached,250000);
  if(!validLayoutReview(review?.layoutReview)||!validPhotoReview(review?.photoReview)||!['orthographic','directional'].includes(review?.projection))return undefined;
  if(review.layoutReview.status==='matches'&&review.photoReview.status==='photographic'&&review.projection==='orthographic')return undefined;
  const issues=[...new Set([...review.layoutReview.issues,...review.photoReview.issues].map(issue=>issue.trim()))].slice(0,6).map(issue=>issue.slice(0,300));
  return {sourceKey:previousKey,sourceAttempt:meta.attempt,
    layoutStatus:review.layoutReview.status,photoStatus:review.photoReview.status,projection:review.projection,issues};
}
