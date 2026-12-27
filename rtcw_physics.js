/**
 * Authentic Return to Castle Wolfenstein (RTCW) / Wolfenstein: ET (idTech 3)
 * BSP Tree Swept-AABB Collision (CM_BoxTrace) & Player Movement Physics (bg_pmove).
 *
 * All simulation runs in native Quake 3 / RTCW coordinates (Z-up, 1 unit = ~1/32 m).
 */

export const CONTENTS_SOLID = 0x1;
export const CONTENTS_PLAYERCLIP = 0x10000;
export const MASK_PLAYERSOLID = CONTENTS_SOLID | CONTENTS_PLAYERCLIP;
export const SURF_LADDER = 0x8;

const SURFACE_CLIP_EPSILON = 0.03125; // 1/32 Quake unit (exact idTech 3 constant)
const MAX_CLIP_PLANES = 5;

export const RTCW_SPEC = {
  MINS: [-18, -18, -24],
  STAND_MAXS: [18, 18, 48],     // 72u tall standing
  CROUCH_MAXS: [18, 18, 24],    // 48u tall crouching
  STAND_VIEWHEIGHT: 40,         // 64u above feet
  CROUCH_VIEWHEIGHT: 16,        // 40u above feet
  GRAVITY: 800,                 // u/s^2
  JUMP_VELOCITY: 270,           // u/s
  STEPSIZE: 18,                 // u
  MIN_WALK_NORMAL: 0.7,         // ~45.5 deg max walkable slope
  RUN_SPEED: 320,               // u/s
  SPRINT_SPEED: 384,            // u/s (1.2x)
  CROUCH_SPEED: 160,            // u/s
  LADDER_SPEED: 200,            // u/s
  ACCELERATE: 10.0,
  AIR_ACCELERATE: 1.0,
  FRICTION: 6.0,
  STOP_SPEED: 100.0,
  OVERCLIP: 1.001,
};

export class BSPCollision {
  constructor(arrayBuffer) {
    const u32 = new Uint32Array(arrayBuffer, 0, 6);
    this.numPlanes = u32[0];
    this.numNodes = u32[1];
    this.numLeafs = u32[2];
    this.numLeafBrushes = u32[3];
    this.numBrushes = u32[4];
    this.numBrushSides = u32[5];

    let off = 24;
    this.planes = new Float32Array(arrayBuffer, off, this.numPlanes * 4);
    off += this.numPlanes * 16;

    this.nodes = new Int32Array(arrayBuffer, off, this.numNodes * 3);
    off += this.numNodes * 12;

    this.leafs = new Int32Array(arrayBuffer, off, this.numLeafs * 2);
    off += this.numLeafs * 8;

    this.leafBrushes = new Int32Array(arrayBuffer, off, this.numLeafBrushes);
    off += this.numLeafBrushes * 4;

    this.brushes = new Int32Array(arrayBuffer, off, this.numBrushes * 3);
    this.brushesU32 = new Uint32Array(arrayBuffer, off, this.numBrushes * 3);
    off += this.numBrushes * 12;

    this.brushSides = new Int32Array(arrayBuffer, off, this.numBrushSides * 2);
    this.brushSidesU32 = new Uint32Array(arrayBuffer, off, this.numBrushSides * 2);

    this.brushCheck = new Int32Array(this.numBrushes);
    this.checkCount = 0;
    this.dynamicBoxes = []; // [{ mins:[x,y,z], maxs:[x,y,z], active:true }]
  }

  setDynamicBoxes(boxes) {
    this.dynamicBoxes = boxes || [];
  }

