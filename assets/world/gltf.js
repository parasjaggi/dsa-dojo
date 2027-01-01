// One glTF loader for the whole world. Models ship meshopt-compressed (tools: gltf-transform meshopt), which makes
// them about a third of their size; the small decoder below unpacks them as they load.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
let loader = null;
// download progress for the loading screen: every model and texture the world waits for is counted here
export const LOAD = { total: 0, done: 0, track(p) { this.total++; return p.finally(() => { this.done++; }); } };
export function gltfLoader() { if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); } return loader; }
// the 2K swap (ground and hero textures, a few seconds in): each picture is decoded off the main thread, then waits
// here and goes to the GPU one per frame (uploadOne, called by the game loop before it draws). Swapping all of them in
// the same frame stalled the game for about a quarter of a second.
const UPQ = [];
export function queueSwap(t, url) { const im = new Image(); im.decoding = 'async'; im.src = url; return im.decode().then(() => { UPQ.push([t, im]); }).catch(() => {}); }
export function uploadOne(renderer) { const j = UPQ.shift(); if (!j) return; const [t, im] = j; t.image = im; t.needsUpdate = true; if (renderer.initTexture) renderer.initTexture(t); }
