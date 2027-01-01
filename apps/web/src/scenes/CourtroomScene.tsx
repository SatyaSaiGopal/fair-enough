import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { ContactShadows } from '@react-three/drei';
import * as THREE from 'three';
import gsap from 'gsap';
import type { VerdictLabel } from '@fair-enough/shared';
import { createCourtroomTextures } from './proceduralTextures';

export type SceneMode = 'intro' | 'landing' | 'room' | 'deliberating' | 'verdict';

interface CourtroomSceneProps {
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

/** Custom GLSL soft-edge volumetric light shaft with gentle noise shimmer */
function VolumetricGodRay({
  position,
  topRadius = 1.4,
  bottomRadius = 4.6,
  height = 8.8,
  color = '#f6d483',
  opacity = 0.11,
}: {
  position: [number, number, number];
  topRadius?: number;
  bottomRadius?: number;
  height?: number;
  color?: string;
  opacity?: number;
}) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    }),
    [color, opacity]
  );

  useFrame((state) => {
    if (matRef.current) {
      matRef.current.uniforms['uTime']!.value = state.clock.elapsedTime;
    }
  });

  return (
    <mesh position={position}>
      <cylinderGeometry args={[topRadius, bottomRadius, height, 32, 1, true]} />
      <shaderMaterial
        ref={matRef}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={`
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `}
        fragmentShader={`
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            float fresnel = abs(dot(vNormal, vViewDir));
            float edge = pow(fresnel, 1.8);
            float vertFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.2, vUv.y);
            float ray = 0.78 + 0.22 * sin(vUv.x * 24.0 + uTime * 0.28);
            float alpha = edge * vertFade * ray * uOpacity;
            gl_FragColor = vec4(uColor, alpha);
          }
        `}
      />
    </mesh>
  );
}

/** Multi-stave fluted neoclassical column with tiered gilded base and Corinthian-inspired capital */
function FlutedColumn({
  position,
  walnutMat,
  goldMat,
  marbleMat,
}: {
  position: [number, number, number];
  walnutMat: THREE.MeshStandardMaterial;
  goldMat: THREE.MeshStandardMaterial;
  marbleMat: THREE.MeshStandardMaterial;
}) {
  const flutes = useMemo(() => {
    const arr: Array<[number, number, number]> = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      arr.push([Math.cos(a) * 0.31, 3.15, Math.sin(a) * 0.31]);
    }
    return arr;
  }, []);

  return (
    <group position={position}>
      {/* Marble plinth */}
      <mesh position={[0, 0.36, 0]} castShadow receiveShadow material={marbleMat}>
        <boxGeometry args={[1.0, 0.72, 1.0]} />
      </mesh>
      <mesh position={[0, 0.74, 0]} material={goldMat}>
        <boxGeometry args={[0.92, 0.06, 0.92]} />
      </mesh>
      {/* Tiered gold base */}
      <mesh position={[0, 0.84, 0]} material={goldMat}>
        <cylinderGeometry args={[0.4, 0.46, 0.14, 24]} />
      </mesh>
      <mesh position={[0, 0.96, 0]} rotation={[Math.PI / 2, 0, 0]} material={goldMat}>
        <torusGeometry args={[0.37, 0.032, 12, 28]} />
      </mesh>
      {/* Walnut shaft core */}
      <mesh position={[0, 3.18, 0]} castShadow receiveShadow material={walnutMat}>
        <cylinderGeometry args={[0.295, 0.325, 4.4, 24]} />
      </mesh>
      {/* Subtle vertical fluted ribs */}
      {flutes.map((pos, i) => (
        <mesh key={i} position={pos} material={walnutMat}>
          <cylinderGeometry args={[0.042, 0.046, 4.25, 8]} />
        </mesh>
      ))}
      {/* Mid gilded necking ring */}
      <mesh position={[0, 5.26, 0]} rotation={[Math.PI / 2, 0, 0]} material={goldMat}>
        <torusGeometry args={[0.32, 0.028, 12, 28]} />
      </mesh>
      {/* Gilded capital */}
      <mesh position={[0, 5.5, 0]} material={goldMat}>
        <cylinderGeometry args={[0.5, 0.31, 0.36, 20]} />
      </mesh>
      <mesh position={[0, 5.76, 0]} material={goldMat}>
        <boxGeometry args={[1.08, 0.16, 1.08]} />
      </mesh>
    </group>
  );
}

/** Realistic flickering brass wall sconce with glowing glass globe */
function WallSconce({
  position,
  accentColor = '#ffca6b',
  showPointLight = false,
  phase = 0,
}: {
  position: [number, number, number];
  accentColor?: string;
  showPointLight?: boolean;
  phase?: number;
}) {
  const lightRef = useRef<THREE.PointLight>(null);
  const bulbMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime + phase;
    const flicker = 0.92 + Math.sin(t * 5.2) * 0.04 + Math.sin(t * 11.7) * 0.025;
    if (lightRef.current) lightRef.current.intensity = 10.5 * flicker;
    if (bulbMatRef.current) bulbMatRef.current.emissiveIntensity = 2.6 * flicker;
  });

  return (
    <group position={position}>
      {/* Brass backplate */}
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.13, 0.13, 0.05, 16]} />
        <meshStandardMaterial color="#d4ab42" metalness={0.92} roughness={0.22} />
      </mesh>
      {/* Curved arm */}
      <mesh position={[0.08, 0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.022, 0.028, 0.18, 10]} />
        <meshStandardMaterial color="#d4ab42" metalness={0.92} roughness={0.22} />
      </mesh>
      {/* Cup holder */}
      <mesh position={[0.15, 0.08, 0]}>
        <cylinderGeometry args={[0.085, 0.05, 0.09, 14]} />
        <meshStandardMaterial color="#c99f32" metalness={0.92} roughness={0.24} />
      </mesh>
      {/* Glowing frosted glass globe */}
      <mesh position={[0.15, 0.27, 0]}>
        <sphereGeometry args={[0.125, 18, 16]} />
        <meshStandardMaterial
          ref={bulbMatRef}
          color="#fff4d6"
          emissive={accentColor}
          emissiveIntensity={2.6}
          roughness={0.18}
          metalness={0.05}
        />
      </mesh>
      {showPointLight && (
        <pointLight
          ref={lightRef}
          position={[0.35, 0.35, 0]}
          color={accentColor}
          intensity={10.5}
          distance={9}
          decay={1.8}
        />
      )}
    </group>
  );
}

