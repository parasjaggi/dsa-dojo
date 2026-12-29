#!/bin/bash
# Builds one game creature from a downloaded CC-BY model (realism PR C): reduce, rig, animate, compress.
#   tools/blender/build_creature.sh name src.glb|gltf|fbx mode faces texsize rotZdeg height surface [clips.json|lift]
# mode humanoid: auto-rig (tools/blender/cc_creature.py), retarget Mixamo clips named in clips.json
#   ({"idle":["Standing_Idle",null,true], ...}) from $MIXAMO, merge them in (tools/merge_anims.mjs)
# mode quad | snake | wasp: the skeleton and its motions are made in cc_creature.py; the 9th argument is the hover height
# TINT="sat,r,g,b" re-colours the colour maps. Needs: BLENDER_PY (a Python with bpy), node with @gltf-transform/cli.
# The monsters in the game were built with:
#   knight   wyrm_a      humanoid 16000 1024 0 2.1 armor   Standing_Idle / Walking / Standing_Melee_Attack_Downward / Standing_React_Large_From_Front / Dying
#   oni      behemoth    humanoid 16000 1024 0 2.4 skin    Breathing_Idle / Mutant_Walking / Mutant_Swiping / ... / Dying
#   colossus varkhen     humanoid 16000 1024 0 2.6 armor   as the knight
#   assassin kazeryn     humanoid 16000 1024 0 2.0 armor   Standing_Idle / Walking / Sword_And_Shield_Slash / Hit_Reaction / Dying
#   elder    old sage    humanoid 14000 1024 0 1.85 cloth  Breathing_Idle / Walking / talk: Standing_Idle / Hit_Reaction / Dying
#   wolf     hound       quad 16000 1024 0 1.6 skin;  chimera flame bull quad 16000 1024 90 2.0 skin
#   serpent  snake       snake 14000 1024 90 1.4 skin; swarm wasp wasp 12000 1024 90 0.9 armor 1.1 (TINT=0.3,0.62,0.5,0.38)
# Then, on the built glbs (art polish):
#   oni knight colossus assassin demon wraith: tools/monster_weights.mjs dump -> tools/blender/heat_weights.py -> apply (6 passes)
#   then tools/polish_monsters.mjs assassin (assassin.glb), colossus (colossus.glb) and swarm (swarm.glb)
#   then tools/monster_rig_fix.sh oni / knight / colossus / assassin / wraith (mesh onto rig, arm joints fitted, capes,
#   robes and weapons weighted; check with tools/monster_motion.mjs + tools/blender/render_motion.py + tools/motion_sheet.mjs)
set -e
N=$1; B=${BLENDER_PY:-python3}; T=$(cd "$(dirname "$0")/.." && pwd); O=${OUT:-/tmp/cc}; mkdir -p $O
GT=${GLTF_TRANSFORM:-npx gltf-transform}
if [ "$3" = humanoid ]; then
  $B $T/blender/cc_creature.py -- "$2" $O/${N}_rig.glb $3 $4 $5 $6 $7 $8
  CLIPS_JSON="$9" $B $T/blender/retarget_mixamo.py -- $O/${N}_rig.glb "${MIXAMO:?folder of Mixamo FBX clips}" $O/${N}_anims.glb
  node $T/merge_anims.mjs $O/${N}_rig.glb $O/${N}_anims.glb $O/${N}_full.glb
else
  $B $T/blender/cc_creature.py -- "$2" $O/${N}_full.glb $3 $4 $5 $6 $7 $8 ${9:-}
fi
$GT meshopt $O/${N}_full.glb $O/${N}.glb --level medium
