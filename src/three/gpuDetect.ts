/**
 * Detects software WebGL renderers (SwiftShader, llvmpipe, WARP) strictly
 * from the WebGL renderer string — never user-agent — so rendering cost
 * (pixel ratio, AA, frame pacing) adapts cleanly without changing scene content.
 */
let cachedSoftwareFlag: boolean | null = null;

export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareFlag !== null) return cachedSoftwareFlag;
  if (typeof document === 'undefined') {
    cachedSoftwareFlag = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) {
      cachedSoftwareFlag = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererStr = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareFlag = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    cachedSoftwareFlag = true;
  }
  return cachedSoftwareFlag;
}

export function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
