import * as THREE from "three";

export type Morphology =
  | "core"
  | "workspace"
  | "operations"
  | "sales"
  | "assistant"
  | "finance"
  | "marketing"
  | "personal-finance"
  | "travel"
  | "daily-life"
  | "connector"
  | "task";
export const colors: Record<string, string> = {
  core: "#b4a2f5",
  business: "#797cce",
  personal: "#789fc4",
  ventures: "#637caa",
  operations: "#76b7ce",
  sales: "#c486aa",
  assistant: "#a5a9dc",
  finance: "#c8a477",
  marketing: "#b693c4",
  "personal-finance": "#7cb8be",
  travel: "#849dcf",
  "daily-life": "#a09abb",
  connector: "#81929e",
  task: "#8e9dd8",
};
export function seeded(key: string) {
  let seed = 2166136261;
  for (let i = 0; i < key.length; i++)
    seed = Math.imul(seed ^ key.charCodeAt(i), 16777619);
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}
export function frame(direction: THREE.Vector3) {
  const axis =
    Math.abs(direction.y) < 0.8
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(direction, axis).normalize();
  return { u, v: new THREE.Vector3().crossVectors(direction, u).normalize() };
}
const geo = (
  positions: number[],
  attributes: Record<string, number[]> = {},
) => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  Object.entries(attributes).forEach(([key, values]) =>
    geometry.setAttribute(key, new THREE.Float32BufferAttribute(values, 1)),
  );
  return geometry;
};