/** Swaying embroidered velvet hanging courtroom banner */
function HangingBanner({
  position,
  bannerMap,
  goldMat,
  phase = 0,
}: {
  position: [number, number, number];
  bannerMap: THREE.CanvasTexture;
  goldMat: THREE.MeshStandardMaterial;
  phase?: number;
}) {
  const clothRef = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (!clothRef.current) return;
    clothRef.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.75 + phase) * 0.028;
  });

  return (
    <group position={position}>
      {/* Brass crossbar */}
      <mesh rotation={[0, 0, Math.PI / 2]} material={goldMat}>
        <cylinderGeometry args={[0.032, 0.032, 1.38, 12]} />
      </mesh>
      <mesh position={[-0.72, 0, 0]} material={goldMat}>
        <sphereGeometry args={[0.055, 12, 12]} />
      </mesh>
      <mesh position={[0.72, 0, 0]} material={goldMat}>
        <sphereGeometry args={[0.055, 12, 12]} />
      </mesh>
      {/* Hanging banner */}
      <group ref={clothRef}>
        <mesh position={[0, -1.15, 0]}>
          <planeGeometry args={[1.15, 2.25]} />
          <meshStandardMaterial
            map={bannerMap}
            roughness={0.86}
            metalness={0.08}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* Pointed bottom finial trim */}
        <mesh position={[0, -2.28, 0]} rotation={[0, 0, Math.PI / 2]} material={goldMat}>
          <cylinderGeometry args={[0.024, 0.024, 1.2, 10]} />
        </mesh>
      </group>
    </group>
  );
}

/** Articulated physical brass Scales of Justice that tilt dynamically */
function ScalesCrest({
  position,
  goldMat,
  mode,
  aSubmitted,
  bSubmitted,
  verdictLabel,
  reducedMotion,
}: {
  position: [number, number, number];
  goldMat: THREE.MeshStandardMaterial;
  mode: SceneMode;
  aSubmitted: boolean;
  bSubmitted: boolean;
  verdictLabel: VerdictLabel | null;
  reducedMotion: boolean;
}) {
  const beamRef = useRef<THREE.Group>(null);
  const leftPanRef = useRef<THREE.Group>(null);
  const rightPanRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Mesh>(null);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    let targetTilt = 0;

    if (mode === 'deliberating') {
      targetTilt = reducedMotion ? 0 : Math.sin(t * 2.4) * 0.16;
    } else if (mode === 'verdict' && verdictLabel) {
      if (verdictLabel === 'PERSON_A') targetTilt = 0.16; // Side A outweighs
      else if (verdictLabel === 'PERSON_B') targetTilt = -0.16; // Side B outweighs
      else targetTilt = 0;
    } else if (aSubmitted && !bSubmitted) {
      targetTilt = 0.11;
    } else if (bSubmitted && !aSubmitted) {
      targetTilt = -0.11;
    } else if (!reducedMotion) {
      targetTilt = Math.sin(t * 0.72) * 0.032;
    }

    if (beamRef.current) {
      beamRef.current.rotation.z = THREE.MathUtils.lerp(
        beamRef.current.rotation.z,
        targetTilt,
        dt * 3.2
      );
      const currentTilt = beamRef.current.rotation.z;
      if (leftPanRef.current) leftPanRef.current.rotation.z = -currentTilt;
      if (rightPanRef.current) rightPanRef.current.rotation.z = -currentTilt;
    }

    if (haloRef.current) {
      haloRef.current.rotation.z = reducedMotion ? 0 : t * (mode === 'deliberating' ? 0.8 : 0.12);
      const mat = haloRef.current.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.opacity =
          mode === 'deliberating'
            ? 0.55 + Math.sin(t * 4) * 0.18
            : mode === 'verdict'
            ? 0.65
            : 0.34;
      }
    }
  });

  return (
    <group position={position}>
      {/* Central pillar */}
      <mesh material={goldMat}>
        <cylinderGeometry args={[0.046, 0.062, 1.55, 18]} />
      </mesh>
      <mesh position={[0, 0.82, 0]} material={goldMat}>
        <sphereGeometry args={[0.1, 20, 20]} />
      </mesh>
      {/* Tiered base */}
      <mesh position={[0, -0.74, 0]} material={goldMat}>
        <cylinderGeometry args={[0.36, 0.48, 0.14, 28]} />
      </mesh>
      {/* Articulated balance beam */}
      <group ref={beamRef} position={[0, 0.5, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]} material={goldMat}>
          <cylinderGeometry args={[0.034, 0.034, 1.64, 14]} />
        </mesh>
        <mesh position={[0, 0, 0]} material={goldMat}>
          <sphereGeometry args={[0.065, 16, 16]} />
        </mesh>
        {/* Left Pan (stays level via counter-rotation) */}
        <group ref={leftPanRef} position={[-0.76, 0, 0]}>
          <mesh position={[-0.08, -0.26, 0.06]} rotation={[0.2, 0, -0.26]} material={goldMat}>
            <cylinderGeometry args={[0.008, 0.008, 0.56, 8]} />
          </mesh>
          <mesh position={[0.08, -0.26, -0.06]} rotation={[-0.2, 0, 0.26]} material={goldMat}>
            <cylinderGeometry args={[0.008, 0.008, 0.56, 8]} />
          </mesh>
          <mesh position={[0, -0.52, 0]} material={goldMat}>
            <cylinderGeometry args={[0.31, 0.18, 0.09, 24]} />
          </mesh>
        </group>
        {/* Right Pan (stays level via counter-rotation) */}
        <group ref={rightPanRef} position={[0.76, 0, 0]}>
          <mesh position={[-0.08, -0.26, -0.06]} rotation={[-0.2, 0, -0.26]} material={goldMat}>
            <cylinderGeometry args={[0.008, 0.008, 0.56, 8]} />
          </mesh>
          <mesh position={[0.08, -0.26, 0.06]} rotation={[0.2, 0, 0.26]} material={goldMat}>
            <cylinderGeometry args={[0.008, 0.008, 0.56, 8]} />
          </mesh>
          <mesh position={[0, -0.52, 0]} material={goldMat}>
            <cylinderGeometry args={[0.31, 0.18, 0.09, 24]} />
          </mesh>
        </group>
      </group>
      {/* Glowing ornamental halo ring */}
      <mesh ref={haloRef} position={[0, 0.08, -0.08]}>
        <ringGeometry args={[1.0, 1.07, 64]} />
        <meshBasicMaterial color="#f2cf72" transparent opacity={0.38} />
      </mesh>
      <mesh position={[0, 0.08, -0.1]}>
        <ringGeometry args={[1.14, 1.17, 64]} />
        <meshBasicMaterial color="#d4af37" transparent opacity={0.22} />
      </mesh>
    </group>
  );
}

