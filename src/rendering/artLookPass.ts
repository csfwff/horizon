import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export interface ArtLookHandle {
  pass: ShaderPass;
  setSize: (width: number, height: number, pixelRatio: number) => void;
}

/**
 * “Art of Rally 式”终段调色：
 * - 画面上下缘的微缩移轴（保留车与前方道路所在的清晰带）；
 * - 略提饱和与对比、冷影暖高光的分离调色；
 * - 极轻的暗角收束视线。
 * 调色在 OutputPass 之前进入线性 HDR 链，再交给 ACES 与 sRGB 输出。
 */
export function createArtLookPass(): ArtLookHandle {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uBlurPixels: { value: 4.2 },
      uTiltShift: { value: 1.0 },
      uFocusY: { value: 0.45 },
      uFocusInner: { value: 0.22 },
      uFocusOuter: { value: 0.5 },
      uSaturation: { value: 1.025 },
      uContrast: { value: 1.015 },
      uShadowTint: { value: new THREE.Vector3(0.004, 0.021, 0.018) },
      uHighlightTint: { value: new THREE.Vector3(0.045, 0.018, -0.028) },
      uVignette: { value: 0.09 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uBlurPixels;
      uniform float uTiltShift;
      uniform float uFocusY;
      uniform float uFocusInner;
      uniform float uFocusOuter;
      uniform float uSaturation;
      uniform float uContrast;
      uniform vec3 uShadowTint;
      uniform vec3 uHighlightTint;
      uniform float uVignette;
      varying vec2 vUv;

      vec3 gatherBlur(vec2 uv, vec2 radius) {
        vec3 c = texture2D(tDiffuse, uv).rgb * 4.0;
        c += texture2D(tDiffuse, uv + vec2(radius.x, 0.0)).rgb * 2.0;
        c += texture2D(tDiffuse, uv - vec2(radius.x, 0.0)).rgb * 2.0;
        c += texture2D(tDiffuse, uv + vec2(0.0, radius.y)).rgb * 2.0;
        c += texture2D(tDiffuse, uv - vec2(0.0, radius.y)).rgb * 2.0;
        c += texture2D(tDiffuse, uv + radius).rgb;
        c += texture2D(tDiffuse, uv - radius).rgb;
        c += texture2D(tDiffuse, uv + vec2(radius.x, -radius.y)).rgb;
        c += texture2D(tDiffuse, uv + vec2(-radius.x, radius.y)).rgb;
        return c / 16.0;
      }

      void main() {
        vec2 uv = vUv;
        float blur = smoothstep(uFocusInner, uFocusOuter, abs(uv.y - uFocusY)) * uTiltShift;
        vec3 col;
        if (blur > 0.02) {
          vec2 texel = 1.0 / max(uResolution, vec2(1.0));
          vec2 radius = texel * (uBlurPixels * blur);
          col = gatherBlur(uv, radius);
        } else {
          col = texture2D(tDiffuse, uv).rgb;
        }

        // 在线性 HDR 上先转到近似显示空间做画意调色，再转回交给 OutputPass。
        vec3 display = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
        float luma = dot(display, vec3(0.2126, 0.7152, 0.0722));
        display = mix(vec3(luma), display, uSaturation);
        display = (display - 0.5) * uContrast + 0.5;
        float shadowMask = 1.0 - smoothstep(0.14, 0.56, luma);
        float highlightMask = smoothstep(0.48, 0.96, luma);
        display += uShadowTint * shadowMask + uHighlightTint * highlightMask;

        vec2 centered = (uv - 0.5) * vec2(1.0, 0.84);
        float vignette = smoothstep(0.32, 0.74, length(centered));
        display *= 1.0 - uVignette * vignette;
        gl_FragColor = vec4(pow(max(display, vec3(0.0)), vec3(2.2)), 1.0);
      }
    `,
  });

  function setSize(width: number, height: number, pixelRatio: number): void {
    const resolution = pass.uniforms.uResolution.value as THREE.Vector2;
    resolution.set(Math.max(1, width * pixelRatio), Math.max(1, height * pixelRatio));
    // 移轴以 CSS 像素为单位，并按视口宽度收一点：竖屏手机不因画面窄而整块糊掉。
    const viewportScale = THREE.MathUtils.clamp(width / 1440, 0.55, 1);
    pass.uniforms.uBlurPixels.value =
      4.2 * viewportScale * Math.min(Math.max(pixelRatio, 1), 2);
  }

  return { pass, setSize };
}