/** Seeded open arbors. Children share their parent's exact spline attachment. */
export function growNeuralStructure(
  morphology: Morphology,
  identity: string,
  quality: string,
) {
  const random = seeded(identity),
    isCore = morphology === "core",
    workspace = morphology === "workspace",
    connector = morphology === "connector";
  const positions: number[] = [],
    weights: number[] = [],
    travel: number[] = [],
    phases: number[] = [];
  const synapses: number[] = [],
    pointSeeds: number[] = [],
    points: number[] = [],
    spine = (t: number) =>
      new THREE.Vector3(
        0.38 * Math.sin(t * 3.1) - 0.18,
        (t - 0.5) * 1.5,
        0.26 * Math.sin(t * 4.8),
      );
  const rootCount = isCore
    ? 13
    : workspace
      ? 9
      : connector
        ? 3
        : morphology === "assistant"
          ? 9
          : morphology === "operations"
            ? 5
            : 6;
  const lightweight = quality === "performance";
  const strands = lightweight
    ? connector
      ? 1
      : 3
    : isCore
      ? quality === "high"
        ? 8
        : 5
      : workspace
        ? 5
        : connector
          ? 2
          : 4;
  const steps = lightweight ? 16 : quality === "high" ? 32 : 24;
  const sample = (
    curve: THREE.CatmullRomCurve3,
    density: number,
    startTravel: number,
    endTravel: number,
    siblingCount: number,
  ) => {
    const phase = random() * 6.28;
    // Share the spline, tangent and frame across all strands at each step.
    // Interior endpoints are duplicated in the position buffer only, since
    // LineSegments consumes independent pairs of vertices.
    const base = weights.length;
    const point = new THREE.Vector3(),
      tangent = new THREE.Vector3();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      curve.getPoint(t, point);
      const basis = frame(curve.getTangent(t, tangent));
      const wave = Math.sin(t * Math.PI);
      for (let strand = 0; strand < siblingCount; strand++) {
        const offset = (strand - (siblingCount - 1) / 2) * 0.012 * (0.3 + wave);
        const shift = Math.sin(t * 7 + strand) * 0.016 * wave;
        const x = point.x + basis.u.x * offset + basis.v.x * shift;
        const y = point.y + basis.u.y * offset + basis.v.y * shift;
        const z = point.z + basis.u.z * offset + basis.v.z * shift;
        // Store each strand contiguously so a segment never bridges strands.
        const first = base + strand * steps * 2 + Math.max(0, i * 2 - 1);
        const last = base + strand * steps * 2 + Math.min(steps * 2 - 1, i * 2);
        for (let v = first; v <= last; v++) {
          positions[v * 3] = x;
          positions[v * 3 + 1] = y;
          positions[v * 3 + 2] = z;
          weights[v] = density * (1 - t * 0.78);
          travel[v] = THREE.MathUtils.lerp(startTravel, endTravel, t);
          phases[v] = phase;
        }
      }
    }
  };
  const branch = (
    start: THREE.Vector3,
    direction: THREE.Vector3,
    length: number,
    generation: number,
    parentTravel: number,
    density: number,
  ) => {
    const basis = frame(direction),
      phase = random() * 6.28,
      bend = (random() - 0.5) * 0.75;
    const controls = Array.from({ length: 7 }, (_, i) => {
      const t = i / 6;
      return start
        .clone()
        .addScaledVector(direction, length * t)
        .addScaledVector(
          basis.u,
          Math.sin(t * 2.8 + phase) * length * 0.23 * t + length * bend * t * t,
        )
        .addScaledVector(basis.v, Math.sin(t * 3.4) * length * 0.16);
    });
    const curve = new THREE.CatmullRomCurve3(controls);
    const endTravel = Math.min(1, parentTravel + 0.35);
    sample(curve, density, parentTravel, endTravel, strands);
    const tip = curve.getPoint(1);
    synapses.push(...tip.toArray());
    pointSeeds.push(random());
    if (generation > 0)
      for (const t of [0.48, 0.77]) {
        const tangent = curve.getTangent(t),
          local = frame(tangent),
          child = tangent
            .clone()
            .addScaledVector(
              local.u,
              (random() > 0.5 ? 1 : -1) * (0.45 + random() * 0.6),
            )
            .addScaledVector(local.v, (random() - 0.5) * 0.75)
            .normalize();
        branch(
          curve.getPoint(t),
          child,
          length * (0.42 + random() * 0.16),
          generation - 1,
          parentTravel + 0.24 * t,
          density * 0.59,
        );
      }
  };
  for (let root = 0; root < rootCount; root++) {
    const angle = (root / rootCount) * 6.28 + 0.12 * Math.sin(root * 7.3),
      z = (random() - 0.5) * 0.85;
    const direction = new THREE.Vector3(
      Math.cos(angle),
      Math.sin(angle) * 0.8,
      z,
    ).normalize();
    let length = isCore
      ? 1.45 + random() * 1.7
      : workspace
        ? 0.9 + random() * 1.1
        : connector
          ? 0.65 + random() * 0.4
          : 0.85 + random() * 1.0;
    if (morphology === "operations") {
      direction.x *= 2.6;
      direction.normalize();
      length *= 1.2;
    }
    if (morphology === "sales") {
      direction.x = Math.abs(direction.x) + 0.2;
      direction.normalize();
    }
    if (morphology.includes("finance")) {
      length *= 0.72;
      direction.z *= 0.3;
      direction.normalize();
    }
    if (morphology === "marketing") {
      direction.y *= 1.3;
      length *= 1.13;
    }
    const rootStart = spine((root + 0.5) / rootCount).multiplyScalar(
      isCore ? 0.8 : 0.35,
    );
    branch(
      rootStart,
      direction,
      length,
      isCore || workspace ? 2 : connector ? 0 : 1,
      0.1,
      0.84,
    );
  }
  // Open internal paths cross a crooked, tapered field; no closed spherical shell.
  const internalCount = isCore
    ? lightweight
      ? 64
      : quality === "high"
        ? 150
        : 105
    : workspace
      ? 55
      : connector
        ? 5
        : 24;
  const field = (t: number) => {
    const width = 0.13 + 0.49 * Math.pow(Math.sin(t * Math.PI), 0.65),
      center = spine(t);
    return center.add(
      new THREE.Vector3(
        (random() - 0.5) * width * 2,
        (random() - 0.5) * width * 0.65,
        (random() - 0.5) * width * 1.2,
      ),
    );
  };
  for (let i = 0; i < internalCount; i++) {
    const start = random() * 0.5,
      extent = 0.18 + random() * 0.45;
    const controls = Array.from({ length: 6 }, (_, k) =>
      field(Math.min(0.99, start + (k / 5) * extent)),
    );
    sample(
      new THREE.CatmullRomCurve3(controls),
      isCore ? 0.55 : 0.4,
      0.05,
      0.7,
      1,
    );
  }
  const count = isCore
    ? lightweight
      ? 640
      : quality === "high"
        ? 1900
        : 1150
    : workspace
      ? 360
      : connector
        ? 22
        : 95;
  for (let i = 0; i < count; i++) {
    const p = field(random());
    points.push(...p.toArray());
  }
  if (workspace)
    for (
      let i = 0;
      i < (identity === "personal" ? 3 : identity === "ventures" ? 0 : 5);
      i++
    ) {
      const center = new THREE.Vector3(
        Math.cos(i * 2.4) * 0.77,
        Math.sin(i * 2.4) * 0.63,
        (random() - 0.5) * 0.5,
      );
      for (let k = 0; k < 22; k++)
        points.push(
          ...center
            .clone()
            .add(
              new THREE.Vector3(
                (random() - 0.5) * 0.2,
                (random() - 0.5) * 0.2,
                (random() - 0.5) * 0.16,
              ),
            )
            .toArray(),
        );
      sample(
        new THREE.CatmullRomCurve3([
          spine(0.5),
          center
            .clone()
            .multiplyScalar(0.4)
            .add(new THREE.Vector3(0, 0.15, 0.12)),
          center,
        ]),
        0.8,
        0.1,
        1,
        3,
      );
      synapses.push(...center.toArray());
      pointSeeds.push(random());
    }
  return {
    lines: geo(positions, {
      aWeight: weights,
      aTravel: travel,
      aPhase: phases,
    }),
    particles: geo(points, {
      aSeed: Array.from({ length: points.length / 3 }, () => random()),
    }),
    synapses: geo(synapses, { aSeed: pointSeeds }),
  };
}

