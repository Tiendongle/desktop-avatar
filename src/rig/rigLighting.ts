import * as PIXI from 'pixi.js';
import { lightingGLSL, materialResources, type SceneLighting } from '../engine/sceneLighting';

// The UV basis is reconstructed from the animated geometry, including scarf flex and mirrored turns.
const rigVertex = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
out vec2 vScene;
out vec4 vColor;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec4 uColor, uWorldColorAlpha;
uniform vec3 uSceneViewport;
void main() {
  vec3 world = uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0);
  vUV = aUV;
  vScene = (world.xy - uSceneViewport.xy) * uSceneViewport.z;
  vColor = uColor * uWorldColorAlpha;
  gl_Position = vec4((uProjectionMatrix * world).xy, 0.0, 1.0);
}
`;

const rigFragment = `#version 300 es
precision highp float;
in vec2 vUV;
in vec4 vColor;
uniform highp sampler2D uDiffuse;
uniform float uRigLightingEnabled;
out vec4 finalColor;
${lightingGLSL}
void main() {
  vec4 diffuse = texture(uDiffuse, vUV) * vColor;
  if (uRigLightingEnabled > 0.0 && uRelief > 0.0) {
    vec2 uvDx = dFdx(vUV);
    vec2 uvDy = dFdy(vUV);
    vec2 sceneDx = dFdx(vScene);
    vec2 sceneDy = dFdy(vScene);
    float handedness = uvDx.x * uvDy.y >= uvDx.y * uvDy.x ? 1.0 : -1.0;
    vec2 tangent = normalize(handedness * (sceneDx * uvDy.y - sceneDy * uvDx.y));
    vec2 bitangent = normalize(handedness * (sceneDy * uvDx.x - sceneDx * uvDy.x));
    vec3 n = texture(uNormal, vUV).rgb * 2.0 - 1.0;
    vec2 normalXY = mat2(tangent, bitangent) * (n.xy * uNormalScale);
    vec3 lit = lightingFactorForNormal(normalize(vec3(normalXY, n.z)));
    diffuse.rgb *= mix(vec3(1.0), lit, uRigLightingEnabled);
  }
  finalColor = vec4(clamp(diffuse.rgb, vec3(0.0), vec3(diffuse.a)), diffuse.a) * hoverOverflowAlpha();
}
`;

export function litRigMesh(geometry: PIXI.MeshGeometry, texture: PIXI.Texture,
  normal: PIXI.ImageSource, lighting: SceneLighting) {
  const shader = PIXI.Shader.from({
    gl: { vertex: rigVertex, fragment: rigFragment },
    resources: {
      uDiffuse: texture.source,
      ...materialResources({ response: 0.58, ySign: 1 }, normal, lighting),
    },
  });
  return new PIXI.Mesh({ geometry, texture, shader });
}
