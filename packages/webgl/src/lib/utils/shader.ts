import type { Material, WebGLProgramParametersWithUniforms } from 'three';

/**
 * Change a new material's shaders as they're compiled, on top of any changes made before.  `key`
 * tells its program from those of materials without the change.
 */
export function patchShader(
  material: Material,
  key: string,
  patch: (shader: WebGLProgramParametersWithUniforms) => void
) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    patch(shader);
  };
  const keyBefore = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${keyBefore()}-lc-${key}`;
}