export const neuralVertex = `uniform float uTime;uniform float uMotion;attribute float aWeight;attribute float aTravel;attribute float aPhase;varying float vWeight;varying float vTravel;varying float vPhase;
void main(){vec3 p=position;float d=sin(uTime*.23+aPhase+position.y*2.)*.013*uMotion*sin(aTravel*3.14159);p.x+=d;p.z+=d*.7;vWeight=aWeight;vTravel=aTravel;vPhase=aPhase;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`;
export const neuralFragment = `uniform float uTime;uniform float uMotion;uniform float uActive;uniform float uIncoming;uniform float uOpacity;uniform vec3 uColor;varying float vWeight;varying float vTravel;varying float vPhase;
void main(){float flow=fract(uTime*.4*uMotion+vPhase*.035);float wave=exp(-pow((vTravel-(1.-flow))*19.,2.));float arrival=uIncoming>=0.&&uMotion>0.?exp(-pow((vTravel-(1.-uIncoming/1.3))*23.,2.)):0.;float idle=.85+.15*sin(uTime*.21*uMotion+vPhase);float energy=max(uActive*wave,arrival);float alpha=uOpacity*vWeight*idle+energy*.5*vWeight;gl_FragColor=vec4(mix(uColor,vec3(.9,.91,1.),energy*.65),alpha);}`;
export const pointVertex = `uniform float uTime;uniform float uMotion;uniform float uSize;uniform float uActive;attribute float aSeed;varying float vLight;
void main(){vec3 p=position;p.x+=sin(uTime*.22+aSeed*9.)*.012*uMotion;vec4 mv=modelViewMatrix*vec4(p,1.);vLight=.35+.65*aSeed+uActive*.35;gl_PointSize=clamp(uSize*(14./-mv.z),1.,32.);gl_Position=projectionMatrix*mv;}`;
export const pointFragment = `uniform vec3 uColor;uniform float uOpacity;varying float vLight;void main(){float radius=length(gl_PointCoord-.5);if(radius>.5)discard;float glow=exp(-radius*radius*23.);gl_FragColor=vec4(uColor,glow*uOpacity*vLight);}`;
