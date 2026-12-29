#!/bin/bash
# Re-rigs one humanoid monster's glb so every clip moves it cleanly (see tools/monster_rig_fix.mjs for what and why):
# the mesh turned / moved onto its rig, the arm joints fitted to the mesh, Blender bone-heat weights, then the weights
# refined (capes, robe, weapons). The input is the creature's glb as the game ships it (meshopt-compressed).
#   BLENDER_PY=/path/to/python-with-bpy tools/monster_rig_fix.sh kind in.glb out.glb
# kinds: oni knight colossus assassin wraith (the demon keeps tools/monster_weights.mjs's weights)
set -e
K=$1; IN=$2; OUT=$3; B=${BLENDER_PY:-python3}; T=$(cd "$(dirname "$0")" && pwd); W=$(mktemp -d)
cp "$IN" $W/a.glb
for step in $(node $T/monster_rig_fix.mjs plan $K); do node $T/monster_rig_fix.mjs $step $W/a.glb $W/b.glb $K; mv $W/b.glb $W/a.glb; done
node $T/monster_weights.mjs dump $W/a.glb $W/rest.json
$B $T/blender/heat_weights.py -- $W/rest.json $W/heat.json | grep HEAT
node $T/monster_rig_fix.mjs refine $W/a.glb $W/heat.json "$OUT" $K
rm -r $W
