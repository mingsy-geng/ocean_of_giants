// Typed uniforms. three.js types every uniform's value as `any`; a material made here keeps the types of the uniforms
// it was made with, so `m.uniforms.uRes.value` is a Vector2 and reading it needs no cast.
import * as THREE from 'three';

export interface Uniform<T> {
  value: T;
}

/** A uniform holding a T (a texture's starts as null: `uniform<THREE.Texture | null>(null)`). */
export const uniform = <T>(value: T): Uniform<T> => ({ value });

/** A ShaderMaterial whose uniforms keep their types. */
export type TypedShader<U> = THREE.ShaderMaterial & { uniforms: U };

export function shaderMaterial<U extends { [name: string]: THREE.IUniform }>(
  p: THREE.ShaderMaterialParameters & { uniforms: U },
): TypedShader<U> {
  return Object.assign(new THREE.ShaderMaterial(p), { uniforms: p.uniforms });
}