/** Ambient drifting golden dust motes */
function DustMotes({ count }: { count: number }) {
  const ref = useRef<THREE.Points>(null);
  const geometry = useMemo(() => {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 12;
      pos[i * 3 + 1] = 0.5 + Math.random() * 5.8;
      pos[i * 3 + 2] = -5.6 + Math.random() * 11;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return geo;
  }, [count]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state, delta) => {
    if (!ref.current) return;
    ref.current.rotation.y += delta * 0.016;
    ref.current.position.y = Math.sin(state.clock.elapsedTime * 0.32) * 0.11;
  });

  return (
    <points ref={ref} geometry={geometry}>
      <pointsMaterial
        color="#f7da92"
        size={0.048}
        transparent
        opacity={0.5}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

/** Radial golden sparks erupting when the gavel strikes the sound block */
function ImpactSparks({ trigger }: { trigger: number }) {
  const ref = useRef<THREE.Points>(null);
  const matRef = useRef<THREE.PointsMaterial>(null);
  const count = 48;
  const velocities = useMemo(() => {
    const v = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 2.2;
      v[i * 3] = Math.cos(a) * spd;
      v[i * 3 + 1] = 0.9 + Math.random() * 2.1;
      v[i * 3 + 2] = Math.sin(a) * spd;
    }
    return v;
  }, []);

  const geometry = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return geo;
  }, []);

  const lifeRef = useRef(0);
  useEffect(() => {
    if (trigger === 0) return;
    lifeRef.current = 1.0;
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      attr.setXYZ(i, 0, 0.82, 1.55);
    }
    attr.needsUpdate = true;
  }, [trigger, geometry]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((_, delta) => {
    if (lifeRef.current <= 0) {
      if (matRef.current) matRef.current.opacity = 0;
      return;
    }
    const dt = Math.min(delta, 0.05);
    lifeRef.current = Math.max(0, lifeRef.current - dt * 1.15);
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      const x = attr.getX(i) + velocities[i * 3]! * dt;
      const y = attr.getY(i) + velocities[i * 3 + 1]! * dt - 2.6 * (1 - lifeRef.current) * dt;
      const z = attr.getZ(i) + velocities[i * 3 + 2]! * dt;
      attr.setXYZ(i, x, Math.max(0.76, y), z);
    }
    attr.needsUpdate = true;
    if (matRef.current) matRef.current.opacity = lifeRef.current * 0.95;
  });

  return (
    <points ref={ref} geometry={geometry}>
      <pointsMaterial
        ref={matRef}
        color="#ffe28c"
        size={0.075}
        transparent
        opacity={0}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

/** Counsel desk with brass microphone, leather folio, and status banker's lamp */
function CounselDesk({
  position,
  rotationY,
  accentColor,
  emissiveColor,
  active,
  walnutMat,
  goldMat,
}: {
  position: [number, number, number];
  rotationY: number;
  accentColor: string;
  emissiveColor: string;
  active: boolean;
  walnutMat: THREE.MeshStandardMaterial;
  goldMat: THREE.MeshStandardMaterial;
}) {
  const glowRef = useRef<THREE.MeshStandardMaterial>(null);
  const lampRef = useRef<THREE.PointLight>(null);

  useFrame((state) => {
    const pulse = active ? 0.9 + Math.sin(state.clock.elapsedTime * 3.0) * 0.25 : 0.35;
    if (glowRef.current) glowRef.current.emissiveIntensity = pulse;
    if (lampRef.current) lampRef.current.intensity = active ? 8.5 : 3.2;
  });

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Main walnut desk body */}
      <mesh position={[0, 0.48, 0]} castShadow receiveShadow material={walnutMat}>
        <boxGeometry args={[2.0, 0.96, 0.72]} />
      </mesh>
      {/* Recessed brass front framing */}
      <mesh position={[0, 0.5, 0.365]} material={goldMat}>
        <boxGeometry args={[1.68, 0.62, 0.025]} />
      </mesh>
      <mesh position={[0, 0.5, 0.38]} material={walnutMat}>
        <boxGeometry args={[1.56, 0.5, 0.025]} />
      </mesh>
      {/* Top illuminated glass-trimmed rail */}
      <mesh position={[0, 0.985, 0]}>
        <boxGeometry args={[2.08, 0.055, 0.78]} />
        <meshStandardMaterial
          ref={glowRef}
          color={accentColor}
          metalness={0.72}
          roughness={0.28}
          emissive={emissiveColor}
          emissiveIntensity={0.45}
        />
      </mesh>
      {/* Brass microphone */}
      <mesh position={[0, 1.12, -0.06]} material={goldMat}>
        <cylinderGeometry args={[0.015, 0.02, 0.22, 8]} />
      </mesh>
      <mesh position={[0, 1.24, -0.03]} material={goldMat}>
        <sphereGeometry args={[0.035, 10, 10]} />
      </mesh>
      {/* Subtle desk light */}
      <pointLight
        ref={lampRef}
        position={[0, 1.55, 0.25]}
        color={accentColor}
        intensity={active ? 8.5 : 3.2}
        distance={5.5}
        decay={2}
      />
    </group>
  );
}