  /**
   * Swept AABB trace from `start` to `end` in native Quake 3 / RTCW coordinates.
   */
  boxTrace(start, end, mins, maxs, contentMask = MASK_PLAYERSOLID) {
    this.checkCount++;
    if (this.checkCount >= 0x7ffffff0) {
      this.brushCheck.fill(0);
      this.checkCount = 1;
    }

    // Center the asymmetric box (e.g. z in [-24, 48]) so tree offsets are symmetric
    const offsetX = (mins[0] + maxs[0]) * 0.5;
    const offsetY = (mins[1] + maxs[1]) * 0.5;
    const offsetZ = (mins[2] + maxs[2]) * 0.5;

    const extX = maxs[0] - offsetX;
    const extY = maxs[1] - offsetY;
    const extZ = maxs[2] - offsetZ;

    const s0 = start[0] + offsetX;
    const s1 = start[1] + offsetY;
    const s2 = start[2] + offsetZ;
    const e0 = end[0] + offsetX;
    const e1 = end[1] + offsetY;
    const e2 = end[2] + offsetZ;

    // Symmetric bounds relative to shifted start/end
    const symMinX = -extX, symMinY = -extY, symMinZ = -extZ;
    const symMaxX = extX, symMaxY = extY, symMaxZ = extZ;

    const trace = {
      fraction: 1.0,
      endpos: [end[0], end[1], end[2]],
      normal: [0, 0, 0],
      surfaceFlags: 0,
      contents: 0,
      startSolid: false,
      allSolid: false,
    };

    const ctx = {
      s0, s1, s2,
      e0, e1, e2,
      symMinX, symMinY, symMinZ,
      symMaxX, symMaxY, symMaxZ,
      extX, extY, extZ,
      contentMask,
      trace,
    };

    if (this.numNodes > 0) {
      this._traceNode(ctx, 0, 0.0, 1.0, s0, s1, s2, e0, e1, e2);
    }

    // Also test active dynamic AABB colliders (closed doors, intact breakables)
    for (let i = 0; i < this.dynamicBoxes.length; i++) {
      const box = this.dynamicBoxes[i];
      if (!box.active) continue;
      this._traceAABB(ctx, box.mins, box.maxs);
    }

    if (trace.fraction < 1.0) {
      trace.endpos[0] = start[0] + (end[0] - start[0]) * trace.fraction;
      trace.endpos[1] = start[1] + (end[1] - start[1]) * trace.fraction;
      trace.endpos[2] = start[2] + (end[2] - start[2]) * trace.fraction;
    }
    return trace;
  }

  _traceAABB(ctx, bmins, bmaxs) {
    // Expand box by symmetric player half-extents (Minkowski sum)
    const minX = bmins[0] - ctx.extX, maxX = bmaxs[0] + ctx.extX;
    const minY = bmins[1] - ctx.extY, maxY = bmaxs[1] + ctx.extY;
    const minZ = bmins[2] - ctx.extZ, maxZ = bmaxs[2] + ctx.extZ;

    let enterFrac = -1.0;
    let leaveFrac = 1.0;
    let getout = false;
    let startout = false;
    let clipNx = 0, clipNy = 0, clipNz = 0;

    const axes = [
      [1, 0, 0, maxX, ctx.s0, ctx.e0],
      [-1, 0, 0, -minX, -ctx.s0, -ctx.e0],
      [0, 1, 0, maxY, ctx.s1, ctx.e1],
      [0, -1, 0, -minY, -ctx.s1, -ctx.e1],
      [0, 0, 1, maxZ, ctx.s2, ctx.e2],
      [0, 0, -1, -minZ, -ctx.s2, -ctx.e2],
    ];

    for (let i = 0; i < 6; i++) {
      const a = axes[i];
      const d1 = a[4] - a[3];
      const d2 = a[5] - a[3];
      if (d2 > 0) getout = true;
      if (d1 > 0) startout = true;
      if (d1 > 0 && (d2 >= SURFACE_CLIP_EPSILON || d2 >= d1)) return;
      if (d1 <= 0 && d2 <= 0) continue;
      if (d1 > d2) {
        let f = (d1 - SURFACE_CLIP_EPSILON) / (d1 - d2);
        if (f < 0) f = 0;
        if (f > enterFrac) {
          enterFrac = f;
          clipNx = a[0]; clipNy = a[1]; clipNz = a[2];
        }
      } else {
        let f = (d1 + SURFACE_CLIP_EPSILON) / (d1 - d2);
        if (f > 1) f = 1;
        if (f < leaveFrac) leaveFrac = f;
      }
    }

    if (!startout) {
      ctx.trace.startSolid = true;
      if (!getout) {
        ctx.trace.allSolid = true;
        ctx.trace.fraction = 0;
      }
      return;
    }
    if (enterFrac < leaveFrac && enterFrac > -1.0 && enterFrac < ctx.trace.fraction) {
      ctx.trace.fraction = Math.max(0, enterFrac);
      ctx.trace.normal[0] = clipNx;
      ctx.trace.normal[1] = clipNy;
      ctx.trace.normal[2] = clipNz;
    }
  }

