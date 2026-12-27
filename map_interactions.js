/**
 * Recreates original Wolfenstein: ET / RTCW interactive map entities:
 * - func_door_rotating (hinged swing doors + linked team doors like stationdoor1)
 * - trigger_multiple (auto-triggers linked doors)
 * - func_explosive (destructible glass/wood/brick walls with 3D debris physics)
 * - team_CTF_blueflag / team_CTF_redflag + trigger_flagonly_multiple (objectives & endgame)
 * - misc_cabinet_health / misc_cabinet_supply + trigger_heal / trigger_ammo
 * - target_smoke (animated rising smoke plumes)
 */
import * as THREE from 'three';

const SCALE = 1 / 32;

function q3ToThree(q) {
  return new THREE.Vector3(q[0] * SCALE, q[2] * SCALE, -q[1] * SCALE);
}

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }
  _ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }
  playFootstep() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(95 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.065);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }
  playJump() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.09);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }
  playDoor(opening = true) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 110 : 145, now);
    osc.frequency.linearRampToValueAtTime(opening ? 155 : 95, now + 0.28);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);
  }
  playShatter() {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.45);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.12));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
  }
  playPickup(isVictory = false) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = isVictory ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880.0];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.11, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.34);
    });
  }
  playSupply(isHealth = true) {
    const ctx = this._ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isHealth ? 660 : 420, now);
    osc.frequency.setValueAtTime(isHealth ? 880 : 540, now + 0.06);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }
}

function createSmokeTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(215, 222, 232, 0.55)');
  g.addColorStop(0.5, 'rgba(180, 190, 204, 0.25)');
  g.addColorStop(1, 'rgba(150, 160, 175, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class MapInteractionManager {
  constructor(meta, buffer, buildBatchMesh, sfx, onToast, onHudUpdate) {
    this.meta = meta;
    this.sfx = sfx;
    this.onToast = onToast;
    this.onHudUpdate = onHudUpdate;
    this.group = new THREE.Group();
    this.group.name = 'interactive_entities';

    this.doors = [];
    this.explosives = [];
    this.triggers = [];
    this.objectives = [];
    this.smokeEmitters = [];
    this.debris = [];
    this.dynamicBoxes = [];

    this.hp = 100;
    this.maxHp = 120;
    this.ammo = 3;
    this.maxAmmo = 6;
    this.carriedObjectives = 0;
    this.totalObjectives = 0;
    this.missionComplete = false;
    this.supplyCooldown = 0;

    this._smokeTex = createSmokeTexture();
    this._build(buffer, buildBatchMesh);
  }

  _build(buffer, buildBatchMesh) {
    const submodels = this.meta.submodels || {};
    const models = this.meta.models || {};
    const entities = this.meta.entities || [];

    const createSubmodelGroup = (modelKey) => {
      const sm = submodels[modelKey];
      const g = new THREE.Group();
      if (sm && sm.batches) {
        for (const batch of sm.batches) {
          g.add(buildBatchMesh(buffer, batch));
        }
      }
      return { group: g, sm };
    };

    const createModelGroup = (modelKey) => {
      const surfs = models[modelKey];
      if (!surfs || surfs.length === 0) return null;
      const g = new THREE.Group();
      for (const sf of surfs) {
        g.add(buildBatchMesh(buffer, sf));
      }
      return g;
    };

    for (const ent of entities) {
      const cls = ent.classname;

      // 1. Rotating Doors (func_door_rotating)
      if (cls === 'func_door_rotating' && ent.model && submodels[ent.model]) {
        const { group, sm } = createSubmodelGroup(ent.model);
        const origQ3 = ent.q3Origin || [0, 0, 0];
        const pos = q3ToThree(origQ3);
        group.position.copy(pos);
        this.group.add(group);

        const spawnflags = parseInt(ent.spawnflags || '0', 10);
        const reverse = (spawnflags & 16) !== 0;
        const speed = Math.min(8, Math.max(2.2, (parseFloat(ent.speed || '180') / 90) * 1.4));

        // Dynamic AABB in Q3 space (minsQ3 + origQ3 .. maxsQ3 + origQ3)
        const box = {
          mins: [sm.minsQ3[0] + origQ3[0], sm.minsQ3[1] + origQ3[1], sm.minsQ3[2] + origQ3[2]],
          maxs: [sm.maxsQ3[0] + origQ3[0], sm.maxsQ3[1] + origQ3[1], sm.maxsQ3[2] + origQ3[2]],
          active: true,
        };
        this.dynamicBoxes.push(box);

        // Compute world center of door leaf for distance/raycast prompt
        const centerQ3 = [
          (box.mins[0] + box.maxs[0]) * 0.5,
          (box.mins[1] + box.maxs[1]) * 0.5,
          (box.mins[2] + box.maxs[2]) * 0.5,
        ];

        this.doors.push({
          ent,
          group,
          box,
          centerQ3,
          centerThree: q3ToThree(centerQ3),
          team: ent.team || null,
          targetname: ent.targetname || null,
          targetAngle: 0,
          currentAngle: 0,
          openAngle: reverse ? -Math.PI * 0.5 : Math.PI * 0.5,
          speed,
          isOpen: false,
          autoCloseTimer: 0,
        });
      }

      // 2. Breakable / Explosive Walls & Glass (func_explosive)
      else if (cls === 'func_explosive' && ent.model && submodels[ent.model]) {
        const { group, sm } = createSubmodelGroup(ent.model);
        this.group.add(group);

        const box = {
          mins: [...sm.minsQ3],
          maxs: [...sm.maxsQ3],
          active: true,
        };
        this.dynamicBoxes.push(box);

        const centerQ3 = [
          (sm.minsQ3[0] + sm.maxsQ3[0]) * 0.5,
          (sm.minsQ3[1] + sm.maxsQ3[1]) * 0.5,
          (sm.minsQ3[2] + sm.maxsQ3[2]) * 0.5,
        ];

        this.explosives.push({
          ent,
          group,
          box,
          centerQ3,
          centerThree: q3ToThree(centerQ3),
          sizeThree: new THREE.Vector3(
            (sm.maxsQ3[0] - sm.minsQ3[0]) * SCALE,
            (sm.maxsQ3[2] - sm.minsQ3[2]) * SCALE,
            (sm.maxsQ3[1] - sm.minsQ3[1]) * SCALE
          ),
          broken: false,
        });
      }

      // 3. Triggers (trigger_multiple, trigger_heal, trigger_ammo, trigger_flagonly_multiple)
      else if (
        (cls === 'trigger_multiple' || cls === 'trigger_heal' || cls === 'trigger_ammo' || cls === 'trigger_flagonly_multiple')
        && ent.model && submodels[ent.model]
      ) {
        const sm = submodels[ent.model];
        const trig = {
          classname: cls,
          target: ent.target || null,
          scriptname: ent.scriptname || null,
          minsQ3: sm.minsQ3,
          maxsQ3: sm.maxsQ3,
        };
        this.triggers.push(trig);

        // Add subtle glowing floor marker for endgame extraction zone
        if (cls === 'trigger_flagonly_multiple') {
          const w = (sm.maxsQ3[0] - sm.minsQ3[0]) * SCALE;
          const d = (sm.maxsQ3[1] - sm.minsQ3[1]) * SCALE;
          const cx = (sm.minsQ3[0] + sm.maxsQ3[0]) * 0.5 * SCALE;
          const cz = -(sm.minsQ3[1] + sm.maxsQ3[1]) * 0.5 * SCALE;
          const y = (sm.minsQ3[2] + 4) * SCALE;
          const ringGeo = new THREE.RingGeometry(Math.min(w, d) * 0.32, Math.min(w, d) * 0.4, 32);
          ringGeo.rotateX(-Math.PI / 2);
          const ringMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.55,
            side: THREE.DoubleSide,
          });
          const ring = new THREE.Mesh(ringGeo, ringMat);
          ring.position.set(cx, y, cz);
          this.group.add(ring);
        }
      }

      // 4. Objective Pickups (team_CTF_blueflag / team_CTF_redflag -> real pan_long_vase.md3 & honmaokey.md3)
      else if ((cls === 'team_CTF_blueflag' || cls === 'team_CTF_redflag') && ent.q3Origin) {
        const pos = q3ToThree(ent.q3Origin);
        const objGroup = new THREE.Group();
        objGroup.position.copy(pos);

        const isKey = (ent.model || '').toLowerCase().includes('key');
        const label = isKey ? '紅毛城鑰匙' : '蟠龍花瓶 (目標物)';
        const color = isKey ? 0xfbbf24 : 0x38bdf8;

        let mesh = ent.model ? createModelGroup(ent.model) : null;
        if (!mesh) {
          const meshMat = new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.45,
            roughness: 0.25,
            metalness: 0.7,
          });
          const geo = isKey
            ? new THREE.OctahedronGeometry(0.45, 0)
            : new THREE.CylinderGeometry(0.22, 0.34, 0.95, 16);
          mesh = new THREE.Mesh(geo, meshMat);
          mesh.position.y = 0.55;
        }
        objGroup.add(mesh);

        const haloGeo = new THREE.RingGeometry(0.55, 0.72, 24);
        haloGeo.rotateX(-Math.PI / 2);
        const halo = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
        }));
        halo.position.y = 0.06;
        objGroup.add(halo);

        const light = new THREE.PointLight(color, 2.2, 8);
        light.position.y = 1.0;
        objGroup.add(light);

        this.group.add(objGroup);
        this.objectives.push({
          label,
          q3Origin: ent.q3Origin,
          group: objGroup,
          mesh,
          baseY: mesh.position.y,
          collected: false,
        });
        this.totalObjectives++;
      }

      // 5. Health & Ammo Supply Cabinets (real stand_health.md3 / stand_ammo.md3)
      else if ((cls === 'misc_cabinet_health' || cls === 'misc_cabinet_supply') && ent.q3Origin) {
        if (ent.q3Origin[0] === 0 && ent.q3Origin[1] === 0 && ent.q3Origin[2] === 0) continue;
        const isHealth = cls === 'misc_cabinet_health';
        const pos = q3ToThree(ent.q3Origin);
        const cab = new THREE.Group();
        cab.position.copy(pos);
        const yawRad = (parseFloat(ent.angle || '0') * Math.PI) / 180;
        cab.rotation.y = yawRad;

        const realModel = ent.model ? createModelGroup(ent.model) : null;
        if (realModel) {
          cab.add(realModel);
        } else {
          const bodyMat = new THREE.MeshStandardMaterial({
            color: isHealth ? 0x166534 : 0x78350f,
            roughness: 0.65,
            metalness: 0.25,
          });
          const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.8, 0.65), bodyMat);
          body.position.y = 0.9;
          body.castShadow = true;
          body.receiveShadow = true;
          cab.add(body);
        }
        this.group.add(cab);
      }

      // 5b. Static Game Models (misc_gamemodel: parapet_vase balustrades, lamps, tools)
      else if (cls === 'misc_gamemodel' && ent.q3Origin && ent.model) {
        const realModel = createModelGroup(ent.model);
        if (!realModel) continue;
        const pos = q3ToThree(ent.q3Origin);
        realModel.position.copy(pos);
        if (ent.angle) {
          realModel.rotation.y = (parseFloat(ent.angle) * Math.PI) / 180;
        }
        if (ent.modelscale_vec) {
          const sv = ent.modelscale_vec.trim().split(/\s+/).map(Number);
          if (sv.length === 3 && sv.every((v) => !Number.isNaN(v))) {
            // Q3 (sx, sy, sz) -> Three.js (sx, sz, sy)
            realModel.scale.set(sv[0], sv[2], sv[1]);
          }
        } else if (ent.modelscale) {
          const s = parseFloat(ent.modelscale);
          if (!Number.isNaN(s) && s > 0) realModel.scale.setScalar(s);
        }
        this.group.add(realModel);
      }

      // 6. Smoke Emitters (target_smoke in taipei)
      else if (cls === 'target_smoke' && ent.q3Origin) {
        const pos = q3ToThree(ent.q3Origin);
        const startSize = Math.max(0.4, parseFloat(ent.start_size || '12') * SCALE * 1.4);
        const endSize = Math.max(1.2, parseFloat(ent.end_size || '28') * SCALE * 1.8);
        const particles = [];
        for (let i = 0; i < 10; i++) {
          const mat = new THREE.SpriteMaterial({
            map: this._smokeTex,
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
          });
          const sp = new THREE.Sprite(mat);
          const age = Math.random();
          sp.position.copy(pos);
          this.group.add(sp);
          particles.push({
            sprite: sp,
            age,
            life: 2.8 + Math.random() * 1.4,
            driftX: (Math.random() - 0.5) * 0.45,
            driftZ: (Math.random() - 0.5) * 0.45,
            rise: 1.3 + Math.random() * 0.6,
          });
        }
        this.smokeEmitters.push({ pos, startSize, endSize, particles });
      }
    }
  }

  _toggleDoor(door, forceOpen = false) {
    const targetOpen = forceOpen ? true : !door.isOpen;
    const groupDoors = door.team
      ? this.doors.filter((d) => d.team === door.team)
      : [door];
    let changed = false;
    for (const d of groupDoors) {
      if (d.isOpen !== targetOpen) changed = true;
      d.isOpen = targetOpen;
      d.targetAngle = targetOpen ? d.openAngle : 0;
      d.autoCloseTimer = targetOpen ? 4.5 : 0;
      d.box.active = !targetOpen;
    }
    if (changed) this.sfx.playDoor(targetOpen);
  }

  _breakExplosive(exp) {
    if (exp.broken) return;
    exp.broken = true;
    exp.group.visible = false;
    exp.box.active = false;
    this.sfx.playShatter();
    this.onToast('已破壞障礙物！');

    // Spawn 20 flying 3D debris chunks
    const mat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      roughness: 0.75,
      metalness: 0.1,
    });
    const geo = new THREE.BoxGeometry(0.24, 0.24, 0.14);
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(
        exp.centerThree.x + (Math.random() - 0.5) * Math.max(0.6, exp.sizeThree.x),
        exp.centerThree.y + (Math.random() - 0.5) * Math.max(0.6, exp.sizeThree.y),
        exp.centerThree.z + (Math.random() - 0.5) * Math.max(0.6, exp.sizeThree.z)
      );
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.group.add(m);
      this.debris.push({
        mesh: m,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          2 + Math.random() * 6,
          (Math.random() - 0.5) * 9
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
        life: 2.2 + Math.random() * 1.0,
      });
    }
  }

  /** Find nearest interactable (door or explosive) in front of camera. */
  findInteractTarget(camera) {
    const camPos = camera.position;
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);

    let best = null;
    let bestScore = Infinity;

    for (const d of this.doors) {
      const toObj = d.centerThree.clone().sub(camPos);
      const dist = toObj.length();
      if (dist > 5.5) continue;
      const align = toObj.normalize().dot(camDir);
      if (align < 0.55) continue;
      const score = dist * (1.5 - align);
      if (score < bestScore) {
        bestScore = score;
        best = { type: 'door', target: d, label: d.isOpen ? '按 [E] 關門' : '按 [E] 開門' };
      }
    }

    for (const ex of this.explosives) {
      if (ex.broken) continue;
      const toObj = ex.centerThree.clone().sub(camPos);
      const dist = toObj.length();
      if (dist > 7.5) continue;
      const align = toObj.normalize().dot(camDir);
      if (align < 0.65) continue;
      const score = dist * (1.5 - align);
      if (score < bestScore) {
        bestScore = score;
        best = { type: 'explosive', target: ex, label: '按 [E] 或左鍵破壞障礙物' };
      }
    }
    return best;
  }

  triggerInteract(camera) {
    const hit = this.findInteractTarget(camera);
    if (!hit) return false;
    if (hit.type === 'door') {
      this._toggleDoor(hit.target);
      return true;
    }
    if (hit.type === 'explosive') {
      this._breakExplosive(hit.target);
      return true;
    }
    return false;
  }

  resetAll() {
    for (const d of this.doors) {
      d.isOpen = false;
      d.targetAngle = 0;
      d.currentAngle = 0;
      d.autoCloseTimer = 0;
      d.group.rotation.y = 0;
      d.box.active = true;
    }
    for (const ex of this.explosives) {
      ex.broken = false;
      ex.group.visible = true;
      ex.box.active = true;
    }
    for (const ob of this.objectives) {
      ob.collected = false;
      ob.group.visible = true;
    }
    this.carriedObjectives = 0;
    this.missionComplete = false;
    this.hp = 100;
    this.ammo = 3;
    this._emitHud();
  }

  _emitHud() {
    if (this.onHudUpdate) {
      this.onHudUpdate({
        hp: this.hp,
        maxHp: this.maxHp,
        ammo: this.ammo,
        maxAmmo: this.maxAmmo,
        carried: this.carriedObjectives,
        total: this.totalObjectives,
        missionComplete: this.missionComplete,
      });
    }
  }

  update(dt, timeSec, playerQ3Pos) {
    // 1. Animate doors
    for (const d of this.doors) {
      if (d.isOpen && d.autoCloseTimer > 0) {
        d.autoCloseTimer -= dt;
        if (d.autoCloseTimer <= 0) {
          this._toggleDoor(d, false);
        }
      }
      const diff = d.targetAngle - d.currentAngle;
      if (Math.abs(diff) > 0.002) {
        d.currentAngle += diff * Math.min(1, dt * d.speed * 2.5);
        d.group.rotation.y = d.currentAngle;
      }
    }

    // 2. Animate objectives & pickup check
    for (const ob of this.objectives) {
      if (ob.collected) continue;
      ob.mesh.rotation.y = timeSec * 1.4;
      ob.mesh.position.y = (ob.baseY || 0) + Math.sin(timeSec * 2.6) * 0.06;

      if (playerQ3Pos) {
        const distQ3 = Math.hypot(
          playerQ3Pos[0] - ob.q3Origin[0],
          playerQ3Pos[1] - ob.q3Origin[1],
          playerQ3Pos[2] - ob.q3Origin[2]
        );
        if (distQ3 < 56) {
          ob.collected = true;
          ob.group.visible = false;
          this.carriedObjectives++;
          this.sfx.playPickup(false);
          this.onToast(`已拾取目標物：${ob.label}！`);
          this._emitHud();
        }
      }
    }

    // 3. Check player inside triggers (stationdoor1, heal, ammo, endgame)
    if (this.supplyCooldown > 0) this.supplyCooldown -= dt;
    if (playerQ3Pos) {
      const px = playerQ3Pos[0], py = playerQ3Pos[1], pz = playerQ3Pos[2];
      for (const tr of this.triggers) {
        const inside =
          px >= tr.minsQ3[0] - 18 && px <= tr.maxsQ3[0] + 18 &&
          py >= tr.minsQ3[1] - 18 && py <= tr.maxsQ3[1] + 18 &&
          pz >= tr.minsQ3[2] - 24 && pz <= tr.maxsQ3[2] + 48;
        if (!inside) continue;

        if (tr.classname === 'trigger_multiple' && tr.target) {
          const matching = this.doors.filter((d) => d.targetname === tr.target || d.team === tr.target);
          for (const d of matching) {
            if (!d.isOpen) this._toggleDoor(d, true);
            else d.autoCloseTimer = 4.0;
          }
        } else if (tr.classname === 'trigger_heal' && this.supplyCooldown <= 0 && this.hp < this.maxHp) {
          this.hp = Math.min(this.maxHp, this.hp + 10);
          this.supplyCooldown = 0.45;
          this.sfx.playSupply(true);
          this._emitHud();
        } else if (tr.classname === 'trigger_ammo' && this.supplyCooldown <= 0 && this.ammo < this.maxAmmo) {
          this.ammo = Math.min(this.maxAmmo, this.ammo + 1);
          this.supplyCooldown = 0.55;
          this.sfx.playSupply(false);
          this._emitHud();
        } else if (tr.classname === 'trigger_flagonly_multiple' && this.carriedObjectives > 0 && !this.missionComplete) {
          this.missionComplete = true;
          this.sfx.playPickup(true);
          this.onToast('任務完成！已成功將目標物送達撤離區！');
          this._emitHud();
        }
      }
    }

    // 4. Animate smoke plumes
    for (const em of this.smokeEmitters) {
      for (const p of em.particles) {
        p.age += dt / p.life;
        if (p.age >= 1) p.age -= 1;
        const t = p.age;
        const size = em.startSize + (em.endSize - em.startSize) * t;
        p.sprite.scale.set(size, size, 1);
        p.sprite.position.set(
          em.pos.x + p.driftX * t * 3.0,
          em.pos.y + p.rise * t * 3.8,
          em.pos.z + p.driftZ * t * 3.0
        );
        p.sprite.material.opacity = Math.sin(t * Math.PI) * 0.48;
      }
    }

    // 5. Animate debris chunks
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.group.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      d.vel.y -= 22 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
    }
  }
}