export function CourtroomScene({
  mode,
  reducedMotion,
  lowPower,
  skipIntroSignal,
  aSubmitted = false,
  bSubmitted = false,
  verdictLabel = null,
  onIntroComplete,
  onGavelStrike,
}: CourtroomSceneProps) {
  const { camera } = useThree();
  const leftDoorRef = useRef<THREE.Group>(null);
  const rightDoorRef = useRef<THREE.Group>(null);
  const leftHandleRef = useRef<THREE.Mesh>(null);
  const rightHandleRef = useRef<THREE.Mesh>(null);
  const gavelGroupRef = useRef<THREE.Group>(null);
  const shockRingRef = useRef<THREE.Mesh>(null);
  const shockRing2Ref = useRef<THREE.Mesh>(null);
  const orbitRingRef = useRef<THREE.Mesh>(null);
  const impactSpotRef = useRef<THREE.PointLight>(null);
  const introTlRef = useRef<gsap.core.Timeline | null>(null);
  const strikeDoneRef = useRef(false);
  const mouseTargetRef = useRef({ x: 0, y: 0 });
  const [sparkTrigger, setSparkTrigger] = useState(0);

  const textures = useMemo(() => createCourtroomTextures(), []);

  // Full PBR materials
  const goldMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#dfba52',
        metalness: 0.94,
        roughness: 0.24,
        roughnessMap: textures.brassRoughness,
        emissive: '#3f2c07',
        emissiveIntensity: 0.22,
      }),
    [textures]
  );

  const walnutMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.walnutMap,
        bumpMap: textures.walnutBump,
        bumpScale: 0.025,
        roughnessMap: textures.walnutRoughness,
        roughness: 0.44,
        metalness: 0.08,
      }),
    [textures]
  );

  const floorMarbleMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.marbleMap,
        roughnessMap: textures.marbleRoughness,
        bumpMap: textures.marbleBump,
        bumpScale: 0.012,
        roughness: 0.2,
        metalness: 0.35,
      }),
    [textures]
  );

  const tableMarbleMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.tableMarbleMap,
        roughness: 0.14,
        metalness: 0.44,
      }),
    [textures]
  );

  const leatherMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.leatherMap,
        bumpMap: textures.leatherBump,
        bumpScale: 0.045,
        roughness: 0.48,
        metalness: 0.12,
      }),
    [textures]
  );

  // Sculpted lathed gavel handle geometry
  const gavelHandleGeo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.036, 0),
      new THREE.Vector2(0.032, 0.16),
      new THREE.Vector2(0.04, 0.36),
      new THREE.Vector2(0.034, 0.56),
      new THREE.Vector2(0.048, 0.72),
      new THREE.Vector2(0.056, 0.8),
      new THREE.Vector2(0.038, 0.84),
    ];
    return new THREE.LatheGeometry(pts, 20);
  }, []);

  // Sculpted lathed gavel head geometry
  const gavelHeadGeo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.01, -0.25),
      new THREE.Vector2(0.115, -0.25),
      new THREE.Vector2(0.14, -0.21),
      new THREE.Vector2(0.132, -0.1),
      new THREE.Vector2(0.145, 0),
      new THREE.Vector2(0.132, 0.1),
      new THREE.Vector2(0.14, 0.21),
      new THREE.Vector2(0.115, 0.25),
      new THREE.Vector2(0.01, 0.25),
    ];
    return new THREE.LatheGeometry(pts, 28);
  }, []);

  useEffect(() => {
    return () => {
      textures.dispose();
      goldMat.dispose();
      walnutMat.dispose();
      floorMarbleMat.dispose();
      tableMarbleMat.dispose();
      leatherMat.dispose();
      gavelHandleGeo.dispose();
      gavelHeadGeo.dispose();
    };
  }, [
    textures,
    goldMat,
    walnutMat,
    floorMarbleMat,
    tableMarbleMat,
    leatherMat,
    gavelHandleGeo,
    gavelHeadGeo,
  ]);

  // Smooth pointer parallax after intro
  useEffect(() => {
    if (reducedMotion || lowPower) return;
    const onMove = (e: PointerEvent) => {
      mouseTargetRef.current.x = (e.clientX / window.innerWidth - 0.5) * 0.55;
      mouseTargetRef.current.y = (e.clientY / window.innerHeight - 0.5) * -0.22;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [reducedMotion, lowPower]);

  // Grand double-doors cinematic opening timeline (~3.2s)
  useEffect(() => {
    const leftDoor = leftDoorRef.current;
    const rightDoor = rightDoorRef.current;
    if (!leftDoor || !rightDoor) return;

    introTlRef.current?.kill();

    if (mode !== 'intro' || reducedMotion) {
      leftDoor.rotation.y = 1.52;
      rightDoor.rotation.y = -1.52;
      if (reducedMotion && mode === 'intro') {
        camera.position.set(0, 1.72, 3.6);
        camera.lookAt(0, 1.55, -3.5);
        onIntroComplete?.();
      }
      return;
    }

    leftDoor.rotation.y = 0;
    rightDoor.rotation.y = 0;
    camera.position.set(0, 1.65, 9.2);
    camera.lookAt(0, 1.85, 0);

    const tl = gsap.timeline({
      onComplete: () => onIntroComplete?.(),
    });

    // 1. Subtle brass handles twist open
    if (leftHandleRef.current && rightHandleRef.current) {
      tl.to([leftHandleRef.current.rotation, rightHandleRef.current.rotation], {
        z: 0.4,
        duration: 0.3,
        ease: 'power2.out',
      });
    }

    // 2. Heavy walnut double doors swing inward majestically
    tl.to(leftDoor.rotation, { y: 1.52, duration: 1.9, ease: 'power3.inOut' }, 0.22)
      .to(rightDoor.rotation, { y: -1.52, duration: 1.9, ease: 'power3.inOut' }, 0.22)
      // 3. Dramatic sweeping dolly forward through doorway
      .to(camera.position, { x: 0, y: 1.72, z: 3.6, duration: 2.7, ease: 'power3.inOut' }, 0.42);

    introTlRef.current = tl;
    return () => {
      tl.kill();
    };
  }, [mode, reducedMotion, camera, onIntroComplete]);

  // Allow instant skip of opening animation
  useEffect(() => {
    if (skipIntroSignal === 0) return;
    introTlRef.current?.kill();
    if (leftDoorRef.current) leftDoorRef.current.rotation.y = 1.52;
    if (rightDoorRef.current) rightDoorRef.current.rotation.y = -1.52;
    gsap.to(camera.position, { x: 0, y: 1.72, z: 3.6, duration: 0.35, ease: 'power2.out' });
    onIntroComplete?.();
  }, [skipIntroSignal, camera, onIntroComplete]);

  // Smooth camera choreography between views
  useEffect(() => {
    if (mode === 'intro') return;
    const targets: Record<Exclude<SceneMode, 'intro'>, { x: number; y: number; z: number }> = {
      landing: { x: 0, y: 1.72, z: 3.6 },
      room: { x: 0, y: 2.28, z: 4.45 },
      deliberating: { x: 0, y: 1.62, z: 2.88 },
      verdict: { x: 0, y: 1.52, z: 2.72 },
    };
    gsap.to(camera.position, {
      ...targets[mode],
      duration: reducedMotion ? 0.01 : 0.95,
      ease: 'power2.inOut',
    });
  }, [mode, reducedMotion, camera]);

  // Dramatic gavel strike choreography + dual shockwaves + spark burst + spotlight flash
  useEffect(() => {
    const gavel = gavelGroupRef.current;
    const ring1 = shockRingRef.current;
    const ring2 = shockRing2Ref.current;
    if (!gavel || !ring1 || !ring2) return;

    gsap.killTweensOf(gavel.rotation);
    gsap.killTweensOf(gavel.position);
    gsap.killTweensOf(ring1.scale);
    gsap.killTweensOf(ring2.scale);

    if (mode === 'deliberating') {
      strikeDoneRef.current = false;
      if (reducedMotion) {
        gavel.position.set(0.22, 1.12, 1.55);
        gavel.rotation.set(0, 0.15, 0.5);
      } else {
        gsap.to(gavel.position, { y: 1.32, duration: 0.55, ease: 'power2.out' });
        gsap.to(gavel.rotation, {
          z: 0.68,
          duration: 0.58,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
      }
      if (ring1.material instanceof THREE.MeshBasicMaterial) ring1.material.opacity = 0;
      if (ring2.material instanceof THREE.MeshBasicMaterial) ring2.material.opacity = 0;
      return;
    }

    if (mode === 'verdict' && !strikeDoneRef.current) {
      strikeDoneRef.current = true;
      if (reducedMotion) {
        gavel.position.set(0.22, 0.89, 1.55);
        gavel.rotation.set(0, 0.15, 0.04);
        onGavelStrike?.();
        return;
      }

      const tl = gsap.timeline();
      tl.to(gavel.position, { y: 1.38, duration: 0.32, ease: 'power2.out' })
        .to(gavel.rotation, { z: 0.88, duration: 0.32, ease: 'power2.out' }, '<')
        .to(gavel.position, { y: 0.89, duration: 0.13, ease: 'power4.in' })
        .to(gavel.rotation, { z: 0.03, duration: 0.13, ease: 'power4.in' }, '<')
        .call(() => {
          onGavelStrike?.();
          setSparkTrigger((n) => n + 1);

          // Impact golden flash light
          if (impactSpotRef.current) {
            gsap.fromTo(
              impactSpotRef.current,
              { intensity: 48 },
              { intensity: 0, duration: 0.65, ease: 'power3.out' }
            );
          }

          // Camera impact micro-shake
          gsap.fromTo(
            camera.position,
            { y: camera.position.y - 0.065 },
            { y: camera.position.y, duration: 0.32, ease: 'elastic.out(1.4, 0.3)' }
          );

          // Primary shockwave ring
          ring1.scale.set(0.45, 0.45, 1);
          if (ring1.material instanceof THREE.MeshBasicMaterial) {
            ring1.material.opacity = 0.95;
            gsap.to(ring1.material, { opacity: 0, duration: 0.8, ease: 'power2.out' });
          }
          gsap.to(ring1.scale, { x: 3.4, y: 3.4, z: 1, duration: 0.8, ease: 'power2.out' });

          // Delayed secondary shockwave ring
          ring2.scale.set(0.3, 0.3, 1);
          if (ring2.material instanceof THREE.MeshBasicMaterial) {
            ring2.material.opacity = 0.72;
            gsap.to(ring2.material, {
              opacity: 0,
              duration: 1.0,
              delay: 0.12,
              ease: 'power2.out',
            });
          }
          gsap.to(ring2.scale, {
            x: 4.5,
            y: 4.5,
            z: 1,
            duration: 1.0,
            delay: 0.12,
            ease: 'power2.out',
          });
        })
        // Authentic weighty wooden rebound
        .to(gavel.rotation, { z: 0.16, duration: 0.13, ease: 'power2.out' })
        .to(gavel.rotation, { z: 0.03, duration: 0.22, ease: 'bounce.out' });
      return;
    }

    if (mode !== 'verdict') {
      strikeDoneRef.current = false;
      gavel.position.set(0.22, 0.96, 1.55);
      gavel.rotation.set(0, 0.15, 0.22);
      if (ring1.material instanceof THREE.MeshBasicMaterial) ring1.material.opacity = 0;
      if (ring2.material instanceof THREE.MeshBasicMaterial) ring2.material.opacity = 0;
    }
  }, [mode, reducedMotion, camera, onGavelStrike]);

  // Continuous living camera motion + deliberation orbiting ring
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;

    if (mode !== 'intro' && !reducedMotion && !lowPower) {
      const driftX = Math.sin(t * 0.22) * 0.14;
      const targetX = mouseTargetRef.current.x + driftX;
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetX, dt * 1.9);
    }

    if (mode === 'intro') {
      camera.lookAt(0, 1.75, -3.5);
    } else if (mode === 'deliberating' || mode === 'verdict') {
      camera.lookAt(0, 1.02, 1.25);
    } else {
      const swayY = reducedMotion ? 1.56 : 1.56 + Math.sin(t * 0.42) * 0.04;
      camera.lookAt(0, swayY, -3.5);
    }

    if (orbitRingRef.current) {
      orbitRingRef.current.rotation.z = t * 1.6;
      const mat = orbitRingRef.current.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        const targetOp = mode === 'deliberating' ? 0.72 : 0;
        mat.opacity = THREE.MathUtils.lerp(mat.opacity, targetOp, dt * 4);
      }
    }
  });

  return (
    <>
      <color attach="background" args={['#090706']} />
      <fog attach="fog" args={['#0c0907', 7, 20]} />

      {/* Cinematic Lighting Rig */}
      <ambientLight intensity={0.48} color="#f7dfc0" />
      <hemisphereLight args={['#ffe0a6', '#21140d', 0.68]} />
      <spotLight
        position={[0, 7.8, 0.8]}
        angle={0.58}
        penumbra={0.85}
        intensity={90}
        distance={22}
        decay={1.55}
        color="#ffe5aa"
        castShadow={!lowPower}
        shadow-mapSize={[1024, 1024]}
      />
      {/* Warm rim light outlining the judge's gavel */}
      <pointLight position={[0.45, 2.4, 2.5]} color="#f8d88a" intensity={18} distance={9} decay={1.8} />
      {/* Dramatic backlight illuminating the golden arch and scales */}
      <pointLight position={[0, 3.4, -5.0]} color="#f2be5c" intensity={34} distance={14} decay={1.65} />
      {/* Dynamic gavel impact flash */}
      <pointLight ref={impactSpotRef} position={[0, 1.05, 1.55]} color="#ffe28e" intensity={0} distance={6} decay={2} />

      {/* True GLSL Soft-Edge Volumetric God Rays */}
      <VolumetricGodRay position={[0, 4.3, -1.0]} topRadius={1.2} bottomRadius={4.5} height={9.0} opacity={0.12} />
      <VolumetricGodRay position={[0, 3.5, 1.5]} topRadius={0.65} bottomRadius={2.4} height={6.2} opacity={0.07} />

      {/* Polished Obsidian-Gold Marble Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -0.5]} receiveShadow material={floorMarbleMat}>
        <planeGeometry args={[20, 24]} />
      </mesh>

      {/* Subtle Coffered Dark Walnut Ceiling */}
      <group position={[0, 6.25, -0.5]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <planeGeometry args={[16, 18]} />
          <meshStandardMaterial color="#150d09" roughness={0.82} />
        </mesh>
        {[-3.5, 0, 3.5].map((zOff) => (
          <mesh key={zOff} position={[0, -0.15, zOff]} material={walnutMat}>
            <boxGeometry args={[14, 0.3, 0.42]} />
          </mesh>
        ))}
        {/* Recessed glowing skylight aperture */}
        <mesh position={[0, -0.05, -0.5]} rotation={[Math.PI / 2, 0, 0]}>
          <circleGeometry args={[1.4, 32]} />
          <meshBasicMaterial color="#ffe4aa" transparent opacity={0.28} />
        </mesh>
      </group>

      {/* Back Wall, Recessed Arch & Law Bookshelves */}
      <group position={[0, 0, -6.2]}>
        <mesh position={[0, 3.2, 0]} receiveShadow>
          <boxGeometry args={[14.5, 6.8, 0.4]} />
          <meshStandardMaterial color="#17110d" roughness={0.8} />
        </mesh>
        {/* Wainscoting */}
        <mesh position={[0, 1.35, 0.22]} material={walnutMat}>
          <boxGeometry args={[13.2, 2.7, 0.16]} />
        </mesh>
        {/* Flanked Recessed Law Bookshelves */}
        <mesh position={[-4.55, 3.3, 0.22]}>
          <planeGeometry args={[2.7, 3.2]} />
          <meshStandardMaterial map={textures.booksMap} roughness={0.75} />
        </mesh>
        <mesh position={[4.55, 3.3, 0.22]}>
          <planeGeometry args={[2.7, 3.2]} />
          <meshStandardMaterial map={textures.booksMap} roughness={0.75} />
        </mesh>
        {/* Gilded Neoclassical Arch Surround */}
        <mesh position={[0, 3.35, 0.28]} material={goldMat}>
          <torusGeometry args={[2.62, 0.095, 18, 64, Math.PI]} />
        </mesh>
        <mesh position={[0, 3.35, 0.26]} material={goldMat}>
          <torusGeometry args={[2.46, 0.035, 12, 64, Math.PI]} />
        </mesh>
        <mesh position={[-2.62, 1.68, 0.28]} material={goldMat}>
          <boxGeometry args={[0.16, 3.36, 0.12]} />
        </mesh>
        <mesh position={[2.62, 1.68, 0.28]} material={goldMat}>
          <boxGeometry args={[0.16, 3.36, 0.12]} />
        </mesh>
      </group>

      {/* Swaying Embroidered Velvet Courtroom Banners */}
      <HangingBanner position={[-4.65, 5.1, -5.25]} bannerMap={textures.bannerMap} goldMat={goldMat} phase={0} />
      <HangingBanner position={[4.65, 5.1, -5.25]} bannerMap={textures.bannerMap} goldMat={goldMat} phase={1.7} />

      {/* Reactive Physical Brass Scales of Justice */}
      <ScalesCrest
        position={[0, 3.9, -5.58]}
        goldMat={goldMat}
        mode={mode}
        aSubmitted={aSubmitted}
        bSubmitted={bSubmitted}
        verdictLabel={verdictLabel}
        reducedMotion={reducedMotion}
      />

      {/* Side Walls with Wainscoting */}
      <mesh position={[-6.4, 3.2, -0.5]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[18, 6.8]} />
        <meshStandardMaterial color="#140f0c" roughness={0.82} />
      </mesh>
      <mesh position={[-6.32, 1.35, -0.5]} rotation={[0, Math.PI / 2, 0]} material={walnutMat}>
        <planeGeometry args={[18, 2.7]} />
      </mesh>
      <mesh position={[6.4, 3.2, -0.5]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[18, 6.8]} />
        <meshStandardMaterial color="#140f0c" roughness={0.82} />
      </mesh>
      <mesh position={[6.32, 1.35, -0.5]} rotation={[0, -Math.PI / 2, 0]} material={walnutMat}>
        <planeGeometry args={[18, 2.7]} />
      </mesh>

      {/* Multi-Stave Fluted Walnut Columns */}
      <FlutedColumn position={[-3.9, 0, -4.4]} walnutMat={walnutMat} goldMat={goldMat} marbleMat={tableMarbleMat} />
      <FlutedColumn position={[3.9, 0, -4.4]} walnutMat={walnutMat} goldMat={goldMat} marbleMat={tableMarbleMat} />
      <FlutedColumn position={[-4.8, 0, -0.8]} walnutMat={walnutMat} goldMat={goldMat} marbleMat={tableMarbleMat} />
      <FlutedColumn position={[4.8, 0, -0.8]} walnutMat={walnutMat} goldMat={goldMat} marbleMat={tableMarbleMat} />

      {/* Flickering Brass Globe Wall Sconces */}
      <WallSconce position={[-6.25, 3.05, -2.9]} showPointLight={!lowPower} phase={0.2} />
      <WallSconce position={[6.25, 3.05, -2.9]} showPointLight={!lowPower} phase={1.8} />
      <WallSconce position={[-6.25, 3.05, 1.2]} phase={3.1} />
      <WallSconce position={[6.25, 3.05, 1.2]} phase={4.4} />

      {/* Elevated Judge's Bench + Diamond-Tufted Leather Chair + Law Books */}
      <group position={[0, 0, -3.7]}>
        <mesh position={[0, 0.2, 0]} receiveShadow material={walnutMat}>
          <boxGeometry args={[5.8, 0.4, 2.7]} />
        </mesh>
        <mesh position={[0, 0.41, 1.32]} material={goldMat}>
          <boxGeometry args={[5.82, 0.04, 0.06]} />
        </mesh>
        <mesh position={[0, 1.06, 0.72]} castShadow receiveShadow material={walnutMat}>
          <boxGeometry args={[4.1, 1.36, 0.82]} />
        </mesh>
        {/* Recessed gold panel frames on bench front */}
        {[-1.25, 0, 1.25].map((x) => (
          <group key={x} position={[x, 1.06, 1.14]}>
            <mesh material={goldMat}>
              <boxGeometry args={[1.05, 0.92, 0.03]} />
            </mesh>
            <mesh position={[0, 0, 0.015]} material={walnutMat}>
              <boxGeometry args={[0.93, 0.8, 0.03]} />
            </mesh>
          </group>
        ))}
        {/* Gilded bench molding */}
        <mesh position={[0, 1.76, 0.74]} material={goldMat}>
          <boxGeometry args={[4.28, 0.085, 0.96]} />
        </mesh>
        {/* Stacked law books on judge's bench */}
        <mesh position={[-1.45, 1.85, 0.72]} rotation={[0, 0.14, 0]}>
          <boxGeometry args={[0.42, 0.11, 0.28]} />
          <meshStandardMaterial color="#4e1a1d" roughness={0.68} />
        </mesh>
        <mesh position={[-1.43, 1.94, 0.7]} rotation={[0, -0.1, 0]}>
          <boxGeometry args={[0.38, 0.09, 0.25]} />
          <meshStandardMaterial color="#1f2d22" roughness={0.68} />
        </mesh>
        {/* Diamond-Tufted Leather Judge's High-Back Chair */}
        <mesh position={[0, 1.72, -0.35]} castShadow material={leatherMat}>
          <boxGeometry args={[1.18, 1.85, 0.26]} />
        </mesh>
        <mesh position={[0, 2.68, -0.35]} material={goldMat}>
          <boxGeometry args={[1.22, 0.07, 0.28]} />
        </mesh>
      </group>

      {/* Symmetric Opposing Counsel Desks (reactive to join/submission state!) */}
      <CounselDesk
        position={[-3.0, 0, -1.1]}
        rotationY={0.24}
        accentColor="#7aa7d9"
        emissiveColor="#2c4e75"
        active={aSubmitted || mode === 'deliberating'}
        walnutMat={walnutMat}
        goldMat={goldMat}
      />
      <CounselDesk
        position={[3.0, 0, -1.1]}
        rotationY={-0.24}
        accentColor="#cf7379"
        emissiveColor="#752c31"
        active={bSubmitted || mode === 'deliberating'}
        walnutMat={walnutMat}
        goldMat={goldMat}
      />

      {/* Foreground Obsidian Marble Table + Tiered Sound Block + Shockwave Rings */}
      <group position={[0, 0, 1.55]}>
        <mesh position={[0, 0.34, 0]} receiveShadow material={tableMarbleMat}>
          <boxGeometry args={[4.6, 0.68, 1.55]} />
        </mesh>
        <mesh position={[0, 0.69, 0.78]} material={goldMat}>
          <boxGeometry args={[4.64, 0.036, 0.045]} />
        </mesh>

        {/* Turned Walnut Sound Block with flat gold rim inlay */}
        <group position={[0, 0.74, 0]}>
          <mesh receiveShadow castShadow material={walnutMat}>
            <cylinderGeometry args={[0.37, 0.43, 0.11, 40]} />
          </mesh>
          <mesh position={[0, 0.056, 0]} rotation={[Math.PI / 2, 0, 0]} material={goldMat}>
            <torusGeometry args={[0.358, 0.014, 14, 48]} />
          </mesh>
          <mesh position={[0, -0.04, 0]} rotation={[Math.PI / 2, 0, 0]} material={goldMat}>
            <torusGeometry args={[0.42, 0.012, 12, 48]} />
          </mesh>
        </group>

        {/* Deliberating orbiting energy ring */}
        <mesh ref={orbitRingRef} position={[0, 0.78, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.48, 0.52, 48, 1, 0, Math.PI * 1.4]} />
          <meshBasicMaterial color="#ffe085" transparent opacity={0} depthWrite={false} />
        </mesh>

        {/* Dual Expanding Impact Shockwave Rings */}
        <mesh ref={shockRingRef} position={[0, 0.806, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.45, 0.45, 1]}>
          <ringGeometry args={[0.26, 0.36, 48]} />
          <meshBasicMaterial color="#ffe28c" transparent opacity={0} depthWrite={false} />
        </mesh>
        <mesh ref={shockRing2Ref} position={[0, 0.804, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.3, 0.3, 1]}>
          <ringGeometry args={[0.28, 0.33, 48]} />
          <meshBasicMaterial color="#d4af37" transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>

      {/* Real Soft Contact Shadows on foreground marble table */}
      {!lowPower && (
        <ContactShadows
          position={[0, 0.695, 1.55]}
          opacity={0.55}
          scale={5}
          blur={1.8}
          far={1.8}
          color="#000000"
        />
      )}

      {/* Radial golden spark burst on gavel strike */}
      <ImpactSparks trigger={sparkTrigger} />

      {/* Sculpted Turned Judge's Gavel */}
      <group ref={gavelGroupRef} position={[0.22, 0.96, 1.55]} rotation={[0, 0.15, 0.22]}>
        {/* Turned Handle */}
        <mesh
          geometry={gavelHandleGeo}
          rotation={[0, 0, -Math.PI / 2]}
          castShadow
          material={walnutMat}
        />
        {/* Brass handle finial cap */}
        <mesh position={[0.84, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={goldMat}>
          <cylinderGeometry args={[0.044, 0.036, 0.05, 18]} />
        </mesh>
        {/* Turned Gavel Head with triple brushed-gold bands */}
        <group position={[-0.08, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <mesh geometry={gavelHeadGeo} castShadow material={walnutMat} />
          <mesh position={[0, 0.18, 0]} material={goldMat}>
            <cylinderGeometry args={[0.144, 0.144, 0.052, 28]} />
          </mesh>
          <mesh position={[0, -0.18, 0]} material={goldMat}>
            <cylinderGeometry args={[0.144, 0.144, 0.052, 28]} />
          </mesh>
          <mesh material={goldMat}>
            <cylinderGeometry args={[0.148, 0.148, 0.048, 28]} />
          </mesh>
        </group>
      </group>

      {/* Grand Double Courtroom Doors with rotating brass ring handles */}
      <group position={[0, 0, 5.15]}>
        <mesh position={[-2.14, 2.35, 0]} material={goldMat}>
          <boxGeometry args={[0.22, 4.8, 0.4]} />
        </mesh>
        <mesh position={[2.14, 2.35, 0]} material={goldMat}>
          <boxGeometry args={[0.22, 4.8, 0.4]} />
        </mesh>
        <mesh position={[0, 4.74, 0]} material={goldMat}>
          <boxGeometry args={[4.52, 0.26, 0.42]} />
        </mesh>

        {/* Left Door */}
        <group ref={leftDoorRef} position={[-2.02, 0, 0]}>
          <mesh position={[1.0, 2.3, 0]} castShadow material={walnutMat}>
            <boxGeometry args={[1.98, 4.6, 0.2]} />
          </mesh>
          <mesh position={[1.0, 3.1, 0.11]} material={goldMat}>
            <boxGeometry args={[1.32, 1.6, 0.038]} />
          </mesh>
          <mesh position={[1.0, 3.1, 0.13]} material={walnutMat}>
            <boxGeometry args={[1.18, 1.45, 0.032]} />
          </mesh>
          <mesh position={[1.0, 1.25, 0.11]} material={goldMat}>
            <boxGeometry args={[1.32, 1.28, 0.038]} />
          </mesh>
          <mesh position={[1.0, 1.25, 0.13]} material={walnutMat}>
            <boxGeometry args={[1.18, 1.13, 0.032]} />
          </mesh>
          <mesh ref={leftHandleRef} position={[1.76, 1.98, 0.17]} material={goldMat}>
            <torusGeometry args={[0.105, 0.024, 14, 24]} />
          </mesh>
        </group>

        {/* Right Door */}
        <group ref={rightDoorRef} position={[2.02, 0, 0]}>
          <mesh position={[-1.0, 2.3, 0]} castShadow material={walnutMat}>
            <boxGeometry args={[1.98, 4.6, 0.2]} />
          </mesh>
          <mesh position={[-1.0, 3.1, 0.11]} material={goldMat}>
            <boxGeometry args={[1.32, 1.6, 0.038]} />
          </mesh>
          <mesh position={[-1.0, 3.1, 0.13]} material={walnutMat}>
            <boxGeometry args={[1.18, 1.45, 0.032]} />
          </mesh>
          <mesh position={[-1.0, 1.25, 0.11]} material={goldMat}>
            <boxGeometry args={[1.32, 1.28, 0.038]} />
          </mesh>
          <mesh position={[-1.0, 1.25, 0.13]} material={walnutMat}>
            <boxGeometry args={[1.18, 1.13, 0.032]} />
          </mesh>
          <mesh ref={rightHandleRef} position={[-1.76, 1.98, 0.17]} material={goldMat}>
            <torusGeometry args={[0.105, 0.024, 14, 24]} />
          </mesh>
        </group>
      </group>

      {/* Atmospheric Floating Golden Dust Motes */}
      {!reducedMotion && <DustMotes count={lowPower ? 45 : 115} />}
    </>
  );
}
