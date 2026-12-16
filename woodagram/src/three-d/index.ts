export { SceneController } from './SceneController';
export type { SceneControllerOptions } from './SceneController';
export {
  PROCEDURAL_TEXTURE_SIZE,
  clearSceneTextureCache,
  getProceduralTexture,
  paintProceduralTextureCanvas,
} from './textures';
export {
  SMOOTH_CURVE_COS_THRESHOLD,
  buildWoodPartVertexData,
  createWoodPartMesh,
  getPartGeometrySignature,
  partHasSmoothCurvedWalls,
} from './geometry';