  _traceBrush(ctx, brushIdx) {
    const bOff = brushIdx * 3;
    const contents = this.brushesU32[bOff + 2];
    if ((contents & ctx.contentMask) === 0) return;

    const firstSide = this.brushes[bOff];
    const numSides = this.brushes[bOff + 1];
    if (numSides <= 0) return;

    let enterFrac = -1.0;
    let leaveFrac = 1.0;
    let getout = false;
    let startout = false;
    let clipNx = 0, clipNy = 0, clipNz = 0;
    let clipFlags = 0;

    const planes = this.planes;
    const sides = this.brushSides;
    const sidesU32 = this.brushSidesU32;

    for (let i = 0; i < numSides; i++) {
      const sOff = (firstSide + i) * 2;
      const pOff = sides[sOff] * 4;
      const nx = planes[pOff];
      const ny = planes[pOff + 1];
      const nz = planes[pOff + 2];
      const dist = planes[pOff + 3];

      // Closest corner of the symmetric box against plane normal
      const ox = nx < 0 ? ctx.symMaxX : ctx.symMinX;
      const oy = ny < 0 ? ctx.symMaxY : ctx.symMinY;
      const oz = nz < 0 ? ctx.symMaxZ : ctx.symMinZ;
      const adjDist = dist - (ox * nx + oy * ny + oz * nz);

      const d1 = ctx.s0 * nx + ctx.s1 * ny + ctx.s2 * nz - adjDist;
      const d2 = ctx.e0 * nx + ctx.e1 * ny + ctx.e2 * nz - adjDist;

      if (d2 > 0) getout = true;
      if (d1 > 0) startout = true;

      // Completely in front of this plane -> misses brush
      if (d1 > 0 && (d2 >= SURFACE_CLIP_EPSILON || d2 >= d1)) {
        return;
      }
      // Completely behind this plane
      if (d1 <= 0 && d2 <= 0) {
        continue;
      }

      if (d1 > d2) {
        // Entering brush
        let f = (d1 - SURFACE_CLIP_EPSILON) / (d1 - d2);
        if (f < 0) f = 0;
        if (f > enterFrac) {
          enterFrac = f;
          clipNx = nx;
          clipNy = ny;
          clipNz = nz;
          clipFlags = sidesU32[sOff + 1];
        }
      } else {
        // Leaving brush
        let f = (d1 + SURFACE_CLIP_EPSILON) / (d1 - d2);
        if (f > 1) f = 1;
        if (f < leaveFrac) {
          leaveFrac = f;
        }
      }
    }

    if (!startout) {
      ctx.trace.startSolid = true;
      if (!getout) {
        ctx.trace.allSolid = true;
        ctx.trace.fraction = 0;
        ctx.trace.contents = contents;
      }
      return;
    }

    if (enterFrac < leaveFrac) {
      if (enterFrac > -1.0 && enterFrac < ctx.trace.fraction) {
        if (enterFrac < 0) enterFrac = 0;
        ctx.trace.fraction = enterFrac;
        ctx.trace.normal[0] = clipNx;
        ctx.trace.normal[1] = clipNy;
        ctx.trace.normal[2] = clipNz;
        ctx.trace.surfaceFlags = clipFlags;
        ctx.trace.contents = contents;
      }
    }
  }

