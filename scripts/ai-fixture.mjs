// Synthetic mature account for regression tests and the opt-in local UI harness.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {rememberBattle} from '../server/commander-memory.mjs';
import {operationTemplate} from '../shared/operations.mjs';
export async function matureAccount(){
 const sqlite=new DatabaseSync(':memory:');
 for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+f,'utf8'));
 const DB={prepare(sql){let args=[];return{bind(...a){args=a;return this},async run(){return {meta:{changes:sqlite.prepare(sql).run(...args).changes}}},async first(){return sqlite.prepare(sql).get(...args)??null},async all(){return {results:sqlite.prepare(sql).all(...args)}}}},async batch(statements){sqlite.exec('BEGIN');try{const result=await Promise.all(statements.map(s=>s.run()));sqlite.exec('COMMIT');return result}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 const uid='verification-v58';let report;
 for(let n=0;n<40;n++){
  const operationResults=Array.from({length:9},(_,sector)=>({id:'operation-'+sector,sector,intent:'Занять 80% рядов 10 и 11 отрядами по 7–15.',sourceReportId:null,phase:'deploy',requested:16,reachable:16,occupied:8,moving:2,shortage:12,blocked:0,startedAt:1,reachedAt:null,bestOccupied:10,lastContact:64,emergencyUntil:70,interruptions:2,lastReason:'Наблюдаемый прорыв к артиллерии',timeline:Array.from({length:40},(_,i)=>({seconds:i*2,phase:i<30?'deploy':'hold',occupied:i<20?Math.floor(i/2):10,reason:'Развёртывание по действующему приказу, затем перехват наблюдаемого прорыва. Сохранена задача на занятие центральных рядов.'}))}));
  const insights=[{id:'reserve-arrival',seconds:80,sector:0,title:'Резерв опоздал',observation:'Прорыв в 65 с. Приказ резерву в 35 с, путь 45 с, прибытие в 80 с — на 15 с позже прорыва.',recommendation:'Для прибытия к 65 с выдвинуть резерв не позже 20 с.',severity:'danger',role:'brigade'}];
  const summary={durationSeconds:90,live:450,casualties:300,reserve:100,inTransit:0,operationResults,insights,sectors:Array.from({length:9},(_,sector)=>({sector,live:50,casualties:30,received:0,commands:25,artilleryLost:sector===0})),keyEvents:[],recordingNote:'Синтетическая запись для проверки. Причины за пределами указанных событий неизвестны.',brigadeRecommendations:['Сопоставить время подхода резерва с моментом прорыва.'],battalionRecommendations:['Сохранять фланговое прикрытие.']};
  report={...summary,id:'BR-verification-'+n,finishedAt:Date.now()-40000+n*1000,title:'ПОРАЖЕНИЕ',conclusion:insights[0].observation,count:9,side:'blue',difficulty:'exam',mapIds:Array.from({length:9},(_,i)=>'brigade-'+i),notes:[],events:[],enemyDebrief:{...summary,title:'ПОБЕДА',conclusion:'Прорыв раньше прибытия резерва соперника.'}};
  sqlite.prepare('INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES (?,?,?,?,?)').run(uid,report.id,JSON.stringify(report),'[]',report.finishedAt);
  await rememberBattle(DB,uid,report,'brigade');
 }
 const profile={revision:1,group:{reservePercent:25,attackPercent:50,decisionMs:800},personal:{},plans:{},chats:{},officers:{},standing:[],operations:Object.fromEntries(Array.from({length:9},(_,i)=>[i,{...operationTemplate(),id:'plan-'+i,intent:'Занять ряды 10 и 11',issuedAt:1,rows:[9,10],coveragePercent:80,squadMin:7,squadMax:15}]))};
 sqlite.prepare('INSERT INTO brigade_briefings VALUES (?,?,1,?)').run(uid,JSON.stringify(profile),Date.now());
 return {DB,sqlite,uid,report,profile,context:JSON.parse(readFileSync('server/advisor-context.json','utf8'))};
}
