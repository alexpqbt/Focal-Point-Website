import * as THREE from 'three'

// ---- Tunable settings -------------------------------------------------------
const TILT = THREE.MathUtils.degToRad(6) // max rotation toward the cursor
const PAN = 0.08 // max shift toward the cursor, in world units
const DAMPING = 5 // higher = follows the cursor faster
// -----------------------------------------------------------------------------

export interface PointerTilt {
  /** Add content to this group to have it pan and tilt toward the cursor. */
  object: THREE.Group
  update: (delta: number) => void
  dispose: () => void
}

/**
 * A group that eases toward the cursor: rotates up to TILT and shifts up to
 * PAN. Recentres when the pointer leaves the page; inactive when the user
 * prefers reduced motion.
 */
export function createPointerTilt(): PointerTilt {
  const object = new THREE.Group()

  // Cursor position in [-1, 1] on both axes (+y up).
  const target = new THREE.Vector2()
  const current = new THREE.Vector2()

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const onPointerMove = (e: PointerEvent) => {
    if (reducedMotion.matches) return
    target.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2)
  }
  const onPointerLeave = () => target.set(0, 0)
  window.addEventListener('pointermove', onPointerMove)
  document.documentElement.addEventListener('pointerleave', onPointerLeave)

  const update = (delta: number) => {
    current.x = THREE.MathUtils.damp(current.x, target.x, DAMPING, delta)
    current.y = THREE.MathUtils.damp(current.y, target.y, DAMPING, delta)
    object.rotation.set(-current.y * TILT, current.x * TILT, 0)
    object.position.set(current.x * PAN, current.y * PAN, 0)
  }

  const dispose = () => {
    window.removeEventListener('pointermove', onPointerMove)
    document.documentElement.removeEventListener('pointerleave', onPointerLeave)
  }

  return { object, update, dispose }
}