  _traceLeaf(ctx, leafIdx) {
    const lOff = leafIdx * 2;
    const firstLB = this.leafs[lOff];
    const numLB = this.leafs[lOff + 1];
    const check = this.checkCount;
    for (let i = 0; i < numLB; i++) {
      const bIdx = this.leafBrushes[firstLB + i];
      if (this.brushCheck[bIdx] === check) continue;
      this.brushCheck[bIdx] = check;
      this._traceBrush(ctx, bIdx);
      if (ctx.trace.allSolid) return;
    }
  }

  _traceNode(ctx, nodeIdx, p1f, p2f, p1x, p1y, p1z, p2x, p2y, p2z) {
    if (ctx.trace.fraction <= p1f) return;

    if (nodeIdx < 0) {
      this._traceLeaf(ctx, -(nodeIdx + 1));
      return;
    }

    const nOff = nodeIdx * 3;
    const pOff = this.nodes[nOff] * 4;
    const c0 = this.nodes[nOff + 1];
    const c1 = this.nodes[nOff + 2];

    const nx = this.planes[pOff];
    const ny = this.planes[pOff + 1];
    const nz = this.planes[pOff + 2];
    const dist = this.planes[pOff + 3];

    const t1 = nx * p1x + ny * p1y + nz * p1z - dist;
    const t2 = nx * p2x + ny * p2y + nz * p2z - dist;
    const offset = Math.abs(nx) * ctx.extX + Math.abs(ny) * ctx.extY + Math.abs(nz) * ctx.extZ;

    if (t1 >= offset + 1 && t2 >= offset + 1) {
      this._traceNode(ctx, c0, p1f, p2f, p1x, p1y, p1z, p2x, p2y, p2z);
      return;
    }
    if (t1 < -offset - 1 && t2 < -offset - 1) {
      this._traceNode(ctx, c1, p1f, p2f, p1x, p1y, p1z, p2x, p2y, p2z);
      return;
    }

    let side, frac1, frac2;
    if (t1 < t2) {
      const idist = 1.0 / (t1 - t2);
      side = 1;
      frac2 = (t1 + offset + SURFACE_CLIP_EPSILON) * idist;
      frac1 = (t1 - offset + SURFACE_CLIP_EPSILON) * idist;
    } else if (t1 > t2) {
      const idist = 1.0 / (t1 - t2);
      side = 0;
      frac2 = (t1 - offset - SURFACE_CLIP_EPSILON) * idist;
      frac1 = (t1 + offset + SURFACE_CLIP_EPSILON) * idist;
    } else {
      side = 0;
      frac1 = 1.0;
      frac2 = 0.0;
    }

    if (frac1 < 0) frac1 = 0;
    else if (frac1 > 1) frac1 = 1;
    if (frac2 < 0) frac2 = 0;
    else if (frac2 > 1) frac2 = 1;

    const midf1 = p1f + (p2f - p1f) * frac1;
    const mid1x = p1x + (p2x - p1x) * frac1;
    const mid1y = p1y + (p2y - p1y) * frac1;
    const mid1z = p1z + (p2z - p1z) * frac1;

    this._traceNode(ctx, side === 0 ? c0 : c1, p1f, midf1, p1x, p1y, p1z, mid1x, mid1y, mid1z);

    const midf2 = p1f + (p2f - p1f) * frac2;
    const mid2x = p1x + (p2x - p1x) * frac2;
    const mid2y = p1y + (p2y - p1y) * frac2;
    const mid2z = p1z + (p2z - p1z) * frac2;

    this._traceNode(ctx, side === 0 ? c1 : c0, midf2, p2f, mid2x, mid2y, mid2z, p2x, p2y, p2z);
  }
}

function clipVelocity(vel, normal, overbounce) {
  let backoff = vel[0] * normal[0] + vel[1] * normal[1] + vel[2] * normal[2];
  if (backoff < 0) backoff *= overbounce;
  else backoff /= overbounce;
  vel[0] -= normal[0] * backoff;
  vel[1] -= normal[1] * backoff;
  vel[2] -= normal[2] * backoff;
}

