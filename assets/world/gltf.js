// One glTF loader for the whole world. Models ship meshopt-compressed (tools: gltf-transform meshopt), which makes
// them about a third of their size; the small decoder below unpacks them as they load.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
let loader = null;
// download progress for the loading screen: every model and texture the world waits for is counted here
export const LOAD = { total: 0, done: 0, track(p) { this.total++; return p.finally(() => { this.done++; }); } };
export function gltfLoader() { if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); } return loader; }
