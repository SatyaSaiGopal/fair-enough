import { useMemo } from 'react';

export interface WebGLCapabilities {
  supported: boolean;
  lowPower: boolean;
}

export function useWebGLCapabilities(): WebGLCapabilities {
  return useMemo(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return { supported: false, lowPower: true };
    }
    try {
      const canvas = document.createElement('canvas');
      const gl =
        canvas.getContext('webgl2', { powerPreference: 'default' }) ||
        canvas.getContext('webgl', { powerPreference: 'default' }) ||
        canvas.getContext('experimental-webgl');
      if (!gl) {
        return { supported: false, lowPower: true };
      }

      const cores = navigator.hardwareConcurrency ?? 4;
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      const lowPower = cores <= 4 || isMobile || window.innerWidth < 768;

      // Clean up temporary context promptly
      const loseExt = (gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context');
      loseExt?.loseContext();

      return { supported: true, lowPower };
    } catch {
      return { supported: false, lowPower: true };
    }
  }, []);
}