export class RTCWPlayerController {
  constructor(collision) {
    this.col = collision;
    this.origin = [0, 0, 0];
    this.velocity = [0, 0, 0];
    this.grounded = false;
    this.groundNormal = [0, 0, 1];
    this.onLadder = false;
    this.ladderNormal = [0, 0, 0];
    this.crouching = false;
    this.viewHeight = RTCW_SPEC.STAND_VIEWHEIGHT;
    this.jumpHeld = false;
  }

  get maxs() {
    return this.crouching ? RTCW_SPEC.CROUCH_MAXS : RTCW_SPEC.STAND_MAXS;
  }

  setPosition(q3Pos) {
    this.origin = [q3Pos[0], q3Pos[1], q3Pos[2]];
    this.velocity = [0, 0, 0];
    this.crouching = false;
    this.viewHeight = RTCW_SPEC.STAND_VIEWHEIGHT;
    this.grounded = false;
    this.onLadder = false;

    // If spawn is slightly embedded, nudge upward a bit
    if (this.col) {
      const tr = this.col.boxTrace(this.origin, this.origin, RTCW_SPEC.MINS, this.maxs);
      if (tr.startSolid) {
        for (let dz = 8; dz <= 64; dz += 8) {
          const test = [this.origin[0], this.origin[1], this.origin[2] + dz];
          if (!this.col.boxTrace(test, test, RTCW_SPEC.MINS, this.maxs).startSolid) {
            this.origin = test;
            break;
          }
        }
      }
      this._groundTrace();
    }
  }

  /**
   * Advance player physics by dt seconds.
   * input: { forwardMove (-1..1), rightMove (-1..1), yawQ3 (radians), pitch (radians), jump, crouch, sprint }
   */
  step(dt, input) {
    if (!this.col) return;
    // Substep at <= 1/60s for deterministic idTech 3 stability
    const maxStep = 1 / 60;
    let remaining = Math.min(dt, 0.1);
    while (remaining > 1e-5) {
      const h = Math.min(remaining, maxStep);
      this._stepOnce(h, input);
      remaining -= h;
    }
  }

