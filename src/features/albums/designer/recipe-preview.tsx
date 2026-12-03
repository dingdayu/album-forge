'use client';

import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useRef, useState } from 'react';

import { cssFilterForLook, rotationDimensions } from '@/lib/edit/preview';
import { resolveLook, type EditLook, type EditRecipeV1 } from '@/lib/edit/recipe';

/**
 * Browser preview of an `EditRecipeV1` over the 2560 px edit proxy.
 *
 * Geometry is done with Canvas2D (rotation -> flip -> crop, the same order as
 * the server renderer). The look is applied in WebGL2; when WebGL2 or the
 * shader is unavailable the cropped canvas is drawn directly with a CSS filter
 * approximation. The visible canvas is always 2D, which keeps the fallback
 * path simple and avoids losing a context mid-render.
 */

const PROXY_ENDPOINT = '/api/v1/assets';

/** Longest edge of the intermediate transformed image. */
const GEOMETRY_MAX_DIMENSION = 1600;

const MAX_DEVICE_PIXEL_RATIO = 2;

const NEUTRAL_BACKGROUND = 'rgb(18, 18, 20)';

const LOOK_VERTEX_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_uv;

void main() {
  v_uv = vec2(a_position.x * 0.5 + 0.5, 0.5 - a_position.y * 0.5);
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const LOOK_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 out_color;

uniform sampler2D u_texture;
uniform vec2 u_texel;
uniform float u_exposure;
uniform float u_contrast;
uniform float u_saturation;
uniform vec3 u_wb;
uniform float u_sharpen;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// Mirrors the server order: white balance, exposure, saturation, contrast.
// Values are treated as display-referred (sRGB-encoded) numbers because the
// texture is uploaded from a canvas without sRGB decode.
vec3 apply_color(vec3 color) {
  color = color * u_wb * u_exposure;
  float luma = dot(color, LUMA);
  color = mix(vec3(luma), color, u_saturation);
  color = (color - 0.5) * u_contrast + 0.5;
  return clamp(color, 0.0, 1.0);
}

void main() {
  vec3 base = apply_color(texture(u_texture, v_uv).rgb);

  if (u_sharpen > 0.0) {
    // Cheap 5-tap unsharp mask: the four direct neighbours act as the blur.
    vec3 blur = apply_color(texture(u_texture, v_uv + vec2(u_texel.x, 0.0)).rgb)
      + apply_color(texture(u_texture, v_uv - vec2(u_texel.x, 0.0)).rgb)
      + apply_color(texture(u_texture, v_uv + vec2(0.0, u_texel.y)).rgb)
      + apply_color(texture(u_texture, v_uv - vec2(0.0, u_texel.y)).rgb);
    blur *= 0.25;
    base = clamp(base + (base - blur) * (u_sharpen * 1.5), 0.0, 1.0);
  }

  out_color = vec4(base, 1.0);
}
`;

const LOOK_VERTICES = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);

interface CanvasSize {
  width: number;
  height: number;
}

type PreviewSourceImage = ImageBitmap | HTMLImageElement;

interface LoadedSource {
  assetId: string;
  image: PreviewSourceImage;
  width: number;
  height: number;
}

interface DecodedSource {
  image: PreviewSourceImage;
  width: number;
  height: number;
}

interface LookRenderer {
  render: (source: HTMLCanvasElement, look: EditLook) => HTMLCanvasElement | null;
  dispose: () => void;
}

interface LookUniforms {
  texture: WebGLUniformLocation | null;
  texel: WebGLUniformLocation | null;
  exposure: WebGLUniformLocation | null;
  contrast: WebGLUniformLocation | null;
  saturation: WebGLUniformLocation | null;
  whiteBalance: WebGLUniformLocation | null;
  sharpen: WebGLUniformLocation | null;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

function neutralBackground(canvas: HTMLCanvasElement): string {
  try {
    const token = getComputedStyle(canvas).getPropertyValue('--color-background-muted').trim();
    return token.length > 0 ? token : NEUTRAL_BACKGROUND;
  } catch {
    return NEUTRAL_BACKGROUND;
  }
}

function decodeError(): Error {
  return new Error('Preview unavailable');
}

function closePreviewImage(image: PreviewSourceImage): void {
  if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) {
    image.close();
  }
}

function decodeWithImageElement(blob: Blob): Promise<DecodedSource> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.decoding = 'async';
    image.addEventListener(
      'load',
      () => {
        URL.revokeObjectURL(url);
        if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
          reject(decodeError());
          return;
        }
        resolve({ image, width: image.naturalWidth, height: image.naturalHeight });
      },
      { once: true },
    );
    image.addEventListener(
      'error',
      () => {
        URL.revokeObjectURL(url);
        reject(decodeError());
      },
      { once: true },
    );
    image.src = url;
  });
}

async function decodeProxyBlob(blob: Blob): Promise<DecodedSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return { image: bitmap, width: bitmap.width, height: bitmap.height };
      }
      bitmap.close();
    } catch {
      // Fall through to an <img>; some browsers reject certain WebP variants.
    }
  }
  return decodeWithImageElement(blob);
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function fitContain(
  canvasWidth: number,
  canvasHeight: number,
  contentWidth: number,
  contentHeight: number,
): { x: number; y: number; width: number; height: number } {
  const scale = Math.min(canvasWidth / contentWidth, canvasHeight / contentHeight);
  const width = Math.max(1, Math.round(contentWidth * scale));
  const height = Math.max(1, Math.round(contentHeight * scale));
  return {
    x: Math.round((canvasWidth - width) / 2),
    y: Math.round((canvasHeight - height) / 2),
    width,
    height,
  };
}

/**
 * Rotate/flip the proxy, then extract the normalised crop.
 *
 * The output canvas is the crop at preview resolution. Server order is
 * EXIF orientation (already applied by the proxy) -> recipe rotation -> flips
 * -> crop, so the flips happen in transformed (post-rotation) space.
 */
function buildCroppedCanvas(
  image: PreviewSourceImage,
  imageWidth: number,
  imageHeight: number,
  recipe: EditRecipeV1,
): HTMLCanvasElement | null {
  const transformed = rotationDimensions(imageWidth, imageHeight, recipe.rotation);
  const scale = Math.min(
    1,
    GEOMETRY_MAX_DIMENSION / Math.max(1, transformed.width, transformed.height),
  );
  const stageWidth = Math.max(1, Math.round(transformed.width * scale));
  const stageHeight = Math.max(1, Math.round(transformed.height * scale));
  const drawWidth = Math.max(1, Math.round(imageWidth * scale));
  const drawHeight = Math.max(1, Math.round(imageHeight * scale));

  const stage = createCanvas(stageWidth, stageHeight);
  const stageContext = stage.getContext('2d');
  if (!stageContext) {
    return null;
  }

  // The server flattens alpha onto white before cropping; match that here.
  stageContext.fillStyle = 'rgb(255, 255, 255)';
  stageContext.fillRect(0, 0, stageWidth, stageHeight);
  stageContext.imageSmoothingEnabled = true;
  stageContext.imageSmoothingQuality = 'high';
  stageContext.save();
  stageContext.translate(stageWidth / 2, stageHeight / 2);
  stageContext.rotate((recipe.rotation * Math.PI) / 180);
  stageContext.scale(recipe.flipHorizontal ? -1 : 1, recipe.flipVertical ? -1 : 1);
  stageContext.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  stageContext.restore();

  const cropX = clamp(recipe.crop.x, 0, 1);
  const cropY = clamp(recipe.crop.y, 0, 1);
  const cropWidth = clamp(recipe.crop.width, 1e-6, 1 - cropX);
  const cropHeight = clamp(recipe.crop.height, 1e-6, 1 - cropY);

  const left = clamp(Math.round(cropX * stageWidth), 0, stageWidth - 1);
  const top = clamp(Math.round(cropY * stageHeight), 0, stageHeight - 1);
  const width = clamp(Math.round(cropWidth * stageWidth), 1, stageWidth - left);
  const height = clamp(Math.round(cropHeight * stageHeight), 1, stageHeight - top);

  const cropped = createCanvas(width, height);
  const croppedContext = cropped.getContext('2d');
  if (!croppedContext) {
    return null;
  }
  croppedContext.drawImage(stage, left, top, width, height, 0, 0, width, height);
  return cropped;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) {
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createLookRenderer(): LookRenderer | null {
  if (typeof document === 'undefined') {
    return null;
  }

  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) {
    return null;
  }
  const context = gl;

  const vertexShader = compileShader(context, context.VERTEX_SHADER, LOOK_VERTEX_SHADER);
  const fragmentShader = compileShader(context, context.FRAGMENT_SHADER, LOOK_FRAGMENT_SHADER);
  if (!vertexShader || !fragmentShader) {
    if (vertexShader) context.deleteShader(vertexShader);
    if (fragmentShader) context.deleteShader(fragmentShader);
    return null;
  }

  const program = context.createProgram();
  if (!program) {
    context.deleteShader(vertexShader);
    context.deleteShader(fragmentShader);
    return null;
  }
  context.attachShader(program, vertexShader);
  context.attachShader(program, fragmentShader);
  context.bindAttribLocation(program, 0, 'a_position');
  context.linkProgram(program);
  context.deleteShader(vertexShader);
  context.deleteShader(fragmentShader);

  if (!context.getProgramParameter(program, context.LINK_STATUS)) {
    context.deleteProgram(program);
    return null;
  }

  const buffer = context.createBuffer();
  const vertexArray = context.createVertexArray();
  const texture = context.createTexture();
  if (!buffer || !vertexArray || !texture) {
    context.deleteProgram(program);
    if (buffer) context.deleteBuffer(buffer);
    if (vertexArray) context.deleteVertexArray(vertexArray);
    if (texture) context.deleteTexture(texture);
    return null;
  }

  context.bindVertexArray(vertexArray);
  context.bindBuffer(context.ARRAY_BUFFER, buffer);
  context.bufferData(context.ARRAY_BUFFER, LOOK_VERTICES, context.STATIC_DRAW);
  context.enableVertexAttribArray(0);
  context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0);
  context.bindVertexArray(null);

  context.bindTexture(context.TEXTURE_2D, texture);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
  context.bindTexture(context.TEXTURE_2D, null);

  const uniforms: LookUniforms = {
    texture: context.getUniformLocation(program, 'u_texture'),
    texel: context.getUniformLocation(program, 'u_texel'),
    exposure: context.getUniformLocation(program, 'u_exposure'),
    contrast: context.getUniformLocation(program, 'u_contrast'),
    saturation: context.getUniformLocation(program, 'u_saturation'),
    whiteBalance: context.getUniformLocation(program, 'u_wb'),
    sharpen: context.getUniformLocation(program, 'u_sharpen'),
  };

  let disposed = false;

  function render(source: HTMLCanvasElement, look: EditLook): HTMLCanvasElement | null {
    if (disposed || context.isContextLost()) {
      return null;
    }

    const width = Math.max(1, source.width);
    const height = Math.max(1, source.height);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    context.viewport(0, 0, width, height);
    context.useProgram(program);
    context.bindVertexArray(vertexArray);

    context.activeTexture(context.TEXTURE0);
    context.bindTexture(context.TEXTURE_2D, texture);
    context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
    context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    context.pixelStorei(context.UNPACK_COLORSPACE_CONVERSION_WEBGL, context.NONE);
    context.texImage2D(
      context.TEXTURE_2D,
      0,
      context.RGBA,
      context.RGBA,
      context.UNSIGNED_BYTE,
      source,
    );

    // Same diagonal white-balance gains as the server renderer. Monochrome
    // looks skip white balance there, because saturation discards the hue.
    const monochrome = look.saturation <= -100;
    const warmth = look.temperature / 100;
    const magenta = look.tint / 100;
    const red = monochrome ? 1 : clamp(1 + 0.15 * warmth + 0.05 * magenta, 0.25, 2);
    const green = monochrome ? 1 : clamp(1 - 0.1 * magenta, 0.25, 2);
    const blue = monochrome ? 1 : clamp(1 - 0.15 * warmth + 0.05 * magenta, 0.25, 2);

    context.uniform1i(uniforms.texture, 0);
    context.uniform2f(uniforms.texel, 1 / width, 1 / height);
    context.uniform1f(uniforms.exposure, 2 ** look.exposure);
    context.uniform1f(uniforms.contrast, Math.max(0, 1 + look.contrast / 100));
    context.uniform1f(uniforms.saturation, Math.max(0, 1 + look.saturation / 100));
    context.uniform3f(uniforms.whiteBalance, red, green, blue);
    context.uniform1f(uniforms.sharpen, Math.max(0, look.sharpen) / 100);

    context.drawArrays(context.TRIANGLES, 0, 6);
    context.bindVertexArray(null);
    return canvas;
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    context.deleteTexture(texture);
    context.deleteBuffer(buffer);
    context.deleteVertexArray(vertexArray);
    context.deleteProgram(program);
    context.getExtension('WEBGL_lose_context')?.loseContext();
  }

  return { render, dispose };
}

interface DrawPreviewInput {
  canvas: HTMLCanvasElement;
  size: CanvasSize;
  source: LoadedSource | null;
  fallbackWidth: number;
  fallbackHeight: number;
  recipe: EditRecipeV1;
  renderer: LookRenderer | null;
}

function drawPreview({
  canvas,
  size,
  source,
  fallbackWidth,
  fallbackHeight,
  recipe,
  renderer,
}: DrawPreviewInput): void {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) {
    return;
  }

  const dpr = Math.min(
    MAX_DEVICE_PIXEL_RATIO,
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : 1,
  );
  const pixelWidth = Math.max(1, Math.round(size.width * dpr));
  const pixelHeight = Math.max(1, Math.round(size.height * dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  context.setTransform(1, 0, 0, 1, 0, 0);
  context.filter = 'none';
  context.globalAlpha = 1;
  context.fillStyle = neutralBackground(canvas);
  context.fillRect(0, 0, pixelWidth, pixelHeight);

  if (!source) {
    return;
  }

  const imageWidth = source.width > 0 ? source.width : fallbackWidth;
  const imageHeight = source.height > 0 ? source.height : fallbackHeight;
  if (!(imageWidth > 0) || !(imageHeight > 0)) {
    return;
  }

  const cropped = buildCroppedCanvas(source.image, imageWidth, imageHeight, recipe);
  if (!cropped) {
    return;
  }

  let looked: HTMLCanvasElement | null = null;
  if (renderer) {
    try {
      looked = renderer.render(cropped, resolveLook(recipe.look));
    } catch {
      looked = null;
    }
  }

  const target = fitContain(pixelWidth, pixelHeight, cropped.width, cropped.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.filter = looked ? 'none' : cssFilterForLook(recipe.look);
  context.drawImage(looked ?? cropped, target.x, target.y, target.width, target.height);
  context.filter = 'none';
}

export interface RecipePreviewProps {
  assetId: string;
  assetWidth: number;
  assetHeight: number;
  recipe: EditRecipeV1;
  className?: string;
}

export function RecipePreview({
  assetId,
  assetWidth,
  assetHeight,
  recipe,
  className,
}: RecipePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceRef = useRef<LoadedSource | null>(null);
  const lookRendererRef = useRef<LookRenderer | null>(null);
  const lookRendererInitializedRef = useRef(false);

  const [source, setSource] = useState<LoadedSource | null>(null);
  const [failure, setFailure] = useState<{ assetId: string; message: string } | null>(null);
  const [size, setSize] = useState<CanvasSize>({ width: 0, height: 0 });

  const activeSource = source && source.assetId === assetId ? source : null;
  const activeFailure = failure && failure.assetId === assetId ? failure.message : null;

  // Decode the proxy once per asset. The proxy already has EXIF orientation
  // applied; the recipe rotation/flip/crop happen at draw time.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    // Close the previous asset's bitmap as soon as it is no longer current;
    // the new proxy is decoded asynchronously.
    const stale = sourceRef.current;
    if (stale && stale.assetId !== assetId) {
      sourceRef.current = null;
      closePreviewImage(stale.image);
    }

    async function load() {
      try {
        const response = await fetch(`${PROXY_ENDPOINT}/${encodeURIComponent(assetId)}/proxy`, {
          signal: controller.signal,
          credentials: 'same-origin',
        });
        if (!response.ok) {
          throw new Error(`Preview unavailable (${response.status})`);
        }
        const blob = await response.blob();
        const decoded = await decodeProxyBlob(blob);

        if (cancelled) {
          closePreviewImage(decoded.image);
          return;
        }

        const previous = sourceRef.current;
        if (previous && previous.image !== decoded.image) {
          closePreviewImage(previous.image);
        }

        const loaded: LoadedSource = {
          assetId,
          image: decoded.image,
          width: decoded.width,
          height: decoded.height,
        };
        sourceRef.current = loaded;
        setSource(loaded);
        setFailure(null);
      } catch (error) {
        if (cancelled || controller.signal.aborted) {
          return;
        }
        setFailure({
          assetId,
          message: error instanceof Error ? error.message : 'Preview unavailable',
        });
      }
    }

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [assetId]);

  // Release the last decoded bitmap when the component goes away.
  useEffect(() => {
    return () => {
      const current = sourceRef.current;
      sourceRef.current = null;
      if (current) {
        closePreviewImage(current.image);
      }
      lookRendererRef.current?.dispose();
      lookRendererRef.current = null;
      lookRendererInitializedRef.current = false;
    };
  }, []);

  // Track the container the parent gives us. Observing the canvas's parent
  // avoids relying on the canvas's own intrinsic size.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const container = canvas.parentElement ?? canvas;

    if (typeof ResizeObserver === 'undefined') {
      // oxlint-disable-next-line react/set-state-in-effect
      setSize((previous) =>
        previous.width === container.clientWidth && previous.height === container.clientHeight
          ? previous
          : { width: container.clientWidth, height: container.clientHeight },
      );
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }
      const width = Math.max(0, Math.round(entry.contentRect.width));
      const height = Math.max(0, Math.round(entry.contentRect.height));
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) {
      return;
    }

    if (!lookRendererInitializedRef.current) {
      lookRendererInitializedRef.current = true;
      lookRendererRef.current = createLookRenderer();
    }

    try {
      drawPreview({
        canvas,
        size,
        source: activeSource,
        fallbackWidth: assetWidth,
        fallbackHeight: assetHeight,
        recipe,
        renderer: lookRendererRef.current,
      });
    } catch {
      // A draw failure must never escape into React; the canvas already has a
      // neutral fill from the start of drawPreview.
    }
  }, [activeSource, assetHeight, assetWidth, recipe, size]);

  return (
    <VStack height="100%" width="100%" gap={2} className={className}>
      <canvas
        ref={canvasRef}
        style={{ display: 'block', width: '100%', height: '100%', minHeight: 0 }}
      />
      {activeFailure && (
        <Text type="supporting" color="secondary">
          {activeFailure}
        </Text>
      )}
    </VStack>
  );
}
