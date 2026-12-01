import * as THREE from 'three'
import { GLOBE_RADIUS } from './WireGlobe'

// ---- Tunable settings -------------------------------------------------------
const PARTICLE_COUNT = 3
const TRAIL_POINTS = 160 // points that make up each tail
const ORBIT_RADIUS_RANGE: [number, number] = [1.25, 2.1] // x globe radius
const ORBIT_SPEED_RANGE: [number, number] = [0.35, 1.1] // radians per second
const ORBIT_INCLINATION = 0.35 // max random tilt of each orbit plane, radians
const TRAIL_ARC_RANGE: [number, number] = [0.6, 1.6] // tail length, radians
const HEAD_SIZE = 2 // px; size of the bright dot at the front of each trail (0 = none)
// -----------------------------------------------------------------------------

const rand = (min: number, max: number) => min + Math.random() * (max - min)

/** Thin 1px line (same width as the globe lines) that fades along its length. */
function createTrailMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vec3(1.0), vAlpha);
      }
    `,
  })
}

/** Small fixed-size round dot for the head of each trail. */
function createHeadMaterial(pixelRatio: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSize: { value: HEAD_SIZE * pixelRatio },
    },
    vertexShader: /* glsl */ `
      uniform float uSize;
      void main() {
        gl_PointSize = uSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(1.0), smoothstep(0.5, 0.2, d));
      }
    `,
  })
}

interface Particle {
  orbit: THREE.Group
  trail: THREE.BufferAttribute
  head: THREE.BufferAttribute
  geometries: THREE.BufferGeometry[]
  radius: number
  speed: number
  angle: number
  trailArc: number
}

/** One particle: a bright head followed by a fading tail along a circular orbit. */
function createParticle(
  trailMaterial: THREE.ShaderMaterial,
  headMaterial: THREE.ShaderMaterial,
): Particle {
  const speed = rand(...ORBIT_SPEED_RANGE)

  const alphas = new Float32Array(TRAIL_POINTS)
  for (let i = 0; i < TRAIL_POINTS; i++) {
    const t = 1 - i / (TRAIL_POINTS - 1) // 1 at the head, 0 at the tail end
    alphas[i] = t * t
  }

  const trail = new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 3), 3)
  const trailGeometry = new THREE.BufferGeometry()
  trailGeometry.setAttribute('position', trail)
  trailGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1))
  const line = new THREE.Line(trailGeometry, trailMaterial)
  line.frustumCulled = false

  const head = new THREE.BufferAttribute(new Float32Array(3), 3)
  const headGeometry = new THREE.BufferGeometry()
  headGeometry.setAttribute('position', head)
  const points = new THREE.Points(headGeometry, headMaterial)
  points.frustumCulled = false
  points.visible = HEAD_SIZE > 0

  // Each orbit gets a small random inclination, but all orbits turn the same
  // way as the globe (counter-clockwise around the tilted axis).
  const orbit = new THREE.Group()
  orbit.rotation.set(
    rand(-ORBIT_INCLINATION, ORBIT_INCLINATION),
    rand(0, Math.PI * 2),
    rand(-ORBIT_INCLINATION, ORBIT_INCLINATION),
    'YXZ',
  )
  orbit.add(line, points)

  return {
    orbit,
    trail,
    head,
    geometries: [trailGeometry, headGeometry],
    radius: rand(...ORBIT_RADIUS_RANGE) * GLOBE_RADIUS,
    speed,
    angle: rand(0, Math.PI * 2),
    trailArc: THREE.MathUtils.clamp(speed * 1.4, ...TRAIL_ARC_RANGE),
  }
}

function updateParticle(p: Particle, delta: number) {
  p.angle += p.speed * delta
  for (let i = 0; i < TRAIL_POINTS; i++) {
    const a = p.angle - (i / (TRAIL_POINTS - 1)) * p.trailArc
    // Same direction as the globe spin (positive rotation about +Y).
    p.trail.setXYZ(i, Math.cos(a) * p.radius, 0, -Math.sin(a) * p.radius)
  }
  p.trail.needsUpdate = true

  p.head.setXYZ(0, p.trail.getX(0), p.trail.getY(0), p.trail.getZ(0))
  p.head.needsUpdate = true
}

export interface ParticleTrails {
  object: THREE.Group
  update: (delta: number) => void
  dispose: () => void
}

/** A few particles orbiting the globe, each trailing a fading tail. */
export function createParticleTrails(pixelRatio: number): ParticleTrails {
  const trailMaterial = createTrailMaterial()
  const headMaterial = createHeadMaterial(pixelRatio)
  const particles = Array.from({ length: PARTICLE_COUNT }, () =>
    createParticle(trailMaterial, headMaterial),
  )

  const object = new THREE.Group()
  particles.forEach((p) => object.add(p.orbit))

  const update = (delta: number) => {
    particles.forEach((p) => updateParticle(p, delta))
  }

  const dispose = () => {
    particles.forEach((p) => p.geometries.forEach((g) => g.dispose()))
    trailMaterial.dispose()
    headMaterial.dispose()
  }

  return { object, update, dispose }
}