  _stepOnce(dt, input) {
    // 1. Duck / crouch check (with ceiling clearance when standing up)
    if (input.crouch) {
      this.crouching = true;
    } else if (this.crouching) {
      const tr = this.col.boxTrace(this.origin, this.origin, RTCW_SPEC.MINS, RTCW_SPEC.STAND_MAXS);
      if (!tr.startSolid && !tr.allSolid) {
        this.crouching = false;
      }
    }
    const targetVH = this.crouching ? RTCW_SPEC.CROUCH_VIEWHEIGHT : RTCW_SPEC.STAND_VIEWHEIGHT;
    this.viewHeight += (targetVH - this.viewHeight) * Math.min(1, dt * 16);

    // 2. Ground & ladder detection
    this._groundTrace();
    this._checkLadder(input.yawQ3);

    // 3. Wish direction in Q3 XY plane
    const cosY = Math.cos(input.yawQ3);
    const sinY = Math.sin(input.yawQ3);
    // Forward vector in Q3: (cosY, sinY, 0), Right vector: (sinY, -cosY, 0)
    let wishX = cosY * input.forwardMove + sinY * input.rightMove;
    let wishY = sinY * input.forwardMove - cosY * input.rightMove;
    const wishLen = Math.hypot(wishX, wishY);
    if (wishLen > 1e-4) {
      wishX /= wishLen;
      wishY /= wishLen;
    }

    const maxSpeed = this.crouching
      ? RTCW_SPEC.CROUCH_SPEED
      : (input.sprint ? RTCW_SPEC.SPRINT_SPEED : RTCW_SPEC.RUN_SPEED);

    // 4. Ladder movement (RTCW SURF_LADDER)
    if (this.onLadder) {
      this.grounded = false;
      const climbSpeed = RTCW_SPEC.LADDER_SPEED;
      const lookZ = Math.sin(input.pitch);
      this.velocity[0] = wishX * climbSpeed * 0.6;
      this.velocity[1] = wishY * climbSpeed * 0.6;
      if (input.jump) {
        // Jump off ladder
        this.velocity[0] = this.ladderNormal[0] * 200;
        this.velocity[1] = this.ladderNormal[1] * 200;
        this.velocity[2] = RTCW_SPEC.JUMP_VELOCITY * 0.85;
        this.onLadder = false;
      } else if (Math.abs(input.forwardMove) > 0.01) {
        this.velocity[2] = input.forwardMove * (lookZ >= -0.25 ? climbSpeed : -climbSpeed);
      } else {
        this.velocity[2] = 0;
      }
      this._slideMove(dt, false);
      return;
    }

    // 5. Jump check
    if (input.jump && this.grounded && !this.jumpHeld) {
      this.grounded = false;
      this.velocity[2] = RTCW_SPEC.JUMP_VELOCITY;
      this.jumpHeld = true;
    } else if (!input.jump) {
      this.jumpHeld = false;
    }

    // 6. Ground vs Air movement
    const analogScale = Math.min(1, wishLen);
    if (this.grounded) {
      this._applyFriction(dt);
      const wishSpeed = wishLen > 1e-4 ? maxSpeed * analogScale : 0;
      this._accelerate(wishX, wishY, 0, wishSpeed, RTCW_SPEC.ACCELERATE, dt);
      // Project velocity onto ground plane
      const speedBefore = Math.hypot(this.velocity[0], this.velocity[1], this.velocity[2]);
      clipVelocity(this.velocity, this.groundNormal, RTCW_SPEC.OVERCLIP);
      const speedAfter = Math.hypot(this.velocity[0], this.velocity[1], this.velocity[2]);
      if (speedAfter > 1e-4) {
        const scale = speedBefore / speedAfter;
        this.velocity[0] *= scale;
        this.velocity[1] *= scale;
        this.velocity[2] *= scale;
      }
      if (this.velocity[0] !== 0 || this.velocity[1] !== 0) {
        this._stepSlideMove(dt, false);
      }
    } else {
      const wishSpeed = wishLen > 1e-4 ? maxSpeed * analogScale : 0;
      this._accelerate(wishX, wishY, 0, wishSpeed, RTCW_SPEC.AIR_ACCELERATE, dt);
      this._stepSlideMove(dt, true);
    }
  }

  _groundTrace() {
    const end = [this.origin[0], this.origin[1], this.origin[2] - 0.25];
    const tr = this.col.boxTrace(this.origin, end, RTCW_SPEC.MINS, this.maxs);

    if (tr.fraction === 1.0 || tr.normal[2] < RTCW_SPEC.MIN_WALK_NORMAL || this.velocity[2] > 180) {
      this.grounded = false;
      this.groundNormal = [0, 0, 1];
    } else {
      this.grounded = true;
      this.groundNormal = [tr.normal[0], tr.normal[1], tr.normal[2]];
      if (this.velocity[2] < 0) this.velocity[2] = 0;
    }
  }

  _checkLadder(yawQ3) {
    const fwdX = Math.cos(yawQ3);
    const fwdY = Math.sin(yawQ3);
    const end = [this.origin[0] + fwdX * 2.0, this.origin[1] + fwdY * 2.0, this.origin[2]];
    const tr = this.col.boxTrace(this.origin, end, RTCW_SPEC.MINS, this.maxs);
    if (tr.fraction < 1.0 && (tr.surfaceFlags & SURF_LADDER)) {
      this.onLadder = true;
      this.ladderNormal = [tr.normal[0], tr.normal[1], tr.normal[2]];
    } else {
      this.onLadder = false;
    }
  }

  _applyFriction(dt) {
    const speed = Math.hypot(this.velocity[0], this.velocity[1], this.velocity[2]);
    if (speed < 1.0) {
      this.velocity[0] = 0;
      this.velocity[1] = 0;
      return;
    }
    const control = speed < RTCW_SPEC.STOP_SPEED ? RTCW_SPEC.STOP_SPEED : speed;
    const drop = control * RTCW_SPEC.FRICTION * dt;
    let newSpeed = speed - drop;
    if (newSpeed < 0) newSpeed = 0;
    const scale = newSpeed / speed;
    this.velocity[0] *= scale;
    this.velocity[1] *= scale;
    this.velocity[2] *= scale;
  }

