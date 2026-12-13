import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'

/** Additive candidate only: never overwrites the active database.rules.json. */
export function buildFirebaseV2Rules(source, enabled = true) {
  const result = structuredClone(source), rules = result.rules, room = rules.rooms.$roomId
  const rule = expression => ({ '.validate': expression })
  const append = (node, expression) => { node['.validate'] = `(${node['.validate']}) && (${expression})` }
  const number = (min, max) => rule(`newData.isNumber() && newData.val() >= ${min} && newData.val() <= ${max}`)
  const text = max => rule(`newData.isString() && newData.val().length > 0 && newData.val().length <= ${max}`)
  const academy = () => rule("newData.isString() && newData.val().matches(/^(friendly|enemy):[0-8]$/)")
  const coordinate = () => ({ '.validate': "newData.hasChildren(['col','row'])", col: rule('newData.isNumber() && newData.val() % 1 == 0 && newData.val() >= 0 && newData.val() <= 9'), row: rule('newData.isNumber() && newData.val() % 1 == 0 && newData.val() >= 0 && newData.val() <= 19'), $other: rule(false) })
  const versionFields = node => {
    node.terrainRules = rule('newData.val() == 1 || newData.val() == 2')
    node.logisticsRules = rule('newData.val() == 1')
  }
  const optionalVersions = "(!newData.child('terrainRules').exists() || newData.child('terrainRules').val() == 1 || newData.child('terrainRules').val() == 2) && (!newData.child('logisticsRules').exists() || (newData.child('terrainRules').val() == 2 && newData.child('logisticsRules').val() == 1))"

  // Keep every existing core revision/map/seed validation and the closed schema.
  const oldConfig = room.config['.validate']
  const core = oldConfig.slice(oldConfig.indexOf("newData.child('protocolRevision').val() == 2"), oldConfig.lastIndexOf(' && (!data.exists()'))
  room.config['.validate'] = "newData.hasChildren(['protocolRevision','rulesRevision','mapId','mapRevision','seed','tickMs','hostSide']) && " + core
    + " && ((!newData.child('terrainRules').exists() && !newData.child('logisticsRules').exists() && !newData.child('academyCommanderId').exists()) || (newData.child('terrainRules').val() == 1 && !newData.child('logisticsRules').exists() && !newData.child('academyCommanderId').exists()) || (newData.child('terrainRules').val() == 2 && newData.child('logisticsRules').val() == 1))"
    + ['terrainRules','logisticsRules','academyCommanderId'].map(key => ` && (!data.exists() || newData.child('${key}').val() == data.child('${key}').val())`).join('')
  versionFields(room.config); room.config.academyCommanderId = academy()
  // A waiting-room join cannot rewrite newly added immutable match fields.
  room['.write'] = room['.write'].replace("newData.child('config/terrainRules').val() == data.child('config/terrainRules').val()", ['terrainRules','logisticsRules','academyCommanderId'].map(key => `newData.child('config/${key}').val() == data.child('config/${key}').val()`).join(' && '))
  for (const key of ['logisticsRules','academyCommanderId']) append(room.sync, `newData.child('state/match/${key}').val() == root.child('rooms').child($roomId).child('config/${key}').val()`)
  const state = room.sync.state
  state['.validate'] = state['.validate'].replace("newData.child('match/terrainRules').val() == 1", "(newData.child('match/terrainRules').val() == 1 || newData.child('match/terrainRules').val() == 2)")
  versionFields(state.match); state.match.academyCommanderId = academy()
  state.baseSupply = {
    '.validate': "newData.hasChildren(['revision']) && newData.parent().child('match/logisticsRules').val() == 1",
    revision: rule('newData.val() == 1'), sides: { $other: rule(false) }, $other: rule(false),
  }
  for (const side of ['blue','red']) {
    const stateFromCredit = 'newData.parent().parent().parent().parent().parent()'
    const knownBase = [0,1,2,3].map(index => `$baseId == ${stateFromCredit}.child('${side}Bases/${index}/id').val()`).join(' || ')
    state.baseSupply.sides[side] = {
      '.validate': "newData.hasChildren(['at'])",
      at: rule('newData.isNumber() && newData.val() >= 0 && newData.val() <= newData.parent().parent().parent().parent().child(\'time\').val()'),
      credit: { $baseId: rule(`newData.isNumber() && newData.val() >= 0 && newData.val() <= 1 && (${knownBase})`) },
      $other: rule(false),
    }
  }
  const frame = (node, online) => {
    versionFields(node); append(node, optionalVersions)
    append(node, "!newData.child('supplyChannels').exists() || newData.child('logisticsRules').val() == 1")
    if (online) append(node, "(root.child('rooms').child($roomId).child('config/terrainRules').val() != 2 || (newData.child('terrainRules').val() == 2 && newData.child('logisticsRules').val() == 1)) && (!newData.child('terrainRules').exists() || newData.child('terrainRules').val() == root.child('rooms').child($roomId).child('config/terrainRules').val())")
    node.supplyChannels = {
      $channel: {
        '.validate': "$channel.matches(/^(0|[1-9]|[1-7][0-9])$/) && newData.hasChildren(['id','side','open'])",
        id: text(180), side: rule("newData.val() == 'blue' || newData.val() == 'red'"), open: rule('newData.isBoolean()'),
        blockedBy: { $blocker: { '.validate': "$blocker.matches(/^(0|[1-9][0-9]?|1[0-9]{2})$/) && newData.isString() && newData.val().length > 0 && newData.val().length <= 180" } },
        $other: rule(false),
      },
    }
  }
  const event = node => {
    node['.validate'] = node['.validate'].replace("newData.child('type').val() == 'artillery-impact'", "newData.child('type').val() == 'artillery-impact' || newData.child('type').val() == 'terrain-effect'")
    append(node, "(newData.child('type').val() == 'terrain-effect' && newData.child('terrain').exists()) || (newData.child('type').val() != 'terrain-effect' && !newData.child('terrain').exists())")
    node.terrain = {
      '.validate': "newData.hasChildren(['kind','terrainRules','cover','height','exposure','rawDamage','adjustedDamage'])",
      kind: rule("newData.val() == 'blocked' || newData.val() == 'direct' || newData.val() == 'artillery'"), terrainRules: rule('newData.val() == 2'),
      cover: number(0,2), height: number(0,2), exposure: number(0,2), rawDamage: number(0,1000000000), adjustedDamage: number(0,1000000000), actualDamage: number(0,1000000000),
      blocker: coordinate(), $other: rule(false),
    }
  }
  const manifest = (node, online) => {
    versionFields(node); node.academyCommanderId = academy(); append(node, optionalVersions)
    append(node, "newData.child('terrainRules').val() != 2 || (newData.child('revision').val() == 2 && newData.child('complete').val() == true)")
    if (online) append(node, "(root.child('rooms').child($roomId).child('config/terrainRules').val() != 2 || (newData.child('terrainRules').val() == 2 && newData.child('logisticsRules').val() == 1)) && (!newData.child('terrainRules').exists() || newData.child('terrainRules').val() == root.child('rooms').child($roomId).child('config/terrainRules').val()) && newData.child('academyCommanderId').val() == root.child('rooms').child($roomId).child('config/academyCommanderId').val()")
  }
  for (const [node, online] of [[room.replayChunks.$generationId.$chunkId,true],[rules.trainingReplayChunks.$uid.$trainingId.$generationId.$chunkId,false]]) {
    frame(node.frames.$frameId, online); event(node.events.$eventId)
  }
  manifest(room.replay,true); manifest(rules.trainingReplays.$uid.$trainingId,false)
  for (const node of [rules.trainingJournal.$uid.$trainingId,rules.profiles.$uid.records.$recordId]) {
    node.academyCommanderId = academy()
    node['.write'] += " && (!data.exists() || newData.child('academyCommanderId').val() == data.child('academyCommanderId').val())"
  }
  rules._capabilities.terrainRulesV2 = { '.read': enabled ? 'auth != null' : false, '.write': false, '.validate': false }
  return result
}

if (process.argv.includes('--write')) {
  const source = JSON.parse(readFileSync('database.rules.json','utf8'))
  mkdirSync('rules',{recursive:true})
  for (const [name,enabled] of [['database.v2.rules.json',true],['database.v2-paused.rules.json',false]]) writeFileSync(`rules/${name}`,JSON.stringify(buildFirebaseV2Rules(source,enabled),null,2)+'\n')
}
