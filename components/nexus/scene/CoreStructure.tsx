"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  colors,
  growNeuralStructure,
  neuralFragment,
  neuralVertex,
  pointFragment,
  pointVertex,
} from "./neuralGeometry";
import type { Morphology } from "./neuralGeometry";
import { receivedSignals } from "./NeuralLink";

// The parent node has a simple hit box. Skip per-vertex pointer tests on decorations.
function ignoreRay() {}

export function CoreStructure({
  size = 1,
  intensity = 1,
  detail = "core",
  identity = "core",
  active = false,
  motion = true,
  animation,
  quality = "balanced",
  color,
}: {
  size?: number;
  intensity?: number;
  detail?: Morphology;
  identity?: string;
  active?: boolean;
  motion?: boolean;
  animation?: { elapsed: number };
  quality?: string;
  color?: string;
}) {
  const structure = useMemo(
    () => growNeuralStructure(detail, identity, quality),
    [detail, identity, quality],
  );
  const lines = useRef<THREE.ShaderMaterial>(null),
    particles = useRef<THREE.ShaderMaterial>(null),
    synapses = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uMotion: { value: motion ? 1 : 0 },
      uActive: { value: 0 },
      uIncoming: { value: -1 },
      uOpacity: { value: 0.26 * intensity },
      uColor: {
        value: new THREE.Color(
          color ?? colors[identity] ?? colors[detail] ?? colors.core,
        ),
      },
      uSize: { value: 1.8 },
    }),
    [motion, intensity, color, identity, detail],
  );
  const particleUniforms = useMemo(
    () => ({
      ...uniforms,
      uTime: { value: 0 },
      uActive: { value: 0 },
      uIncoming: { value: -1 },
      uOpacity: { value: (detail === "core" ? 0.56 : 0.4) * intensity },
      uSize: { value: detail === "core" ? 1.7 : 1.3 },
      uColor: {
        value: new THREE.Color(
          detail === "core"
            ? "#c9c6ec"
            : (color ?? colors[identity] ?? colors.core),
        ),
      },
    }),
    [uniforms, intensity, detail, color, identity],
  );
  const synapseUniforms = useMemo(
    () => ({
      ...uniforms,
      uTime: { value: 0 },
      uActive: { value: 0 },
      uIncoming: { value: -1 },
      uOpacity: { value: 0.62 * intensity },
      uSize: { value: 2.5 },
    }),
    [uniforms, intensity],
  );
  const membraneUniforms = useMemo(
    () => ({
      ...uniforms,
      uOpacity: { value: 0.008 },
      uSize: { value: 23 },
      uColor: { value: new THREE.Color("#716cb6") },
    }),
    [uniforms],
  );
  useEffect(
    () => () => Object.values(structure).forEach((g) => g.dispose()),
    [structure],
  );
  useFrame(({ clock }, delta) => {
    const time = animation?.elapsed ?? clock.elapsedTime;
    const received = receivedSignals.get(identity),
      age = received === undefined ? -1 : time - received;
    for (const material of [lines.current, particles.current, synapses.current])
      if (material) {
        material.uniforms.uTime.value = time;
        material.uniforms.uIncoming.value = age >= 0 && age < 1.3 ? age : -1;
        const nuclear =
          material === particles.current && age >= 0 && age < 0.65;
        material.uniforms.uActive.value = THREE.MathUtils.lerp(
          material.uniforms.uActive.value,
          active && !nuclear ? 1 : 0,
          1 - Math.exp(-delta * 3),
        );
      }
  });
  return (
    <group scale={size}>
      {detail === "core" && quality !== "performance" && (
        <points raycast={ignoreRay} geometry={structure.particles}>
          <shaderMaterial
            uniforms={membraneUniforms}
            vertexShader={pointVertex}
            fragmentShader={pointFragment}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>
      )}
      <lineSegments raycast={ignoreRay} geometry={structure.lines}>
        <shaderMaterial
          ref={lines}
          uniforms={uniforms}
          vertexShader={neuralVertex}
          fragmentShader={neuralFragment}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </lineSegments>
      <points raycast={ignoreRay} geometry={structure.particles}>
        <shaderMaterial
          ref={particles}
          uniforms={particleUniforms}
          vertexShader={pointVertex}
          fragmentShader={pointFragment}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
      <points raycast={ignoreRay} geometry={structure.synapses}>
        <shaderMaterial
          ref={synapses}
          uniforms={synapseUniforms}
          vertexShader={pointVertex}
          fragmentShader={pointFragment}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
      {detail !== "connector" && (
        <mesh
          raycast={ignoreRay}
          scale={[0.05, 0.16, 0.045]}
          rotation={[0.2, 0.3, -0.35]}
        >
          <octahedronGeometry args={[1, 1]} />
          <meshBasicMaterial
            color={
              detail === "core"
                ? "#e8e2ff"
                : (color ?? colors[identity] ?? colors.core)
            }
            transparent
            opacity={0.85 * intensity}
          />
        </mesh>
      )}
    </group>
  );
}
