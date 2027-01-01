import { useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import type { VerdictLabel } from '@fair-enough/shared';
import { CourtroomScene, type SceneMode } from './CourtroomScene';

interface CourtroomCanvasProps {
  mode: SceneMode;
  reducedMotion: boolean;
  lowPower: boolean;
  skipIntroSignal: number;
  aSubmitted?: boolean;
  bSubmitted?: boolean;
  verdictLabel?: VerdictLabel | null;
  onIntroComplete?: () => void;
  onGavelStrike?: () => void;
}

export default function CourtroomCanvas({
  mode,
  reducedMotion,
  lowPower,
  skipIntroSignal,
  aSubmitted,
  bSubmitted,
  verdictLabel,
  onIntroComplete,
  onGavelStrike,
}: CourtroomCanvasProps) {
  const [contextLost, setContextLost] = useState(false);

  if (contextLost) {
    return <div className="fixed inset-0 courtroom-fallback-bg z-0" aria-hidden="true" />;
  }

  return (
    <div className="fixed inset-0 z-0 bg-obsidian" aria-hidden="true">
      <Canvas
        className="w-full h-full block"
        shadows={!lowPower}
        dpr={lowPower ? [1, 1.25] : [1, 1.85]}
        camera={{ fov: 48, near: 0.1, far: 48, position: [0, 1.65, 9.2] }}
        gl={{
          antialias: !lowPower,
          powerPreference: lowPower ? 'low-power' : 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.22,
        }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            setContextLost(true);
          });
        }}
      >
        {/* Procedural HDR environment for genuine brass, marble, and walnut reflections */}
        <Environment resolution={128} frames={1} environmentIntensity={0.72}>
          <Lightformer
            form="ring"
            intensity={2.8}
            color="#ffe19e"
            scale={6}
            position={[0, 8, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          />
          <Lightformer
            form="rect"
            intensity={1.9}
            color="#ffd17a"
            scale={[4, 2, 1]}
            position={[0, 3, -8]}
          />
          <Lightformer
            form="rect"
            intensity={1.1}
            color="#8bb4e3"
            scale={[3, 4, 1]}
            position={[-8, 3, 0]}
            rotation={[0, Math.PI / 2, 0]}
          />
          <Lightformer
            form="rect"
            intensity={1.1}
            color="#d88288"
            scale={[3, 4, 1]}
            position={[8, 3, 0]}
            rotation={[0, -Math.PI / 2, 0]}
          />
        </Environment>

        <CourtroomScene
          mode={mode}
          reducedMotion={reducedMotion}
          lowPower={lowPower}
          skipIntroSignal={skipIntroSignal}
          aSubmitted={aSubmitted}
          bSubmitted={bSubmitted}
          verdictLabel={verdictLabel}
          onIntroComplete={onIntroComplete}
          onGavelStrike={onGavelStrike}
        />
      </Canvas>
      {/* Subtle cinematic vignette */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(ellipse 76% 70% at 50% 48%, rgba(7,6,6,0.06) 0%, rgba(7,6,6,0.42) 74%, rgba(7,6,6,0.82) 100%)',
        }}
      />
    </div>
  );
}
