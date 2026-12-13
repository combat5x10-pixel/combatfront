import type {Side} from '../../core/types'

/** Ownership colours never change with the viewing player. */
export const frontSideColors = {
 blue:{dot:'#79d1ff',edge:'#61b7ff',fill:'rgba(18,79,128,.72)',intel:'#52baff',intelEdge:'#b5e5ff',route:'#b8e5f78a'},
 red:{dot:'#ff7771',edge:'#ff6b67',fill:'rgba(137,38,37,.72)',intel:'#ff524c',intelEdge:'#ffbbb5',route:'#f7bab88a'},
} as const
export const frontContactSide=(viewer:Side,friendly:boolean):Side=>friendly?viewer:viewer==='blue'?'red':'blue'
