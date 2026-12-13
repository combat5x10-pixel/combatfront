export interface AcademyBattleRef {source:'championship'|'reports'|'enemy-reports';id:string}
export interface AcademyArchiveItem extends AcademyBattleRef {title:string;finishedAt:number;mode:'battalion'|'brigade'}
export interface AcademyArchivePage {items:AcademyArchiveItem[];next:string|null}