  _accelerate(wishX, wishY, wishZ, wishSpeed, accel, dt) {
    const currentSpeed = this.velocity[0] * wishX + this.velocity[1] * wishY + this.velocity[2] * wishZ;
    const addSpeed = wishSpeed - currentSpeed;
    if (addSpeed <= 0) return;
    let accelSpeed = accel * dt * wishSpeed;
    if (accelSpeed > addSpeed) accelSpeed = addSpeed;
    this.velocity[0] += accelSpeed * wishX;
    this.velocity[1] += accelSpeed * wishY;
    this.velocity[2] += accelSpeed * wishZ;
  }

  _slideMove(dt, gravity) {
    const endVel = [this.velocity[0], this.velocity[1], this.velocity[2]];
    if (gravity) {
      endVel[2] -= RTCW_SPEC.GRAVITY * dt;
      this.velocity[2] = (this.velocity[2] + endVel[2]) * 0.5;
    }

    const planes = [];
    if (this.grounded) {
      planes.push([this.groundNormal[0], this.groundNormal[1], this.groundNormal[2]]);
    }

    let timeLeft = dt;
    let bumped = false;

    for (let bump = 0; bump < 4; bump++) {
      const end = [
        this.origin[0] + this.velocity[0] * timeLeft,
        this.origin[1] + this.velocity[1] * timeLeft,
        this.origin[2] + this.velocity[2] * timeLeft,
      ];
      const tr = this.col.boxTrace(this.origin, end, RTCW_SPEC.MINS, this.maxs);

      if (tr.allSolid) {
        this.velocity[2] = 0;
        return true;
      }

      if (tr.fraction > 0) {
        this.origin[0] = tr.endpos[0];
        this.origin[1] = tr.endpos[1];
        this.origin[2] = tr.endpos[2];
      }

      if (tr.fraction === 1.0) break;

      bumped = true;
      timeLeft -= timeLeft * tr.fraction;

      if (planes.length >= MAX_CLIP_PLANES) {
        this.velocity[0] = this.velocity[1] = this.velocity[2] = 0;
        return true;
      }

      // Check duplicate plane
      let dup = false;
      for (const p of planes) {
        if (p[0] * tr.normal[0] + p[1] * tr.normal[1] + p[2] * tr.normal[2] > 0.99) {
          this.velocity[0] += tr.normal[0];
          this.velocity[1] += tr.normal[1];
          this.velocity[2] += tr.normal[2];
          dup = true;
          break;
        }
      }
      if (dup) continue;

      planes.push([tr.normal[0], tr.normal[1], tr.normal[2]]);

      // Clip velocity against all touched planes
      for (let i = 0; i < planes.length; i++) {
        const p = planes[i];
        if (this.velocity[0] * p[0] + this.velocity[1] * p[1] + this.velocity[2] * p[2] >= 0.1) continue;
        clipVelocity(this.velocity, p, RTCW_SPEC.OVERCLIP);
        clipVelocity(endVel, p, RTCW_SPEC.OVERCLIP);

        // Check against previous planes (crease)
        for (let j = 0; j < planes.length; j++) {
          if (j === i) continue;
          const p2 = planes[j];
          if (this.velocity[0] * p2[0] + this.velocity[1] * p2[1] + this.velocity[2] * p2[2] >= 0.1) continue;
          clipVelocity(this.velocity, p2, RTCW_SPEC.OVERCLIP);
          clipVelocity(endVel, p2, RTCW_SPEC.OVERCLIP);

          if (this.velocity[0] * p[0] + this.velocity[1] * p[1] + this.velocity[2] * p[2] >= 0) continue;

          // Slide along crease (cross product of the two planes)
          const cx = p[1] * p2[2] - p[2] * p2[1];
          const cy = p[2] * p2[0] - p[0] * p2[2];
          const cz = p[0] * p2[1] - p[1] * p2[0];
          const clen = Math.hypot(cx, cy, cz);
          if (clen > 1e-5) {
            const dx = cx / clen, dy = cy / clen, dz = cz / clen;
            const d = dx * this.velocity[0] + dy * this.velocity[1] + dz * this.velocity[2];
            this.velocity[0] = dx * d;
            this.velocity[1] = dy * d;
            this.velocity[2] = dz * d;
            const d2 = dx * endVel[0] + dy * endVel[1] + dz * endVel[2];
            endVel[0] = dx * d2;
            endVel[1] = dy * d2;
            endVel[2] = dz * d2;
          }

          // Check third plane -> dead stop in corner
          for (let k = 0; k < planes.length; k++) {
            if (k === i || k === j) continue;
            const p3 = planes[k];
            if (this.velocity[0] * p3[0] + this.velocity[1] * p3[1] + this.velocity[2] * p3[2] >= 0.1) continue;
            this.velocity[0] = this.velocity[1] = this.velocity[2] = 0;
            return true;
          }
        }
        break;
      }
    }

    if (gravity) {
      this.velocity[0] = endVel[0];
      this.velocity[1] = endVel[1];
      this.velocity[2] = endVel[2];
    }
    return bumped;
  }

