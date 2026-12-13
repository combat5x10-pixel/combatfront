import {bootApp} from '../src/engine/app'
import {SceneManager} from '../src/engine/sceneManager'
import {BrigadeScene} from '../src/scenes/BrigadeScene'
import './messenger-performance'
const shell=document.createElement('div');shell.id='command-ui';document.body.append(shell)
const manager=new SceneManager(await bootApp())
manager.register('brigade',new BrigadeScene())
await manager.goTo('brigade',{offline:true,nickname:'Локальный тест',config:{count:9,seed:731,difficulty:'exam',officers:'ai'}})