  _stepSlideMove(dt, gravity) {
    const startOrigin = [this.origin[0], this.origin[1], this.origin[2]];
    const startVel = [this.velocity[0], this.velocity[1], this.velocity[2]];

    if (!this._slideMove(dt, gravity)) {
      return; // Unobstructed
    }

    // Check if we can step up (RTCW STEPSIZE = 18)
    const downCheck = [startOrigin[0], startOrigin[1], startOrigin[2] - RTCW_SPEC.STEPSIZE];
    const downTr = this.col.boxTrace(startOrigin, downCheck, RTCW_SPEC.MINS, this.maxs);
    if (this.velocity[2] > 0 && (downTr.fraction === 1.0 || downTr.normal[2] < RTCW_SPEC.MIN_WALK_NORMAL)) {
      return;
    }

    const up = [startOrigin[0], startOrigin[1], startOrigin[2] + RTCW_SPEC.STEPSIZE];
    const upTr = this.col.boxTrace(startOrigin, up, RTCW_SPEC.MINS, this.maxs);
    if (upTr.allSolid) return;

    const stepSize = upTr.endpos[2] - startOrigin[2];
    if (stepSize <= 0.1) return;

    // Save regular slide result
    const slideOrigin = [this.origin[0], this.origin[1], this.origin[2]];
    const slideVel = [this.velocity[0], this.velocity[1], this.velocity[2]];

    // Try sliding from stepped-up position
    this.origin = [upTr.endpos[0], upTr.endpos[1], upTr.endpos[2]];
    this.velocity = [startVel[0], startVel[1], startVel[2]];
    this._slideMove(dt, gravity);

    // Push back down onto the step
    const down = [this.origin[0], this.origin[1], this.origin[2] - stepSize];
    const landTr = this.col.boxTrace(this.origin, down, RTCW_SPEC.MINS, this.maxs);
    if (!landTr.allSolid) {
      this.origin = [landTr.endpos[0], landTr.endpos[1], landTr.endpos[2]];
    }
    if (landTr.fraction < 1.0) {
      clipVelocity(this.velocity, landTr.normal, RTCW_SPEC.OVERCLIP);
    }

    // Keep whichever moved further horizontally
    const stepDist = Math.hypot(this.origin[0] - startOrigin[0], this.origin[1] - startOrigin[1]);
    const slideDist = Math.hypot(slideOrigin[0] - startOrigin[0], slideOrigin[1] - startOrigin[1]);
    if (slideDist > stepDist + 0.05) {
      this.origin = slideOrigin;
      this.velocity = slideVel;
    }
  }

  getEyeQ3() {
    return [this.origin[0], this.origin[1], this.origin[2] + this.viewHeight];
  }
}
