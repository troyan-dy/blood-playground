(()=>{var jt=["x","y","z","radius","vx","vy","vz","density","displaced","spin_x","spin_z"];var Yt=["aim_x","aim_z","outlet_x","outlet_y","outlet_z","move_x","move_z","axis_x","axis_y","axis_z","aperture","hit_x","hit_y","hit_z","impact","basin_l","deck_l","runoff_l","overflow_l","flight_l","loft_l","spill_l","active","primary","liquid","rising","rain_pool_l","rain_deck_l","landed_on_deck","clock","seed","eddy_x","eddy_z","eddy_y","spin","basin_error","deck_error","overflow_error","last_ball_y"];var Zt={"pool/jet.blood":`namespace pool

// All control state lives in Wasm memory, alongside the pool and terrace.
// Volumes are in m\xB3 internally. Only counters and the tap rate use litres.
@repr(C)
pub struct Jet {
    pub aim_x: f32 = 0.0
    pub aim_z: f32 = 0.0
    pub outlet_x: f32 = 0.0
    pub outlet_y: f32 = 0.0
    pub outlet_z: f32 = 0.0
    pub move_x: f32 = 0.0
    pub move_z: f32 = 0.0
    pub axis_x: f32 = 0.0
    pub axis_y: f32 = 0.0
    pub axis_z: f32 = 0.0
    pub aperture: f32 = 0.0
    pub hit_x: f32 = 0.0
    pub hit_y: f32 = 0.0
    pub hit_z: f32 = 0.0
    pub impact: f32 = 0.0
    pub basin_l: f32 = 0.0
    pub deck_l: f32 = 0.0
    pub runoff_l: f32 = 0.0
    pub overflow_l: f32 = 0.0
    pub flight_l: f32 = 0.0
    pub loft_l: f32 = 0.0
    pub spill_l: f32 = 0.0
    pub active: f32 = 0.0
    pub primary: f32 = 0.0
    pub liquid: f32 = 0.0
    pub rising: f32 = 0.0
    pub rain_pool_l: f32 = 0.0
    pub rain_deck_l: f32 = 0.0
    pub landed_on_deck: f32 = 0.0
    pub clock: f32 = 0.0
    pub seed: f32 = 0.0
    pub eddy_x: f32 = 0.0
    pub eddy_z: f32 = 0.0
    pub eddy_y: f32 = 0.0
    pub spin: f32 = 0.0
    pub basin_error: f32 = 0.0
    pub deck_error: f32 = 0.0
    pub overflow_error: f32 = 0.0
    pub last_ball_y: f32 = 0.0
}

@export("pool_jet_size")
pub fn jet_size() -> u32 { std.mem.size_of<Jet>().to_u32() }

// Compensated accumulation keeps millilitre impacts visible even after
// several minutes of flow. The skimmer limits the mean rise to 11 cm.
priv fn meter(mut counter: f32, mut error: f32, litres: f32) {
    let corrected = litres - error
    let sum = counter + corrected
    error = (sum - counter) - corrected
    counter = sum
}

priv fn receive(mut f: [f32], mut jet: Jet, x: f32, z: f32, volume: f32) {
    let litres = volume * 1000.0
    let kept = litres.min((4400.0 - jet.basin_l + jet.overflow_l + jet.spill_l).max(0.0))
    meter(mut jet.basin_l, mut jet.basin_error, litres)
    if kept < litres { meter(mut jet.overflow_l, mut jet.overflow_error, litres - kept) }
    displace(mut f, x, z, 0.123, kept * 0.001)
}

// 24-bit deterministic seed, exactly representable in the flat f32 ABI.
priv fn uniform(mut jet: Jet) -> f32 {
    let state = (jet.seed.to_u64() * 1664525 + 1013904223) % 16777216
    jet.seed = state.to_f32()
    jet.seed * (1.0 / 16777216.0)
}

priv fn drop_radius(volume: f32) -> f32 {
    // Solve 4\u03C0r\xB3/3 = V in millimetres. All sources use microlitres to ml.
    let cube = volume * 238732414.6
    let r: f32 = if cube > 65.0 { 8.0 } else { 2.8 }
    for _ in 0..4 { r = (2.0 * r + cube / (r * r)) / 3.0 }
    r * 0.001
}

priv const OUTLET_Y: f32 = 2.45
priv const DOWN: f32 = 4.82
priv const JET_X: f32 = 2.75
priv const JET_Z: f32 = 1.35

// A damped mount follows the target. Water leaves with the *sum* of the
// outlet velocity and its velocity relative to the moving aperture. Limited
// steering partly compensates the translation, like aiming a moving tap.
priv fn aim(mut jet: Jet, x: f32, z: f32) {
    let target_x = x.clamp(-24.7, 24.7)
    let target_z = z.clamp(-19.7, 19.7)
    let drop = OUTLET_Y - deck_height(target_x, target_z)
    let flight = ((DOWN * DOWN + 2.0 * GRAVITY * drop).sqrt() - DOWN) / GRAVITY
    let gx = target_x - JET_X * flight
    let gz = target_z - JET_Z * flight
    if jet.aperture == 0.0 {
        jet.outlet_x = gx
        jet.outlet_y = OUTLET_Y
        jet.outlet_z = gz
        jet.move_x = 0.0
        jet.move_z = 0.0
        jet.axis_x = JET_X
        jet.axis_y = -DOWN
        jet.axis_z = JET_Z
    }
    let dx = gx - jet.outlet_x
    let dz = gz - jet.outlet_z
    let gain = 17.0 / (1.0 + 3.4 * (dx * dx + dz * dz)).sqrt()
    jet.move_x += (dx * gain - jet.move_x) * DT * 31.0
    jet.move_z += (dz * gain - jet.move_z) * DT * 31.0
    jet.outlet_x += jet.move_x * DT
    jet.outlet_z += jet.move_z * DT
    let rx = dx / flight - jet.move_x
    let rz = dz / flight - jet.move_z
    let steer = 0.8 / (1.0 + 0.15 * (rx * rx + rz * rz)).sqrt()
    jet.axis_x += (JET_X + steer * rx - jet.axis_x) * DT * 26.0
    jet.axis_z += (JET_Z + steer * rz - jet.axis_z) * DT * 26.0
    jet.aim_x = jet.outlet_x + (jet.axis_x + jet.move_x) * flight
    jet.aim_z = jet.outlet_z + (jet.axis_z + jet.move_z) * flight
}

// Stratified samples of the *volume* passing a circular orifice in dt.
// Tangential fluctuations and changing axial speed are injected at the
// nozzle only. Nothing here prescribes a trajectory or the position of a hit.
priv fn emit(mut jet: Jet, mut p: [Parcel], first: u64, x: f32, z: f32, rate: f32) -> u64 {
    let open = jet.aperture > 0.0
    let from_x = jet.outlet_x
    let from_z = jet.outlet_z
    let old_vx = jet.move_x + jet.axis_x
    let old_vz = jet.move_z + jet.axis_z
    aim(mut jet, x, z)
    let lateral = (jet.axis_x * jet.axis_x + jet.axis_z * jet.axis_z).sqrt()
    let ax = jet.axis_x / lateral
    let az = jet.axis_z / lateral
    let speed = (DOWN * DOWN + lateral * lateral).sqrt()
    jet.aperture = (rate * 0.001 / (std.f32.PI * speed)).sqrt()
    let litres = rate * DT
    // At low flow the orifice narrows faster than the falling water slows.
    // Increase its sampling density so even the thinnest stream has several
    // layers across its diameter. Parcel size follows flow, never frame rate.
    let ml = 0.50 + rate / 15.0
    let count = std.num.min(CAPACITY - first, std.num.max(1, (litres * 1000.0 / ml + 0.5).to_u64()))
    if count == 0 { return first }
    let volume = litres * 0.001 / count.to_f32()
    let r = drop_radius(volume)
    let eddy_x = uniform(mut jet) - 0.5
    let eddy_z = uniform(mut jet) - 0.5
    let eddy_y = uniform(mut jet) - 0.5
    jet.eddy_x = 0.86 * jet.eddy_x + 0.068 * eddy_x
    jet.eddy_z = 0.86 * jet.eddy_z + 0.068 * eddy_z
    jet.eddy_y = 0.88 * jet.eddy_y + 0.112 * eddy_y
    jet.spin = 0.9 * jet.spin + 0.073 * (uniform(mut jet) - 0.5)
    let phase = std.f32.TAU * uniform(mut jet)
    for i in 0..count {
        let a = phase + 2.39996323 * i.to_f32()
        let radial = ((i.to_f32() + 0.5) / count.to_f32()).sqrt()
        let u = a.cos() * radial
        let v = a.sin() * radial
        // Orthonormal frame of the tilted outlet.
        let rx = az * u + ax * DOWN / speed * v
        let ry = lateral / speed * v
        let rz = -ax * u + az * DOWN / speed * v
        // The outlet sweeps a segment during a tick. Give each parcel its
        // own birth time along it, so a fast flick never prints a row of
        // identical disks spaced by the 180 Hz numerical step.
        let age = 0.75487767 * i.to_f32() + 0.22 * uniform(mut jet)
        let phase_in_tick = age - age.to_u64().to_f32()
        let t = phase_in_tick * DT
        let shear = radial * radial * radial * radial
        let speed_noise = jet.eddy_y - 0.118 * shear + 0.048 * (uniform(mut jet) - 0.5)
        let spread = 0.036 + 0.213 * shear
        let trace: f32 = if open { phase_in_tick } else { 0.0 }
        let flow_x = jet.axis_x + jet.move_x
        let flow_z = jet.axis_z + jet.move_z
        let vx = flow_x + trace * (old_vx - flow_x) + jet.eddy_x + spread * (uniform(mut jet) - 0.5) - rz * jet.spin
        let vy = -DOWN - speed_noise
        let vz = flow_z + trace * (old_vz - flow_z) + jet.eddy_z + spread * (uniform(mut jet) - 0.5) + rx * jet.spin
        let ox = jet.outlet_x + jet.aperture * rx + (from_x - jet.outlet_x) * trace
        let oy = jet.outlet_y + jet.aperture * ry
        let oz = jet.outlet_z + jet.aperture * rz + (from_z - jet.outlet_z) * trace
        p[first + i] = Parcel {
            x: ox + vx * t, y: oy + vy * t - 0.5 * GRAVITY * t * t, z: oz + vz * t
            old_x: ox, old_y: oy, old_z: oz
            radius: r, volume: volume, vx: vx, vy: vy - GRAVITY * t, vz: vz, age: t
        }
    }
    first + count
}

// Emit after integrating the previous batch. Inputs only affect new water.
// Compaction moves both positions of a parcel, so interpolation never joins
// unrelated drops even when the nozzle teleports or closes between ticks.
@export("pool_pour")
pub fn pour(mut f: [f32], mut b: Ball, mut jet: Jet, mut p: [Parcel], mut scratch: [u32],
    mut deck: [f32], x: f32, z: f32, litres_per_second: f32) {
    if f.len() < SIZE || p.len() < CAPACITY || scratch.len() < SCRATCH || deck.len() < DECK_SIZE { return }
    let rate = litres_per_second.clamp(0.0, 40.0)
    jet.impact = 0.0
    jet.landed_on_deck = 0.0
    jet.clock += DT
    if jet.clock >= std.f32.TAU { jet.clock -= std.f32.TAU }
    let count = std.num.min(CAPACITY, jet.active.to_u64())
    if count > 0 {
        predict(mut p, count)
        if jet.liquid > 1.0 { relax(mut p, count, mut scratch) }
        count = collide(mut f, mut b, mut deck, mut jet, mut p, count)
    }
    if b.radius > 0.0 && b.vy < -0.9 {
        let level = pool_surface(f, b.x, b.z)
        if jet.last_ball_y > level && b.y - b.radius <= level {
            count = crown(mut f, mut jet, mut p, count, b.x, b.z, b.radius, -b.vy)
        }
    }
    jet.last_ball_y = b.y - b.radius
    if rate > 0.0 {
        count = emit(mut jet, mut p, count, x, z, rate)
    } else {
        jet.aperture = 0.0
    }
    let primary: u64 = 0
    let liquid: u64 = 0
    let rising: u64 = 0
    let flight: f64 = 0.0
    let loft: f64 = 0.0
    for i in 0..count {
        if p[i].kind == RISING {
            rising += 1
            continue
        }
        if p[i].kind == PRIMARY { primary += 1 }
        if coherent(p[i].kind) { liquid += 1 }
        if from_pool(p[i].kind) { loft += p[i].volume.to_f64() } else { flight += p[i].volume.to_f64() }
    }
    jet.primary = primary.to_f32()
    jet.liquid = liquid.to_f32()
    jet.rising = rising.to_f32()
    jet.active = count.to_f32()
    jet.flight_l = (flight * 1000.0).to_f32()
    jet.loft_l = (loft * 1000.0).to_f32()
}
`,"pool/particles.blood":`namespace pool

// Airborne liquid, in SI units. A parcel's volume is carried all the way to
// its final receiver, including after a ricochet or breakup. The first three
// vec4s are also the instance buffer read by WebGL (no JS particle solver).
@repr(C)
@derive(Copy)
pub struct Parcel {
    pub x: f32 = 0.0
    pub y: f32 = 0.0
    pub z: f32 = 0.0
    pub radius: f32 = 0.0
    pub old_x: f32 = 0.0
    pub old_y: f32 = 0.0
    pub old_z: f32 = 0.0
    pub kind: f32 = 0.0
    pub vx: f32 = 0.0
    pub vy: f32 = 0.0
    pub vz: f32 = 0.0
    pub volume: f32 = 0.0
    pub age: f32 = 0.0
    pub neighbours: f32 = 0.0
    pub near: f32 = 0.0
    pub density: f32 = 0.0
}

priv const PRIMARY: f32 = 0.0
priv const DEFLECTED: f32 = 1.0
priv const SPRAY: f32 = 2.0
priv const LIFTED: f32 = 3.0
priv const SHEET: f32 = 4.0
priv const RAIN: f32 = 5.0
priv const RISING: f32 = 6.0
priv const MIST: f32 = 7.0
priv const CAPACITY: u64 = 40960
// Keep space for a full column even if a series of impacts fills the spray
// budget. If no spray slot is available its mass stays in the receiving layer.
priv const SPRAY_LIMIT: u64 = 25500
priv const HASH: u64 = 32768
priv const PAIRS: u64 = HASH + CAPACITY
priv const SCRATCH: u64 = PAIRS + CAPACITY * 16
// A support length of 1.8 particle spacings (volume^(1/3)). Half of
// 1.8 * (4\u03C0/3)^(1/3) multiplies the sum of the two equivalent radii.
priv const KERNEL: f32 = 1.451

// Detached fine mist and rain have very little interaction in flight.
// The injected core, the impact sheet and the crown are dense liquid.
priv fn coherent(kind: f32) -> bool {
    kind == PRIMARY || kind == LIFTED || kind == SHEET
}

priv fn from_pool(kind: f32) -> bool {
    kind == LIFTED || kind == MIST
}

// A separated ligament no longer represents one spherical drop. Resolve
// it into smaller ballistic drops once its capillary time has elapsed.
// The subgrid split preserves volume and all three momentum components.
// The water's origin follows its children, so lifted pool water is never
// metered again. A full buffer simply keeps the original liquid parcel.
priv fn fragment(mut jet: Jet, mut p: [Parcel], first: u64, d: Parcel) -> u64 {
    if !coherent(d.kind) || d.neighbours > 0.055 || d.volume < 0.00000036 { return first }
    let time2 = 1000.0 * d.radius * d.radius * d.radius / 0.072
    if d.age * d.age < time2 { return first }
    let speed2 = d.vx * d.vx + d.vy * d.vy + d.vz * d.vz
    if d.kind == PRIMARY {
        let weber = 2.0 * d.radius * 1.2 * speed2 / 0.072
        if weber < 12.0 { return first }
    }
    let count = std.num.min(7, 2 + (d.volume * 2500000.0).to_u64())
    let end = first + count
    if end > SPRAY_LIMIT { return first }
    let kind = if from_pool(d.kind) { MIST } else { SPRAY }
    let remaining = d.volume
    let scale = (0.072 / (1000.0 * d.radius)).sqrt() * 1.6
    let mx: f32 = 0.0
    let my: f32 = 0.0
    let mz: f32 = 0.0
    for i in first..end {
        let amount = if i + 1 == end { remaining } else {
            remaining * (0.16 + 1.68 * uniform(mut jet)) / (end - i).to_f32()
        }
        remaining -= amount
        let x = scale * (2.0 * uniform(mut jet) - 1.0)
        let y = scale * (2.0 * uniform(mut jet) - 1.0)
        let z = scale * (2.0 * uniform(mut jet) - 1.0)
        mx += x * amount
        my += y * amount
        mz += z * amount
        p[i] = Parcel {
            x: d.x, y: d.y, z: d.z, radius: drop_radius(amount)
            old_x: d.old_x, old_y: d.old_y, old_z: d.old_z, kind: kind
            vx: x, vy: y, vz: z, volume: amount, age: d.age
        }
    }
    for i in first..end {
        p[i].vx += d.vx - mx / d.volume
        p[i].vy += d.vy - my / d.volume
        p[i].vz += d.vz - mz / d.volume
    }
    end
}

@export("pool_parcel_size")
pub fn parcel_size() -> u32 { std.mem.size_of<Parcel>().to_u32() }

@export("pool_capacity")
pub fn capacity() -> u32 { CAPACITY.to_u32() }

@export("pool_scratch")
pub fn scratch_size() -> u32 { SCRATCH.to_u32() }

// A compact cell list for a moving jet. Only a small fraction of a 50 m
// terrace is occupied. Bucket collisions cost distance tests, never force
// contributions. A pair is visited exactly once, on insertion of the latter.
priv fn neighbourhood(mut p: [Parcel], count: u64, mut table: [u32]) -> u64 {
    for h in 0..HASH { table[h] = 0 }
    let max_radius: f32 = 0.0
    for i in 0..count {
        if coherent(p[i].kind) { max_radius = max_radius.max(p[i].radius) }
    }
    let cell_size = 2.0 * KERNEL * max_radius
    let end = PAIRS
    for i in 0..count {
        if !coherent(p[i].kind) { continue }
        let x = p[i].x
        let y = p[i].y
        let z = p[i].z
        let ix = ((x + 64.0) / cell_size).to_u64()
        let iy = ((y + 64.0) / cell_size).to_u64()
        let iz = ((z + 64.0) / cell_size).to_u64()
        let key = ix + iy * 73 + iz * 3001 + (if p[i].kind == PRIMARY { 0 } else { HASH / 2 })
        let rho: f32 = 0.0
        let near: f32 = 0.0
        let links: u64 = 0
        for dz in 0..3 {
            let row = key + 3 * HASH - 3075 + dz * 3001
            for dy in 0..3 {
                let col = row + dy * 73
                for cell in col..col + 3 {
                    let head = table[cell % HASH]
                    while head > 0 && links < 48 && end < SCRATCH {
                        let j = head.to_u64() - 1
                        head = table[HASH + j]
                        let dx = x - p[j].x
                        let dyj = y - p[j].y
                        let dzj = z - p[j].z
                        let rr = dx * dx + dyj * dyj + dzj * dzj
                        let h = KERNEL * (p[i].radius + p[j].radius)
                        if rr >= h * h || rr <= 0.0000000001 { continue }
                        let w = 1.0 - rr.sqrt() / h
                        let w2 = w * w
                        rho += w2
                        near += w * w2
                        p[j].density += w2
                        p[j].near += w * w2
                        table[end] = (i * 65536 + j).to_u32()
                        end += 1
                        links += 1
                    }
                }
            }
        }
        p[i].density = rho
        p[i].near = near
        table[HASH + i] = table[key % HASH]
        table[key % HASH] = (i + 1).to_u32()
    }
    end
}

// One symmetric double-density relaxation pass (Clavet et al., 2005,
// without elastic springs). The near pressure prevents clumping. A small
// tensile branch allows a free rim to hold together and tear into ligaments.
// Units below are velocity increments: the displacement is dt * delta-v.
priv fn relax(mut p: [Parcel], count: u64, mut table: [u32]) {
    let end = neighbourhood(mut p, count, mut table)
    for i in 0..count {
        if !coherent(p[i].kind) { continue }
        let rho = p[i].density
        p[i].neighbours = rho
        p[i].density = (0.13 * (rho - 1.93)).clamp(-0.035, 0.17)
        p[i].near = (0.124 * p[i].near).min(0.32)
    }
    for k in PAIRS..end {
        let pair = table[k].to_u64()
        let i = pair / 65536
        let j = pair % 65536
        let dx = p[i].x - p[j].x
        let dy = p[i].y - p[j].y
        let dz = p[i].z - p[j].z
        let r = (dx * dx + dy * dy + dz * dz).sqrt()
        let w = 1.0 - r / (KERNEL * (p[i].radius + p[j].radius))
        let stress = p[i].density + p[j].density + w * (p[i].near + p[j].near)
        let viscosity = 0.084 * w * w
        let push = w * stress / r
        let ux = dx * push + viscosity * (p[j].vx - p[i].vx)
        let uy = dy * push + viscosity * (p[j].vy - p[i].vy)
        let uz = dz * push + viscosity * (p[j].vz - p[i].vz)
        let a = p[j].volume / (p[i].volume + p[j].volume)
        let b = 1.0 - a
        p[i].vx += a * ux
        p[i].vy += a * uy
        p[i].vz += a * uz
        p[j].vx -= b * ux
        p[j].vy -= b * uy
        p[j].vz -= b * uz
    }
    for i in 0..count {
        if !coherent(p[i].kind) { continue }
        p[i].x = p[i].old_x + DT * p[i].vx
        p[i].y = p[i].old_y + DT * (p[i].vy + 0.5 * GRAVITY * DT)
        p[i].z = p[i].old_z + DT * p[i].vz
    }
}

// Predict a ballistic step. Exposed drops see quadratic air resistance,
// a dense column shields its interior from most of the entrained air.
priv fn predict(mut p: [Parcel], count: u64) {
    for i in 0..count {
        let parcel = p[i]
        let speed = (parcel.vx * parcel.vx + parcel.vy * parcel.vy + parcel.vz * parcel.vz).sqrt()
        let shelter = if coherent(parcel.kind) { 0.15 / (1.0 + parcel.neighbours * 8.0) } else { 1.0 }
        // 3 Cd rho_air / (8 rho_water * r), Cd ~ 0.47.
        let drag = 1.0 / (1.0 + 0.000212 * shelter * speed * DT / parcel.radius)
        p[i].vx = parcel.vx * drag
        p[i].vy = parcel.vy * drag - GRAVITY * DT
        p[i].vz = parcel.vz * drag
        p[i].old_x = parcel.x
        p[i].old_y = parcel.y
        p[i].old_z = parcel.z
        p[i].x = parcel.x + p[i].vx * DT
        p[i].y = parcel.y + (p[i].vy + 0.5 * GRAVITY * DT) * DT
        p[i].z = parcel.z + p[i].vz * DT
        p[i].age += DT
    }
}
`,"pool/impact.blood":`namespace pool

// Collision with a moving sphere. Redirect the relative normal velocity,
// retain a sliding sheet along the surface, and send the opposite impulse
// into the ball. A deflected parcel is still in flight, not in the pool.
priv fn deflect(mut d: Parcel, mut b: Ball) -> bool {
    let x = d.x - b.x
    let y = d.y - b.y
    let z = d.z - b.z
    let rr = x * x + y * y + z * z
    let radius = b.radius + d.radius
    if b.radius <= 0.0 || rr >= radius * radius || rr <= 0.0000001 { return false }
    let distance = rr.sqrt()
    let nx = x / distance
    let ny = y / distance
    let nz = z / distance
    let rx = d.vx - b.vx
    let ry = d.vy - b.vy
    let rz = d.vz - b.vz
    let normal = (nx * rx + ny * ry + nz * rz).min(0.0)
    let mass_ratio = d.volume / (b.density * submerged(b.radius, 2.0 * b.radius))
    let scale = 1.0 / (1.0 + mass_ratio)
    // Tangential drag must go to zero at grazing incidence. Otherwise
    // water that has already hit the ball can get stuck on top of it.
    let friction = (-0.041 * normal).min(0.3)
    let bounce = (1.18 - friction) * normal
    let ix = scale * (friction * rx + bounce * nx)
    let iy = scale * (friction * ry + bounce * ny)
    let iz = scale * (friction * rz + bounce * nz)
    b.vx += ix * mass_ratio
    b.vy += iy * mass_ratio
    b.vz += iz * mass_ratio
    d.vx -= ix
    d.vy -= iy
    d.vz -= iz
    d.x = b.x + nx * radius
    d.y = b.y + ny * radius
    d.z = b.z + nz * radius
    if d.kind == PRIMARY {
        d.kind = DEFLECTED
        d.neighbours = 0.0
    }
    true
}

priv fn eject(x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, volume: f32, kind: f32) -> Parcel {
    let r = drop_radius(volume)
    let start = y + r
    Parcel {
        x: x, y: start, z: z, radius: r
        old_x: x, old_y: start, old_z: z, kind: kind
        vx: vx, vy: vy, vz: vz, volume: volume
    }
}

// Subgrid impact model. Split, don't duplicate, the incident volume.
// The sheet takes a fraction of the incoming kinetic energy. A small fast
// fraction leaves as spray, while most ejecta land close to the impact.
// Azimuth is biased outwards relative to the local jet footprint.
priv fn bounce(mut jet: Jet, mut p: [Parcel], index: u64, d: Parcel, height: f32, solid: bool) -> f32 {
    let speed = (-d.vy).clamp(0.0, 12.0)
    if index >= SPRAY_LIMIT || speed < 1.25 { return 0.0 }
    let split = uniform(mut jet)
    if split < 0.59 { return 0.0 }
    let fine = split > 0.76
    let fraction: f32 = if fine { 0.018 + 0.059 * uniform(mut jet) } else { 0.105 + 0.16 * uniform(mut jet) }
    let volume = d.volume * fraction
    let a = std.f32.TAU * uniform(mut jet)
    let dx = (d.x - jet.hit_x).clamp(-0.06, 0.06) + a.cos() * 0.035
    let dz = (d.z - jet.hit_z).clamp(-0.06, 0.06) + a.sin() * 0.035
    let norm = (dx * dx + dz * dz + 0.000001).sqrt()
    let u = dx / norm
    let v = dz / norm
    let scatter = uniform(mut jet)
    let radial = speed * (0.077 + 0.235 * scatter) * (if solid { 1.15 } else { 0.79 })
    let loft = uniform(mut jet)
    let up = speed * (0.073 + loft * loft * (if fine { 0.373 } else { 0.188 }))
    let jump: f32 = if solid { 0.74 } else { 1.05 }
    let ox = d.x + u * 0.018
    let oz = d.z + v * 0.018
    // Keep the birth point on the impact side of a step. A droplet can
    // subsequently clear the lip, but cannot start inside solid stone.
    let obstacle = deck_height(ox, oz)
    if obstacle > 0.0 && obstacle > height {
        ox = d.x
        oz = d.z
    }
    p[index] = eject(ox, height, oz,
        d.vx * 0.28 + u * radial, up * jump, d.vz * 0.28 + v * radial, volume, SPRAY)
    volume
}

// A plunging jet entrains water from the crater wall. A hard surface
// instead redirects some of the incident flow. Give the crown a finite
// thickness and let its neighbours exchange momentum and break apart.
priv fn redirect(mut f: [f32], mut jet: Jet, mut p: [Parcel], index: u64,
    d: Parcel, surface: f32, solid: bool) -> f32 {
    let speed = (-d.vy).clamp(0.0, 12.0)
    if index >= SPRAY_LIMIT || speed < 3.0 { return 0.0 }
    let dx = d.x - jet.hit_x
    let dz = d.z - jet.hit_z
    let spread = 0.012 + jet.aperture * 0.29
    let seed = uniform(mut jet) * std.f32.TAU
    let x = dx + seed.cos() * spread
    let z = dz + seed.sin() * spread
    let mag = (x * x + z * z + 0.0000001).sqrt()
    let u = x / mag
    let v = z / mag
    // Pressure varies coherently across each lobe, so narrow liquid
    // tongues emerge instead of an isotropic cloud of independent dots.
    let a = (4.7 * u + 2.8 * v + 17.0 * jet.clock).sin()
    let b = (8.4 * v - 4.1 * u - 31.0 * jet.clock).cos()
    let energy = 0.90 + 0.21 * a + 0.16 * b + 0.12 * uniform(mut jet)
    let r = if solid { 0.017 } else { 0.041 }
    let ox = d.x + u * r
    let oz = d.z + v * r
    if deck_height(ox, oz) != deck_height(d.x, d.z) { return 0.0 }
    let normal = speed * energy * (if solid { 0.114 } else { 0.182 })
    let lateral = speed * (if solid { 0.204 } else { 0.085 }) * (0.84 + 0.42 * uniform(mut jet))
    let vx = lateral * u + 0.167 * d.vx
    let vz = lateral * v + 0.167 * d.vz
    if solid {
        let part = d.volume * 0.385
        p[index] = eject(ox, surface, oz, vx, normal, vz, part, SHEET)
        return part
    }
    let part = d.volume * (0.78 + 0.044 * speed)
    let y = pool_surface(f, ox, oz)
    p[index] = eject(ox, y, oz, vx, normal, vz, part, LIFTED)
    displace(mut f, ox, oz, 0.134, -part)
    -part
}

// A pressure impulse creates a hollow and raised rim without adding mass.
// Deposited water is accounted for separately, once, at the actual contact.
priv fn land(mut f: [f32], mut deck: [f32], mut jet: Jet, d: Parcel, volume: f32, solid: bool) {
    let speed = (-d.vy).clamp(0.0, 14.0)
    let x = d.x
    let z = d.z
    if solid {
        jet.landed_on_deck = 1.0
        if from_pool(d.kind) {
            jet.spill_l += volume * 1000.0
        } else {
            meter(mut jet.deck_l, mut jet.deck_error, volume * 1000.0)
            if d.kind == RAIN { jet.rain_deck_l += volume * 1000.0 }
        }
        deposit(mut deck, x, z, volume, d.vx, d.vz, speed)
        return
    }
    if from_pool(d.kind) {
        displace(mut f, x, z, 0.086, volume)
    } else {
        receive(mut f, mut jet, x, z, volume)
    }
    if d.kind == RAIN {
        jet.rain_pool_l += volume * 1000.0
        rain_contact(mut f, x, z, speed, volume)
        return
    }
    let impulse = d.volume * speed * 0.82
    let width: f32 = if d.kind >= SPRAY { 0.081 } else { 0.151 }
    displace(mut f, x, z, width, -impulse)
    let rim_x = (x + d.vx * 0.015).clamp(-4.0, 4.0)
    let rim_z = (z + d.vz * 0.015).clamp(-2.5, 2.5)
    displace(mut f, rim_x, rim_z, width * 2.4, impulse)
    agitate(mut f, x, z, d.volume, d.vx, d.vz, speed)
}

// Low secondary drops cannot travel through a vertical face and reappear
// on top of the coping. Only a drop that clears the edge can cross it.
priv fn curb(mut d: Parcel) {
    if d.y >= 0.212 || d.old_y >= 0.212 { return }
    if d.old_x.abs() < 4.0 && d.old_z.abs() < 2.5 {
        if d.x.abs() >= 4.0 {
            d.x = d.x.clamp(-3.998, 3.998)
            d.vx *= -0.22
        }
        if d.z.abs() >= 2.5 {
            d.z = d.z.clamp(-2.498, 2.498)
            d.vz *= -0.22
        }
    } else if d.x.abs() < 4.375 && d.z.abs() < 2.875 {
        if d.old_x.abs() >= 4.375 {
            d.x = if d.old_x > 0.0 { 4.376 } else { -4.376 }
            d.vx *= -0.22
        }
        if d.old_z.abs() >= 2.875 {
            d.z = if d.old_z > 0.0 { 2.876 } else { -2.876 }
            d.vz *= -0.22
        }
    }
}

priv fn collide(mut f: [f32], mut b: Ball, mut deck: [f32], mut jet: Jet,
    mut p: [Parcel], count: u64) -> u64 {
    let write: u64 = 0
    let end = count
    for i in 0..count {
        let d = p[i]
        if d.kind == RISING {
            // The submerged part of a splash still belongs to the pool.
            // Only a parcel that actually breaches the moving surface
            // transfers its mass out of the shallow-water grid.
            if d.vy <= 0.0 || deck_height(d.x, d.z) > 0.0 { continue }
            let level = pool_surface(f, d.x, d.z)
            if d.y < level {
                p[write] = d
                write += 1
                continue
            }
            d.kind = LIFTED
            d.age = 0.0
            d.y = level + d.radius
            d.old_y = level
            displace(mut f, d.x, d.z, 0.091, -d.volume)
            p[write] = d
            write += 1
            continue
        }
        if b.radius > 0.0 && d.y > -0.3 {
            let _ = deflect(mut d, mut b)
        }
        if d.y < 0.6 {
            curb(mut d)
            // Classify *after* resolving contact: a ball at the wall can
            // redirect part of the stream onto the coping in this step.
            d.x = d.x.clamp(-24.97, 24.97)
            d.z = d.z.clamp(-19.97, 19.97)
            let floor = deck_height(d.x, d.z)
            let solid = floor > 0.0
            let surface = if solid { floor + film_at(deck, d.x, d.z) } else { pool_surface(f, d.x, d.z) }
            if d.y <= surface + d.radius {
                let shed: f32 = 0.0
                if d.kind < SPRAY {
                    jet.impact += d.volume * 1000.0 / DT
                    if (d.x - jet.hit_x).abs() + (d.z - jet.hit_z).abs() > 0.24 {
                        jet.hit_x = d.x
                        jet.hit_z = d.z
                    }
                    jet.hit_x += (d.x - jet.hit_x) * 0.042
                    jet.hit_z += (d.z - jet.hit_z) * 0.042
                    jet.hit_y = surface
                    shed = bounce(mut jet, mut p, end, d, surface, solid)
                    if shed > 0.0 { end += 1 }
                    let part = redirect(mut f, mut jet, mut p, end, d, surface, solid)
                    if part != 0.0 {
                        end += 1
                        shed += part.max(0.0)
                    }
                }
                land(mut f, mut deck, mut jet, d, d.volume - shed, solid)
                continue
            }
        }
        let next = fragment(mut jet, mut p, end, d)
        if next > end {
            end = next
            continue
        }
        p[write] = d
        write += 1
    }
    // Newly ejected water is left at its origin until the next fixed step.
    for i in count..end {
        p[write] = p[i]
        write += 1
    }
    write
}

// The impulse accelerates a shell of water at different immersion depths.
// Faster tips breach first. Slower parcels rise behind them or stay submerged.
priv fn crown(mut f: [f32], mut jet: Jet, mut p: [Parcel], first: u64,
    x: f32, z: f32, radius: f32, speed: f32) -> u64 {
    if first >= SPRAY_LIMIT { return first }
    let count = std.num.min(SPRAY_LIMIT - first, (radius * speed * 4050.0).to_u64())
    let phase = std.f32.TAU * uniform(mut jet)
    for i in 0..count {
        let a = i.to_f32() * 2.39996323
        let u = a.cos()
        let v = a.sin()
        let lobe = 0.77 + 0.16 * (a * 7.0 + phase).sin() + 0.11 * (a * 11.0).cos()
        let band = uniform(mut jet)
        let r = radius * (0.97 + 0.1 * band + 0.066 * (3.0 * a + phase).sin())
        let ox = (x + u * r).clamp(-3.997, 3.997)
        let oz = (z + v * r).clamp(-2.497, 2.497)
        let y = pool_surface(f, ox, oz) - radius * (0.52 * (1.0 - band) + 0.018 * uniform(mut jet))
        let radial = speed * (0.19 + 0.095 * (a * 4.0 - phase).cos() + 0.05 * uniform(mut jet))
        let w = uniform(mut jet)
        let volume = 0.0000012 + 0.0000011 * w * w
        let vy = speed * lobe * (0.62 + 0.36 * band + 0.15 * uniform(mut jet))
        p[first + i] = eject(ox, y, oz, u * radial, vy, v * radial, volume, RISING)
    }
    jet.rising += count.to_f32()
    first + count
}

@export("pool_splash")
pub fn splash(mut f: [f32], mut jet: Jet, mut p: [Parcel], x: f32, z: f32, radius: f32, strength: f32) {
    if f.len() < SIZE || p.len() < CAPACITY { return }
    let r = radius.clamp(0.065, 0.65)
    let cx = x.clamp(-4.0, 4.0)
    let cz = z.clamp(-2.5, 2.5)
    let speed = (2.0 * GRAVITY * strength.abs().min(0.45) * 2.8).sqrt()
    poke(mut f, cx, cz, r, strength)
    let count = crown(mut f, mut jet, mut p, jet.active.to_u64(), cx, cz, r * 0.7, speed)
    jet.active = count.to_f32()
}

// Falling rain has its own mass and flight time. It does not excite the
// free surface or wet a plank until it actually arrives there.
@export("pool_rain")
pub fn rain(mut jet: Jet, mut p: [Parcel], wind: f32) {
    let first = jet.active.to_u64()
    if p.len() < CAPACITY || first + 3 >= SPRAY_LIMIT { return }
    for i in first..first + 3 {
        let x = 11.6 * (uniform(mut jet) - 0.5)
        let z = 8.0 * (uniform(mut jet) - 0.5)
        let r = 0.00115 + 0.00143 * uniform(mut jet)
        let volume = 4.0 * std.f32.PI / 3.0 * r * r * r
        let drift = (0.7 + 0.6 * uniform(mut jet)) * wind.clamp(0.0, 1.0)
        p[i] = eject(x, 3.2, z, drift, -4.1 - 1770.0 * r, drift * 0.46, volume, RAIN)
        jet.flight_l += volume * 1000.0
    }
    jet.active = (first + 3).to_f32()
}
`,"pool/deck.blood":`namespace pool

// 50 x 40 m terrace. The first two planes go straight to the GPU: bulk
// water depth in metres and the slower drying stain left behind it. The
// solver visits 16 x 16 tiles touched by water, including isolated drops.
priv const DECK_W: u64 = 1200
priv const DECK_H: u64 = 960
priv const DECK: u64 = DECK_W * DECK_H
priv const DECK_DX: f32 = 1.0 / 24.0
priv const AREA: f32 = DECK_DX * DECK_DX
priv const TILE: u64 = 16
priv const TILES_X: u64 = DECK_W / TILE
priv const TILES: u64 = TILES_X * (DECK_H / TILE)
priv const STAIN: u64 = DECK
priv const MX: u64 = 2 * DECK
priv const MZ: u64 = 3 * DECK
priv const BED: u64 = 4 * DECK
priv const DH: u64 = 5 * DECK
priv const DMX: u64 = 6 * DECK
priv const DMZ: u64 = 7 * DECK
priv const ACTIVE: u64 = 8 * DECK
priv const LOST: u64 = ACTIVE + TILES
priv const RUNOFF_ERROR: u64 = LOST + 2
priv const DECK_SIZE: u64 = LOST + 3

@export("pool_deck_width")
pub fn deck_width() -> u32 { DECK_W.to_u32() }

@export("pool_deck_cells")
pub fn deck_cells() -> u32 { DECK.to_u32() }

@export("pool_deck_size")
pub fn deck_size() -> u32 { DECK_SIZE.to_u32() }

@export("pool_deck_tile")
pub fn tile_width() -> u32 { TILE.to_u32() }

@export("pool_deck_active")
pub fn active_tiles() -> u32 { ACTIVE.to_u32() }

// Cumulative cubic metres lost to joints, absorption and evaporation.
@export("pool_seepage")
pub fn seepage(deck: [f32]) -> f32 {
    if deck.len() < DECK_SIZE { return 0.0 }
    deck[LOST]
}

priv fn deck_height(x: f32, z: f32) -> f32 {
    if x.abs() < 4.0 && z.abs() < 2.5 { return 0.0 }
    if x.abs() < 4.375 && z.abs() < 2.875 { 0.212 } else { 0.147 }
}

priv fn film_at(deck: [f32], x: f32, z: f32) -> f32 {
    // At a step sample the closest cell centre on the struck surface.
    // A millimetre from the edge, a wet board must not lift a dry coping.
    let ax = x.abs()
    let az = z.abs()
    let half = DECK_DX * 0.5
    if ax < 4.0 && az < 2.5 { return 0.0 }
    if ax < 4.375 && az < 2.875 {
        ax = ax.min(4.375 - half)
        az = az.min(2.875 - half)
        if ax >= 4.0 { ax = ax.max(4.0 + half) }
        if az >= 2.5 { az = az.max(2.5 + half) }
    } else {
        if ax >= 4.375 { ax = ax.max(4.375 + half) }
        if az >= 2.875 { az = az.max(2.875 + half) }
    }
    let cx = if x < 0.0 { 25.0 - ax } else { 25.0 + ax }
    let cz = if z < 0.0 { 20.0 - az } else { 20.0 + az }
    layer_height(deck, 0, DECK_W, DECK_H, cx / DECK_DX - 0.5, cz / DECK_DX - 0.5)
}

priv fn tile_of(k: u64) -> u64 {
    ACTIVE + (k / DECK_W / TILE) * TILES_X + (k % DECK_W) / TILE
}

priv fn tile_origin(tile: u64) -> u64 {
    ((tile / TILES_X) * DECK_W + tile % TILES_X) * TILE
}

// Cache the local hydraulic elevation. The boards have transverse camber,
// a gentle fall away from the pool and millimetre-scale unevenness.
// A negative bed is an open edge draining into the basin.
priv fn bed_at(mut deck: [f32], k: u64) -> f32 {
    if deck[BED + k] != 0.0 { return deck[BED + k] }
    let x = ((k % DECK_W).to_f32() + 0.5) * DECK_DX - 25.0
    let z = ((k / DECK_W).to_f32() + 0.5) * DECK_DX - 20.0
    let height = deck_height(x, z)
    let bed = if height == 0.0 { -1.0 } else if height > 0.2 { height } else {
        let fall = (x.abs() - 4.375).max(z.abs() - 2.875).min(5.0)
        let warp = 0.0012 * (1.7 * x + 2.4 * z).sin() + 0.0007 * (3.4 * x - 5.3 * z).sin()
        // Offset by exactly 200 boards to floor negative coordinates as well.
        let board = ((z + 30.25) / 0.15125).to_u64().to_f32()
        let tilt = 0.0016 * (board * 13.41 + 0.83 * x).sin() + 0.00048 * (7.5 * x + board * 6.1).sin()
        let seam = (std.f32.TAU * z / 0.15125).cos()
        height - 0.008 * fall + warp + tilt - 0.00135 * seam - 0.00078 * seam.max(0.0)
    }
    deck[BED + k] = bed
    bed
}

// Deposit the incoming momentum and redirect part of the normal impulse
// into the thin radial sheet. Normalise over just the struck material so
// hitting the lip does not teleport water through the stone.
priv fn deposit(mut deck: [f32], x: f32, z: f32, volume: f32, vx: f32, vz: f32, speed: f32) {
    if volume <= 0.0 || deck.len() < DECK_SIZE { return }
    let floor = deck_height(x, z)
    if floor == 0.0 { return }
    let cx = ((x + 25.0) / DECK_DX - 0.5).clamp(0.0, DECK_W.to_f32() - 1.0)
    let cz = ((z + 20.0) / DECK_DX - 0.5).clamp(0.0, DECK_H.to_f32() - 1.0)
    let radial = (speed.abs() * 0.39).min(3.2)
    // Sub-millilitre droplets land on one or two cells. The fast core
    // redistributes its momentum over a wider contact patch.
    let mist = volume < 0.00000025 || (volume < 0.000001 && speed.abs() < 5.0)
    let r = if mist { 0.84 + 0.08 * radial } else { 1.06 + 0.42 * radial }
    let x0 = (cx - r).to_u64()
    let x1 = std.num.min(DECK_W, (cx + r + 1.0).to_u64())
    let z0 = (cz - r).to_u64()
    let z1 = std.num.min(DECK_H, (cz + r + 1.0).to_u64())
    let sum: f32 = 0.0
    for j in z0..z1 {
        for i in x0..x1 {
            let dx = i.to_f32() - cx
            let dz = j.to_f32() - cz
            let w = r * r - (dx * dx + dz * dz)
            if w <= 0.0 { continue }
            let bed = bed_at(mut deck, j * DECK_W + i)
            if bed > 0.0 && (bed > 0.2) == (floor > 0.2) { sum += w * w }
        }
    }
    if sum == 0.0 { return }
    let scale = volume / (sum * AREA)
    for j in z0..z1 {
        for i in x0..x1 {
            let dx = i.to_f32() - cx
            let dz = j.to_f32() - cz
            let d2 = dx * dx + dz * dz
            let w = r * r - d2
            let k = j * DECK_W + i
            let bed = deck[BED + k]
            if w <= 0.0 || bed <= 0.0 || (bed > 0.2) != (floor > 0.2) { continue }
            let h = w * w * scale
            let kick = radial / (d2 + 0.16).sqrt()
            deck[k] += h
            deck[MX + k] += h * (0.74 * vx + kick * dx).clamp(-3.2, 3.2)
            deck[MZ + k] += h * (0.74 * vz + kick * dz).clamp(-3.2, 3.2)
            deck[tile_of(k)] = 2.0
        }
    }
}

priv fn wet(mut deck: [f32], x: f32, z: f32, volume: f32) {
    deposit(mut deck, x, z, volume, 0.0, 0.0, 0.0)
}

// Local Lax-Friedrichs flux with hydrostatic reconstruction at a bed step.
// h, hu and hv are cell averages. The paired pressure terms include the
// bed reaction so a horizontal free surface can rest on uneven boards.
// The maximum wave speed keeps 2 * dt/dx * s < 1 and outgoing depth
// nonnegative even for an isolated cell next to a dry board.
priv fn transfer(mut deck: [f32], a: u64, b: u64, along_x: bool) {
    let ha = deck[a]
    let hb = deck[b]
    let za = bed_at(mut deck, a)
    let zb = bed_at(mut deck, b)
    let top = za.max(zb)
    // A sub-millimetre contact head pins the front on a dry surface.
    // Previously wetted boards offer less resistance to a new wave.
    if hb == 0.0 && zb > 0.0 { top += 0.00062 * (1.0 - deck[STAIN + b]) }
    if ha == 0.0 && za > 0.0 { top += 0.00062 * (1.0 - deck[STAIN + a]) }
    let left = (ha - (top - za)).max(0.0)
    let right = (hb - (top - zb)).max(0.0)
    if left + right <= 0.0 { return }
    let ia = 1.0 / ha.max(0.000001)
    let ib = 1.0 / hb.max(0.000001)
    let ax = deck[MX + a] * ia
    let az = deck[MZ + a] * ia
    let bx = deck[MX + b] * ib
    let bz = deck[MZ + b] * ib
    let ua = if along_x { ax } else { az }
    let ub = if along_x { bx } else { bz }
    let speed = (ua.abs() + (GRAVITY * left).sqrt()).max(ub.abs() + (GRAVITY * right).sqrt()).min(3.7)
    let lambda = DT / DECK_DX
    let from_a = 0.5 * lambda * (speed + ua) * left
    let from_b = 0.5 * lambda * (speed - ub) * right
    let flow = from_a - from_b
    let pressure = 0.25 * lambda * GRAVITY * (left * left - right * right)
    let px = from_a * ax - from_b * bx
    let pz = from_a * az - from_b * bz
    deck[DH + a] -= flow
    deck[DH + b] += flow
    deck[DMX + a] -= px
    deck[DMX + b] += px
    deck[DMZ + a] -= pz
    deck[DMZ + b] += pz
    let normal = if along_x { DMX } else { DMZ }
    deck[normal + a] += pressure
    deck[normal + b] += pressure
    if ha == 0.0 && flow < 0.0 { deck[tile_of(a)] = 2.0 }
    if hb == 0.0 && flow > 0.0 { deck[tile_of(b)] = 2.0 }
}

priv fn sheet_fluxes(mut deck: [f32]) {
    for tile in 0..TILES {
        if deck[ACTIVE + tile] != 2.0 { continue }
        let start = tile_origin(tile)
        for row in 0..TILE {
            let first = start + row * DECK_W
            for k in first..first + TILE {
                if deck[k] <= 0.0 { continue }
                // Visit each wet/wet face only from its lesser index. Include
                // upstream dry neighbours even when their tile is asleep.
                let col = k % DECK_W
                if col > 0 && deck[k - 1] == 0.0 { transfer(mut deck, k - 1, k, true) }
                if col + 1 < DECK_W { transfer(mut deck, k, k + 1, true) }
                if k >= DECK_W && deck[k - DECK_W] == 0.0 { transfer(mut deck, k - DECK_W, k, false) }
                if k + DECK_W < DECK { transfer(mut deck, k, k + DECK_W, false) }
            }
        }
    }
}

priv fn advance_sheet(mut deck: [f32], mut f: [f32], mut jet: Jet) -> f32 {
    sheet_fluxes(mut deck)
    let lost: f64 = 0.0
    let runoff: f64 = 0.0
    let retained: f64 = 0.0
    let drying = false
    for tile in 0..TILES {
        if deck[ACTIVE + tile] == 0.0 { continue }
        let start = tile_origin(tile)
        let state: f32 = 0.0
        for row in 0..TILE {
            let first = start + row * DECK_W
            if deck[ACTIVE + tile] == 1.0 {
                for k in first..first + TILE {
                    let stain = (deck[STAIN + k] - DT * 0.045).max(0.0)
                    deck[STAIN + k] = stain
                    if stain > 0.0 {
                        state = 1.0
                        drying = true
                    }
                }
                continue
            }
            let z = ((first / DECK_W).to_f32() + 0.5) * DECK_DX - 20.0
            let joint = (std.f32.TAU * z / 0.15125).cos().max(0.0)
            let grain = 0.5 + 0.5 * (z * 11.1 + (z * 33.77).sin()).cos()
            for k in first..first + TILE {
                // A tile hit by a single raindrop is mostly untouched.
                if deck[k] == 0.0 && deck[DH + k] == 0.0 && deck[STAIN + k] == 0.0 { continue }
                let h = (deck[k] + deck[DH + k]).max(0.0)
                let stain = (deck[STAIN + k] - DT * 0.045).max(0.0)
                if h > 0.0 && deck[BED + k] < 0.0 {
                    let x = ((k % DECK_W).to_f32() + 0.5) * DECK_DX - 25.0
                    // Across the inner lip, turn the fall into an impulse
                    // at the receiving cell. Only receive() transfers mass.
                    if h > 0.00006 {
                        let fall = (0.212 - pool_surface(f, x, z)).max(0.0)
                        let speed = (2.0 * GRAVITY * fall).sqrt()
                        agitate(mut f, x, z, h * AREA, deck[DMX + k] / h, deck[DMZ + k] / h, speed)
                    }
                    receive(mut f, mut jet, x, z, h * AREA)
                    runoff += (h * AREA).to_f64()
                    deck[k] = 0.0
                    deck[MX + k] = 0.0
                    deck[MZ + k] = 0.0
                } else if h > 0.0 {
                    let wood = deck[BED + k] < 0.2
                    let drain_rate = if wood { 0.022 + 0.29 * joint } else { 0.002 }
                    let next = h - DT * (0.000021 + drain_rate * h)
                    if next < 0.000001 { next = 0.0 }
                    lost += (h - next).to_f64()
                    retained += next.to_f64()
                    // Laminar drag dominates the thin leading edge. Form
                    // drag in the grain is larger across than along a plank.
                    let mx = deck[MX + k] + deck[DMX + k]
                    let mz = deck[MZ + k] + deck[DMZ + k]
                    let inv = 1.0 / h.max(0.00001)
                    let rough = if wood { 0.002 + 0.0035 * grain - 0.0008 * joint } else { 0.0024 }
                    let fluid = 1.0 + DT * 0.000003 * inv * inv
                    let drag = DT * rough * (mx * mx + mz * mz).sqrt() * inv * inv
                    let transverse = if wood { 3.6 + 4.1 * joint } else { 1.0 }
                    deck[MX + k] = next * (mx * inv / (fluid + drag)).clamp(-3.2, 3.2)
                    deck[MZ + k] = next * (mz * inv / (fluid + drag * transverse)).clamp(-3.2, 3.2)
                    deck[k] = next
                    stain = stain.max((h * 12000.0).min(1.0))
                    if next > 0.0 { state = 2.0 }
                }
                deck[DH + k] = 0.0
                deck[DMX + k] = 0.0
                deck[DMZ + k] = 0.0
                deck[STAIN + k] = stain
                if stain > 0.0 {
                    state = state.max(1.0)
                    drying = true
                }
            }
        }
        deck[ACTIVE + tile] = state
    }
    // Carry the remainder so late microlitre losses still count.
    let total = deck[LOST].to_f64() + deck[LOST + 1].to_f64() + lost * AREA.to_f64()
    deck[LOST] = total.to_f32()
    deck[LOST + 1] = (total - deck[LOST].to_f64()).to_f32()
    let litres = jet.runoff_l.to_f64() + deck[RUNOFF_ERROR].to_f64() + runoff * 1000.0
    jet.runoff_l = litres.to_f32()
    deck[RUNOFF_ERROR] = (litres - jet.runoff_l.to_f64()).to_f32()
    let volume = retained.to_f32() * AREA
    if volume == 0.0 && drying { return 0.000000000001 }
    volume
}

// Two conservative substeps per 90 Hz update. A positive return keeps
// the renderer updating through the last damp footprint.
@export("pool_drain")
pub fn drain(mut deck: [f32], mut f: [f32], mut jet: Jet) -> f32 {
    if deck.len() < DECK_SIZE || f.len() < SIZE { return 0.0 }
    let _ = advance_sheet(mut deck, mut f, mut jet)
    advance_sheet(mut deck, mut f, mut jet)
}
`,"pool/water.blood":`namespace pool

// Staggered finite-volume discretisation of linear shallow water.
// h lives at cell centres. u and v are the right and far face velocities.
// 8 x 5 metres, no flux at the rim. dt/dx * sqrt(g * 2.0) = 0.591 < 1/sqrt(2).
priv const WIDTH: u64 = 192
priv const HEIGHT: u64 = 120
priv const CELLS: u64 = WIDTH * HEIGHT
priv const DX: f32 = 1.0 / 24.0
priv const DT: f32 = 1.0 / 180.0
priv const GRAVITY: f32 = 9.81
priv const PRESSURE: u64 = CELLS
priv const U: u64 = 2 * CELLS
priv const V: u64 = 3 * CELLS

@export("pool_cells")
pub fn cells() -> u32 { CELLS.to_u32() }

@export("pool_width")
pub fn width() -> u32 { WIDTH.to_u32() }

@export("pool_size")
pub fn size() -> u32 { SIZE.to_u32() }

// The bulk solver has a single free surface. A corner impulse can otherwise
// drive that surface through the floor of a shallow pool. Break a steep crest
// into nearby cells with remaining headroom, preserving the signed integral
// instead of clipping the water away. Reserve 6 mm for resolved short waves.
priv const LOW: f32 = -0.314
priv const HIGH: f32 = 0.190

priv fn redistribute(mut f: [f32], k: u64, radius: u64) {
    let target = f[k].clamp(LOW, HIGH)
    let excess = f[k] - target
    let side: f32 = if excess > 0.0 { 1.0 } else { -1.0 }
    let x = k % WIDTH
    let z = k / WIDTH
    let x0 = std.num.max(x, radius) - radius
    let z0 = std.num.max(z, radius) - radius
    let x1 = std.num.min(WIDTH, x + radius + 1)
    let z1 = std.num.min(HEIGHT, z + radius + 1)
    let room: f64 = 0.0
    for j in z0..z1 {
        for i in j * WIDTH + x0..j * WIDTH + x1 {
            room += ((target - f[i]) * side).max(0.0).to_f64()
        }
    }
    if room < excess.abs().to_f64() { return }
    let share = excess / room.to_f32()
    for j in z0..z1 {
        for i in j * WIDTH + x0..j * WIDTH + x1 {
            f[PRESSURE + i] += ((target - f[i]) * side).max(0.0) * share
        }
    }
    f[PRESSURE + k] -= excess
}

priv fn break_crests(mut f: [f32]) {
    // All face fluxes are complete. Reuse the pressure plane for a Jacobi
    // update so simultaneous impacts do not bias a resting ball to one side.
    let radius: u64 = 3
    while radius <= WIDTH {
        for k in 0..CELLS { f[PRESSURE + k] = 0.0 }
        for k in 0..CELLS {
            if f[k] > HIGH || f[k] < LOW { redistribute(mut f, k, radius) }
        }
        let more = false
        for k in 0..CELLS {
            f[k] += f[PRESSURE + k]
            if f[k] > HIGH || f[k] < LOW { more = true }
        }
        if !more { return }
        radius *= 2
    }
}

priv fn waves(mut f: [f32], depth: f32, damping: f32) {
    let drag = 1.0 - damping * DT
    let pressure = GRAVITY * DT / DX
    // A small conservative stencil damps grid-scale ripples much more than
    // long waves. Ghost cells mirror their neighbours at the four walls.
    // Keep an untouched surface for the whole pass to avoid a directional bias.
    for z in 0..HEIGHT {
        let start = z * WIDTH
        let end = start + WIDTH
        for i in start..end {
            let h = f[i]
            let left = if i == start { h } else { f[i - 1] }
            let right = if i + 1 == end { h } else { f[i + 1] }
            let near = if z == 0 { h } else { f[i - WIDTH] }
            let far = if z + 1 == HEIGHT { h } else { f[i + WIDTH] }
            let lap = (left - h) + (right - h) + (near - h) + (far - h)
            f[PRESSURE + i] = h + 0.10 * lap
        }
    }
    for z in 0..HEIGHT {
        let start = z * WIDTH
        for i in start..start + WIDTH - 1 {
            f[U + i] = drag * f[U + i] + pressure * (f[PRESSURE + i] - f[PRESSURE + i + 1])
        }
    }
    for i in 0..CELLS - WIDTH {
        f[V + i] = drag * f[V + i] + pressure * (f[PRESSURE + i] - f[PRESSURE + i + WIDTH])
    }
    let flux = depth * DT / DX
    let steep = false
    for z in 0..HEIGHT {
        let start = z * WIDTH
        for i in start..start + WIDTH {
            let left = if i == start { 0.0 } else { f[U + i - 1] }
            let near = if z == 0 { 0.0 } else { f[V + i - WIDTH] }
            let smoothing = 0.12 * (f[PRESSURE + i] - f[i])
            f[i] += flux * (left - f[U + i] + near - f[V + i]) + smoothing
            if f[i] > HIGH || f[i] < LOW { steep = true }
        }
    }
    if steep { break_crests(mut f) }
}

// Apply a compact, volume-normalised source. The discrete normalisation
// also works at walls and corners where the support is clipped.
priv fn displace(mut f: [f32], x: f32, z: f32, radius: f32, volume: f32) {
    if volume == 0.0 { return }
    let cx = (x + 4.0) / DX - 0.5
    let cz = (z + 2.5) / DX - 0.5
    let r = radius / DX
    let x0 = (cx - r).to_u64()
    let x1 = std.num.min((cx + r + 1.0).to_u64(), WIDTH)
    let z0 = (cz - r).to_u64()
    let z1 = std.num.min((cz + r + 1.0).to_u64(), HEIGHT)
    let inverse = 1.0 / (r * r)
    let sum: f32 = 0.0
    for j in z0..z1 {
        let dz = cz - j.to_f32()
        for i in x0..x1 {
            let dx = cx - i.to_f32()
            let t = (1.0 - (dx * dx + dz * dz) * inverse).max(0.0)
            sum += t * t
        }
    }
    if sum <= 0.0 { return }
    let scale = volume / (sum * DX * DX)
    for j in z0..z1 {
        let dz = cz - j.to_f32()
        for i in x0..x1 {
            let dx = cx - i.to_f32()
            let t = (1.0 - (dx * dx + dz * dz) * inverse).max(0.0)
            f[j * WIDTH + i] += t * t * scale
        }
    }
}

// A broad pressure pulse has no net volume, even with a clipped footprint.
// Wind does not directly entrain air or excite the short-wave solver.
@export("pool_gust")
pub fn gust(mut f: [f32], x: f32, z: f32, radius: f32, strength: f32) {
    if f.len() < SIZE { return }
    let r = radius.clamp(0.065, 0.65)
    let dx = x.clamp(-4.0, 4.0)
    let dz = z.clamp(-2.5, 2.5)
    // A pressure footprint clipped by the wall also has less area to push.
    let sx = 0.5 + 0.5 * ((4.0 - dx.abs()) / r).min(1.0)
    let sz = 0.5 + 0.5 * ((2.5 - dz.abs()) / r).min(1.0)
    let volume = strength.clamp(-0.45, 0.45) * r * r * sx * sz
    displace(mut f, dx, dz, r, -volume)
    displace(mut f, dx, dz, r * 2.25, volume)
    if strength.abs() > 0.22 { break_crests(mut f) }
}

@export("pool_poke")
pub fn poke(mut f: [f32], x: f32, z: f32, radius: f32, strength: f32) {
    if f.len() < SIZE { return }
    gust(mut f, x, z, radius, strength)
    let r = radius.clamp(0.065, 0.65)
    let h = strength.abs().min(0.45)
    let speed = (2.0 * GRAVITY * h).sqrt()
    agitate(mut f, x.clamp(-4.0, 4.0), z.clamp(-2.5, 2.5), 0.18 * r * r * h, 0.0, 0.0, speed)
}

// Two equal and opposite sheets form a travelling front with zero mean.
@export("pool_swell")
pub fn swell(mut f: [f32], strength: f32) {
    if f.len() < SIZE { return }
    for z in 0..HEIGHT {
        for x in 0..20 {
            let t = (x.to_f32() + 0.5) / 20.0
            let amount = strength.clamp(-0.25, 0.25) * (std.f32.PI * t).sin()
            f[z * WIDTH + x] += amount
            f[z * WIDTH + 20 + x] -= amount
        }
    }
}

@export("pool_step")
pub fn step(mut f: [f32], mut ball: Ball, depth: f32, damping: f32) {
    if f.len() < SIZE { return }
    let d = depth.clamp(0.45, 2.0)
    let previous = ball.displaced
    buoyancy(mut f, mut ball, d)
    let drag = damping.clamp(0.0, 5.0)
    waves(mut f, d, drag)
    wake(mut f, ball, previous)
    carry_bubbles(mut f)
    ripples(mut f, drag)
}
`,"pool/surface.blood":`namespace pool

// Two surface phenomena ride on the long waves in water.blood. A shallow,
// aerated layer carries impact momentum and foam away from its source.
// Short ripples use a finer mesh and a different dispersion relation.
priv const AIR: u64 = 4 * CELLS
priv const DRIFT_X: u64 = AIR + CELLS
priv const DRIFT_Z: u64 = DRIFT_X + CELLS
priv const TRANSFER: u64 = DRIFT_Z + CELLS
priv const SCALE: u64 = 2
priv const RW: u64 = WIDTH * SCALE
priv const RH: u64 = HEIGHT * SCALE
priv const RC: u64 = RW * RH
priv const RDX: f32 = DX / 2.0
priv const RIPPLE: u64 = TRANSFER + 3 * CELLS
priv const RV: u64 = RIPPLE + RC
priv const NEXT: u64 = RV + RC
priv const CURL: u64 = NEXT + RC
priv const AIR_BOX: u64 = CURL + CELLS
priv const RIPPLE_BOX: u64 = AIR_BOX + 4
priv const SIZE: u64 = RIPPLE_BOX + 4

@export("pool_aeration")
pub fn aeration_offset() -> u32 { AIR.to_u32() }

@export("pool_ripple")
pub fn ripple_offset() -> u32 { RIPPLE.to_u32() }

@export("pool_ripple_scale")
pub fn ripple_scale() -> u32 { SCALE.to_u32() }

// Compact bounds on each active patch keep a quiet pool cheap. Both
// stencils move values by at most one cell per step. Include that halo
// before each step, then rebuild the bounds from its nonzero output.
@derive(Copy)
priv struct Patch {
    x0: u64
    x1: u64
    z0: u64
    z1: u64
}

priv fn cover(mut f: [f32], box: u64, x0: u64, x1: u64, z0: u64, z1: u64) {
    if f[box + 1] == 0.0 {
        f[box] = x0.to_f32()
        f[box + 1] = x1.to_f32()
        f[box + 2] = z0.to_f32()
        f[box + 3] = z1.to_f32()
    } else {
        f[box] = f[box].min(x0.to_f32())
        f[box + 1] = f[box + 1].max(x1.to_f32())
        f[box + 2] = f[box + 2].min(z0.to_f32())
        f[box + 3] = f[box + 3].max(z1.to_f32())
    }
}

priv fn halo(mut f: [f32], box: u64, w: u64, h: u64) -> Patch {
    let area = Patch {
        x0: (f[box] - 1.0).to_u64()
        x1: std.num.min(w, (f[box + 1] + 1.0).to_u64())
        z0: (f[box + 2] - 1.0).to_u64()
        z1: std.num.min(h, (f[box + 3] + 1.0).to_u64())
    }
    f[box + 1] = 0.0
    area
}

priv fn layer_height(f: [f32], first: u64, w: u64, h: u64, x: f32, z: f32) -> f32 {
    let cx = x.clamp(0.0, (w - 1).to_f32())
    let cz = z.clamp(0.0, (h - 1).to_f32())
    let i = std.num.min(cx.to_u64(), w - 2)
    let j = std.num.min(cz.to_u64(), h - 2)
    let k = first + j * w + i
    let a = cx - i.to_f32()
    let b = cz - j.to_f32()
    let near = f[k] + (f[k + 1] - f[k]) * a
    let far = f[k + w] + (f[k + w + 1] - f[k + w]) * a
    near + (far - near) * b
}

priv fn pool_surface(f: [f32], x: f32, z: f32) -> f32 {
    let cx = x + 4.0
    let cz = z + 2.5
    let base = layer_height(f, 0, WIDTH, HEIGHT, cx / DX - 0.5, cz / DX - 0.5)
    let detail = layer_height(f, RIPPLE, RW, RH, cx / RDX - 0.5, cz / RDX - 0.5)
    (base + detail).clamp(-0.32, 0.196)
}

// An impulse displaces the skin down at the impact and up at the lip.
// Subtract the footprint's own weighted mean radius squared so the
// short-wave field has zero net source even at the edge or a corner.
priv fn ring(mut f: [f32], x: f32, z: f32, speed: f32, volume: f32, rain: bool) {
    let cx = (x + 4.0) / RDX - 0.5
    let cz = (z + 2.5) / RDX - 0.5
    let x0 = (cx - 3.0).to_u64()
    let z0 = (cz - 3.0).to_u64()
    let x1 = std.num.min((cx + 4.0).to_u64(), RW)
    let z1 = std.num.min((cz + 4.0).to_u64(), RH)
    let sum: f32 = 0.0
    let weighted: f32 = 0.0
    let m0: f32 = 0.0
    let m1: f32 = 0.0
    let m2: f32 = 0.0
    for j in z0..z1 {
        let dz = j.to_f32() - cz
        for i in x0..x1 {
            let dx = i.to_f32() - cx
            let d = (dx * dx + dz * dz) / 9.0
            let w = (1.0 - d).max(0.0)
            sum += w * w
            weighted += w * w * d
            if rain {
                let square = w * w * w * w
                m0 += square
                m1 += square * d
                m2 += square * d * d
            }
        }
    }
    if sum == 0.0 { return }
    cover(mut f, RIPPLE_BOX, x0, x1, z0, z1)
    let mean = weighted / sum
    let impulse = if rain {
        // A resolved rain impact drives the short mode directly. Use
        // integral(v\xB2 dA) / k = 0.02 V speed\xB2 for its initial velocity,
        // i.e. 2% of the isolated drop's kinetic energy in this band.
        // The integral includes the actual clipped shape at walls.
        let norm = 16.0 * (m2 - 2.0 * mean * m1 + mean * mean * m0)
        speed * DT * (0.02 * WAVE_NUMBER * volume / (norm.max(0.001) * RDX * RDX)).sqrt()
    } else {
        // In a continuous stream many parcels hit the same location each
        // tick. Sum their momentum before the short-wave propagation step.
        volume * speed * 0.004 * WAVE_NUMBER * DT / (sum * RDX * RDX)
    }
    let kick = impulse.min(0.0018)
    for j in z0..z1 {
        let dz = j.to_f32() - cz
        for i in x0..x1 {
            let dx = i.to_f32() - cx
            let d = (dx * dx + dz * dz) / 9.0
            let w = (1.0 - d).max(0.0)
            f[RV + j * RW + i] += kick * w * w * (d - mean) * 4.0
        }
    }
}

// Drop mass is accounted for by the same receiver as the jet. There is
// no persistent whitewater source at the scale of a single raindrop.
priv fn rain_contact(mut f: [f32], x: f32, z: f32, speed: f32, volume: f32) {
    if speed > 0.0 && volume > 0.0 { ring(mut f, x, z, speed, volume, true) }
}

// Called at contact, not at the pointer position. volume is m\xB3 and speed
// is downward speed in m/s. The momentum normal to the surface creates a
// radial current, tangential momentum pushes a plume downstream. Only
// sufficiently energetic impacts entrain air. Neither field adds water.
priv fn agitate(mut f: [f32], x: f32, z: f32, volume: f32, vx: f32, vz: f32, speed: f32) {
    if volume <= 0.0 || speed <= 0.0 { return }
    ring(mut f, x, z, speed, volume, false)
    let cx = (x + 4.0) / DX - 0.5
    let cz = (z + 2.5) / DX - 0.5
    let x0 = (cx - 3.5).to_u64()
    let z0 = (cz - 3.5).to_u64()
    let x1 = std.num.min((cx + 4.5).to_u64(), WIDTH)
    let z1 = std.num.min((cz + 4.5).to_u64(), HEIGHT)
    if x0 >= x1 || z0 >= z1 { return }
    // Scale entrainment with kinetic energy above a 1.2 m/s threshold.
    // The core entrains air, the broader rim carries momentum.
    let air = volume * (speed * speed - 1.44).max(0.0) * 72.0
    // Gentle vertical raindrops excite short waves but no visible foam.
    // Avoid expanding the bubble pass across the whole pool for those.
    if air == 0.0 && vx == 0.0 && vz == 0.0 { return }
    cover(mut f, AIR_BOX, x0, x1, z0, z1)
    let impulse = volume * 236.0
    for j in z0..z1 {
        let dz = (j.to_f32() - cz) / 3.5
        for i in x0..x1 {
            let dx = (i.to_f32() - cx) / 3.5
            let w = (1.0 - dx * dx - dz * dz).max(0.0)
            let k = j * WIDTH + i
            let a = f[AIR + k]
            let w2 = w * w
            let w4 = w2 * w2
            f[AIR + k] += (1.0 - a) * (air * w4 * w2).min(1.0)
            let force = impulse * w4
            f[DRIFT_X + k] += force * (2.1 * speed * dx + 1.45 * vx)
            f[DRIFT_Z + k] += force * (2.1 * speed * dz + 1.45 * vz)
        }
    }
}

// Integrate along the contact line while the sphere crosses the surface.
// A translating floating ball also sheds a pair of trails at its shoulders.
priv fn wake(mut f: [f32], b: Ball, previous: f32) {
    if b.radius <= 0.0 { return }
    let speed = (b.vx * b.vx + b.vz * b.vz).sqrt()
    if speed < 0.38 && b.vy.abs() < 0.26 { return }
    let y = b.y - pool_surface(f, b.x, b.z)
    let r2 = b.radius * b.radius - y * y
    if r2 <= 0.0 { return }
    let r = r2.sqrt()
    if b.vy.abs() >= 0.26 {
        let amount = (b.displaced - previous).abs() / 16.0
        for i in 0..16 {
            let angle = i.to_f32() * (std.f32.TAU / 16.0)
            let dx = angle.cos()
            let dz = angle.sin()
            let radial = -b.vy * 0.6
            agitate(mut f, b.x + r * dx, b.z + r * dz, amount,
                b.vx + radial * dx, b.vz + radial * dz, b.vy.abs())
        }
    }
    if speed >= 0.38 {
        let x = -b.vz * r / speed
        let z = b.vx * r / speed
        let amount = 0.016 * r * speed * DT
        agitate(mut f, b.x + x, b.z + z, amount, b.vx, b.vz, speed)
        agitate(mut f, b.x - x, b.z - z, amount, b.vx, b.vz, speed)
    }
}

// Use one equal and opposite flux on each interior face. An upwind
// transport step carries both the entrained air and the surface drift.
// Outflow per cell is bounded by 4 * (1.35 * DT / DX + .04) = .88.
priv fn bubble_flux(mut f: [f32], i: u64, j: u64, velocity: f32) {
    let courant = velocity.clamp(-1.35, 1.35) * DT / DX
    let a = courant.max(0.0)
    let b = (-courant).max(0.0)
    let air = f[AIR + i] * (a + 0.009) - f[AIR + j] * (b + 0.009)
    let x = f[DRIFT_X + i] * (a + 0.04) - f[DRIFT_X + j] * (b + 0.04)
    let z = f[DRIFT_Z + i] * (a + 0.04) - f[DRIFT_Z + j] * (b + 0.04)
    f[TRANSFER + i] -= air
    f[TRANSFER + j] += air
    f[TRANSFER + CELLS + i] -= x
    f[TRANSFER + CELLS + j] += x
    f[TRANSFER + 2 * CELLS + i] -= z
    f[TRANSFER + 2 * CELLS + j] += z
}

// Counter the loss of small eddies to upwinding. The curl comes entirely
// from resolved surface motion. Confinement tapers off as the foam bursts.
priv fn eddies(mut f: [f32], patch: Patch) {
    let x0 = std.num.max(patch.x0, 1)
    let x1 = std.num.min(patch.x1, WIDTH - 1)
    let z0 = std.num.max(patch.z0, 1)
    let z1 = std.num.min(patch.z1, HEIGHT - 1)
    for j in z0..z1 {
        let start = j * WIDTH
        for i in start + x0..start + x1 {
            let z = f[DRIFT_Z + i + 1] - f[DRIFT_Z + i - 1]
            let x = f[DRIFT_X + i + WIDTH] - f[DRIFT_X + i - WIDTH]
            f[CURL + i] = (z - x) * 0.5
        }
    }
    for j in z0..z1 {
        let start = j * WIDTH
        for i in start + x0..start + x1 {
            if f[AIR + i] < 0.005 { continue }
            let dx = f[CURL + i + 1].abs() - f[CURL + i - 1].abs()
            let dz = f[CURL + i + WIDTH].abs() - f[CURL + i - WIDTH].abs()
            let impulse = 0.36 * f[AIR + i] * f[CURL + i] / (dx * dx + dz * dz + 0.00001).sqrt()
            f[DRIFT_X + i] += impulse * dz
            f[DRIFT_Z + i] -= impulse * dx
        }
    }
}

priv fn carry_bubbles(mut f: [f32]) {
    if f[AIR_BOX + 1] == 0.0 { return }
    let patch = halo(mut f, AIR_BOX, WIDTH, HEIGHT)
    eddies(mut f, patch)
    for j in patch.z0..patch.z1 {
        let start = j * WIDTH
        for i in start + patch.x0..start + patch.x1 - 1 {
            let u = f[U + i] + (f[DRIFT_X + i] + f[DRIFT_X + i + 1]) * 0.5
            bubble_flux(mut f, i, i + 1, u)
        }
    }
    for j in patch.z0..patch.z1 - 1 {
        let start = j * WIDTH
        for i in start + patch.x0..start + patch.x1 {
            let v = f[V + i] + (f[DRIFT_Z + i] + f[DRIFT_Z + i + WIDTH]) * 0.5
            bubble_flux(mut f, i, i + WIDTH, v)
        }
    }
    for j in patch.z0..patch.z1 {
        let start = j * WIDTH
        let first = start + patch.x1
        let last = start
        for i in start + patch.x0..start + patch.x1 {
            // Bubbles burst and momentum is lost to the deeper, slower fluid.
            let a = f[AIR + i] + f[TRANSFER + i]
            let x = f[DRIFT_X + i] + f[TRANSFER + CELLS + i]
            let z = f[DRIFT_Z + i] + f[TRANSFER + 2 * CELLS + i]
            f[AIR + i] = (a * (1.0 - 1.9 * DT) - 0.000002).clamp(0.0, 1.0)
            let moving = x.abs() + z.abs() > 0.00000001
            let drag: f32 = if moving { 1.0 - 3.6 * DT } else { 0.0 }
            f[DRIFT_X + i] = x.clamp(-1.35, 1.35) * drag
            f[DRIFT_Z + i] = z.clamp(-1.35, 1.35) * drag
            f[TRANSFER + i] = 0.0
            f[TRANSFER + CELLS + i] = 0.0
            f[TRANSFER + 2 * CELLS + i] = 0.0
            if moving || f[AIR + i] != 0.0 {
                first = std.num.min(first, i)
                last = i + 1
            }
        }
        if first < last { cover(mut f, AIR_BOX, first - start, last - start, j, j + 1) }
    }
}

// Short gravity waves travel much slower than sqrt(g * pool_depth).
// Linearise omega\xB2 = g |k| around a 14 cm wavelength as a function
// of k\xB2. The resulting local equation matches phase AND group velocity
// at that wavelength. Reflecting walls mirror the height at each edge.
priv const WAVE_NUMBER: f32 = 45.0
priv fn ripples(mut f: [f32], damping: f32) {
    if f[RIPPLE_BOX + 1] == 0.0 { return }
    let patch = halo(mut f, RIPPLE_BOX, RW, RH)
    let retain = 1.0 - DT * (2.1 + damping)
    let spring = GRAVITY * WAVE_NUMBER * DT * DT * 0.5
    let gradient = GRAVITY * DT * DT / (2.0 * WAVE_NUMBER * RDX * RDX)
    for j in patch.z0..patch.z1 {
        let start = j * RW
        let end = start + RW
        let first = start + patch.x0
        let last = start + patch.x1
        for i in first..last {
            let k = RIPPLE + i
            let h = f[k]
            let left = if i == start { h } else { f[k - 1] }
            let right = if i + 1 == end { h } else { f[k + 1] }
            let back = if j == 0 { h } else { f[k - RW] }
            let front = if j + 1 == RH { h } else { f[k + RW] }
            let lap = (left - h) + (right - h) + (back - h) + (front - h)
            let v = f[RV + i] * retain + gradient * lap - spring * h
            let next = h + v + 0.008 * lap
            let moving = next.abs() + v.abs() > 0.0000000001
            f[RV + i] = if moving { v } else { 0.0 }
            f[NEXT + i] = if moving { next } else { 0.0 }
        }
        while first < last && f[RV + first] == 0.0 && f[NEXT + first] == 0.0 { first += 1 }
        while last > first && f[RV + last - 1] == 0.0 && f[NEXT + last - 1] == 0.0 { last -= 1 }
        if first < last { cover(mut f, RIPPLE_BOX, first - start, last - start, j, j + 1) }
    }
    for j in patch.z0..patch.z1 {
        let start = j * RW
        for i in start + patch.x0..start + patch.x1 { f[RIPPLE + i] = f[NEXT + i] }
    }
}
`,"pool/ball.blood":`namespace pool

// Density is relative to water. A zero radius removes the ball.
@repr(C)
@derive(Copy)
pub struct Ball {
    pub x: f32 = 0.0
    pub y: f32 = 0.0
    pub z: f32 = 0.0
    pub radius: f32 = 0.0
    pub vx: f32 = 0.0
    pub vy: f32 = 0.0
    pub vz: f32 = 0.0
    pub density: f32 = 0.33
    pub displaced: f32 = 0.0
    pub spin_x: f32 = 0.0
    pub spin_z: f32 = 0.0
}

@export("pool_ball_size")
pub fn ball_size() -> u32 { std.mem.size_of<Ball>().to_u32() }

priv fn submerged(r: f32, immersion: f32) -> f32 {
    let h = immersion.clamp(0.0, 2.0 * r)
    std.f32.PI * h * h * (r - h / 3.0)
}

@export("pool_drop")
pub fn drop(mut f: [f32], mut b: Ball, x: f32, z: f32, density: f32) {
    if f.len() < SIZE { return }
    if b.radius > 0.0 {
        displace(mut f, b.x, b.z, b.radius * 1.9, -b.displaced)
    }
    if density <= 0.0 {
        b = Ball {}
        return
    }
    b = Ball {
        x: x.clamp(-3.65, 3.65)
        z: z.clamp(-2.15, 2.15)
        radius: 0.265
        y: 1.16
        density: density.clamp(0.1, 1.85)
        vx: -0.19 * x
        vz: -0.19 * z
    }
}

// Changing mass should not teleport a floating or sinking ball.
@export("pool_density")
pub fn density(mut b: Ball, value: f32) {
    b.density = value.clamp(0.1, 1.85)
}

// Called only while held, once per fixed tick. An overdamped spring applies
// a finite acceleration. Release retains momentum, even between video frames.
@export("pool_pull")
pub fn pull(mut b: Ball, x: f32, z: f32) {
    if b.radius <= 0.0 { return }
    let dx = x.clamp(b.radius - 4.0, 4.0 - b.radius) - b.x
    let dz = z.clamp(b.radius - 2.5, 2.5 - b.radius) - b.z
    let gain = 17.0 / (1.0 + 8.0 * (dx * dx + dz * dz)).sqrt()
    b.vx += DT * 38.0 * (dx * gain - b.vx)
    b.vz += DT * 38.0 * (dz * gain - b.vz)
}

// Sample the staggered grid continuously. The radius keeps all four samples
// in bounds even at the edge of the contact ring.
priv fn sample(f: [f32], first: u64, x: f32, z: f32) -> f32 {
    let ix = x.to_u64()
    let iz = z.to_u64()
    let a = x - ix.to_f32()
    let b = z - iz.to_f32()
    let k = first + iz * WIDTH + ix
    let near = f[k] + (f[k + 1] - f[k]) * a
    let far = f[k + WIDTH] + (f[k + WIDTH + 1] - f[k + WIDTH]) * a
    near + (far - near) * b
}

priv fn buoyancy(mut f: [f32], mut b: Ball, depth: f32) {
    let r = b.radius
    if r <= 0.0 { return }
    let i = (b.x + 4.0) / DX - 0.5
    let j = (b.z + 2.5) / DX - 0.5
    // Average around the waterline rather than sampling the displaced centre.
    let left = sample(f, 0, i - 5.0, j)
    let right = sample(f, 0, i + 5.0, j)
    let near = sample(f, 0, i, j - 5.0)
    let far = sample(f, 0, i, j + 5.0)
    let surface = (left + right + near + far) * 0.25
    let total = submerged(r, 2.0 * r)
    let fraction = submerged(r, surface - b.y + r) / total
    let fluid = fraction / b.density
    // Buoyancy, added mass and drag vanish on leaving the water, leaving
    // free fall. The added mass reduces the acceleration on impact.
    let vertical = GRAVITY * (fluid - 1.0) - fluid * b.vy * (3.85 + 1.06 * b.vy.abs())
    b.vy += DT * vertical / (1.0 + 0.36 * fluid)
    // Face-centred flow, a restoring force down the local slope, and
    // quadratic resistance relative to the moving water.
    let rx = sample(f, U, i - 0.5, j) - b.vx
    let rz = sample(f, V, i, j - 0.5) - b.vz
    let speed = (rx * rx + rz * rz).sqrt()
    let drag = (0.46 + 0.39 * speed) * fluid
    let slope = GRAVITY * fluid / (10.0 * DX)
    let dt = DT / (1.0 + 0.36 * fluid)
    b.vx += dt * (drag * rx + slope * (left - right) - 0.045 * b.vx)
    b.vz += dt * (drag * rz + slope * (near - far) - 0.045 * b.vz)
    b.y += b.vy * DT
    if b.y < r - depth {
        b.y = r - depth
        b.vy = if b.vy < -0.16 { -0.32 * b.vy } else { 0.0 }
        b.vx *= 0.988
        b.vz *= 0.988
    }
    let nx = b.x + b.vx * DT
    let nz = b.z + b.vz * DT
    let x = nx.clamp(r - 4.0, 4.0 - r)
    let z = nz.clamp(r - 2.5, 2.5 - r)
    if x != nx {
        b.vx *= -0.72
        b.vz *= 0.94
    }
    if z != nz {
        b.vz *= -0.72
        b.vx *= 0.94
    }
    let rolling = if b.y <= r - depth { 1.0 } else { 0.52 }
    let spin_drag = DT * (0.08 + 4.0 * fraction)
    b.spin_x += spin_drag * (rolling * b.vz / r - b.spin_x)
    b.spin_z += spin_drag * (-rolling * b.vx / r - b.spin_z)
    let next = submerged(r, surface - b.y + r)
    // Remove the previous footprint, then add the new one. The total
    // integral equals the current submerged volume, including while moving.
    displace(mut f, b.x, b.z, r * 1.9, -b.displaced)
    displace(mut f, x, z, r * 1.9, next)
    b.x = x
    b.z = z
    b.displaced = next
}
`,"pool/water_tests.blood":`namespace pool

priv fn volume(f: [f32]) -> f64 {
    let v: f64 = 0.0
    for i in 0..CELLS { v += f[i].to_f64() }
    v * DX.to_f64() * DX.to_f64()
}

test "a half submerged sphere displaces half its volume" {
    let r: f32 = 0.265
    assert (submerged(r, r) * 2.0 - submerged(r, 2.0 * r)).abs() < 0.000001
    assert submerged(r, -1.0) == 0.0
    assert submerged(r, 2.0) == submerged(r, 2.0 * r)
}

test "a corner pulse injects no net water even with a clipped footprint" {
    let grid = Vec.filled<f32>(SIZE, 0.0)
    poke(mut grid.items.slice_mut(0, SIZE), 4.0, 2.5, 0.25, 0.4)
    assert grid[CELLS - 1] < -0.05
    assert volume(grid).abs() < 0.000001
    let ball = Ball {}
    for _ in 0..4 {
        step(mut grid.items.slice_mut(0, SIZE), mut ball, 2.0, 0.5)
    }
    assert volume(grid).abs() < 0.000001
    assert grid[V + CELLS - 1] == 0.0
    assert grid[V - 1] == 0.0
}

test "a still pool stays still and small buffers are rejected" {
    let grid = Vec.filled<f32>(SIZE, 0.0)
    let ball = Ball {}
    step(mut grid.items.slice_mut(0, SIZE), mut ball, 1.4, 0.2)
    assert volume(grid) == 0.0
    poke(mut grid.items.slice_mut(0, 12), 0.0, 0.0, 0.1, 0.4)
    assert volume(grid) == 0.0
}

test "a resting ball is centred and a pulled ball keeps momentum after release" {
    let grid = Vec.filled<f32>(SIZE, 0.0)
    let b = Ball { radius: 0.265, density: 0.5 }
    for _ in 0..15 { step(mut grid.items.slice_mut(0, SIZE), mut b, 1.4, 0.85) }
    assert b.x.abs() < 0.00001
    assert b.z.abs() < 0.00001
    pull(mut b, 2.0, 0.0)
    let first = b.vx
    assert first > 0.0 && first < 2.0
    step(mut grid.items.slice_mut(0, SIZE), mut b, 1.4, 0.85)
    assert b.x > 0.0 && b.vx > 0.0
    assert b.spin_z < 0.0
    let x = b.x
    density(mut b, 1.4)
    assert b.x == x
    assert b.density == 1.4
}

test "pouring is ballistic, stops after release and meters both surfaces" {
    let grid = Vec.filled<f32>(SIZE, 0.0)
    let board = Vec.filled<f32>(DECK_SIZE, 0.0)
    let parcels = Vec.filled<Parcel>(CAPACITY, Parcel {})
    let scratch = Vec.filled<u32>(SCRATCH, 0)
    let jet = Jet {}
    let b = Ball {}
    let spray = false
    for i in 0..310 {
        let q: f32 = if i < 18 || (i >= 20 && i < 38) { 20.0 } else { 0.0 }
        let x: f32 = if i < 18 { -1.0 } else { 7.0 }
        pour(mut grid.items.slice_mut(0, SIZE), mut b, mut jet, mut parcels.items.slice_mut(0, CAPACITY),
            mut scratch.items.slice_mut(0, SCRATCH), mut board.items.slice_mut(0, DECK_SIZE), x, 0.0, q)
        if i < 50 { assert jet.basin_l == 0.0 && jet.deck_l == 0.0 }
        if jet.active > jet.primary { spray = true }
        if i >= 38 { assert (jet.basin_l + jet.deck_l + jet.flight_l - 4.0).abs() < 0.0001 }
    }
    assert spray
    assert jet.active == 0.0
    assert jet.basin_l > 1.99 && jet.deck_l > 1.99
    assert (jet.basin_l + jet.deck_l - 4.0).abs() < 0.0001
    assert (volume(grid) * 1000.0 - jet.basin_l.to_f64()).abs() < 0.0001
    let film = drain(mut board.items.slice_mut(0, DECK_SIZE), mut grid.items.slice_mut(0, SIZE), mut jet)
    assert film > 0.0 && film * 1000.0 < jet.deck_l
}
`,"pool/particles_tests.blood":`namespace pool

test "a double-density pair conserves momentum for unequal parcel masses" {
    let p = Vec.filled<Parcel>(3, Parcel {})
    let table = Vec.filled<u32>(SCRATCH, 0)
    p[0] = Parcel { x: 0.0, radius: 0.006, volume: 0.000001, vx: 0.2 }
    p[1] = Parcel { x: 0.003, radius: 0.008, volume: 0.000002, vx: -0.1 }
    p[2] = Parcel { x: 0.5, radius: 0.006, volume: 0.000001, vx: 1.0 }
    relax(mut p.items.slice_mut(0, 3), 3, mut table.items.slice_mut(0, SCRATCH))
    assert p[0].vx < 0.2
    assert (p[0].vx + 2.0 * p[1].vx).abs() < 0.000001
    assert p[0].neighbours == p[1].neighbours
    assert p[2].neighbours == 0.0 && p[2].vx == 1.0
}

test "breakup conserves volume and momentum and keeps the water origin" {
    let p = Vec.filled<Parcel>(8, Parcel {})
    let jet = Jet {}
    let d = Parcel {
        kind: LIFTED, age: 0.25, radius: 0.008, volume: 0.000002
        vx: -1.5, vy: 3.2, vz: 0.24
    }
    let count = fragment(mut jet, mut p.items.slice_mut(0, 8), 0, d)
    assert count > 2
    let amount: f32 = 0.0
    let x: f32 = 0.0
    let y: f32 = 0.0
    let z: f32 = 0.0
    for i in 0..count {
        let q = p[i]
        assert from_pool(q.kind) && !coherent(q.kind)
        assert q.radius > 0.0 && q.radius < d.radius
        amount += q.volume
        x += q.volume * q.vx
        y += q.volume * q.vy
        z += q.volume * q.vz
    }
    assert (amount / d.volume - 1.0).abs() < 0.000001
    assert (x / amount - d.vx).abs() < 0.000001
    assert (y / amount - d.vy).abs() < 0.000001
    assert (z / amount - d.vz).abs() < 0.000001
    assert fragment(mut jet, mut p.items.slice_mut(0, 8), SPRAY_LIMIT, d) == SPRAY_LIMIT
    d.neighbours = 0.91
    assert fragment(mut jet, mut p.items.slice_mut(0, 8), 0, d) == 0
}

test "an upward drop must clear the coping before entering the deck" {
    let below = Parcel { x: 4.002, y: 0.16, old_x: 3.999, old_y: 0.15, vx: 1.6 }
    curb(mut below)
    assert below.x < 4.0 && below.vx < 0.0
    let above = Parcel { x: 4.002, y: 0.218, old_x: 3.999, old_y: 0.217, vx: 1.6 }
    curb(mut above)
    assert above.x > 4.0 && above.vx > 0.0
}

test "a concentrated corner crest redistributes its excess without losing volume" {
    let f = Vec.filled<f32>(SIZE, 0.0)
    f[CELLS - 1] = 0.52
    f[0] = -0.67
    let before = volume(f)
    break_crests(mut f.items.slice_mut(0, SIZE))
    assert (volume(f) - before).abs() < 0.0000001
    assert f[0] >= LOW && f[1] < 0.0
    assert f[CELLS - 1] <= HIGH && f[CELLS - 2] > 0.0
}
`,"pool/deck_tests.blood":`namespace pool

priv fn sheet_volume(deck: [f32]) -> f64 {
    let sum: f64 = 0.0
    for k in 0..DECK {
        assert deck[k] >= 0.0
        sum += deck[k].to_f64()
    }
    sum * AREA.to_f64()
}

test "a dry tile accepts a clipped deposit without losing volume" {
    let deck = Vec.filled<f32>(DECK_SIZE, 0.0)
    let f = Vec.filled<f32>(SIZE, 0.0)
    let jet = Jet {}
    wet(mut deck.items.slice_mut(0, DECK_SIZE), -25.0, -20.0, 0.00002)
    wet(mut deck.items.slice_mut(0, DECK_SIZE), 25.0, 20.0, 0.00002)
    assert film_at(deck, -25.0, -20.0) > 0.0
    assert film_at(deck, 25.0, 20.0) > 0.0
    assert drain(mut deck.items.slice_mut(0, DECK_SIZE - 1), mut f.items.slice_mut(0, SIZE), mut jet) == 0.0
    assert drain(mut deck.items.slice_mut(0, DECK_SIZE), mut f.items.slice_mut(0, SIZE - 1), mut jet) == 0.0
    assert (sheet_volume(deck) - 0.00004).abs() < 0.00000001
    let remaining = drain(mut deck.items.slice_mut(0, DECK_SIZE), mut f.items.slice_mut(0, SIZE), mut jet)
    assert remaining > 0.0
    assert (remaining + seepage(deck) - 0.00004).abs() < 0.00000001
}

test "a sheet keeps its momentum after shutoff and leaves a damp footprint" {
    let deck = Vec.filled<f32>(DECK_SIZE, 0.0)
    let f = Vec.filled<f32>(SIZE, 0.0)
    let jet = Jet {}
    let start = 480 * DECK_W + 750
    deposit(mut deck.items.slice_mut(0, DECK_SIZE), 6.25, 0.0, 0.0004, 3.0, 0.0, 3.0)
    assert deck[start + 5] == 0.0
    assert deck[tile_of(start + 5)] == 0.0
    for _ in 0..24 {
        assert drain(mut deck.items.slice_mut(0, DECK_SIZE), mut f.items.slice_mut(0, SIZE), mut jet) > 0.0
    }
    assert deck[start + 5] > 0.0001
    assert deck[tile_of(start + 5)] == 2.0
    assert deck[start + 5] > deck[start - 5]
    assert deck[STAIN + start] > 0.95
    assert jet.runoff_l == 0.0
    assert seepage(deck) > 0.0
    assert (sheet_volume(deck) + seepage(deck).to_f64() - 0.0004).abs() < 0.00000001
}

test "the coping drains into the pool but a shallow film on the boards cannot climb it" {
    let deck = Vec.filled<f32>(DECK_SIZE, 0.0)
    let f = Vec.filled<f32>(SIZE, 0.0)
    let jet = Jet {}
    deposit(mut deck.items.slice_mut(0, DECK_SIZE), 4.38, 0.0, 0.0001, -3.0, 0.0, 5.0)
    assert film_at(deck, 4.376, 0.0) > 0.0
    assert film_at(deck, 4.374, 0.0) == 0.0
    for _ in 0..30 {
        let _ = drain(mut deck.items.slice_mut(0, DECK_SIZE), mut f.items.slice_mut(0, SIZE), mut jet)
    }
    assert film_at(deck, 4.34, 0.0) == 0.0
    assert jet.runoff_l == 0.0
    deposit(mut deck.items.slice_mut(0, DECK_SIZE), -4.04, 0.0, 0.0004, 3.0, 0.0, 4.0)
    for _ in 0..24 {
        let _ = drain(mut deck.items.slice_mut(0, DECK_SIZE), mut f.items.slice_mut(0, SIZE), mut jet)
    }
    assert film_at(deck, -3.95, 0.0) == 0.0
    assert jet.runoff_l > 0.04 && jet.runoff_l < 0.4
    assert (jet.basin_l - jet.runoff_l).abs() < 0.00001
    assert f[AIR + 60 * WIDTH] > 0.0
    let total = sheet_volume(deck) + seepage(deck).to_f64() + jet.runoff_l.to_f64() * 0.001
    assert (total - 0.0005).abs() < 0.00000001
}

test "a pinned drop dries into a temporary stain and then lets the tile sleep" {
    let deck = Vec.filled<f32>(DECK_SIZE, 0.0)
    let f = Vec.filled<f32>(SIZE, 0.0)
    let jet = Jet {}
    let k = 480 * DECK_W + 744
    wet(mut deck.items.slice_mut(0, DECK_SIZE), 6.0 + DECK_DX * 0.5, DECK_DX * 0.5, 0.000000045)
    for _ in 0..135 {
        assert drain(mut deck.items.slice_mut(0, DECK_SIZE), mut f.items.slice_mut(0, SIZE), mut jet) > 0.0
    }
    assert deck[k] == 0.0
    assert deck[STAIN + k] > 0.2
    assert deck[tile_of(k)] == 1.0
    assert (seepage(deck) - 0.000000045).abs() < 0.0000000001
    for _ in 0..540 {
        let _ = drain(mut deck.items.slice_mut(0, DECK_SIZE), mut f.items.slice_mut(0, SIZE), mut jet)
    }
    assert deck[tile_of(k)] == 0.0
    assert deck[STAIN + k] == 0.0
    assert drain(mut deck.items.slice_mut(0, DECK_SIZE), mut f.items.slice_mut(0, SIZE), mut jet) == 0.0
}

test "equal surface elevations across an uneven bed produce no current" {
    let deck = Vec.filled<f32>(DECK_SIZE, 0.0)
    let k: u64 = 123
    deck[BED + k] = 0.146
    deck[BED + k + 1] = 0.148
    deck[k] = 0.006
    deck[k + 1] = 0.004
    transfer(mut deck.items.slice_mut(0, DECK_SIZE), k, k + 1, true)
    assert deck[DH + k].abs() < 0.00000001
    assert deck[DMX + k].abs() < 0.00000001
    assert deck[DMX + k + 1].abs() < 0.00000001
}
`,"pool/surface_tests.blood":`namespace pool

test "collision height samples both cell-centred surfaces up to the walls" {
    let f = Vec.filled<f32>(SIZE, 0.0)
    f[CELLS - 1] = 0.1
    f[RIPPLE + RC - 1] = -0.003
    assert (pool_surface(f, 4.0, 2.5) - 0.097).abs() < 0.000001
    assert (pool_surface(f, 7.0, 3.0) - 0.097).abs() < 0.000001
    assert pool_surface(f, -4.0, -2.5) == 0.0
    f[CELLS / 2 + WIDTH / 2] = 0.2
    f[RIPPLE + RC / 2 + RW / 2] = 0.004
    assert (pool_surface(f, 0.0, 0.0) - 0.051).abs() < 0.000001
}

test "a short-wave corner impact creates a local lip without adding water" {
    let f = Vec.filled<f32>(SIZE, 0.0)
    agitate(mut f.items.slice_mut(0, SIZE), 4.0, 2.5, 0.00009, -0.3, 1.0, 7.0)
    for _ in 0..4 { ripples(mut f.items.slice_mut(0, SIZE), 0.8) }
    let net: f64 = 0.0
    let peak: f32 = 0.0
    for i in 0..RC {
        net += f[RIPPLE + i].to_f64()
        peak = peak.max(f[RIPPLE + i])
    }
    assert net.abs() < 0.000001
    assert f[RIPPLE + RC - 1] < -0.0001 && peak > 0.00001
    assert f[RIPPLE] == 0.0
    assert f[CELLS - 1] == 0.0
}

test "air persists after impact, drifts with momentum and dissipates" {
    let f = Vec.filled<f32>(SIZE, 0.0)
    agitate(mut f.items.slice_mut(0, SIZE), 0.0, 0.0, 0.0002, 4.0, 0.0, 8.0)
    let initial: f32 = 0.0
    for i in 0..CELLS { initial += f[AIR + i] }
    for _ in 0..6 { carry_bubbles(mut f.items.slice_mut(0, SIZE)) }
    let sum: f32 = 0.0
    let drift: f32 = 0.0
    for i in 0..CELLS {
        let a = f[AIR + i]
        assert a >= 0.0 && a <= 1.0
        sum += a
        drift += a * ((i % WIDTH).to_f32() + 0.5 - WIDTH.to_f32() * 0.5)
    }
    assert sum > 0.5 * initial && sum < initial
    assert drift > 0.01 * sum
}

test "nonbreaking wind stays clear, the same fingertip impulse entrains air" {
    let f = Vec.filled<f32>(SIZE, 0.0)
    let center = CELLS / 2 + WIDTH / 2
    gust(mut f.items.slice_mut(0, SIZE), 0.0, 0.0, 0.27, 0.19)
    assert f[center] < 0.0 && f[AIR + center] == 0.0
    poke(mut f.items.slice_mut(0, SIZE), 0.0, 0.0, 0.27, 0.19)
    assert f[AIR + center] > 0.0
}

test "independent wakes survive a new impact at the opposite edge" {
    let f = Vec.filled<f32>(SIZE, 0.0)
    let b = Ball {}
    agitate(mut f.items.slice_mut(0, SIZE), -4.0, -2.5, 0.0001, 0.4, 0.7, 7.5)
    step(mut f.items.slice_mut(0, SIZE), mut b, 1.4, 0.85)
    let corner = f[RIPPLE]
    assert corner < 0.0 && f[AIR] > 0.0
    agitate(mut f.items.slice_mut(0, SIZE), 4.0, 2.5, 0.0001, -0.4, -0.7, 7.5)
    step(mut f.items.slice_mut(0, SIZE), mut b, 1.4, 0.85)
    assert f[RIPPLE] < corner
    assert (f[RIPPLE + RC - 1] - corner).abs() < 0.000001
    assert f[AIR] > 0.0 && f[AIR + CELLS - 1] > 0.0
    assert f[AIR + CELLS / 2 + WIDTH / 2] == 0.0
    assert pool_surface(f, 0.0, 0.0) == 0.0
}

test "a moving ball entrains air at its waterline but not at the bottom" {
    let f = Vec.filled<f32>(SIZE, 0.0)
    let b = Ball { radius: 0.265, y: -1.0, vx: 3.0 }
    let shoulder = CELLS / 2 + WIDTH / 2 + 6 * WIDTH
    wake(mut f.items.slice_mut(0, SIZE), b, 0.0)
    assert f[AIR + shoulder] == 0.0
    b.y = 0.0
    wake(mut f.items.slice_mut(0, SIZE), b, 0.0)
    assert f[AIR + shoulder] > 0.0
    assert f[AIR + CELLS / 2 + WIDTH / 2] == 0.0
}

test "a rain ring takes its energy from the drop even beside a wall" {
    let f = Vec.filled<f32>(SIZE, 0.0)
    let speed: f32 = 8.0
    let amount: f32 = 0.00000002
    for side in 0..2 {
        let x = 4.0 * side.to_f32()
        rain_contact(mut f.items.slice_mut(0, SIZE), x, 2.5, speed, amount)
        let energy: f32 = 0.0
        let net: f32 = 0.0
        for i in RV..RV + RC {
            let velocity = f[i] / DT
            energy += velocity * velocity
            net += velocity
            f[i] = 0.0
        }
        let ratio = energy * RDX * RDX / (WAVE_NUMBER * amount * speed * speed)
        assert (ratio - 0.02).abs() < 0.00001
        assert net.abs() < 0.00001
    }
}
`};/**
 * @license
 * Copyright 2010-2026 Three.js Authors
 * SPDX-License-Identifier: MIT
 */var Hc=0,tl=1,Wc=2;var Hs=1,Xc=2,ns=3,ri=0,Ht=1,qt=2,wi=0,is=1,nl=2,il=3,sl=4,Ti=5;var rn=100,qc=101,jc=102,Yc=103,Zc=104,Kc=200,Dn=201,Jc=202,$c=203,rl=204,al=205,Qc=206,eu=207,tu=208,nu=209,iu=210,su=211,ru=212,au=213,ou=214,Fr=0,Or=1,Br=2,qi=3,kr=4,Vr=5,Gr=6,Hr=7,ol=0,lu=1,cu=2,Ln=0,ll=1,cl=2,ul=3,hl=4,dl=5,fl=6,pl=7;var ml=300,Wn=301,ai=302,Ws=303,Xs=304,Wr=1e3,An=1001,ji=1002,st=1003,ya=1004;var gl=1005;var _t=1006,uu=1007;var Ei=1008;var Qt=1009,xl=1010,_l=1011,ss=1012,ba=1013,en=1014,Wt=1015,vn=1016,Sa=1017,Ma=1018,Ai=1020,vl=35902,yl=35899,bl=1021,Sl=1022,yn=1023,Cn=1026,Nn=1027,rs=1028,wa=1029,oi=1030,Ta=1031;var Ea=1033,qs=33776,js=33777,Ys=33778,Zs=33779,Aa=35840,Ra=35841,Ca=35842,Ia=35843,Pa=36196,Da=37492,La=37496,Na=37488,Ua=37489,Ks=37490,za=37491,Fa=37808,Oa=37809,Ba=37810,ka=37811,Va=37812,Ga=37813,Ha=37814,Wa=37815,Xa=37816,qa=37817,ja=37818,Ya=37819,Za=37820,Ka=37821,Ja=36492,$a=36494,Qa=36495,eo=36283,to=36284,Js=36285,no=36286;var gs=2300,Xr=2301,Nr=2302,jo=2303,Yo=2400,Zo=2401,Ko=2402;var hu=3200;var Ml=0,du=1,Xn="",Vt="srgb",xs="srgb-linear",_s="linear",et="srgb";var Ur=7680;var fu=519,pu=512,mu=513,gu=514,wl=515,xu=516,_u=517,Tl=518,El=519,Al=35044,Rl=35048;var Cl="300 es",nn=2e3,vs=2001;function Uh(i){for(let e=i.length-1;e>=0;--e)if(i[e]>=65535)return!0;return!1}var zh={Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,Int32Array,Uint32Array,Float32Array,Float64Array};typeof Float16Array<"u"&&(zh.Float16Array=Float16Array);function Fh(i){return ArrayBuffer.isView(i)&&!(i instanceof DataView)}function Yi(i){return document.createElementNS("http://www.w3.org/1999/xhtml",i)}function vu(){let i=Yi("canvas");return i.style.display="block",i}var cc={},Zi=null;function ys(...i){let e="THREE."+i.shift();Zi?Zi("log",e,...i):console.log(e,...i)}function yu(i){let e=i[0];if(typeof e=="string"&&e.startsWith("TSL:")){let t=i[1];t&&t.isStackTrace?i[0]+=" "+t.getLocation():i[1]='Stack trace not available. Enable "THREE.Node.captureStackTrace" to capture stack traces.'}return i}function Ue(...i){i=yu(i);let e="THREE."+i.shift();if(Zi)Zi("warn",e,...i);else{let t=i[0];t&&t.isStackTrace?console.warn(t.getError(e)):console.warn(e,...i)}}function Ne(...i){i=yu(i);let e="THREE."+i.shift();if(Zi)Zi("error",e,...i);else{let t=i[0];t&&t.isStackTrace?console.error(t.getError(e)):console.error(e,...i)}}function Rn(...i){let e=i.join(" ");e in cc||(cc[e]=!0,Ue(...i))}function bu(i,e,t){return new Promise(function(n,s){function r(){switch(i.clientWaitSync(e,i.SYNC_FLUSH_COMMANDS_BIT,0)){case i.WAIT_FAILED:s();break;case i.TIMEOUT_EXPIRED:setTimeout(r,t);break;default:n()}}setTimeout(r,t)})}var Su={[Fr]:Fr,[Br]:Gr,[kr]:kr,[qi]:Vr,[Or]:Or,[Gr]:Br,[Hr]:Hr,[Vr]:qi},In=class{addEventListener(e,t){this._listeners===void 0&&(this._listeners={});let n=this._listeners;n[e]===void 0&&(n[e]=[]),n[e].indexOf(t)===-1&&n[e].push(t)}hasEventListener(e,t){let n=this._listeners;return n===void 0?!1:n[e]!==void 0&&n[e].indexOf(t)!==-1}removeEventListener(e,t){let n=this._listeners;if(n===void 0)return;let s=n[e];if(s!==void 0){let r=s.indexOf(t);r!==-1&&s.splice(r,1)}}dispatchEvent(e){let t=this._listeners;if(t===void 0)return;let n=t[e.type];if(n!==void 0){e.target=this;let s=n.slice(0);for(let r=0,a=s.length;r<a;r++)s[r].call(this,e);e.target=null}}},Nt=["00","01","02","03","04","05","06","07","08","09","0a","0b","0c","0d","0e","0f","10","11","12","13","14","15","16","17","18","19","1a","1b","1c","1d","1e","1f","20","21","22","23","24","25","26","27","28","29","2a","2b","2c","2d","2e","2f","30","31","32","33","34","35","36","37","38","39","3a","3b","3c","3d","3e","3f","40","41","42","43","44","45","46","47","48","49","4a","4b","4c","4d","4e","4f","50","51","52","53","54","55","56","57","58","59","5a","5b","5c","5d","5e","5f","60","61","62","63","64","65","66","67","68","69","6a","6b","6c","6d","6e","6f","70","71","72","73","74","75","76","77","78","79","7a","7b","7c","7d","7e","7f","80","81","82","83","84","85","86","87","88","89","8a","8b","8c","8d","8e","8f","90","91","92","93","94","95","96","97","98","99","9a","9b","9c","9d","9e","9f","a0","a1","a2","a3","a4","a5","a6","a7","a8","a9","aa","ab","ac","ad","ae","af","b0","b1","b2","b3","b4","b5","b6","b7","b8","b9","ba","bb","bc","bd","be","bf","c0","c1","c2","c3","c4","c5","c6","c7","c8","c9","ca","cb","cc","cd","ce","cf","d0","d1","d2","d3","d4","d5","d6","d7","d8","d9","da","db","dc","dd","de","df","e0","e1","e2","e3","e4","e5","e6","e7","e8","e9","ea","eb","ec","ed","ee","ef","f0","f1","f2","f3","f4","f5","f6","f7","f8","f9","fa","fb","fc","fd","fe","ff"];var bo=Math.PI/180,qr=180/Math.PI;function Ri(){let i=Math.random()*4294967295|0,e=Math.random()*4294967295|0,t=Math.random()*4294967295|0,n=Math.random()*4294967295|0;return(Nt[i&255]+Nt[i>>8&255]+Nt[i>>16&255]+Nt[i>>24&255]+"-"+Nt[e&255]+Nt[e>>8&255]+"-"+Nt[e>>16&15|64]+Nt[e>>24&255]+"-"+Nt[t&63|128]+Nt[t>>8&255]+"-"+Nt[t>>16&255]+Nt[t>>24&255]+Nt[n&255]+Nt[n>>8&255]+Nt[n>>16&255]+Nt[n>>24&255]).toLowerCase()}function We(i,e,t){return Math.max(e,Math.min(t,i))}function Oh(i,e){return(i%e+e)%e}function So(i,e,t){return(1-t)*i+t*e}function io(i){return Math.pow(2,Math.floor(Math.log2(i)))}function so(i){switch(i.constructor){case Uint32Array:return 4294967295;case Uint16Array:return 65535;case Uint8Array:case Uint8ClampedArray:return 255;case Int32Array:return 2147483647;case Int16Array:return 32767;case Int8Array:return 127;default:return}}function Mu(i,e){if(e.constructor===Float32Array||typeof Float16Array<"u"&&e.constructor===Float16Array)return i;let t=so(e);if(t===void 0)throw new Error("THREE.MathUtils: Invalid component type.");return Math.max(i/t,-1)}function wu(i,e){if(e.constructor===Float32Array||typeof Float16Array<"u"&&e.constructor===Float16Array)return i;let t=so(e);if(t===void 0)throw new Error("THREE.MathUtils: Invalid component type.");return Math.round(i*t)}var we=class{static{this.prototype.isVector2=!0}constructor(e=0,t=0){this.x=e,this.y=t}get width(){return this.x}set width(e){this.x=e}get height(){return this.y}set height(e){this.y=e}set(e,t){return this.x=e,this.y=t,this}setScalar(e){return this.x=e,this.y=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;default:throw new Error("THREE.Vector2: index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;default:throw new Error("THREE.Vector2: index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y)}copy(e){return this.x=e.x,this.y=e.y,this}add(e){return this.x+=e.x,this.y+=e.y,this}addScalar(e){return this.x+=e,this.y+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this}subScalar(e){return this.x-=e,this.y-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this}multiply(e){return this.x*=e.x,this.y*=e.y,this}multiplyScalar(e){return this.x*=e,this.y*=e,this}divide(e){return this.x/=e.x,this.y/=e.y,this}divideScalar(e){return this.multiplyScalar(1/e)}applyMatrix3(e){let t=this.x,n=this.y,s=e.elements;return this.x=s[0]*t+s[3]*n+s[6],this.y=s[1]*t+s[4]*n+s[7],this}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this}clamp(e,t){return this.x=We(this.x,e.x,t.x),this.y=We(this.y,e.y,t.y),this}clampScalar(e,t){return this.x=We(this.x,e,t),this.y=We(this.y,e,t),this}clampLength(e,t){let n=this.length();return this.divideScalar(n||1).multiplyScalar(We(n,e,t))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this}negate(){return this.x=-this.x,this.y=-this.y,this}dot(e){return this.x*e.x+this.y*e.y}cross(e){return this.x*e.y-this.y*e.x}lengthSq(){return this.x*this.x+this.y*this.y}length(){return Math.sqrt(this.x*this.x+this.y*this.y)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)}normalize(){return this.divideScalar(this.length()||1)}angle(){return Math.atan2(-this.y,-this.x)+Math.PI}angleTo(e){let t=Math.sqrt(this.lengthSq()*e.lengthSq());if(t===0)return Math.PI/2;let n=this.dot(e)/t;return Math.acos(We(n,-1,1))}distanceTo(e){return Math.sqrt(this.distanceToSquared(e))}distanceToSquared(e){let t=this.x-e.x,n=this.y-e.y;return t*t+n*n}manhattanDistanceTo(e){return Math.abs(this.x-e.x)+Math.abs(this.y-e.y)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this}lerpVectors(e,t,n){return this.x=e.x+(t.x-e.x)*n,this.y=e.y+(t.y-e.y)*n,this}equals(e){return e.x===this.x&&e.y===this.y}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this}rotateAround(e,t){let n=Math.cos(t),s=Math.sin(t),r=this.x-e.x,a=this.y-e.y;return this.x=r*n-a*s+e.x,this.y=r*s+a*n+e.y,this}random(){return this.x=Math.random(),this.y=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y}},Xt=class{constructor(e=0,t=0,n=0,s=1){this.isQuaternion=!0,this._x=e,this._y=t,this._z=n,this._w=s}static slerpFlat(e,t,n,s,r,a,o){let l=n[s+0],c=n[s+1],u=n[s+2],d=n[s+3],h=r[a+0],f=r[a+1],x=r[a+2],y=r[a+3];if(d!==y||l!==h||c!==f||u!==x){let p=l*h+c*f+u*x+d*y;p<0&&(h=-h,f=-f,x=-x,y=-y,p=-p);let m=1-o;if(p<.9995){let M=Math.acos(p),R=Math.sin(M);m=Math.sin(m*M)/R,o=Math.sin(o*M)/R,l=l*m+h*o,c=c*m+f*o,u=u*m+x*o,d=d*m+y*o}else{l=l*m+h*o,c=c*m+f*o,u=u*m+x*o,d=d*m+y*o;let M=1/Math.sqrt(l*l+c*c+u*u+d*d);l*=M,c*=M,u*=M,d*=M}}e[t]=l,e[t+1]=c,e[t+2]=u,e[t+3]=d}static multiplyQuaternionsFlat(e,t,n,s,r,a){let o=n[s],l=n[s+1],c=n[s+2],u=n[s+3],d=r[a],h=r[a+1],f=r[a+2],x=r[a+3];return e[t]=o*x+u*d+l*f-c*h,e[t+1]=l*x+u*h+c*d-o*f,e[t+2]=c*x+u*f+o*h-l*d,e[t+3]=u*x-o*d-l*h-c*f,e}get x(){return this._x}set x(e){this._x=e,this._onChangeCallback()}get y(){return this._y}set y(e){this._y=e,this._onChangeCallback()}get z(){return this._z}set z(e){this._z=e,this._onChangeCallback()}get w(){return this._w}set w(e){this._w=e,this._onChangeCallback()}set(e,t,n,s){return this._x=e,this._y=t,this._z=n,this._w=s,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._w)}copy(e){return this._x=e.x,this._y=e.y,this._z=e.z,this._w=e.w,this._onChangeCallback(),this}setFromEuler(e,t=!0){let n=e._x,s=e._y,r=e._z,a=e._order,o=Math.cos,l=Math.sin,c=o(n/2),u=o(s/2),d=o(r/2),h=l(n/2),f=l(s/2),x=l(r/2);switch(a){case"XYZ":this._x=h*u*d+c*f*x,this._y=c*f*d-h*u*x,this._z=c*u*x+h*f*d,this._w=c*u*d-h*f*x;break;case"YXZ":this._x=h*u*d+c*f*x,this._y=c*f*d-h*u*x,this._z=c*u*x-h*f*d,this._w=c*u*d+h*f*x;break;case"ZXY":this._x=h*u*d-c*f*x,this._y=c*f*d+h*u*x,this._z=c*u*x+h*f*d,this._w=c*u*d-h*f*x;break;case"ZYX":this._x=h*u*d-c*f*x,this._y=c*f*d+h*u*x,this._z=c*u*x-h*f*d,this._w=c*u*d+h*f*x;break;case"YZX":this._x=h*u*d+c*f*x,this._y=c*f*d+h*u*x,this._z=c*u*x-h*f*d,this._w=c*u*d-h*f*x;break;case"XZY":this._x=h*u*d-c*f*x,this._y=c*f*d-h*u*x,this._z=c*u*x+h*f*d,this._w=c*u*d+h*f*x;break;default:Ue("Quaternion: .setFromEuler() encountered an unknown order: "+a)}return t===!0&&this._onChangeCallback(),this}setFromAxisAngle(e,t){let n=t/2,s=Math.sin(n);return this._x=e.x*s,this._y=e.y*s,this._z=e.z*s,this._w=Math.cos(n),this._onChangeCallback(),this}setFromRotationMatrix(e){let t=e.elements,n=t[0],s=t[4],r=t[8],a=t[1],o=t[5],l=t[9],c=t[2],u=t[6],d=t[10],h=n+o+d;if(h>0){let f=.5/Math.sqrt(h+1);this._w=.25/f,this._x=(u-l)*f,this._y=(r-c)*f,this._z=(a-s)*f}else if(n>o&&n>d){let f=2*Math.sqrt(1+n-o-d);this._w=(u-l)/f,this._x=.25*f,this._y=(s+a)/f,this._z=(r+c)/f}else if(o>d){let f=2*Math.sqrt(1+o-n-d);this._w=(r-c)/f,this._x=(s+a)/f,this._y=.25*f,this._z=(l+u)/f}else{let f=2*Math.sqrt(1+d-n-o);this._w=(a-s)/f,this._x=(r+c)/f,this._y=(l+u)/f,this._z=.25*f}return this._onChangeCallback(),this}setFromUnitVectors(e,t){let n=e.dot(t)+1;return n<1e-8?(n=0,Math.abs(e.x)>Math.abs(e.z)?(this._x=-e.y,this._y=e.x,this._z=0,this._w=n):(this._x=0,this._y=-e.z,this._z=e.y,this._w=n)):(this._x=e.y*t.z-e.z*t.y,this._y=e.z*t.x-e.x*t.z,this._z=e.x*t.y-e.y*t.x,this._w=n),this.normalize()}angleTo(e){return 2*Math.acos(Math.abs(We(this.dot(e),-1,1)))}rotateTowards(e,t){let n=this.angleTo(e);if(n===0)return this;let s=Math.min(1,t/n);return this.slerp(e,s),this}identity(){return this.set(0,0,0,1)}invert(){return this.conjugate()}conjugate(){return this._x*=-1,this._y*=-1,this._z*=-1,this._onChangeCallback(),this}dot(e){return this._x*e._x+this._y*e._y+this._z*e._z+this._w*e._w}lengthSq(){return this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w}length(){return Math.sqrt(this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w)}normalize(){let e=this.length();return e===0?(this._x=0,this._y=0,this._z=0,this._w=1):(e=1/e,this._x=this._x*e,this._y=this._y*e,this._z=this._z*e,this._w=this._w*e),this._onChangeCallback(),this}multiply(e){return this.multiplyQuaternions(this,e)}premultiply(e){return this.multiplyQuaternions(e,this)}multiplyQuaternions(e,t){let n=e._x,s=e._y,r=e._z,a=e._w,o=t._x,l=t._y,c=t._z,u=t._w;return this._x=n*u+a*o+s*c-r*l,this._y=s*u+a*l+r*o-n*c,this._z=r*u+a*c+n*l-s*o,this._w=a*u-n*o-s*l-r*c,this._onChangeCallback(),this}slerp(e,t){let n=e._x,s=e._y,r=e._z,a=e._w,o=this.dot(e);o<0&&(n=-n,s=-s,r=-r,a=-a,o=-o);let l=1-t;if(o<.9995){let c=Math.acos(o),u=Math.sin(c);l=Math.sin(l*c)/u,t=Math.sin(t*c)/u,this._x=this._x*l+n*t,this._y=this._y*l+s*t,this._z=this._z*l+r*t,this._w=this._w*l+a*t,this._onChangeCallback()}else this._x=this._x*l+n*t,this._y=this._y*l+s*t,this._z=this._z*l+r*t,this._w=this._w*l+a*t,this.normalize();return this}slerpQuaternions(e,t,n){return this.copy(e).slerp(t,n)}random(){let e=2*Math.PI*Math.random(),t=2*Math.PI*Math.random(),n=Math.random(),s=Math.sqrt(1-n),r=Math.sqrt(n);return this.set(s*Math.sin(e),s*Math.cos(e),r*Math.sin(t),r*Math.cos(t))}equals(e){return e._x===this._x&&e._y===this._y&&e._z===this._z&&e._w===this._w}fromArray(e,t=0){return this._x=e[t],this._y=e[t+1],this._z=e[t+2],this._w=e[t+3],this._onChangeCallback(),this}toArray(e=[],t=0){return e[t]=this._x,e[t+1]=this._y,e[t+2]=this._z,e[t+3]=this._w,e}fromBufferAttribute(e,t){return this._x=e.getX(t),this._y=e.getY(t),this._z=e.getZ(t),this._w=e.getW(t),this._onChangeCallback(),this}toJSON(){return this.toArray()}_onChange(e){return this._onChangeCallback=e,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._w}},I=class{static{this.prototype.isVector3=!0}constructor(e=0,t=0,n=0){this.x=e,this.y=t,this.z=n}set(e,t,n){return n===void 0&&(n=this.z),this.x=e,this.y=t,this.z=n,this}setScalar(e){return this.x=e,this.y=e,this.z=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setZ(e){return this.z=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;case 2:this.z=t;break;default:throw new Error("THREE.Vector3: index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;case 2:return this.z;default:throw new Error("THREE.Vector3: index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y,this.z)}copy(e){return this.x=e.x,this.y=e.y,this.z=e.z,this}add(e){return this.x+=e.x,this.y+=e.y,this.z+=e.z,this}addScalar(e){return this.x+=e,this.y+=e,this.z+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this.z=e.z+t.z,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this.z+=e.z*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this.z-=e.z,this}subScalar(e){return this.x-=e,this.y-=e,this.z-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this.z=e.z-t.z,this}multiply(e){return this.x*=e.x,this.y*=e.y,this.z*=e.z,this}multiplyScalar(e){return this.x*=e,this.y*=e,this.z*=e,this}multiplyVectors(e,t){return this.x=e.x*t.x,this.y=e.y*t.y,this.z=e.z*t.z,this}applyEuler(e){return this.applyQuaternion(uc.setFromEuler(e))}applyAxisAngle(e,t){return this.applyQuaternion(uc.setFromAxisAngle(e,t))}applyMatrix3(e){let t=this.x,n=this.y,s=this.z,r=e.elements;return this.x=r[0]*t+r[3]*n+r[6]*s,this.y=r[1]*t+r[4]*n+r[7]*s,this.z=r[2]*t+r[5]*n+r[8]*s,this}applyNormalMatrix(e){return this.applyMatrix3(e).normalize()}applyMatrix4(e){let t=this.x,n=this.y,s=this.z,r=e.elements,a=1/(r[3]*t+r[7]*n+r[11]*s+r[15]);return this.x=(r[0]*t+r[4]*n+r[8]*s+r[12])*a,this.y=(r[1]*t+r[5]*n+r[9]*s+r[13])*a,this.z=(r[2]*t+r[6]*n+r[10]*s+r[14])*a,this}applyQuaternion(e){let t=this.x,n=this.y,s=this.z,r=e.x,a=e.y,o=e.z,l=e.w,c=2*(a*s-o*n),u=2*(o*t-r*s),d=2*(r*n-a*t);return this.x=t+l*c+a*d-o*u,this.y=n+l*u+o*c-r*d,this.z=s+l*d+r*u-a*c,this}project(e){return this.applyMatrix4(e.matrixWorldInverse).applyMatrix4(e.projectionMatrix)}unproject(e){return this.applyMatrix4(e.projectionMatrixInverse).applyMatrix4(e.matrixWorld)}transformDirection(e){let t=this.x,n=this.y,s=this.z,r=e.elements;return this.x=r[0]*t+r[4]*n+r[8]*s,this.y=r[1]*t+r[5]*n+r[9]*s,this.z=r[2]*t+r[6]*n+r[10]*s,this.normalize()}divide(e){return this.x/=e.x,this.y/=e.y,this.z/=e.z,this}divideScalar(e){return this.multiplyScalar(1/e)}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this.z=Math.min(this.z,e.z),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this.z=Math.max(this.z,e.z),this}clamp(e,t){return this.x=We(this.x,e.x,t.x),this.y=We(this.y,e.y,t.y),this.z=We(this.z,e.z,t.z),this}clampScalar(e,t){return this.x=We(this.x,e,t),this.y=We(this.y,e,t),this.z=We(this.z,e,t),this}clampLength(e,t){let n=this.length();return this.divideScalar(n||1).multiplyScalar(We(n,e,t))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this}dot(e){return this.x*e.x+this.y*e.y+this.z*e.z}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)}normalize(){return this.divideScalar(this.length()||1)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this.z+=(e.z-this.z)*t,this}lerpVectors(e,t,n){return this.x=e.x+(t.x-e.x)*n,this.y=e.y+(t.y-e.y)*n,this.z=e.z+(t.z-e.z)*n,this}cross(e){return this.crossVectors(this,e)}crossVectors(e,t){let n=e.x,s=e.y,r=e.z,a=t.x,o=t.y,l=t.z;return this.x=s*l-r*o,this.y=r*a-n*l,this.z=n*o-s*a,this}projectOnVector(e){let t=e.lengthSq();if(t===0)return this.set(0,0,0);let n=e.dot(this)/t;return this.copy(e).multiplyScalar(n)}projectOnPlane(e){return Mo.copy(this).projectOnVector(e),this.sub(Mo)}reflect(e){return this.sub(Mo.copy(e).multiplyScalar(2*this.dot(e)))}angleTo(e){let t=Math.sqrt(this.lengthSq()*e.lengthSq());if(t===0)return Math.PI/2;let n=this.dot(e)/t;return Math.acos(We(n,-1,1))}distanceTo(e){return Math.sqrt(this.distanceToSquared(e))}distanceToSquared(e){let t=this.x-e.x,n=this.y-e.y,s=this.z-e.z;return t*t+n*n+s*s}manhattanDistanceTo(e){return Math.abs(this.x-e.x)+Math.abs(this.y-e.y)+Math.abs(this.z-e.z)}setFromSpherical(e){return this.setFromSphericalCoords(e.radius,e.phi,e.theta)}setFromSphericalCoords(e,t,n){let s=Math.sin(t)*e;return this.x=s*Math.sin(n),this.y=Math.cos(t)*e,this.z=s*Math.cos(n),this}setFromCylindrical(e){return this.setFromCylindricalCoords(e.radius,e.theta,e.y)}setFromCylindricalCoords(e,t,n){return this.x=e*Math.sin(t),this.y=n,this.z=e*Math.cos(t),this}setFromMatrixPosition(e){let t=e.elements;return this.x=t[12],this.y=t[13],this.z=t[14],this}setFromMatrixScale(e){let t=this.setFromMatrixColumn(e,0).length(),n=this.setFromMatrixColumn(e,1).length(),s=this.setFromMatrixColumn(e,2).length();return this.x=t,this.y=n,this.z=s,this}setFromMatrixColumn(e,t){return this.fromArray(e.elements,t*4)}setFromMatrix3Column(e,t){return this.fromArray(e.elements,t*3)}setFromEuler(e){return this.x=e._x,this.y=e._y,this.z=e._z,this}setFromColor(e){return this.x=e.r,this.y=e.g,this.z=e.b,this}equals(e){return e.x===this.x&&e.y===this.y&&e.z===this.z}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this.z=e[t+2],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e[t+2]=this.z,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this.z=e.getZ(t),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this}randomDirection(){let e=Math.random()*Math.PI*2,t=Math.random()*2-1,n=Math.sqrt(1-t*t);return this.x=n*Math.cos(e),this.y=t,this.z=n*Math.sin(e),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z}},Mo=new I,uc=new Xt,Oe=class{static{this.prototype.isMatrix3=!0}constructor(e,t,n,s,r,a,o,l,c){this.elements=[1,0,0,0,1,0,0,0,1],e!==void 0&&this.set(e,t,n,s,r,a,o,l,c)}set(e,t,n,s,r,a,o,l,c){let u=this.elements;return u[0]=e,u[1]=s,u[2]=o,u[3]=t,u[4]=r,u[5]=l,u[6]=n,u[7]=a,u[8]=c,this}identity(){return this.set(1,0,0,0,1,0,0,0,1),this}copy(e){let t=this.elements,n=e.elements;return t[0]=n[0],t[1]=n[1],t[2]=n[2],t[3]=n[3],t[4]=n[4],t[5]=n[5],t[6]=n[6],t[7]=n[7],t[8]=n[8],this}extractBasis(e,t,n){return e.setFromMatrix3Column(this,0),t.setFromMatrix3Column(this,1),n.setFromMatrix3Column(this,2),this}setFromMatrix4(e){let t=e.elements;return this.set(t[0],t[4],t[8],t[1],t[5],t[9],t[2],t[6],t[10]),this}multiply(e){return this.multiplyMatrices(this,e)}premultiply(e){return this.multiplyMatrices(e,this)}multiplyMatrices(e,t){let n=e.elements,s=t.elements,r=this.elements,a=n[0],o=n[3],l=n[6],c=n[1],u=n[4],d=n[7],h=n[2],f=n[5],x=n[8],y=s[0],p=s[3],m=s[6],M=s[1],R=s[4],w=s[7],E=s[2],S=s[5],g=s[8];return r[0]=a*y+o*M+l*E,r[3]=a*p+o*R+l*S,r[6]=a*m+o*w+l*g,r[1]=c*y+u*M+d*E,r[4]=c*p+u*R+d*S,r[7]=c*m+u*w+d*g,r[2]=h*y+f*M+x*E,r[5]=h*p+f*R+x*S,r[8]=h*m+f*w+x*g,this}multiplyScalar(e){let t=this.elements;return t[0]*=e,t[3]*=e,t[6]*=e,t[1]*=e,t[4]*=e,t[7]*=e,t[2]*=e,t[5]*=e,t[8]*=e,this}determinant(){let e=this.elements,t=e[0],n=e[1],s=e[2],r=e[3],a=e[4],o=e[5],l=e[6],c=e[7],u=e[8];return t*a*u-t*o*c-n*r*u+n*o*l+s*r*c-s*a*l}invert(){let e=this.elements,t=e[0],n=e[1],s=e[2],r=e[3],a=e[4],o=e[5],l=e[6],c=e[7],u=e[8],d=u*a-o*c,h=o*l-u*r,f=c*r-a*l,x=t*d+n*h+s*f;if(x===0)return this.set(0,0,0,0,0,0,0,0,0);let y=1/x;return e[0]=d*y,e[1]=(s*c-u*n)*y,e[2]=(o*n-s*a)*y,e[3]=h*y,e[4]=(u*t-s*l)*y,e[5]=(s*r-o*t)*y,e[6]=f*y,e[7]=(n*l-c*t)*y,e[8]=(a*t-n*r)*y,this}transpose(){let e,t=this.elements;return e=t[1],t[1]=t[3],t[3]=e,e=t[2],t[2]=t[6],t[6]=e,e=t[5],t[5]=t[7],t[7]=e,this}getNormalMatrix(e){return this.setFromMatrix4(e).invert().transpose()}transposeIntoArray(e){let t=this.elements;return e[0]=t[0],e[1]=t[3],e[2]=t[6],e[3]=t[1],e[4]=t[4],e[5]=t[7],e[6]=t[2],e[7]=t[5],e[8]=t[8],this}setUvTransform(e,t,n,s,r,a,o){let l=Math.cos(r),c=Math.sin(r);return this.set(n*l,n*c,-n*(l*a+c*o)+a+e,-s*c,s*l,-s*(-c*a+l*o)+o+t,0,0,1),this}scale(e,t){return Rn("Matrix3: .scale() is deprecated. Use .makeScale() instead."),this.premultiply(wo.makeScale(e,t)),this}rotate(e){return Rn("Matrix3: .rotate() is deprecated. Use .makeRotation() instead."),this.premultiply(wo.makeRotation(-e)),this}translate(e,t){return Rn("Matrix3: .translate() is deprecated. Use .makeTranslation() instead."),this.premultiply(wo.makeTranslation(e,t)),this}makeTranslation(e,t){return e.isVector2?this.set(1,0,e.x,0,1,e.y,0,0,1):this.set(1,0,e,0,1,t,0,0,1),this}makeRotation(e){let t=Math.cos(e),n=Math.sin(e);return this.set(t,-n,0,n,t,0,0,0,1),this}makeScale(e,t){return this.set(e,0,0,0,t,0,0,0,1),this}equals(e){let t=this.elements,n=e.elements;for(let s=0;s<9;s++)if(t[s]!==n[s])return!1;return!0}fromArray(e,t=0){for(let n=0;n<9;n++)this.elements[n]=e[n+t];return this}toArray(e=[],t=0){let n=this.elements;return e[t]=n[0],e[t+1]=n[1],e[t+2]=n[2],e[t+3]=n[3],e[t+4]=n[4],e[t+5]=n[5],e[t+6]=n[6],e[t+7]=n[7],e[t+8]=n[8],e}clone(){return new this.constructor().fromArray(this.elements)}},wo=new Oe,hc=new Oe().set(.4123908,.3575843,.1804808,.212639,.7151687,.0721923,.0193308,.1191948,.9505322),dc=new Oe().set(3.2409699,-1.5373832,-.4986108,-.9692436,1.8759675,.0415551,.0556301,-.203977,1.0569715);function Bh(){let i={enabled:!0,workingColorSpace:xs,spaces:{},convert:function(s,r,a){return this.enabled===!1||r===a||!r||!a||(this.spaces[r].transfer===et&&(s.r=Hn(s.r),s.g=Hn(s.g),s.b=Hn(s.b)),this.spaces[r].primaries!==this.spaces[a].primaries&&(s.applyMatrix3(this.spaces[r].toXYZ),s.applyMatrix3(this.spaces[a].fromXYZ)),this.spaces[a].transfer===et&&(s.r=Xi(s.r),s.g=Xi(s.g),s.b=Xi(s.b))),s},workingToColorSpace:function(s,r){return this.convert(s,this.workingColorSpace,r)},colorSpaceToWorking:function(s,r){return this.convert(s,r,this.workingColorSpace)},getPrimaries:function(s){return this.spaces[s].primaries},getTransfer:function(s){return s===Xn?_s:this.spaces[s].transfer},getToneMappingMode:function(s){return this.spaces[s].outputColorSpaceConfig.toneMappingMode||"standard"},getLuminanceCoefficients:function(s,r=this.workingColorSpace){return s.fromArray(this.spaces[r].luminanceCoefficients)},define:function(s){Object.assign(this.spaces,s)},_getMatrix:function(s,r,a){return s.copy(this.spaces[a].fromXYZ).multiply(this.spaces[r].toXYZ)},_getDrawingBufferColorSpace:function(s){return this.spaces[s].outputColorSpaceConfig.drawingBufferColorSpace},_getUnpackColorSpace:function(s=this.workingColorSpace){return this.spaces[s].workingColorSpaceConfig.unpackColorSpace}},e=[.64,.33,.3,.6,.15,.06],t=[.2126,.7152,.0722],n=[.3127,.329];return i.define({[xs]:{primaries:e,whitePoint:n,transfer:_s,toXYZ:hc,fromXYZ:dc,luminanceCoefficients:t,workingColorSpaceConfig:{unpackColorSpace:Vt},outputColorSpaceConfig:{drawingBufferColorSpace:Vt}},[Vt]:{primaries:e,whitePoint:n,transfer:et,toXYZ:hc,fromXYZ:dc,luminanceCoefficients:t,outputColorSpaceConfig:{drawingBufferColorSpace:Vt}}}),i}var qe=Bh();function Hn(i){return i<.04045?i*.0773993808:Math.pow(i*.9478672986+.0521327014,2.4)}function Xi(i){return i<.0031308?i*12.92:1.055*Math.pow(i,.41666)-.055}var Pi,jr=class{static getDataURL(e,t="image/png"){if(/^data:/i.test(e.src)||typeof HTMLCanvasElement>"u")return e.src;let n;if(e instanceof HTMLCanvasElement)n=e;else{Pi===void 0&&(Pi=Yi("canvas")),Pi.width=e.width,Pi.height=e.height;let s=Pi.getContext("2d");e instanceof ImageData?s.putImageData(e,0,0):s.drawImage(e,0,0,e.width,e.height),n=Pi}return n.toDataURL(t)}static sRGBToLinear(e){if(typeof HTMLImageElement<"u"&&e instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&e instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&e instanceof ImageBitmap){let t=Yi("canvas");t.width=e.width,t.height=e.height;let n=t.getContext("2d");n.drawImage(e,0,0,e.width,e.height);let s=n.getImageData(0,0,e.width,e.height),r=s.data;for(let a=0;a<r.length;a++)r[a]=Hn(r[a]/255)*255;return n.putImageData(s,0,0),t}else if(e.data){let t=e.data.slice(0);for(let n=0;n<t.length;n++)t instanceof Uint8Array||t instanceof Uint8ClampedArray?t[n]=Math.floor(Hn(t[n]/255)*255):t[n]=Hn(t[n]);return{data:t,width:e.width,height:e.height}}else return Ue("ImageUtils.sRGBToLinear(): Unsupported image type. No color space conversion applied."),e}},kh=0,xi=class{constructor(e=null){this.isTextureSource=!0,Object.defineProperty(this,"id",{value:kh++}),this.uuid=Ri(),this.data=e,this.dataReady=!0,this.version=0}getSize(e){let t=this.data;return typeof HTMLVideoElement<"u"&&t instanceof HTMLVideoElement?e.set(t.videoWidth,t.videoHeight,0):typeof VideoFrame<"u"&&t instanceof VideoFrame?e.set(t.displayWidth,t.displayHeight,0):t!==null?e.set(t.width||0,t.height||0,t.depth||0):e.set(0,0,0),e}set needsUpdate(e){e===!0&&this.version++}toJSON(e){let t=e===void 0||typeof e=="string";if(!t&&e.images[this.uuid]!==void 0)return e.images[this.uuid];let n={uuid:this.uuid,url:""},s=this.data;if(s!==null){let r;if(Array.isArray(s)){r=[];for(let a=0,o=s.length;a<o;a++)s[a].isDataTexture?r.push(To(s[a].image)):r.push(To(s[a]))}else r=To(s);n.url=r}return t||(e.images[this.uuid]=n),n}};function To(i){return typeof HTMLImageElement<"u"&&i instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&i instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&i instanceof ImageBitmap?jr.getDataURL(i):i.data?{data:Array.from(i.data),width:i.width,height:i.height,type:i.data.constructor.name}:(Ue("Texture: Unable to serialize Texture."),{})}var Vh=0,Eo=new I,Ct=class i extends In{constructor(e=i.DEFAULT_IMAGE,t=i.DEFAULT_MAPPING,n=An,s=An,r=_t,a=Ei,o=yn,l=Qt,c=i.DEFAULT_ANISOTROPY,u=Xn){super(),this.isTexture=!0,Object.defineProperty(this,"id",{value:Vh++}),this.uuid=Ri(),this.name="",this.source=new xi(e),this.mipmaps=[],this.mapping=t,this.channel=0,this.wrapS=n,this.wrapT=s,this.magFilter=r,this.minFilter=a,this.anisotropy=c,this.format=o,this.internalFormat=null,this.type=l,this.offset=new we(0,0),this.repeat=new we(1,1),this.center=new we(0,0),this.rotation=0,this.matrixAutoUpdate=!0,this.matrix=new Oe,this.generateMipmaps=!0,this.mipmapsAutoUpdate=!0,this.premultiplyAlpha=!1,this.flipY=!0,this.unpackAlignment=4,this.colorSpace=u,this.userData={},this.updateRanges=[],this.version=0,this.onUpdate=null,this.renderTarget=null,this.isRenderTargetTexture=!1,this.isArrayTexture=!!(e&&e.depth&&e.depth>1),this.pmremVersion=0,this.isPMREMTexture=!1,this.normalized=!1}get width(){return this.source.getSize(Eo).x}get height(){return this.source.getSize(Eo).y}get depth(){return this.source.getSize(Eo).z}get image(){return this.source.data}set image(e){this.source.data=e}updateMatrix(){this.matrix.setUvTransform(this.offset.x,this.offset.y,this.repeat.x,this.repeat.y,this.rotation,this.center.x,this.center.y)}addUpdateRange(e,t){this.updateRanges.push({start:e,count:t})}clearUpdateRanges(){this.updateRanges.length=0}clone(){return new this.constructor().copy(this)}copy(e){return this.name=e.name,this.source=e.source,this.mipmaps=e.mipmaps.slice(0),this.mapping=e.mapping,this.channel=e.channel,this.wrapS=e.wrapS,this.wrapT=e.wrapT,this.magFilter=e.magFilter,this.minFilter=e.minFilter,this.anisotropy=e.anisotropy,this.format=e.format,this.internalFormat=e.internalFormat,this.type=e.type,this.normalized=e.normalized,this.offset.copy(e.offset),this.repeat.copy(e.repeat),this.center.copy(e.center),this.rotation=e.rotation,this.matrixAutoUpdate=e.matrixAutoUpdate,this.matrix.copy(e.matrix),this.generateMipmaps=e.generateMipmaps,this.mipmapsAutoUpdate=e.mipmapsAutoUpdate,this.premultiplyAlpha=e.premultiplyAlpha,this.flipY=e.flipY,this.unpackAlignment=e.unpackAlignment,this.colorSpace=e.colorSpace,this.renderTarget=e.renderTarget,this.isRenderTargetTexture=e.isRenderTargetTexture,this.isPMREMTexture=e.isPMREMTexture,this.isArrayTexture=e.isArrayTexture,this.userData=JSON.parse(JSON.stringify(e.userData)),this.needsUpdate=!0,this}setValues(e){for(let t in e){let n=e[t];if(n===void 0){Ue(`Texture.setValues(): parameter '${t}' has value of undefined.`);continue}let s=this[t];if(s===void 0){Ue(`Texture.setValues(): property '${t}' does not exist.`);continue}s&&n&&s.isVector2&&n.isVector2||s&&n&&s.isVector3&&n.isVector3||s&&n&&s.isMatrix3&&n.isMatrix3?s.copy(n):this[t]=n}}toJSON(e){let t=e===void 0||typeof e=="string";if(!t&&e.textures[this.uuid]!==void 0)return e.textures[this.uuid];let n={metadata:{version:4.7,type:"Texture",generator:"Texture.toJSON"},uuid:this.uuid,name:this.name,image:this.source.toJSON(e).uuid,mapping:this.mapping,channel:this.channel,repeat:[this.repeat.x,this.repeat.y],offset:[this.offset.x,this.offset.y],center:[this.center.x,this.center.y],rotation:this.rotation,wrap:[this.wrapS,this.wrapT],format:this.format,internalFormat:this.internalFormat,type:this.type,normalized:this.normalized,colorSpace:this.colorSpace,minFilter:this.minFilter,magFilter:this.magFilter,anisotropy:this.anisotropy,flipY:this.flipY,generateMipmaps:this.generateMipmaps,mipmapsAutoUpdate:this.mipmapsAutoUpdate,premultiplyAlpha:this.premultiplyAlpha,unpackAlignment:this.unpackAlignment};return Object.keys(this.userData).length>0&&(n.userData=this.userData),t||(e.textures[this.uuid]=n),n}dispose(){this.dispatchEvent({type:"dispose"})}transformUv(e){if(this.mapping!==ml)return e;if(e.applyMatrix3(this.matrix),e.x<0||e.x>1)switch(this.wrapS){case Wr:e.x=e.x-Math.floor(e.x);break;case An:e.x=e.x<0?0:1;break;case ji:Math.abs(Math.floor(e.x)%2)===1?e.x=Math.ceil(e.x)-e.x:e.x=e.x-Math.floor(e.x);break}if(e.y<0||e.y>1)switch(this.wrapT){case Wr:e.y=e.y-Math.floor(e.y);break;case An:e.y=e.y<0?0:1;break;case ji:Math.abs(Math.floor(e.y)%2)===1?e.y=Math.ceil(e.y)-e.y:e.y=e.y-Math.floor(e.y);break}return this.flipY&&(e.y=1-e.y),e}set needsUpdate(e){e===!0&&(this.version++,this.source.needsUpdate=!0)}set needsPMREMUpdate(e){e===!0&&this.pmremVersion++}};Ct.DEFAULT_IMAGE=null;Ct.DEFAULT_MAPPING=ml;Ct.DEFAULT_ANISOTROPY=1;var nt=class{static{this.prototype.isVector4=!0}constructor(e=0,t=0,n=0,s=1){this.x=e,this.y=t,this.z=n,this.w=s}get width(){return this.z}set width(e){this.z=e}get height(){return this.w}set height(e){this.w=e}set(e,t,n,s){return this.x=e,this.y=t,this.z=n,this.w=s,this}setScalar(e){return this.x=e,this.y=e,this.z=e,this.w=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setZ(e){return this.z=e,this}setW(e){return this.w=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;case 2:this.z=t;break;case 3:this.w=t;break;default:throw new Error("THREE.Vector4: index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;case 2:return this.z;case 3:return this.w;default:throw new Error("THREE.Vector4: index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y,this.z,this.w)}copy(e){return this.x=e.x,this.y=e.y,this.z=e.z,this.w=e.w!==void 0?e.w:1,this}add(e){return this.x+=e.x,this.y+=e.y,this.z+=e.z,this.w+=e.w,this}addScalar(e){return this.x+=e,this.y+=e,this.z+=e,this.w+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this.z=e.z+t.z,this.w=e.w+t.w,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this.z+=e.z*t,this.w+=e.w*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this.z-=e.z,this.w-=e.w,this}subScalar(e){return this.x-=e,this.y-=e,this.z-=e,this.w-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this.z=e.z-t.z,this.w=e.w-t.w,this}multiply(e){return this.x*=e.x,this.y*=e.y,this.z*=e.z,this.w*=e.w,this}multiplyScalar(e){return this.x*=e,this.y*=e,this.z*=e,this.w*=e,this}applyMatrix4(e){let t=this.x,n=this.y,s=this.z,r=this.w,a=e.elements;return this.x=a[0]*t+a[4]*n+a[8]*s+a[12]*r,this.y=a[1]*t+a[5]*n+a[9]*s+a[13]*r,this.z=a[2]*t+a[6]*n+a[10]*s+a[14]*r,this.w=a[3]*t+a[7]*n+a[11]*s+a[15]*r,this}divide(e){return this.x/=e.x,this.y/=e.y,this.z/=e.z,this.w/=e.w,this}divideScalar(e){return this.multiplyScalar(1/e)}setAxisAngleFromQuaternion(e){let t=We(e.w,-1,1);this.w=2*Math.acos(t);let n=Math.sqrt(1-t*t);return n<1e-4?(this.x=1,this.y=0,this.z=0):(this.x=e.x/n,this.y=e.y/n,this.z=e.z/n),this}setAxisAngleFromRotationMatrix(e){let t,n,s,r,l=e.elements,c=l[0],u=l[4],d=l[8],h=l[1],f=l[5],x=l[9],y=l[2],p=l[6],m=l[10];if(Math.abs(u-h)<.01&&Math.abs(d-y)<.01&&Math.abs(x-p)<.01){if(Math.abs(u+h)<.1&&Math.abs(d+y)<.1&&Math.abs(x+p)<.1&&Math.abs(c+f+m-3)<.1)return this.set(1,0,0,0),this;t=Math.PI;let R=(c+1)/2,w=(f+1)/2,E=(m+1)/2,S=(u+h)/4,g=(d+y)/4,b=(x+p)/4;return R>w&&R>E?R<.01?(n=0,s=.707106781,r=.707106781):(n=Math.sqrt(R),s=S/n,r=g/n):w>E?w<.01?(n=.707106781,s=0,r=.707106781):(s=Math.sqrt(w),n=S/s,r=b/s):E<.01?(n=.707106781,s=.707106781,r=0):(r=Math.sqrt(E),n=g/r,s=b/r),this.set(n,s,r,t),this}let M=Math.sqrt((p-x)*(p-x)+(d-y)*(d-y)+(h-u)*(h-u));return Math.abs(M)<.001&&(M=1),this.x=(p-x)/M,this.y=(d-y)/M,this.z=(h-u)/M,this.w=Math.acos((c+f+m-1)/2),this}setFromMatrixPosition(e){let t=e.elements;return this.x=t[12],this.y=t[13],this.z=t[14],this.w=t[15],this}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this.z=Math.min(this.z,e.z),this.w=Math.min(this.w,e.w),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this.z=Math.max(this.z,e.z),this.w=Math.max(this.w,e.w),this}clamp(e,t){return this.x=We(this.x,e.x,t.x),this.y=We(this.y,e.y,t.y),this.z=We(this.z,e.z,t.z),this.w=We(this.w,e.w,t.w),this}clampScalar(e,t){return this.x=We(this.x,e,t),this.y=We(this.y,e,t),this.z=We(this.z,e,t),this.w=We(this.w,e,t),this}clampLength(e,t){let n=this.length();return this.divideScalar(n||1).multiplyScalar(We(n,e,t))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this.w=Math.floor(this.w),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this.w=Math.ceil(this.w),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this.w=Math.round(this.w),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this.w=Math.trunc(this.w),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this.w=-this.w,this}dot(e){return this.x*e.x+this.y*e.y+this.z*e.z+this.w*e.w}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)+Math.abs(this.w)}normalize(){return this.divideScalar(this.length()||1)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this.z+=(e.z-this.z)*t,this.w+=(e.w-this.w)*t,this}lerpVectors(e,t,n){return this.x=e.x+(t.x-e.x)*n,this.y=e.y+(t.y-e.y)*n,this.z=e.z+(t.z-e.z)*n,this.w=e.w+(t.w-e.w)*n,this}equals(e){return e.x===this.x&&e.y===this.y&&e.z===this.z&&e.w===this.w}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this.z=e[t+2],this.w=e[t+3],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e[t+2]=this.z,e[t+3]=this.w,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this.z=e.getZ(t),this.w=e.getW(t),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this.w=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z,yield this.w}},Yr=class extends In{constructor(e=1,t=1,n={}){super(),n=Object.assign({generateMipmaps:!1,internalFormat:null,minFilter:_t,depthBuffer:!0,stencilBuffer:!1,resolveColorBuffer:!0,resolveDepthBuffer:!0,resolveStencilBuffer:!0,storeMultisampledColorBuffer:!0,storeMultisampledDepthBuffer:!0,storeMultisampledStencilBuffer:!0,depthTexture:null,samples:0,count:1,depth:1,multiview:!1,useArrayDepthTexture:!1},n),this.isRenderTarget=!0,this.width=e,this.height=t,this.depth=n.depth,this.scissor=new nt(0,0,e,t),this.scissorTest=!1,this.viewport=new nt(0,0,e,t),this.textures=[];let s=n.count;for(let r=0;r<s;r++)this.textures[r]=new Ct({width:e,height:t,depth:n.depth}),this.textures[r].isRenderTargetTexture=!0,this.textures[r].renderTarget=this;this._setTextureOptions(n),this.depthBuffer=n.depthBuffer,this.stencilBuffer=n.stencilBuffer,this.resolveColorBuffer=n.resolveColorBuffer,this.resolveDepthBuffer=n.resolveDepthBuffer,this.resolveStencilBuffer=n.resolveStencilBuffer,this.storeMultisampledColorBuffer=n.storeMultisampledColorBuffer,this.storeMultisampledDepthBuffer=n.storeMultisampledDepthBuffer,this.storeMultisampledStencilBuffer=n.storeMultisampledStencilBuffer,this._depthTexture=null,this.depthTexture=n.depthTexture,this.samples=n.samples,this.multiview=n.multiview,this.useArrayDepthTexture=n.useArrayDepthTexture}_setTextureOptions(e={}){let t={minFilter:_t,generateMipmaps:!1,flipY:!1,internalFormat:null};e.mapping!==void 0&&(t.mapping=e.mapping),e.wrapS!==void 0&&(t.wrapS=e.wrapS),e.wrapT!==void 0&&(t.wrapT=e.wrapT),e.wrapR!==void 0&&(t.wrapR=e.wrapR),e.magFilter!==void 0&&(t.magFilter=e.magFilter),e.minFilter!==void 0&&(t.minFilter=e.minFilter),e.format!==void 0&&(t.format=e.format),e.type!==void 0&&(t.type=e.type),e.anisotropy!==void 0&&(t.anisotropy=e.anisotropy),e.colorSpace!==void 0&&(t.colorSpace=e.colorSpace),e.flipY!==void 0&&(t.flipY=e.flipY),e.generateMipmaps!==void 0&&(t.generateMipmaps=e.generateMipmaps),e.mipmapsAutoUpdate!==void 0&&(t.mipmapsAutoUpdate=e.mipmapsAutoUpdate),e.internalFormat!==void 0&&(t.internalFormat=e.internalFormat);for(let n=0;n<this.textures.length;n++)this.textures[n].setValues(t)}get texture(){return this.textures[0]}set texture(e){this.textures[0]=e}set depthTexture(e){this._depthTexture!==null&&this._depthTexture.renderTarget===this&&(this._depthTexture.renderTarget=null),e!==null&&e.renderTarget===null&&(e.renderTarget=this),this._depthTexture=e}get depthTexture(){return this._depthTexture}setSize(e,t,n=1){if(this.width!==e||this.height!==t||this.depth!==n){this.width=e,this.height=t,this.depth=n;for(let r=0,a=this.textures.length;r<a;r++){let o=this.textures[r],l=o.images?o.images[0]:o.image;l.width=e,l.height=t,l.depth=n,o.isData3DTexture!==!0&&(o.isArrayTexture=l.depth>1)}let s=this._depthTexture;this.textures.length===0&&s!==null&&s.renderTarget===this&&(s.image.width=e,s.image.height=t,s.image.depth=n),this.dispose()}this.viewport.set(0,0,e,t),this.scissor.set(0,0,e,t)}clone(){return new this.constructor().copy(this)}copy(e){this.width=e.width,this.height=e.height,this.depth=e.depth,this.scissor.copy(e.scissor),this.scissorTest=e.scissorTest,this.viewport.copy(e.viewport),this.textures.length=0;for(let t=0,n=e.textures.length;t<n;t++){this.textures[t]=e.textures[t].clone(),this.textures[t].isRenderTargetTexture=!0,this.textures[t].renderTarget=this;let s=Object.assign({},e.textures[t].image);this.textures[t].source=new xi(s)}if(this.depthBuffer=e.depthBuffer,this.stencilBuffer=e.stencilBuffer,this.resolveColorBuffer=e.resolveColorBuffer,this.resolveDepthBuffer=e.resolveDepthBuffer,this.resolveStencilBuffer=e.resolveStencilBuffer,this.storeMultisampledColorBuffer=e.storeMultisampledColorBuffer,this.storeMultisampledDepthBuffer=e.storeMultisampledDepthBuffer,this.storeMultisampledStencilBuffer=e.storeMultisampledStencilBuffer,e.depthTexture!==null)if(e.depthTexture.renderTarget===e){let t=e.depthTexture.clone();t.renderTarget=null,this.depthTexture=t}else this.depthTexture=e.depthTexture;else this.depthTexture=null;return this.samples=e.samples,this.multiview=e.multiview,this.useArrayDepthTexture=e.useArrayDepthTexture,this}dispose(){this.dispatchEvent({type:"dispose"})}},St=class extends Yr{constructor(e=1,t=1,n={}){super(e,t,n),this.isWebGLRenderTarget=!0}},bs=class extends Ct{constructor(e=null,t=1,n=1,s=1){super(null),this.isDataArrayTexture=!0,this.image={data:e,width:t,height:n,depth:s},this.magFilter=st,this.minFilter=st,this.wrapR=An,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1,this.layerUpdates=new Set}copy(e){return super.copy(e),this.wrapR=e.wrapR,this}addLayerUpdate(e){this.layerUpdates.add(e)}clearLayerUpdates(){this.layerUpdates.clear()}};var Zr=class extends Ct{constructor(e=null,t=1,n=1,s=1){super(null),this.isData3DTexture=!0,this.image={data:e,width:t,height:n,depth:s},this.magFilter=st,this.minFilter=st,this.wrapR=An,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}copy(e){return super.copy(e),this.wrapR=e.wrapR,this}};var ot=class i{static{this.prototype.isMatrix4=!0}constructor(e,t,n,s,r,a,o,l,c,u,d,h,f,x,y,p){this.elements=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],e!==void 0&&this.set(e,t,n,s,r,a,o,l,c,u,d,h,f,x,y,p)}set(e,t,n,s,r,a,o,l,c,u,d,h,f,x,y,p){let m=this.elements;return m[0]=e,m[4]=t,m[8]=n,m[12]=s,m[1]=r,m[5]=a,m[9]=o,m[13]=l,m[2]=c,m[6]=u,m[10]=d,m[14]=h,m[3]=f,m[7]=x,m[11]=y,m[15]=p,this}identity(){return this.set(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1),this}clone(){return new i().fromArray(this.elements)}copy(e){let t=this.elements,n=e.elements;return t[0]=n[0],t[1]=n[1],t[2]=n[2],t[3]=n[3],t[4]=n[4],t[5]=n[5],t[6]=n[6],t[7]=n[7],t[8]=n[8],t[9]=n[9],t[10]=n[10],t[11]=n[11],t[12]=n[12],t[13]=n[13],t[14]=n[14],t[15]=n[15],this}copyPosition(e){let t=this.elements,n=e.elements;return t[12]=n[12],t[13]=n[13],t[14]=n[14],this}setFromMatrix3(e){let t=e.elements;return this.set(t[0],t[3],t[6],0,t[1],t[4],t[7],0,t[2],t[5],t[8],0,0,0,0,1),this}extractBasis(e,t,n){return this.determinantAffine()===0?(e.set(1,0,0),t.set(0,1,0),n.set(0,0,1),this):(e.setFromMatrixColumn(this,0),t.setFromMatrixColumn(this,1),n.setFromMatrixColumn(this,2),this)}makeBasis(e,t,n){return this.set(e.x,t.x,n.x,0,e.y,t.y,n.y,0,e.z,t.z,n.z,0,0,0,0,1),this}extractRotation(e){if(e.determinantAffine()===0)return this.identity();let t=this.elements,n=e.elements,s=1/Di.setFromMatrixColumn(e,0).length(),r=1/Di.setFromMatrixColumn(e,1).length(),a=1/Di.setFromMatrixColumn(e,2).length();return t[0]=n[0]*s,t[1]=n[1]*s,t[2]=n[2]*s,t[3]=0,t[4]=n[4]*r,t[5]=n[5]*r,t[6]=n[6]*r,t[7]=0,t[8]=n[8]*a,t[9]=n[9]*a,t[10]=n[10]*a,t[11]=0,t[12]=0,t[13]=0,t[14]=0,t[15]=1,this}makeRotationFromEuler(e){let t=this.elements,n=e.x,s=e.y,r=e.z,a=Math.cos(n),o=Math.sin(n),l=Math.cos(s),c=Math.sin(s),u=Math.cos(r),d=Math.sin(r);if(e.order==="XYZ"){let h=a*u,f=a*d,x=o*u,y=o*d;t[0]=l*u,t[4]=-l*d,t[8]=c,t[1]=f+x*c,t[5]=h-y*c,t[9]=-o*l,t[2]=y-h*c,t[6]=x+f*c,t[10]=a*l}else if(e.order==="YXZ"){let h=l*u,f=l*d,x=c*u,y=c*d;t[0]=h+y*o,t[4]=x*o-f,t[8]=a*c,t[1]=a*d,t[5]=a*u,t[9]=-o,t[2]=f*o-x,t[6]=y+h*o,t[10]=a*l}else if(e.order==="ZXY"){let h=l*u,f=l*d,x=c*u,y=c*d;t[0]=h-y*o,t[4]=-a*d,t[8]=x+f*o,t[1]=f+x*o,t[5]=a*u,t[9]=y-h*o,t[2]=-a*c,t[6]=o,t[10]=a*l}else if(e.order==="ZYX"){let h=a*u,f=a*d,x=o*u,y=o*d;t[0]=l*u,t[4]=x*c-f,t[8]=h*c+y,t[1]=l*d,t[5]=y*c+h,t[9]=f*c-x,t[2]=-c,t[6]=o*l,t[10]=a*l}else if(e.order==="YZX"){let h=a*l,f=a*c,x=o*l,y=o*c;t[0]=l*u,t[4]=y-h*d,t[8]=x*d+f,t[1]=d,t[5]=a*u,t[9]=-o*u,t[2]=-c*u,t[6]=f*d+x,t[10]=h-y*d}else if(e.order==="XZY"){let h=a*l,f=a*c,x=o*l,y=o*c;t[0]=l*u,t[4]=-d,t[8]=c*u,t[1]=h*d+y,t[5]=a*u,t[9]=f*d-x,t[2]=x*d-f,t[6]=o*u,t[10]=y*d+h}return t[3]=0,t[7]=0,t[11]=0,t[12]=0,t[13]=0,t[14]=0,t[15]=1,this}makeRotationFromQuaternion(e){return this.compose(Gh,e,Hh)}lookAt(e,t,n){let s=this.elements;return Kt.subVectors(e,t),Kt.lengthSq()===0&&(Kt.z=1),Kt.normalize(),Yn.crossVectors(n,Kt),Yn.lengthSq()===0&&(Math.abs(n.z)===1?Kt.x+=1e-4:Kt.z+=1e-4,Kt.normalize(),Yn.crossVectors(n,Kt)),Yn.normalize(),or.crossVectors(Kt,Yn),s[0]=Yn.x,s[4]=or.x,s[8]=Kt.x,s[1]=Yn.y,s[5]=or.y,s[9]=Kt.y,s[2]=Yn.z,s[6]=or.z,s[10]=Kt.z,this}multiply(e){return this.multiplyMatrices(this,e)}premultiply(e){return this.multiplyMatrices(e,this)}multiplyMatrices(e,t){let n=e.elements,s=t.elements,r=this.elements,a=n[0],o=n[4],l=n[8],c=n[12],u=n[1],d=n[5],h=n[9],f=n[13],x=n[2],y=n[6],p=n[10],m=n[14],M=n[3],R=n[7],w=n[11],E=n[15],S=s[0],g=s[4],b=s[8],L=s[12],A=s[1],U=s[5],O=s[9],N=s[13],F=s[2],G=s[6],X=s[10],z=s[14],K=s[3],H=s[7],Q=s[11],ce=s[15];return r[0]=a*S+o*A+l*F+c*K,r[4]=a*g+o*U+l*G+c*H,r[8]=a*b+o*O+l*X+c*Q,r[12]=a*L+o*N+l*z+c*ce,r[1]=u*S+d*A+h*F+f*K,r[5]=u*g+d*U+h*G+f*H,r[9]=u*b+d*O+h*X+f*Q,r[13]=u*L+d*N+h*z+f*ce,r[2]=x*S+y*A+p*F+m*K,r[6]=x*g+y*U+p*G+m*H,r[10]=x*b+y*O+p*X+m*Q,r[14]=x*L+y*N+p*z+m*ce,r[3]=M*S+R*A+w*F+E*K,r[7]=M*g+R*U+w*G+E*H,r[11]=M*b+R*O+w*X+E*Q,r[15]=M*L+R*N+w*z+E*ce,this}multiplyScalar(e){let t=this.elements;return t[0]*=e,t[4]*=e,t[8]*=e,t[12]*=e,t[1]*=e,t[5]*=e,t[9]*=e,t[13]*=e,t[2]*=e,t[6]*=e,t[10]*=e,t[14]*=e,t[3]*=e,t[7]*=e,t[11]*=e,t[15]*=e,this}determinant(){let e=this.elements,t=e[0],n=e[4],s=e[8],r=e[12],a=e[1],o=e[5],l=e[9],c=e[13],u=e[2],d=e[6],h=e[10],f=e[14],x=e[3],y=e[7],p=e[11],m=e[15],M=l*f-c*h,R=o*f-c*d,w=o*h-l*d,E=a*f-c*u,S=a*h-l*u,g=a*d-o*u;return t*(y*M-p*R+m*w)-n*(x*M-p*E+m*S)+s*(x*R-y*E+m*g)-r*(x*w-y*S+p*g)}determinantAffine(){let e=this.elements,t=e[0],n=e[4],s=e[8],r=e[1],a=e[5],o=e[9],l=e[2],c=e[6],u=e[10];return t*(a*u-o*c)-n*(r*u-o*l)+s*(r*c-a*l)}transpose(){let e=this.elements,t;return t=e[1],e[1]=e[4],e[4]=t,t=e[2],e[2]=e[8],e[8]=t,t=e[6],e[6]=e[9],e[9]=t,t=e[3],e[3]=e[12],e[12]=t,t=e[7],e[7]=e[13],e[13]=t,t=e[11],e[11]=e[14],e[14]=t,this}setPosition(e,t,n){let s=this.elements;return e.isVector3?(s[12]=e.x,s[13]=e.y,s[14]=e.z):(s[12]=e,s[13]=t,s[14]=n),this}invert(){let e=this.elements,t=e[0],n=e[1],s=e[2],r=e[3],a=e[4],o=e[5],l=e[6],c=e[7],u=e[8],d=e[9],h=e[10],f=e[11],x=e[12],y=e[13],p=e[14],m=e[15],M=t*o-n*a,R=t*l-s*a,w=t*c-r*a,E=n*l-s*o,S=n*c-r*o,g=s*c-r*l,b=u*y-d*x,L=u*p-h*x,A=u*m-f*x,U=d*p-h*y,O=d*m-f*y,N=h*m-f*p,F=M*N-R*O+w*U+E*A-S*L+g*b;if(F===0)return this.set(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0);let G=1/F;return e[0]=(o*N-l*O+c*U)*G,e[1]=(s*O-n*N-r*U)*G,e[2]=(y*g-p*S+m*E)*G,e[3]=(h*S-d*g-f*E)*G,e[4]=(l*A-a*N-c*L)*G,e[5]=(t*N-s*A+r*L)*G,e[6]=(p*w-x*g-m*R)*G,e[7]=(u*g-h*w+f*R)*G,e[8]=(a*O-o*A+c*b)*G,e[9]=(n*A-t*O-r*b)*G,e[10]=(x*S-y*w+m*M)*G,e[11]=(d*w-u*S-f*M)*G,e[12]=(o*L-a*U-l*b)*G,e[13]=(t*U-n*L+s*b)*G,e[14]=(y*R-x*E-p*M)*G,e[15]=(u*E-d*R+h*M)*G,this}scale(e){let t=this.elements,n=e.x,s=e.y,r=e.z;return t[0]*=n,t[4]*=s,t[8]*=r,t[1]*=n,t[5]*=s,t[9]*=r,t[2]*=n,t[6]*=s,t[10]*=r,t[3]*=n,t[7]*=s,t[11]*=r,this}getMaxScaleOnAxis(){let e=this.elements,t=e[0]*e[0]+e[1]*e[1]+e[2]*e[2],n=e[4]*e[4]+e[5]*e[5]+e[6]*e[6],s=e[8]*e[8]+e[9]*e[9]+e[10]*e[10];return Math.sqrt(Math.max(t,n,s))}makeTranslation(e,t,n){return e.isVector3?this.set(1,0,0,e.x,0,1,0,e.y,0,0,1,e.z,0,0,0,1):this.set(1,0,0,e,0,1,0,t,0,0,1,n,0,0,0,1),this}makeRotationX(e){let t=Math.cos(e),n=Math.sin(e);return this.set(1,0,0,0,0,t,-n,0,0,n,t,0,0,0,0,1),this}makeRotationY(e){let t=Math.cos(e),n=Math.sin(e);return this.set(t,0,n,0,0,1,0,0,-n,0,t,0,0,0,0,1),this}makeRotationZ(e){let t=Math.cos(e),n=Math.sin(e);return this.set(t,-n,0,0,n,t,0,0,0,0,1,0,0,0,0,1),this}makeRotationAxis(e,t){let n=Math.cos(t),s=Math.sin(t),r=1-n,a=e.x,o=e.y,l=e.z,c=r*a,u=r*o;return this.set(c*a+n,c*o-s*l,c*l+s*o,0,c*o+s*l,u*o+n,u*l-s*a,0,c*l-s*o,u*l+s*a,r*l*l+n,0,0,0,0,1),this}makeScale(e,t,n){return this.set(e,0,0,0,0,t,0,0,0,0,n,0,0,0,0,1),this}makeShear(e,t,n,s,r,a){return this.set(1,n,r,0,e,1,a,0,t,s,1,0,0,0,0,1),this}compose(e,t,n){let s=this.elements,r=t._x,a=t._y,o=t._z,l=t._w,c=r+r,u=a+a,d=o+o,h=r*c,f=r*u,x=r*d,y=a*u,p=a*d,m=o*d,M=l*c,R=l*u,w=l*d,E=n.x,S=n.y,g=n.z;return s[0]=(1-(y+m))*E,s[1]=(f+w)*E,s[2]=(x-R)*E,s[3]=0,s[4]=(f-w)*S,s[5]=(1-(h+m))*S,s[6]=(p+M)*S,s[7]=0,s[8]=(x+R)*g,s[9]=(p-M)*g,s[10]=(1-(h+y))*g,s[11]=0,s[12]=e.x,s[13]=e.y,s[14]=e.z,s[15]=1,this}decompose(e,t,n){let s=this.elements;e.x=s[12],e.y=s[13],e.z=s[14];let r=this.determinantAffine();if(r===0)return n.set(1,1,1),t.identity(),this;let a=Di.set(s[0],s[1],s[2]).length(),o=Di.set(s[4],s[5],s[6]).length(),l=Di.set(s[8],s[9],s[10]).length();r<0&&(a=-a),ln.copy(this);let c=1/a,u=1/o,d=1/l;return ln.elements[0]*=c,ln.elements[1]*=c,ln.elements[2]*=c,ln.elements[4]*=u,ln.elements[5]*=u,ln.elements[6]*=u,ln.elements[8]*=d,ln.elements[9]*=d,ln.elements[10]*=d,t.setFromRotationMatrix(ln),n.x=a,n.y=o,n.z=l,this}makePerspective(e,t,n,s,r,a,o=nn,l=!1){let c=this.elements,u=2*r/(t-e),d=2*r/(n-s),h=(t+e)/(t-e),f=(n+s)/(n-s),x,y;if(l)x=r/(a-r),y=a*r/(a-r);else if(o===nn)x=-(a+r)/(a-r),y=-2*a*r/(a-r);else if(o===vs)x=-a/(a-r),y=-a*r/(a-r);else throw new Error("THREE.Matrix4.makePerspective(): Invalid coordinate system: "+o);return c[0]=u,c[4]=0,c[8]=h,c[12]=0,c[1]=0,c[5]=d,c[9]=f,c[13]=0,c[2]=0,c[6]=0,c[10]=x,c[14]=y,c[3]=0,c[7]=0,c[11]=-1,c[15]=0,this}makeOrthographic(e,t,n,s,r,a,o=nn,l=!1){let c=this.elements,u=2/(t-e),d=2/(n-s),h=-(t+e)/(t-e),f=-(n+s)/(n-s),x,y;if(l)x=1/(a-r),y=a/(a-r);else if(o===nn)x=-2/(a-r),y=-(a+r)/(a-r);else if(o===vs)x=-1/(a-r),y=-r/(a-r);else throw new Error("THREE.Matrix4.makeOrthographic(): Invalid coordinate system: "+o);return c[0]=u,c[4]=0,c[8]=0,c[12]=h,c[1]=0,c[5]=d,c[9]=0,c[13]=f,c[2]=0,c[6]=0,c[10]=x,c[14]=y,c[3]=0,c[7]=0,c[11]=0,c[15]=1,this}equals(e){let t=this.elements,n=e.elements;for(let s=0;s<16;s++)if(t[s]!==n[s])return!1;return!0}fromArray(e,t=0){for(let n=0;n<16;n++)this.elements[n]=e[n+t];return this}toArray(e=[],t=0){let n=this.elements;return e[t]=n[0],e[t+1]=n[1],e[t+2]=n[2],e[t+3]=n[3],e[t+4]=n[4],e[t+5]=n[5],e[t+6]=n[6],e[t+7]=n[7],e[t+8]=n[8],e[t+9]=n[9],e[t+10]=n[10],e[t+11]=n[11],e[t+12]=n[12],e[t+13]=n[13],e[t+14]=n[14],e[t+15]=n[15],e}},Di=new I,ln=new ot,Gh=new I(0,0,0),Hh=new I(1,1,1),Yn=new I,or=new I,Kt=new I,fc=new ot,pc=new Xt,$n=class i{constructor(e=0,t=0,n=0,s=i.DEFAULT_ORDER){this.isEuler=!0,this._x=e,this._y=t,this._z=n,this._order=s}get x(){return this._x}set x(e){this._x=e,this._onChangeCallback()}get y(){return this._y}set y(e){this._y=e,this._onChangeCallback()}get z(){return this._z}set z(e){this._z=e,this._onChangeCallback()}get order(){return this._order}set order(e){this._order=e,this._onChangeCallback()}set(e,t,n,s=this._order){return this._x=e,this._y=t,this._z=n,this._order=s,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._order)}copy(e){return this._x=e._x,this._y=e._y,this._z=e._z,this._order=e._order,this._onChangeCallback(),this}setFromRotationMatrix(e,t=this._order,n=!0){let s=e.elements,r=s[0],a=s[4],o=s[8],l=s[1],c=s[5],u=s[9],d=s[2],h=s[6],f=s[10];switch(t){case"XYZ":this._y=Math.asin(We(o,-1,1)),Math.abs(o)<.9999999?(this._x=Math.atan2(-u,f),this._z=Math.atan2(-a,r)):(this._x=Math.atan2(h,c),this._z=0);break;case"YXZ":this._x=Math.asin(-We(u,-1,1)),Math.abs(u)<.9999999?(this._y=Math.atan2(o,f),this._z=Math.atan2(l,c)):(this._y=Math.atan2(-d,r),this._z=0);break;case"ZXY":this._x=Math.asin(We(h,-1,1)),Math.abs(h)<.9999999?(this._y=Math.atan2(-d,f),this._z=Math.atan2(-a,c)):(this._y=0,this._z=Math.atan2(l,r));break;case"ZYX":this._y=Math.asin(-We(d,-1,1)),Math.abs(d)<.9999999?(this._x=Math.atan2(h,f),this._z=Math.atan2(l,r)):(this._x=0,this._z=Math.atan2(-a,c));break;case"YZX":this._z=Math.asin(We(l,-1,1)),Math.abs(l)<.9999999?(this._x=Math.atan2(-u,c),this._y=Math.atan2(-d,r)):(this._x=0,this._y=Math.atan2(o,f));break;case"XZY":this._z=Math.asin(-We(a,-1,1)),Math.abs(a)<.9999999?(this._x=Math.atan2(h,c),this._y=Math.atan2(o,r)):(this._x=Math.atan2(-u,f),this._y=0);break;default:Ue("Euler: .setFromRotationMatrix() encountered an unknown order: "+t)}return this._order=t,n===!0&&this._onChangeCallback(),this}setFromQuaternion(e,t,n){return fc.makeRotationFromQuaternion(e),this.setFromRotationMatrix(fc,t,n)}setFromVector3(e,t=this._order){return this.set(e.x,e.y,e.z,t)}reorder(e){return pc.setFromEuler(this),this.setFromQuaternion(pc,e)}equals(e){return e._x===this._x&&e._y===this._y&&e._z===this._z&&e._order===this._order}fromArray(e){return this._x=e[0],this._y=e[1],this._z=e[2],e[3]!==void 0&&(this._order=e[3]),this._onChangeCallback(),this}toArray(e=[],t=0){return e[t]=this._x,e[t+1]=this._y,e[t+2]=this._z,e[t+3]=this._order,e}_onChange(e){return this._onChangeCallback=e,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._order}};$n.DEFAULT_ORDER="XYZ";var Ki=class{constructor(){this.mask=1}set(e){this.mask=(1<<e|0)>>>0}enable(e){this.mask|=1<<e|0}enableAll(){this.mask=-1}toggle(e){this.mask^=1<<e|0}disable(e){this.mask&=~(1<<e|0)}disableAll(){this.mask=0}test(e){return(this.mask&e.mask)!==0}isEnabled(e){return(this.mask&(1<<e|0))!==0}},Wh=0,mc=new I,Li=new Xt,Fn=new ot,lr=new I,us=new I,Xh=new I,qh=new Xt,gc=new I(1,0,0),xc=new I(0,1,0),_c=new I(0,0,1),vc={type:"added"},jh={type:"removed"},Ni={type:"childadded",child:null},Ao={type:"childremoved",child:null},Ro=!0,Co=!0,pn=class i extends In{constructor(){super(),this.isObject3D=!0,Object.defineProperty(this,"id",{value:Wh++}),this.uuid=Ri(),this.name="",this.type="Object3D",this.parent=null,this.children=[],this.up=i.DEFAULT_UP.clone();let e=new I,t=new $n,n=new Xt,s=new I(1,1,1);function r(){n.setFromEuler(t,!1)}function a(){t.setFromQuaternion(n,void 0,!1)}t._onChange(r),n._onChange(a),Object.defineProperties(this,{position:{configurable:!0,enumerable:!0,value:e},rotation:{configurable:!0,enumerable:!0,value:t},quaternion:{configurable:!0,enumerable:!0,value:n},scale:{configurable:!0,enumerable:!0,value:s},modelViewMatrix:{value:new ot},normalMatrix:{value:new Oe}}),this.matrix=new ot,this.matrixWorld=new ot,this.matrixAutoUpdate=Ro,this.matrixWorldAutoUpdate=Co,this.matrixWorldNeedsUpdate=!1,this.layers=new Ki,this.visible=!0,this.castShadow=!1,this.receiveShadow=!1,this.frustumCulled=!0,this.renderOrder=0,this.animations=[],this.customDepthMaterial=void 0,this.customDistanceMaterial=void 0,this.static=!1,this.userData={},this.pivot=null}onBeforeShadow(){}onAfterShadow(){}onBeforeRender(){}onAfterRender(){}applyMatrix4(e){this.matrixAutoUpdate&&this.updateMatrix(),this.matrix.premultiply(e),this.matrix.decompose(this.position,this.quaternion,this.scale),this.pivot!==null&&this.position.copy(this.pivot).applyMatrix4(this.matrix).sub(this.pivot)}applyQuaternion(e){return this.quaternion.premultiply(e),this}setRotationFromAxisAngle(e,t){this.quaternion.setFromAxisAngle(e,t)}setRotationFromEuler(e){this.quaternion.setFromEuler(e,!0)}setRotationFromMatrix(e){this.quaternion.setFromRotationMatrix(e)}setRotationFromQuaternion(e){this.quaternion.copy(e)}rotateOnAxis(e,t){return Li.setFromAxisAngle(e,t),this.quaternion.multiply(Li),this}rotateOnWorldAxis(e,t){return Li.setFromAxisAngle(e,t),this.quaternion.premultiply(Li),this}rotateX(e){return this.rotateOnAxis(gc,e)}rotateY(e){return this.rotateOnAxis(xc,e)}rotateZ(e){return this.rotateOnAxis(_c,e)}translateOnAxis(e,t){return mc.copy(e).applyQuaternion(this.quaternion),this.position.add(mc.multiplyScalar(t)),this}translateX(e){return this.translateOnAxis(gc,e)}translateY(e){return this.translateOnAxis(xc,e)}translateZ(e){return this.translateOnAxis(_c,e)}localToWorld(e){return this.updateWorldMatrix(!0,!1),e.applyMatrix4(this.matrixWorld)}worldToLocal(e){return this.updateWorldMatrix(!0,!1),e.applyMatrix4(Fn.copy(this.matrixWorld).invert())}lookAt(e,t,n){e.isVector3?lr.copy(e):lr.set(e,t,n);let s=this.parent;this.updateWorldMatrix(!0,!1),us.setFromMatrixPosition(this.matrixWorld),this.isCamera||this.isLight?Fn.lookAt(us,lr,this.up):Fn.lookAt(lr,us,this.up),this.quaternion.setFromRotationMatrix(Fn),s&&(Fn.extractRotation(s.matrixWorld),Li.setFromRotationMatrix(Fn),this.quaternion.premultiply(Li.invert()))}add(e){if(arguments.length>1){for(let t=0;t<arguments.length;t++)this.add(arguments[t]);return this}return e===this?(Ne("Object3D.add: object can't be added as a child of itself.",e),this):(e&&e.isObject3D?(e.removeFromParent(),e.parent=this,this.children.push(e),e.dispatchEvent(vc),Ni.child=e,this.dispatchEvent(Ni),Ni.child=null):Ne("Object3D.add: object not an instance of THREE.Object3D.",e),this)}remove(e){if(arguments.length>1){for(let n=0;n<arguments.length;n++)this.remove(arguments[n]);return this}let t=this.children.indexOf(e);return t!==-1&&(e.parent=null,this.children.splice(t,1),e.dispatchEvent(jh),Ao.child=e,this.dispatchEvent(Ao),Ao.child=null),this}removeFromParent(){let e=this.parent;return e!==null&&e.remove(this),this}clear(){return this.remove(...this.children)}attach(e){return this.updateWorldMatrix(!0,!1),Fn.copy(this.matrixWorld).invert(),e.parent!==null&&(e.parent.updateWorldMatrix(!0,!1),Fn.multiply(e.parent.matrixWorld)),e.applyMatrix4(Fn),e.removeFromParent(),e.parent=this,this.children.push(e),e.updateWorldMatrix(!1,!0),e.dispatchEvent(vc),Ni.child=e,this.dispatchEvent(Ni),Ni.child=null,this}getObjectById(e){return this.getObjectByProperty("id",e)}getObjectByName(e){return this.getObjectByProperty("name",e)}getObjectByProperty(e,t){if(this[e]===t)return this;for(let n=0,s=this.children.length;n<s;n++){let a=this.children[n].getObjectByProperty(e,t);if(a!==void 0)return a}}getObjectsByProperty(e,t,n=[]){this[e]===t&&n.push(this);let s=this.children;for(let r=0,a=s.length;r<a;r++)s[r].getObjectsByProperty(e,t,n);return n}getWorldPosition(e){return this.updateWorldMatrix(!0,!1),e.setFromMatrixPosition(this.matrixWorld)}getWorldQuaternion(e){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(us,e,Xh),e}getWorldScale(e){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(us,qh,e),e}getWorldDirection(e){this.updateWorldMatrix(!0,!1);let t=this.matrixWorld.elements;return e.set(t[8],t[9],t[10]).normalize()}raycast(){}intersectsFrustum(){return!0}traverse(e){e(this);let t=this.children;for(let n=0,s=t.length;n<s;n++)t[n].traverse(e)}traverseVisible(e){if(this.visible===!1)return;e(this);let t=this.children;for(let n=0,s=t.length;n<s;n++)t[n].traverseVisible(e)}traverseAncestors(e){let t=this.parent;t!==null&&(e(t),t.traverseAncestors(e))}updateMatrix(){this.matrix.compose(this.position,this.quaternion,this.scale);let e=this.pivot;if(e!==null){let t=e.x,n=e.y,s=e.z,r=this.matrix.elements;r[12]+=t-r[0]*t-r[4]*n-r[8]*s,r[13]+=n-r[1]*t-r[5]*n-r[9]*s,r[14]+=s-r[2]*t-r[6]*n-r[10]*s}this.matrixWorldNeedsUpdate=!0}updateMatrixWorld(e){this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||e)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,e=!0);let t=this.children;for(let n=0,s=t.length;n<s;n++)t[n].updateMatrixWorld(e)}updateWorldMatrix(e,t,n=!1){let s=this.parent;if(e===!0&&s!==null&&s.updateWorldMatrix(!0,!1)===!0&&(n=!0),this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||n)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,n=!0),t===!0){let r=this.children;for(let a=0,o=r.length;a<o;a++)r[a].updateWorldMatrix(!1,!0,n)}return n}toJSON(e){let t=e===void 0||typeof e=="string",n={};t&&(e={geometries:{},materials:{},textures:{},images:{},shapes:{},skeletons:{},animations:{},nodes:{}},n.metadata={version:4.7,type:"Object",generator:"Object3D.toJSON"});let s={};s.uuid=this.uuid,s.type=this.type,s.name=this.name,s.castShadow=this.castShadow,s.receiveShadow=this.receiveShadow,s.visible=this.visible,s.frustumCulled=this.frustumCulled,s.renderOrder=this.renderOrder,s.static=this.static,s.matrixAutoUpdate=this.matrixAutoUpdate,s.matrixWorldAutoUpdate=this.matrixWorldAutoUpdate,Object.keys(this.userData).length>0&&(s.userData=this.userData),s.layers=this.layers.mask,s.matrix=this.matrix.toArray(),s.up=this.up.toArray(),this.pivot!==null&&(s.pivot=this.pivot.toArray()),this.morphTargetDictionary!==void 0&&(s.morphTargetDictionary=Object.assign({},this.morphTargetDictionary)),this.morphTargetInfluences!==void 0&&(s.morphTargetInfluences=this.morphTargetInfluences.slice()),this.isMesh&&(s.count=this.count),this.isInstancedMesh&&(s.type="InstancedMesh",s.instanceMatrix=this.instanceMatrix.toJSON(),this.instanceColor!==null&&(s.instanceColor=this.instanceColor.toJSON()),this.morphTexture!==null&&(s.morphTexture=this.morphTexture.toJSON(e))),this.isBatchedMesh&&(s.type="BatchedMesh",s.perObjectFrustumCulled=this.perObjectFrustumCulled,s.sortObjects=this.sortObjects,s.drawRanges=this._drawRanges,s.reservedRanges=this._reservedRanges,s.geometryInfo=this._geometryInfo.map(o=>({...o,boundingBox:o.boundingBox?o.boundingBox.toJSON():void 0,boundingSphere:o.boundingSphere?o.boundingSphere.toJSON():void 0})),s.instanceInfo=this._instanceInfo.map(o=>({...o})),s.availableInstanceIds=this._availableInstanceIds.slice(),s.availableGeometryIds=this._availableGeometryIds.slice(),s.nextIndexStart=this._nextIndexStart,s.nextVertexStart=this._nextVertexStart,s.geometryCount=this._geometryCount,s.maxInstanceCount=this._maxInstanceCount,s.maxVertexCount=this._maxVertexCount,s.maxIndexCount=this._maxIndexCount,s.geometryInitialized=this._geometryInitialized,s.matricesTexture=this._matricesTexture.toJSON(e),s.indirectTexture=this._indirectTexture.toJSON(e),this._colorsTexture!==null&&(s.colorsTexture=this._colorsTexture.toJSON(e)),this.boundingSphere!==null&&(s.boundingSphere=this.boundingSphere.toJSON()),this.boundingBox!==null&&(s.boundingBox=this.boundingBox.toJSON()));function r(o,l){return o[l.uuid]===void 0&&(o[l.uuid]=l.toJSON(e)),l.uuid}if(this.isScene)this.background&&(this.background.isColor?s.background=this.background.toJSON():this.background.isTexture&&(s.background=this.background.toJSON(e).uuid)),this.environment&&this.environment.isTexture&&this.environment.isRenderTargetTexture!==!0&&(s.environment=this.environment.toJSON(e).uuid);else if(this.isMesh||this.isLine||this.isPoints){s.geometry=r(e.geometries,this.geometry);let o=this.geometry.parameters;if(o!==void 0&&o.shapes!==void 0){let l=o.shapes;if(Array.isArray(l))for(let c=0,u=l.length;c<u;c++){let d=l[c];r(e.shapes,d)}else r(e.shapes,l)}}if(this.isSkinnedMesh&&(s.bindMode=this.bindMode,s.bindMatrix=this.bindMatrix.toArray(),this.skeleton!==void 0&&(r(e.skeletons,this.skeleton),s.skeleton=this.skeleton.uuid)),this.material!==void 0)if(Array.isArray(this.material)){let o=[];for(let l=0,c=this.material.length;l<c;l++)o.push(r(e.materials,this.material[l]));s.material=o}else s.material=r(e.materials,this.material);if(this.children.length>0){s.children=[];for(let o=0;o<this.children.length;o++)s.children.push(this.children[o].toJSON(e).object)}if(this.animations.length>0){s.animations=[];for(let o=0;o<this.animations.length;o++){let l=this.animations[o];s.animations.push(r(e.animations,l))}}if(t){let o=a(e.geometries),l=a(e.materials),c=a(e.textures),u=a(e.images),d=a(e.shapes),h=a(e.skeletons),f=a(e.animations),x=a(e.nodes);o.length>0&&(n.geometries=o),l.length>0&&(n.materials=l),c.length>0&&(n.textures=c),u.length>0&&(n.images=u),d.length>0&&(n.shapes=d),h.length>0&&(n.skeletons=h),f.length>0&&(n.animations=f),x.length>0&&(n.nodes=x)}return n.object=s,n;function a(o){let l=[];for(let c in o){let u=o[c];delete u.metadata,l.push(u)}return l}}clone(e){return new this.constructor().copy(this,e)}copy(e,t=!0){if(this.name=e.name,this.up.copy(e.up),this.position.copy(e.position),this.rotation.order=e.rotation.order,this.quaternion.copy(e.quaternion),this.scale.copy(e.scale),this.pivot=e.pivot!==null?e.pivot.clone():null,this.matrix.copy(e.matrix),this.matrixWorld.copy(e.matrixWorld),this.matrixAutoUpdate=e.matrixAutoUpdate,this.matrixWorldAutoUpdate=e.matrixWorldAutoUpdate,this.matrixWorldNeedsUpdate=e.matrixWorldNeedsUpdate,this.layers.mask=e.layers.mask,this.visible=e.visible,this.castShadow=e.castShadow,this.receiveShadow=e.receiveShadow,this.frustumCulled=e.frustumCulled,this.renderOrder=e.renderOrder,this.static=e.static,this.animations=e.animations.slice(),this.userData=JSON.parse(JSON.stringify(e.userData)),t===!0)for(let n=0;n<e.children.length;n++){let s=e.children[n];this.add(s.clone())}return this}dispose(){this.dispatchEvent({type:"dispose"})}static get DEFAULT_MATRIX_AUTO_UPDATE(){return Rn('Object3D: "DEFAULT_MATRIX_AUTO_UPDATE" has been deprecated. Set "matrixAutoUpdate" per object instead.'),Ro}static set DEFAULT_MATRIX_AUTO_UPDATE(e){Rn('Object3D: "DEFAULT_MATRIX_AUTO_UPDATE" has been deprecated. Set "matrixAutoUpdate" per object instead.'),Ro=e}static get DEFAULT_MATRIX_WORLD_AUTO_UPDATE(){return Rn('Object3D: "DEFAULT_MATRIX_WORLD_AUTO_UPDATE" has been deprecated. Set "matrixWorldAutoUpdate" per object instead.'),Co}static set DEFAULT_MATRIX_WORLD_AUTO_UPDATE(e){Rn('Object3D: "DEFAULT_MATRIX_WORLD_AUTO_UPDATE" has been deprecated. Set "matrixWorldAutoUpdate" per object instead.'),Co=e}};pn.DEFAULT_UP=new I(0,1,0);var Gn=class extends pn{constructor(){super(),this.isGroup=!0,this.type="Group"}},Yh={type:"move"},Ji=class{constructor(){this._targetRay=null,this._grip=null,this._hand=null}getHandSpace(){return this._hand===null&&(this._hand=new Gn,this._hand.matrixAutoUpdate=!1,this._hand.visible=!1,this._hand.joints={},this._hand.inputState={pinching:!1}),this._hand}getTargetRaySpace(){return this._targetRay===null&&(this._targetRay=new Gn,this._targetRay.matrixAutoUpdate=!1,this._targetRay.visible=!1,this._targetRay.hasLinearVelocity=!1,this._targetRay.linearVelocity=new I,this._targetRay.hasAngularVelocity=!1,this._targetRay.angularVelocity=new I),this._targetRay}getGripSpace(){return this._grip===null&&(this._grip=new Gn,this._grip.matrixAutoUpdate=!1,this._grip.visible=!1,this._grip.hasLinearVelocity=!1,this._grip.linearVelocity=new I,this._grip.hasAngularVelocity=!1,this._grip.angularVelocity=new I,this._grip.eventsEnabled=!1),this._grip}dispatchEvent(e){return this._targetRay!==null&&this._targetRay.dispatchEvent(e),this._grip!==null&&this._grip.dispatchEvent(e),this._hand!==null&&this._hand.dispatchEvent(e),this}connect(e){if(e&&e.hand){let t=this._hand;if(t)for(let n of e.hand.values())this._getHandJoint(t,n)}return this.dispatchEvent({type:"connected",data:e}),this}disconnect(e){return this.dispatchEvent({type:"disconnected",data:e}),this._targetRay!==null&&(this._targetRay.visible=!1),this._grip!==null&&(this._grip.visible=!1),this._hand!==null&&(this._hand.visible=!1),this}update(e,t,n){let s=null,r=null,a=null,o=this._targetRay,l=this._grip,c=this._hand;if(e&&t.session.visibilityState!=="visible-blurred"){if(c&&e.hand){a=!0;for(let y of e.hand.values()){let p=t.getJointPose(y,n),m=this._getHandJoint(c,y);p!==null&&(m.matrix.fromArray(p.transform.matrix),m.matrix.decompose(m.position,m.quaternion,m.scale),m.matrixWorldNeedsUpdate=!0,m.jointRadius=p.radius),m.visible=p!==null}let u=c.joints["index-finger-tip"],d=c.joints["thumb-tip"],h=u.position.distanceTo(d.position),f=.02,x=.005;c.inputState.pinching&&h>f+x?(c.inputState.pinching=!1,this.dispatchEvent({type:"pinchend",handedness:e.handedness,target:this})):!c.inputState.pinching&&h<=f-x&&(c.inputState.pinching=!0,this.dispatchEvent({type:"pinchstart",handedness:e.handedness,target:this}))}else l!==null&&e.gripSpace&&(r=t.getPose(e.gripSpace,n),r!==null&&(l.matrix.fromArray(r.transform.matrix),l.matrix.decompose(l.position,l.quaternion,l.scale),l.matrixWorldNeedsUpdate=!0,r.linearVelocity?(l.hasLinearVelocity=!0,l.linearVelocity.copy(r.linearVelocity)):l.hasLinearVelocity=!1,r.angularVelocity?(l.hasAngularVelocity=!0,l.angularVelocity.copy(r.angularVelocity)):l.hasAngularVelocity=!1,l.eventsEnabled&&l.dispatchEvent({type:"gripUpdated",data:e,target:this})));o!==null&&(s=t.getPose(e.targetRaySpace,n),s===null&&r!==null&&(s=r),s!==null&&(o.matrix.fromArray(s.transform.matrix),o.matrix.decompose(o.position,o.quaternion,o.scale),o.matrixWorldNeedsUpdate=!0,s.linearVelocity?(o.hasLinearVelocity=!0,o.linearVelocity.copy(s.linearVelocity)):o.hasLinearVelocity=!1,s.angularVelocity?(o.hasAngularVelocity=!0,o.angularVelocity.copy(s.angularVelocity)):o.hasAngularVelocity=!1,this.dispatchEvent(Yh)))}return o!==null&&(o.visible=s!==null),l!==null&&(l.visible=r!==null),c!==null&&(c.visible=a!==null),this}_getHandJoint(e,t){if(e.joints[t.jointName]===void 0){let n=new Gn;n.matrixAutoUpdate=!1,n.visible=!1,e.joints[t.jointName]=n,e.add(n)}return e.joints[t.jointName]}},Tu={aliceblue:15792383,antiquewhite:16444375,aqua:65535,aquamarine:8388564,azure:15794175,beige:16119260,bisque:16770244,black:0,blanchedalmond:16772045,blue:255,blueviolet:9055202,brown:10824234,burlywood:14596231,cadetblue:6266528,chartreuse:8388352,chocolate:13789470,coral:16744272,cornflowerblue:6591981,cornsilk:16775388,crimson:14423100,cyan:65535,darkblue:139,darkcyan:35723,darkgoldenrod:12092939,darkgray:11119017,darkgreen:25600,darkgrey:11119017,darkkhaki:12433259,darkmagenta:9109643,darkolivegreen:5597999,darkorange:16747520,darkorchid:10040012,darkred:9109504,darksalmon:15308410,darkseagreen:9419919,darkslateblue:4734347,darkslategray:3100495,darkslategrey:3100495,darkturquoise:52945,darkviolet:9699539,deeppink:16716947,deepskyblue:49151,dimgray:6908265,dimgrey:6908265,dodgerblue:2003199,firebrick:11674146,floralwhite:16775920,forestgreen:2263842,fuchsia:16711935,gainsboro:14474460,ghostwhite:16316671,gold:16766720,goldenrod:14329120,gray:8421504,green:32768,greenyellow:11403055,grey:8421504,honeydew:15794160,hotpink:16738740,indianred:13458524,indigo:4915330,ivory:16777200,khaki:15787660,lavender:15132410,lavenderblush:16773365,lawngreen:8190976,lemonchiffon:16775885,lightblue:11393254,lightcoral:15761536,lightcyan:14745599,lightgoldenrodyellow:16448210,lightgray:13882323,lightgreen:9498256,lightgrey:13882323,lightpink:16758465,lightsalmon:16752762,lightseagreen:2142890,lightskyblue:8900346,lightslategray:7833753,lightslategrey:7833753,lightsteelblue:11584734,lightyellow:16777184,lime:65280,limegreen:3329330,linen:16445670,magenta:16711935,maroon:8388608,mediumaquamarine:6737322,mediumblue:205,mediumorchid:12211667,mediumpurple:9662683,mediumseagreen:3978097,mediumslateblue:8087790,mediumspringgreen:64154,mediumturquoise:4772300,mediumvioletred:13047173,midnightblue:1644912,mintcream:16121850,mistyrose:16770273,moccasin:16770229,navajowhite:16768685,navy:128,oldlace:16643558,olive:8421376,olivedrab:7048739,orange:16753920,orangered:16729344,orchid:14315734,palegoldenrod:15657130,palegreen:10025880,paleturquoise:11529966,palevioletred:14381203,papayawhip:16773077,peachpuff:16767673,peru:13468991,pink:16761035,plum:14524637,powderblue:11591910,purple:8388736,rebeccapurple:6697881,red:16711680,rosybrown:12357519,royalblue:4286945,saddlebrown:9127187,salmon:16416882,sandybrown:16032864,seagreen:3050327,seashell:16774638,sienna:10506797,silver:12632256,skyblue:8900331,slateblue:6970061,slategray:7372944,slategrey:7372944,snow:16775930,springgreen:65407,steelblue:4620980,tan:13808780,teal:32896,thistle:14204888,tomato:16737095,turquoise:4251856,violet:15631086,wheat:16113331,white:16777215,whitesmoke:16119285,yellow:16776960,yellowgreen:10145074},cn={h:0,s:0,l:0},di={h:0,s:0,l:0};function Io(i,e,t){return t<0&&(t+=1),t>1&&(t-=1),t<1/6?i+(e-i)*6*t:t<1/2?e:t<2/3?i+(e-i)*6*(2/3-t):i}var Ze=class{constructor(e,t,n){return this.isColor=!0,this.r=1,this.g=1,this.b=1,this.set(e,t,n)}set(e,t,n){if(t===void 0&&n===void 0){let s=e;s&&s.isColor?this.copy(s):typeof s=="number"?this.setHex(s):typeof s=="string"&&this.setStyle(s)}else this.setRGB(e,t,n);return this}setScalar(e){return this.r=e,this.g=e,this.b=e,this}setHex(e,t=Vt){return e=Math.floor(e),this.r=(e>>16&255)/255,this.g=(e>>8&255)/255,this.b=(e&255)/255,qe.colorSpaceToWorking(this,t),this}setRGB(e,t,n,s=qe.workingColorSpace){return this.r=e,this.g=t,this.b=n,qe.colorSpaceToWorking(this,s),this}setHSL(e,t,n,s=qe.workingColorSpace){if(e=Oh(e,1),t=We(t,0,1),n=We(n,0,1),t===0)this.r=this.g=this.b=n;else{let r=n<=.5?n*(1+t):n+t-n*t,a=2*n-r;this.r=Io(a,r,e+1/3),this.g=Io(a,r,e),this.b=Io(a,r,e-1/3)}return qe.colorSpaceToWorking(this,s),this}setStyle(e,t=Vt){function n(r){r!==void 0&&parseFloat(r)<1&&Ue("Color: Alpha component of "+e+" will be ignored.")}let s;if(s=/^(\w+)\(([^\)]*)\)/.exec(e)){let r,a=s[1],o=s[2];switch(a){case"rgb":case"rgba":if(r=/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(o))return n(r[4]),this.setRGB(Math.min(255,parseInt(r[1],10))/255,Math.min(255,parseInt(r[2],10))/255,Math.min(255,parseInt(r[3],10))/255,t);if(r=/^\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(o))return n(r[4]),this.setRGB(Math.min(100,parseFloat(r[1]))/100,Math.min(100,parseFloat(r[2]))/100,Math.min(100,parseFloat(r[3]))/100,t);break;case"hsl":case"hsla":if(r=/^\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*,\s*(\d+(?:\.\d+)?|\.\d+)\%\s*(?:,\s*(\d+(?:\.\d+)?|\.\d+)\s*)?$/.exec(o))return n(r[4]),this.setHSL(parseFloat(r[1])/360,parseFloat(r[2])/100,parseFloat(r[3])/100,t);break;default:Ue("Color: Unknown color model "+e)}}else if(s=/^\#([A-Fa-f\d]+)$/.exec(e)){let r=s[1],a=r.length;if(a===3)return this.setRGB(parseInt(r.charAt(0),16)/15,parseInt(r.charAt(1),16)/15,parseInt(r.charAt(2),16)/15,t);if(a===6)return this.setHex(parseInt(r,16),t);Ue("Color: Invalid hex color "+e)}else if(e&&e.length>0)return this.setColorName(e,t);return this}setColorName(e,t=Vt){let n=Tu[e.toLowerCase()];return n!==void 0?this.setHex(n,t):Ue("Color: Unknown color "+e),this}clone(){return new this.constructor(this.r,this.g,this.b)}copy(e){return this.r=e.r,this.g=e.g,this.b=e.b,this}copySRGBToLinear(e){return this.r=Hn(e.r),this.g=Hn(e.g),this.b=Hn(e.b),this}copyLinearToSRGB(e){return this.r=Xi(e.r),this.g=Xi(e.g),this.b=Xi(e.b),this}convertSRGBToLinear(){return this.copySRGBToLinear(this),this}convertLinearToSRGB(){return this.copyLinearToSRGB(this),this}getHex(e=Vt){return qe.workingToColorSpace(Ut.copy(this),e),Math.round(We(Ut.r*255,0,255))*65536+Math.round(We(Ut.g*255,0,255))*256+Math.round(We(Ut.b*255,0,255))}getHexString(e=Vt){return("000000"+this.getHex(e).toString(16)).slice(-6)}getHSL(e,t=qe.workingColorSpace){qe.workingToColorSpace(Ut.copy(this),t);let n=Ut.r,s=Ut.g,r=Ut.b,a=Math.max(n,s,r),o=Math.min(n,s,r),l,c,u=(o+a)/2;if(o===a)l=0,c=0;else{let d=a-o;switch(c=u<=.5?d/(a+o):d/(2-a-o),a){case n:l=(s-r)/d+(s<r?6:0);break;case s:l=(r-n)/d+2;break;case r:l=(n-s)/d+4;break}l/=6}return e.h=l,e.s=c,e.l=u,e}getRGB(e,t=qe.workingColorSpace){return qe.workingToColorSpace(Ut.copy(this),t),e.r=Ut.r,e.g=Ut.g,e.b=Ut.b,e}getStyle(e=Vt){qe.workingToColorSpace(Ut.copy(this),e);let t=Ut.r,n=Ut.g,s=Ut.b;return e!==Vt?`color(${e} ${t.toFixed(3)} ${n.toFixed(3)} ${s.toFixed(3)})`:`rgb(${Math.round(t*255)},${Math.round(n*255)},${Math.round(s*255)})`}offsetHSL(e,t,n){return this.getHSL(cn),this.setHSL(cn.h+e,cn.s+t,cn.l+n)}add(e){return this.r+=e.r,this.g+=e.g,this.b+=e.b,this}addColors(e,t){return this.r=e.r+t.r,this.g=e.g+t.g,this.b=e.b+t.b,this}addScalar(e){return this.r+=e,this.g+=e,this.b+=e,this}sub(e){return this.r=Math.max(0,this.r-e.r),this.g=Math.max(0,this.g-e.g),this.b=Math.max(0,this.b-e.b),this}multiply(e){return this.r*=e.r,this.g*=e.g,this.b*=e.b,this}multiplyScalar(e){return this.r*=e,this.g*=e,this.b*=e,this}lerp(e,t){return this.r+=(e.r-this.r)*t,this.g+=(e.g-this.g)*t,this.b+=(e.b-this.b)*t,this}lerpColors(e,t,n){return this.r=e.r+(t.r-e.r)*n,this.g=e.g+(t.g-e.g)*n,this.b=e.b+(t.b-e.b)*n,this}lerpHSL(e,t){this.getHSL(cn),e.getHSL(di),cn.s===0&&(cn.h=di.h),di.s===0&&(di.h=cn.h);let n=So(cn.h,di.h,t),s=So(cn.s,di.s,t),r=So(cn.l,di.l,t);return this.setHSL(n,s,r),this}setFromVector3(e){return this.r=e.x,this.g=e.y,this.b=e.z,this}applyMatrix3(e){let t=this.r,n=this.g,s=this.b,r=e.elements;return this.r=r[0]*t+r[3]*n+r[6]*s,this.g=r[1]*t+r[4]*n+r[7]*s,this.b=r[2]*t+r[5]*n+r[8]*s,this}equals(e){return e.r===this.r&&e.g===this.g&&e.b===this.b}fromArray(e,t=0){return this.r=e[t],this.g=e[t+1],this.b=e[t+2],this}toArray(e=[],t=0){return e[t]=this.r,e[t+1]=this.g,e[t+2]=this.b,e}fromBufferAttribute(e,t){return this.r=e.getX(t),this.g=e.getY(t),this.b=e.getZ(t),this}toJSON(){return this.getHex()}*[Symbol.iterator](){yield this.r,yield this.g,yield this.b}},Ut=new Ze;Ze.NAMES=Tu;var Pn=class extends pn{constructor(){super(),this.isScene=!0,this.type="Scene",this.background=null,this.environment=null,this.fog=null,this.backgroundBlurriness=0,this.backgroundIntensity=1,this.backgroundRotation=new $n,this.environmentIntensity=1,this.environmentRotation=new $n,this.overrideMaterial=null,typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}copy(e,t){return super.copy(e,t),this.background=e.background!==null?e.background.clone():null,this.environment=e.environment!==null?e.environment.clone():null,this.fog=e.fog!==null?e.fog.clone():null,this.backgroundBlurriness=e.backgroundBlurriness,this.backgroundIntensity=e.backgroundIntensity,this.backgroundRotation.copy(e.backgroundRotation),this.environmentIntensity=e.environmentIntensity,this.environmentRotation.copy(e.environmentRotation),this.overrideMaterial=e.overrideMaterial!==null?e.overrideMaterial.clone():null,this.matrixAutoUpdate=e.matrixAutoUpdate,this}toJSON(e){let t=super.toJSON(e);return this.fog!==null&&(t.object.fog=this.fog.toJSON()),t.object.backgroundBlurriness=this.backgroundBlurriness,t.object.backgroundIntensity=this.backgroundIntensity,t.object.backgroundRotation=this.backgroundRotation.toArray(),t.object.environmentIntensity=this.environmentIntensity,t.object.environmentRotation=this.environmentRotation.toArray(),t}},un=new I,On=new I,Po=new I,Bn=new I,Ui=new I,zi=new I,yc=new I,Do=new I,Lo=new I,No=new I,Uo=new nt,zo=new nt,Fo=new nt,Ss=class i{constructor(e=new I,t=new I,n=new I){this.a=e,this.b=t,this.c=n}static getNormal(e,t,n,s){s.subVectors(n,t),un.subVectors(e,t),s.cross(un);let r=s.lengthSq();return r>0?s.multiplyScalar(1/Math.sqrt(r)):s.set(0,0,0)}static getBarycoord(e,t,n,s,r){un.subVectors(s,t),On.subVectors(n,t),Po.subVectors(e,t);let a=un.dot(un),o=un.dot(On),l=un.dot(Po),c=On.dot(On),u=On.dot(Po),d=a*c-o*o;if(d===0)return r.set(0,0,0),null;let h=1/d,f=(c*l-o*u)*h,x=(a*u-o*l)*h;return r.set(1-f-x,x,f)}static containsPoint(e,t,n,s){return this.getBarycoord(e,t,n,s,Bn)===null?!1:Bn.x>=0&&Bn.y>=0&&Bn.x+Bn.y<=1}static getInterpolation(e,t,n,s,r,a,o,l){return this.getBarycoord(e,t,n,s,Bn)===null?(l.x=0,l.y=0,"z"in l&&(l.z=0),"w"in l&&(l.w=0),null):(l.setScalar(0),l.addScaledVector(r,Bn.x),l.addScaledVector(a,Bn.y),l.addScaledVector(o,Bn.z),l)}static getInterpolatedAttribute(e,t,n,s,r,a){return Uo.setScalar(0),zo.setScalar(0),Fo.setScalar(0),Uo.fromBufferAttribute(e,t),zo.fromBufferAttribute(e,n),Fo.fromBufferAttribute(e,s),a.setScalar(0),a.addScaledVector(Uo,r.x),a.addScaledVector(zo,r.y),a.addScaledVector(Fo,r.z),a}static isFrontFacing(e,t,n,s){return un.subVectors(n,t),On.subVectors(e,t),un.cross(On).dot(s)<0}set(e,t,n){return this.a.copy(e),this.b.copy(t),this.c.copy(n),this}setFromPointsAndIndices(e,t,n,s){return this.a.copy(e[t]),this.b.copy(e[n]),this.c.copy(e[s]),this}setFromAttributeAndIndices(e,t,n,s){return this.a.fromBufferAttribute(e,t),this.b.fromBufferAttribute(e,n),this.c.fromBufferAttribute(e,s),this}clone(){return new this.constructor().copy(this)}copy(e){return this.a.copy(e.a),this.b.copy(e.b),this.c.copy(e.c),this}getArea(){return un.subVectors(this.c,this.b),On.subVectors(this.a,this.b),un.cross(On).length()*.5}getMidpoint(e){return e.addVectors(this.a,this.b).add(this.c).multiplyScalar(1/3)}getNormal(e){return i.getNormal(this.a,this.b,this.c,e)}getPlane(e){return e.setFromCoplanarPoints(this.a,this.b,this.c)}getBarycoord(e,t){return i.getBarycoord(e,this.a,this.b,this.c,t)}getInterpolation(e,t,n,s,r){return i.getInterpolation(e,this.a,this.b,this.c,t,n,s,r)}containsPoint(e){return i.containsPoint(e,this.a,this.b,this.c)}isFrontFacing(e){return i.isFrontFacing(this.a,this.b,this.c,e)}intersectsBox(e){return e.intersectsTriangle(this)}closestPointToPoint(e,t){let n=this.a,s=this.b,r=this.c,a,o;Ui.subVectors(s,n),zi.subVectors(r,n),Do.subVectors(e,n);let l=Ui.dot(Do),c=zi.dot(Do);if(l<=0&&c<=0)return t.copy(n);Lo.subVectors(e,s);let u=Ui.dot(Lo),d=zi.dot(Lo);if(u>=0&&d<=u)return t.copy(s);let h=l*d-u*c;if(h<=0&&l>=0&&u<=0&&l-u>0)return a=l/(l-u),t.copy(n).addScaledVector(Ui,a);No.subVectors(e,r);let f=Ui.dot(No),x=zi.dot(No);if(x>=0&&f<=x)return t.copy(r);let y=f*c-l*x;if(y<=0&&c>=0&&x<=0)return o=c/(c-x),t.copy(n).addScaledVector(zi,o);let p=u*x-f*d;if(p<=0&&d-u>=0&&f-x>=0)return yc.subVectors(r,s),o=(d-u)/(d-u+(f-x)),t.copy(s).addScaledVector(yc,o);let m=1/(p+y+h);return a=y*m,o=h*m,t.copy(n).addScaledVector(Ui,a).addScaledVector(zi,o)}equals(e){return e.a.equals(this.a)&&e.b.equals(this.b)&&e.c.equals(this.c)}},Qn=class{constructor(e=new I(1/0,1/0,1/0),t=new I(-1/0,-1/0,-1/0)){this.isBox3=!0,this.min=e,this.max=t}set(e,t){return this.min.copy(e),this.max.copy(t),this}setFromArray(e){this.makeEmpty();for(let t=0,n=e.length;t<n;t+=3)this.expandByPoint(hn.fromArray(e,t));return this}setFromBufferAttribute(e){this.makeEmpty();for(let t=0,n=e.count;t<n;t++)this.expandByPoint(hn.fromBufferAttribute(e,t));return this}setFromPoints(e){this.makeEmpty();for(let t=0,n=e.length;t<n;t++)this.expandByPoint(e[t]);return this}setFromCenterAndSize(e,t){let n=hn.copy(t).multiplyScalar(.5);return this.min.copy(e).sub(n),this.max.copy(e).add(n),this}setFromObject(e,t=!1){return this.makeEmpty(),this.expandByObject(e,t)}clone(){return new this.constructor().copy(this)}copy(e){return this.min.copy(e.min),this.max.copy(e.max),this}makeEmpty(){return this.min.x=this.min.y=this.min.z=1/0,this.max.x=this.max.y=this.max.z=-1/0,this}isEmpty(){return this.max.x<this.min.x||this.max.y<this.min.y||this.max.z<this.min.z}getCenter(e){return this.isEmpty()?e.set(0,0,0):e.addVectors(this.min,this.max).multiplyScalar(.5)}getSize(e){return this.isEmpty()?e.set(0,0,0):e.subVectors(this.max,this.min)}expandByPoint(e){return this.min.min(e),this.max.max(e),this}expandByVector(e){return this.min.sub(e),this.max.add(e),this}expandByScalar(e){return this.min.addScalar(-e),this.max.addScalar(e),this}expandByObject(e,t=!1){e.updateWorldMatrix(!1,!1);let n=e.geometry;if(n!==void 0){let r=n.getAttribute("position");if(t===!0&&r!==void 0&&e.isInstancedMesh!==!0&&e.isBatchedMesh!==!0)for(let a=0,o=r.count;a<o;a++)e.isMesh===!0?e.getVertexPosition(a,hn):hn.fromBufferAttribute(r,a),hn.applyMatrix4(e.matrixWorld),this.expandByPoint(hn);else e.boundingBox!==void 0?(e.boundingBox===null&&e.computeBoundingBox(),cr.copy(e.boundingBox)):(n.boundingBox===null&&n.computeBoundingBox(),cr.copy(n.boundingBox)),cr.applyMatrix4(e.matrixWorld),this.union(cr)}let s=e.children;for(let r=0,a=s.length;r<a;r++)this.expandByObject(s[r],t);return this}containsPoint(e){return e.x>=this.min.x&&e.x<=this.max.x&&e.y>=this.min.y&&e.y<=this.max.y&&e.z>=this.min.z&&e.z<=this.max.z}containsBox(e){return this.min.x<=e.min.x&&e.max.x<=this.max.x&&this.min.y<=e.min.y&&e.max.y<=this.max.y&&this.min.z<=e.min.z&&e.max.z<=this.max.z}getParameter(e,t){return t.set((e.x-this.min.x)/(this.max.x-this.min.x),(e.y-this.min.y)/(this.max.y-this.min.y),(e.z-this.min.z)/(this.max.z-this.min.z))}intersectsBox(e){return e.max.x>=this.min.x&&e.min.x<=this.max.x&&e.max.y>=this.min.y&&e.min.y<=this.max.y&&e.max.z>=this.min.z&&e.min.z<=this.max.z}intersectsSphere(e){return e.isEmpty()?!1:(this.clampPoint(e.center,hn),hn.distanceToSquared(e.center)<=e.radius*e.radius)}intersectsPlane(e){let t,n;return e.normal.x>0?(t=e.normal.x*this.min.x,n=e.normal.x*this.max.x):(t=e.normal.x*this.max.x,n=e.normal.x*this.min.x),e.normal.y>0?(t+=e.normal.y*this.min.y,n+=e.normal.y*this.max.y):(t+=e.normal.y*this.max.y,n+=e.normal.y*this.min.y),e.normal.z>0?(t+=e.normal.z*this.min.z,n+=e.normal.z*this.max.z):(t+=e.normal.z*this.max.z,n+=e.normal.z*this.min.z),t<=-e.constant&&n>=-e.constant}intersectsTriangle(e){if(this.isEmpty()||(this.getCenter(hs),ur.subVectors(this.max,hs),Fi.subVectors(e.a,hs),Oi.subVectors(e.b,hs),Bi.subVectors(e.c,hs),!Oo(Zh,Fi,Oi,Bi,ur)))return!1;Zn.subVectors(Oi,Fi),Kn.subVectors(Bi,Oi),fi.subVectors(Fi,Bi);let t=[0,-Zn.z,Zn.y,0,-Kn.z,Kn.y,0,-fi.z,fi.y,Zn.z,0,-Zn.x,Kn.z,0,-Kn.x,fi.z,0,-fi.x,-Zn.y,Zn.x,0,-Kn.y,Kn.x,0,-fi.y,fi.x,0];return Oo(t,Fi,Oi,Bi,ur)?(hr.crossVectors(Zn,Kn),t=[hr.x,hr.y,hr.z],Oo(t,Fi,Oi,Bi,ur)):!1}clampPoint(e,t){return t.copy(e).clamp(this.min,this.max)}distanceToPoint(e){return this.clampPoint(e,hn).distanceTo(e)}getBoundingSphere(e){return this.isEmpty()?e.makeEmpty():(this.getCenter(e.center),e.radius=this.getSize(hn).length()*.5),e}intersect(e){return this.min.max(e.min),this.max.min(e.max),this.isEmpty()&&this.makeEmpty(),this}union(e){return this.min.min(e.min),this.max.max(e.max),this}applyMatrix4(e){return this.isEmpty()?this:(kn[0].set(this.min.x,this.min.y,this.min.z).applyMatrix4(e),kn[1].set(this.min.x,this.min.y,this.max.z).applyMatrix4(e),kn[2].set(this.min.x,this.max.y,this.min.z).applyMatrix4(e),kn[3].set(this.min.x,this.max.y,this.max.z).applyMatrix4(e),kn[4].set(this.max.x,this.min.y,this.min.z).applyMatrix4(e),kn[5].set(this.max.x,this.min.y,this.max.z).applyMatrix4(e),kn[6].set(this.max.x,this.max.y,this.min.z).applyMatrix4(e),kn[7].set(this.max.x,this.max.y,this.max.z).applyMatrix4(e),this.setFromPoints(kn),this)}translate(e){return this.min.add(e),this.max.add(e),this}equals(e){return e.min.equals(this.min)&&e.max.equals(this.max)}toJSON(){return{min:this.min.toArray(),max:this.max.toArray()}}fromJSON(e){return this.min.fromArray(e.min),this.max.fromArray(e.max),this}},kn=[new I,new I,new I,new I,new I,new I,new I,new I],hn=new I,cr=new Qn,Fi=new I,Oi=new I,Bi=new I,Zn=new I,Kn=new I,fi=new I,hs=new I,ur=new I,hr=new I,pi=new I,Zh=[1,0,0,0,1,0,0,0,1];function Oo(i,e,t,n,s){for(let r=0,a=i.length-3;r<=a;r+=3){pi.fromArray(i,r);let o=s.x*Math.abs(pi.x)+s.y*Math.abs(pi.y)+s.z*Math.abs(pi.z),l=e.dot(pi),c=t.dot(pi),u=n.dot(pi);if(Math.max(-Math.max(l,c,u),Math.min(l,c,u))>o)return!1}return!0}var bt=new I,dr=new we,Kh=0,fn=class extends In{constructor(e,t,n=!1){if(super(),Array.isArray(e))throw new TypeError("THREE.BufferAttribute: array should be a Typed Array.");this.isBufferAttribute=!0,Object.defineProperty(this,"id",{value:Kh++}),this.name="",this.array=e,this.itemSize=t,this.count=e!==void 0?e.length/t:0,this.normalized=n,this.usage=Al,this.updateRanges=[],this.gpuType=Wt,this.version=0,this._normalizationScale=e!==void 0?so(e):void 0}onUploadCallback(){}set needsUpdate(e){e===!0&&this.version++}setUsage(e){return this.usage=e,this}addUpdateRange(e,t){this.updateRanges.push({start:e,count:t})}clearUpdateRanges(){this.updateRanges.length=0}copy(e){return this.name=e.name,this.array=new e.array.constructor(e.array),this.itemSize=e.itemSize,this.count=e.count,this.normalized=e.normalized,this.usage=e.usage,this.gpuType=e.gpuType,this._normalizationScale=e._normalizationScale,this}copyAt(e,t,n){e*=this.itemSize,n*=t.itemSize;for(let s=0,r=this.itemSize;s<r;s++)this.array[e+s]=t.array[n+s];return this}copyArray(e){return this.array.set(e),this}applyMatrix3(e){if(this.itemSize===2)for(let t=0,n=this.count;t<n;t++)dr.fromBufferAttribute(this,t),dr.applyMatrix3(e),this.setXY(t,dr.x,dr.y);else if(this.itemSize===3)for(let t=0,n=this.count;t<n;t++)bt.fromBufferAttribute(this,t),bt.applyMatrix3(e),this.setXYZ(t,bt.x,bt.y,bt.z);return this}applyMatrix4(e){for(let t=0,n=this.count;t<n;t++)bt.fromBufferAttribute(this,t),bt.applyMatrix4(e),this.setXYZ(t,bt.x,bt.y,bt.z);return this}applyNormalMatrix(e){for(let t=0,n=this.count;t<n;t++)bt.fromBufferAttribute(this,t),bt.applyNormalMatrix(e),this.setXYZ(t,bt.x,bt.y,bt.z);return this}transformDirection(e){for(let t=0,n=this.count;t<n;t++)bt.fromBufferAttribute(this,t),bt.transformDirection(e),this.setXYZ(t,bt.x,bt.y,bt.z);return this}set(e,t=0){return this.array.set(e,t),this}getComponent(e,t){let n=this.array[e*this.itemSize+t];return this.normalized&&(n=this._denormalize(n)),n}setComponent(e,t,n){return this.normalized&&(n=this._normalize(n)),this.array[e*this.itemSize+t]=n,this}getX(e){let t=this.array[e*this.itemSize];return this.normalized&&(t=this._denormalize(t)),t}setX(e,t){return this.normalized&&(t=this._normalize(t)),this.array[e*this.itemSize]=t,this}getY(e){let t=this.array[e*this.itemSize+1];return this.normalized&&(t=this._denormalize(t)),t}setY(e,t){return this.normalized&&(t=this._normalize(t)),this.array[e*this.itemSize+1]=t,this}getZ(e){let t=this.array[e*this.itemSize+2];return this.normalized&&(t=this._denormalize(t)),t}setZ(e,t){return this.normalized&&(t=this._normalize(t)),this.array[e*this.itemSize+2]=t,this}getW(e){let t=this.array[e*this.itemSize+3];return this.normalized&&(t=this._denormalize(t)),t}setW(e,t){return this.normalized&&(t=this._normalize(t)),this.array[e*this.itemSize+3]=t,this}setXY(e,t,n){return e*=this.itemSize,this.normalized&&(t=this._normalize(t),n=this._normalize(n)),this.array[e+0]=t,this.array[e+1]=n,this}setXYZ(e,t,n,s){return e*=this.itemSize,this.normalized&&(t=this._normalize(t),n=this._normalize(n),s=this._normalize(s)),this.array[e+0]=t,this.array[e+1]=n,this.array[e+2]=s,this}setXYZW(e,t,n,s,r){return e*=this.itemSize,this.normalized&&(t=this._normalize(t),n=this._normalize(n),s=this._normalize(s),r=this._normalize(r)),this.array[e+0]=t,this.array[e+1]=n,this.array[e+2]=s,this.array[e+3]=r,this}onUpload(e){return this.onUploadCallback=e,this}clone(){return new this.constructor(this.array,this.itemSize).copy(this)}toJSON(){let e={itemSize:this.itemSize,type:this.array.constructor.name,array:Array.from(this.array),normalized:this.normalized};return e.name=this.name,e.usage=this.usage,e.gpuType=this.gpuType,e}dispose(){this.dispatchEvent({type:"dispose"})}_denormalize(e){let t=this._normalizationScale;return t!==void 0?Math.max(e/t,-1):Mu(e,this.array)}_normalize(e){let t=this._normalizationScale;return t!==void 0?Math.round(e*t):wu(e,this.array)}};var Ms=class extends fn{constructor(e,t,n){super(new Uint16Array(e),t,n)}};var ws=class extends fn{constructor(e,t,n){super(new Uint32Array(e),t,n)}};var pt=class extends fn{constructor(e,t,n){super(new Float32Array(e),t,n)}},Jh=new Qn,ds=new I,Bo=new I,_i=class{constructor(e=new I,t=-1){this.isSphere=!0,this.center=e,this.radius=t}set(e,t){return this.center.copy(e),this.radius=t,this}setFromPoints(e,t){let n=this.center;t!==void 0?n.copy(t):Jh.setFromPoints(e).getCenter(n);let s=0;for(let r=0,a=e.length;r<a;r++)s=Math.max(s,n.distanceToSquared(e[r]));return this.radius=Math.sqrt(s),this}copy(e){return this.center.copy(e.center),this.radius=e.radius,this}isEmpty(){return this.radius<0}makeEmpty(){return this.center.set(0,0,0),this.radius=-1,this}containsPoint(e){return this.radius>=0&&e.distanceToSquared(this.center)<=this.radius*this.radius}distanceToPoint(e){return e.distanceTo(this.center)-this.radius}intersectsSphere(e){if(this.isEmpty()||e.isEmpty())return!1;let t=this.radius+e.radius;return e.center.distanceToSquared(this.center)<=t*t}intersectsBox(e){return e.intersectsSphere(this)}intersectsPlane(e){return Math.abs(e.distanceToPoint(this.center))<=this.radius}clampPoint(e,t){let n=this.center.distanceToSquared(e);return t.copy(e),n>this.radius*this.radius&&(t.sub(this.center).normalize(),t.multiplyScalar(this.radius).add(this.center)),t}getBoundingBox(e){return this.isEmpty()?(e.makeEmpty(),e):(e.set(this.center,this.center),e.expandByScalar(this.radius),e)}applyMatrix4(e){return this.center.applyMatrix4(e),this.radius=this.radius*e.getMaxScaleOnAxis(),this}translate(e){return this.center.add(e),this}expandByPoint(e){if(this.isEmpty())return this.center.copy(e),this.radius=0,this;ds.subVectors(e,this.center);let t=ds.lengthSq();if(t>this.radius*this.radius){let n=Math.sqrt(t),s=(n-this.radius)*.5;this.center.addScaledVector(ds,s/n),this.radius+=s}return this}union(e){return e.isEmpty()?this:this.isEmpty()?(this.copy(e),this):(this.center.equals(e.center)===!0?this.radius=Math.max(this.radius,e.radius):(Bo.subVectors(e.center,this.center).setLength(e.radius),this.expandByPoint(ds.copy(e.center).add(Bo)),this.expandByPoint(ds.copy(e.center).sub(Bo))),this)}equals(e){return e.center.equals(this.center)&&e.radius===this.radius}clone(){return new this.constructor().copy(this)}toJSON(){return{radius:this.radius,center:this.center.toArray()}}fromJSON(e){return this.radius=e.radius,this.center.fromArray(e.center),this}},$h=0,tn=new ot,ko=new pn,ki=new I,Jt=new Qn,fs=new Qn,Tn=new I,fr=new I,pr=new I,zt=class i extends In{constructor(){super(),this.isBufferGeometry=!0,Object.defineProperty(this,"id",{value:$h++}),this.uuid=Ri(),this.name="",this.type="BufferGeometry",this.index=null,this.indirect=null,this.indirectOffset=0,this.attributes={},this.morphAttributes={},this.morphTargetsRelative=!1,this.groups=[],this.boundingBox=null,this.boundingSphere=null,this.drawRange={start:0,count:1/0},this.userData={},this._transformed=!1}getIndex(){return this.index}setIndex(e){return Array.isArray(e)?this.index=new(Uh(e)?ws:Ms)(e,1):this.index=e,this}setIndirect(e,t=0){return this.indirect=e,this.indirectOffset=t,this}getIndirect(){return this.indirect}getAttribute(e){return this.attributes[e]}setAttribute(e,t){return this.attributes[e]=t,this}deleteAttribute(e){return delete this.attributes[e],this}hasAttribute(e){return this.attributes[e]!==void 0}addGroup(e,t,n=0){this.groups.push({start:e,count:t,materialIndex:n})}clearGroups(){this.groups=[]}setDrawRange(e,t){this.drawRange.start=e,this.drawRange.count=t}applyMatrix4(e){let t=this.attributes.position;t!==void 0&&(t.applyMatrix4(e),t.needsUpdate=!0);let n=this.attributes.normal;if(n!==void 0){let r=new Oe().getNormalMatrix(e);n.applyNormalMatrix(r),n.needsUpdate=!0}let s=this.attributes.tangent;return s!==void 0&&(s.transformDirection(e),s.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this._transformed=!0,this}applyQuaternion(e){return tn.makeRotationFromQuaternion(e),this.applyMatrix4(tn),this}rotateX(e){return tn.makeRotationX(e),this.applyMatrix4(tn),this}rotateY(e){return tn.makeRotationY(e),this.applyMatrix4(tn),this}rotateZ(e){return tn.makeRotationZ(e),this.applyMatrix4(tn),this}translate(e,t,n){return tn.makeTranslation(e,t,n),this.applyMatrix4(tn),this}scale(e,t,n){return tn.makeScale(e,t,n),this.applyMatrix4(tn),this}lookAt(e){return ko.lookAt(e),ko.updateMatrix(),this.applyMatrix4(ko.matrix),this}center(){return this.computeBoundingBox(),this.boundingBox.getCenter(ki).negate(),this.translate(ki.x,ki.y,ki.z),this}setFromPoints(e){let t=this.getAttribute("position");if(t===void 0){let n=[];for(let s=0,r=e.length;s<r;s++){let a=e[s];n.push(a.x,a.y,a.z||0)}this.setAttribute("position",new pt(n,3))}else{let n=Math.min(e.length,t.count);for(let s=0;s<n;s++){let r=e[s];t.setXYZ(s,r.x,r.y,r.z||0)}e.length>t.count&&Ue("BufferGeometry: Buffer size too small for points data. Use .dispose() and create a new geometry."),t.needsUpdate=!0}return this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new Qn);let e=this.attributes.position,t=this.morphAttributes.position;if(e&&e.isGLBufferAttribute){Ne("BufferGeometry.computeBoundingBox(): GLBufferAttribute requires a manual bounding box.",this),this.boundingBox.set(new I(-1/0,-1/0,-1/0),new I(1/0,1/0,1/0));return}if(e!==void 0){if(this.boundingBox.setFromBufferAttribute(e),t)for(let n=0,s=t.length;n<s;n++){let r=t[n];Jt.setFromBufferAttribute(r),this.morphTargetsRelative?(fr.addVectors(this.boundingBox.min,Jt.min),pr.addVectors(this.boundingBox.max,Jt.max),this.boundingBox.expandByPoint(fr),this.boundingBox.expandByPoint(pr)):(this.boundingBox.expandByPoint(Jt.min),this.boundingBox.expandByPoint(Jt.max))}}else this.boundingBox.makeEmpty();(isNaN(this.boundingBox.min.x)||isNaN(this.boundingBox.min.y)||isNaN(this.boundingBox.min.z))&&Ne('BufferGeometry.computeBoundingBox(): Computed min/max have NaN values. The "position" attribute is likely to have NaN values.',this)}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new _i);let e=this.attributes.position,t=this.morphAttributes.position;if(e&&e.isGLBufferAttribute){Ne("BufferGeometry.computeBoundingSphere(): GLBufferAttribute requires a manual bounding sphere.",this),this.boundingSphere.set(new I,1/0);return}if(e){let n=this.boundingSphere.center;if(Jt.setFromBufferAttribute(e),t)for(let r=0,a=t.length;r<a;r++){let o=t[r];fs.setFromBufferAttribute(o),this.morphTargetsRelative?(fr.addVectors(Jt.min,fs.min),pr.addVectors(Jt.max,fs.max),Jt.expandByPoint(fr),Jt.expandByPoint(pr)):(Jt.expandByPoint(fs.min),Jt.expandByPoint(fs.max))}Jt.getCenter(n);let s=0;for(let r=0,a=e.count;r<a;r++)Tn.fromBufferAttribute(e,r),s=Math.max(s,n.distanceToSquared(Tn));if(t)for(let r=0,a=t.length;r<a;r++){let o=t[r],l=this.morphTargetsRelative;for(let c=0,u=o.count;c<u;c++)Tn.fromBufferAttribute(o,c),l&&(ki.fromBufferAttribute(e,c),Tn.add(ki)),s=Math.max(s,n.distanceToSquared(Tn))}this.boundingSphere.radius=Math.sqrt(s),isNaN(this.boundingSphere.radius)&&Ne('BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.',this)}}computeTangents(){let e=this.index,t=this.attributes;if(e===null||t.position===void 0||t.normal===void 0||t.uv===void 0){Ne("BufferGeometry: .computeTangents() failed. Missing required attributes (index, position, normal or uv)");return}let n=t.position,s=t.normal,r=t.uv,a=this.getAttribute("tangent");(a===void 0||a.count!==n.count)&&(a=new fn(new Float32Array(4*n.count),4),this.setAttribute("tangent",a));let o=[],l=[],c=new Uint8Array(n.count);for(let L=0;L<n.count;L++)o[L]=new I,l[L]=new I;let u=new I,d=new I,h=new I,f=new we,x=new we,y=new we,p=new I,m=new I;function M(L,A,U){c[L]=c[A]=c[U]=1,u.fromBufferAttribute(n,L),d.fromBufferAttribute(n,A),h.fromBufferAttribute(n,U),f.fromBufferAttribute(r,L),x.fromBufferAttribute(r,A),y.fromBufferAttribute(r,U),d.sub(u),h.sub(u),x.sub(f),y.sub(f);let O=1/(x.x*y.y-y.x*x.y);isFinite(O)&&(p.copy(d).multiplyScalar(y.y).addScaledVector(h,-x.y).multiplyScalar(O),m.copy(h).multiplyScalar(x.x).addScaledVector(d,-y.x).multiplyScalar(O),o[L].add(p),o[A].add(p),o[U].add(p),l[L].add(m),l[A].add(m),l[U].add(m))}let R=this.groups;R.length===0&&(R=[{start:0,count:e.count}]);for(let L=0,A=R.length;L<A;++L){let U=R[L],O=U.start,N=U.count;for(let F=O,G=Math.min(e.count,O+N);F<G;F+=3)M(e.getX(F+0),e.getX(F+1),e.getX(F+2))}let w=new I,E=new I,S=new I,g=new I;function b(L){S.fromBufferAttribute(s,L),g.copy(S);let A=o[L];w.copy(A),w.sub(S.multiplyScalar(S.dot(A))).normalize(),w.lengthSq()===0&&(Math.abs(g.x)<.9?w.set(1,0,0):w.set(0,1,0),w.crossVectors(g,w).normalize()),E.crossVectors(g,A);let O=E.dot(l[L])<0?-1:1;a.setXYZW(L,w.x,w.y,w.z,O)}for(let L=0,A=n.count;L<A;++L)c[L]&&b(L);this._transformed=!0}computeVertexNormals(){let e=this.index,t=this.getAttribute("position");if(t!==void 0){let n=this.getAttribute("normal");if(n===void 0||n.count!==t.count)n=new fn(new Float32Array(t.count*3),3),this.setAttribute("normal",n);else for(let h=0,f=n.count;h<f;h++)n.setXYZ(h,0,0,0);let s=new I,r=new I,a=new I,o=new I,l=new I,c=new I,u=new I,d=new I;if(e)for(let h=0,f=e.count;h<f;h+=3){let x=e.getX(h+0),y=e.getX(h+1),p=e.getX(h+2);s.fromBufferAttribute(t,x),r.fromBufferAttribute(t,y),a.fromBufferAttribute(t,p),u.subVectors(a,r),d.subVectors(s,r),u.cross(d),o.fromBufferAttribute(n,x),l.fromBufferAttribute(n,y),c.fromBufferAttribute(n,p),o.add(u),l.add(u),c.add(u),n.setXYZ(x,o.x,o.y,o.z),n.setXYZ(y,l.x,l.y,l.z),n.setXYZ(p,c.x,c.y,c.z)}else for(let h=0,f=t.count;h<f;h+=3)s.fromBufferAttribute(t,h+0),r.fromBufferAttribute(t,h+1),a.fromBufferAttribute(t,h+2),u.subVectors(a,r),d.subVectors(s,r),u.cross(d),n.setXYZ(h+0,u.x,u.y,u.z),n.setXYZ(h+1,u.x,u.y,u.z),n.setXYZ(h+2,u.x,u.y,u.z);this.normalizeNormals(),n.needsUpdate=!0}}normalizeNormals(){let e=this.attributes.normal;for(let t=0,n=e.count;t<n;t++)Tn.fromBufferAttribute(e,t),Tn.normalize(),e.setXYZ(t,Tn.x,Tn.y,Tn.z)}toNonIndexed(){function e(o,l){let c=o.array,u=o.itemSize,d=o.normalized,h=new c.constructor(l.length*u),f=0,x=0;for(let y=0,p=l.length;y<p;y++){o.isInterleavedBufferAttribute?f=l[y]*o.data.stride+o.offset:f=l[y]*u;for(let m=0;m<u;m++)h[x++]=c[f++]}return new fn(h,u,d)}if(this.index===null)return Ue("BufferGeometry.toNonIndexed(): BufferGeometry is already non-indexed."),this;let t=new i,n=this.index.array,s=this.attributes;for(let o in s){let l=s[o],c=e(l,n);t.setAttribute(o,c)}let r=this.morphAttributes;for(let o in r){let l=[],c=r[o];for(let u=0,d=c.length;u<d;u++){let h=c[u],f=e(h,n);l.push(f)}t.morphAttributes[o]=l}t.morphTargetsRelative=this.morphTargetsRelative;let a=this.groups;for(let o=0,l=a.length;o<l;o++){let c=a[o];t.addGroup(c.start,c.count,c.materialIndex)}return t}toJSON(){let e={metadata:{version:4.7,type:"BufferGeometry",generator:"BufferGeometry.toJSON"}};if(e.uuid=this.uuid,e.type=this.parameters!==void 0&&this._transformed===!0?"BufferGeometry":this.type,e.name=this.name,Object.keys(this.userData).length>0&&(e.userData=this.userData),this.parameters!==void 0&&this._transformed!==!0){let l=this.parameters;for(let c in l)l[c]!==void 0&&(e[c]=l[c]);return e}e.data={attributes:{}};let t=this.index;t!==null&&(e.data.index={type:t.array.constructor.name,array:Array.prototype.slice.call(t.array)});let n=this.attributes;for(let l in n){let c=n[l];e.data.attributes[l]=c.toJSON(e.data)}let s={},r=!1;for(let l in this.morphAttributes){let c=this.morphAttributes[l],u=[];for(let d=0,h=c.length;d<h;d++){let f=c[d];u.push(f.toJSON(e.data))}u.length>0&&(s[l]=u,r=!0)}r&&(e.data.morphAttributes=s,e.data.morphTargetsRelative=this.morphTargetsRelative);let a=this.groups;a.length>0&&(e.data.groups=JSON.parse(JSON.stringify(a)));let o=this.boundingSphere;return o!==null&&(e.data.boundingSphere=o.toJSON()),e}clone(){return new this.constructor().copy(this)}copy(e){this.index=null,this.attributes={},this.morphAttributes={},this.groups=[],this.boundingBox=null,this.boundingSphere=null;let t={};this.name=e.name;let n=e.index;n!==null&&this.setIndex(n.clone());let s=e.attributes;for(let c in s){let u=s[c];this.setAttribute(c,u.clone(t))}let r=e.morphAttributes;for(let c in r){let u=[],d=r[c];for(let h=0,f=d.length;h<f;h++)u.push(d[h].clone(t));this.morphAttributes[c]=u}this.morphTargetsRelative=e.morphTargetsRelative;let a=e.groups;for(let c=0,u=a.length;c<u;c++){let d=a[c];this.addGroup(d.start,d.count,d.materialIndex)}let o=e.boundingBox;o!==null&&(this.boundingBox=o.clone());let l=e.boundingSphere;return l!==null&&(this.boundingSphere=l.clone()),this.drawRange.start=e.drawRange.start,this.drawRange.count=e.drawRange.count,this.userData=e.userData,this._transformed=e._transformed,this}dispose(){this.dispatchEvent({type:"dispose"})}},Kr=class{constructor(e,t){this.isInterleavedBuffer=!0,this.array=e,this.stride=t,this.count=e!==void 0?e.length/t:0,this.usage=Al,this.updateRanges=[],this.version=0,this.uuid=Ri()}onUploadCallback(){}set needsUpdate(e){e===!0&&this.version++}setUsage(e){return this.usage=e,this}addUpdateRange(e,t){this.updateRanges.push({start:e,count:t})}clearUpdateRanges(){this.updateRanges.length=0}copy(e){return this.array=new e.array.constructor(e.array),this.count=e.count,this.stride=e.stride,this.usage=e.usage,this}copyAt(e,t,n){e*=this.stride,n*=t.stride;for(let s=0,r=this.stride;s<r;s++)this.array[e+s]=t.array[n+s];return this}set(e,t=0){return this.array.set(e,t),this}clone(e){e.arrayBuffers===void 0&&(e.arrayBuffers={});let t=bc(this.array);e.arrayBuffers[t]===void 0&&(e.arrayBuffers[t]=this.array.slice(0).buffer);let n=new this.array.constructor(e.arrayBuffers[t]),s=new this.constructor(n,this.stride);return s.setUsage(this.usage),s}onUpload(e){return this.onUploadCallback=e,this}toJSON(e){e.arrayBuffers===void 0&&(e.arrayBuffers={});let t=bc(this.array);e.arrayBuffers[t]===void 0&&(e.arrayBuffers[t]=Array.from(new Uint32Array(this.array.slice(0).buffer)));let n={uuid:this.uuid,buffer:t,type:this.array.constructor.name,stride:this.stride};return n.usage=this.usage,n}};function bc(i){return i.buffer._uuid===void 0&&(i.buffer._uuid=Ri()),i.byteOffset===0&&i.byteLength===i.buffer.byteLength?i.buffer._uuid:i.buffer._uuid+":"+i.byteOffset+":"+i.byteLength}var kt=new I,Ts=class i{constructor(e,t,n,s=!1){this.isInterleavedBufferAttribute=!0,this.name="",this.data=e,this.itemSize=t,this.offset=n,this.normalized=s,this._normalizationScale=e!==void 0?so(e.array):void 0}get count(){return this.data.count}get array(){return this.data.array}set needsUpdate(e){this.data.needsUpdate=e}applyMatrix4(e){for(let t=0,n=this.data.count;t<n;t++)kt.fromBufferAttribute(this,t),kt.applyMatrix4(e),this.setXYZ(t,kt.x,kt.y,kt.z);return this}applyNormalMatrix(e){for(let t=0,n=this.count;t<n;t++)kt.fromBufferAttribute(this,t),kt.applyNormalMatrix(e),this.setXYZ(t,kt.x,kt.y,kt.z);return this}transformDirection(e){for(let t=0,n=this.count;t<n;t++)kt.fromBufferAttribute(this,t),kt.transformDirection(e),this.setXYZ(t,kt.x,kt.y,kt.z);return this}getComponent(e,t){let n=this.array[e*this.data.stride+this.offset+t];return this.normalized&&(n=this._denormalize(n)),n}setComponent(e,t,n){return this.normalized&&(n=this._normalize(n)),this.data.array[e*this.data.stride+this.offset+t]=n,this}setX(e,t){return this.normalized&&(t=this._normalize(t)),this.data.array[e*this.data.stride+this.offset]=t,this}setY(e,t){return this.normalized&&(t=this._normalize(t)),this.data.array[e*this.data.stride+this.offset+1]=t,this}setZ(e,t){return this.normalized&&(t=this._normalize(t)),this.data.array[e*this.data.stride+this.offset+2]=t,this}setW(e,t){return this.normalized&&(t=this._normalize(t)),this.data.array[e*this.data.stride+this.offset+3]=t,this}getX(e){let t=this.data.array[e*this.data.stride+this.offset];return this.normalized&&(t=this._denormalize(t)),t}getY(e){let t=this.data.array[e*this.data.stride+this.offset+1];return this.normalized&&(t=this._denormalize(t)),t}getZ(e){let t=this.data.array[e*this.data.stride+this.offset+2];return this.normalized&&(t=this._denormalize(t)),t}getW(e){let t=this.data.array[e*this.data.stride+this.offset+3];return this.normalized&&(t=this._denormalize(t)),t}setXY(e,t,n){return e=e*this.data.stride+this.offset,this.normalized&&(t=this._normalize(t),n=this._normalize(n)),this.data.array[e+0]=t,this.data.array[e+1]=n,this}setXYZ(e,t,n,s){return e=e*this.data.stride+this.offset,this.normalized&&(t=this._normalize(t),n=this._normalize(n),s=this._normalize(s)),this.data.array[e+0]=t,this.data.array[e+1]=n,this.data.array[e+2]=s,this}setXYZW(e,t,n,s,r){return e=e*this.data.stride+this.offset,this.normalized&&(t=this._normalize(t),n=this._normalize(n),s=this._normalize(s),r=this._normalize(r)),this.data.array[e+0]=t,this.data.array[e+1]=n,this.data.array[e+2]=s,this.data.array[e+3]=r,this}clone(e){if(e===void 0){ys("InterleavedBufferAttribute.clone(): Cloning an interleaved buffer attribute will de-interleave buffer data.");let t=[];for(let n=0;n<this.count;n++){let s=n*this.data.stride+this.offset;for(let r=0;r<this.itemSize;r++)t.push(this.data.array[s+r])}return new fn(new this.array.constructor(t),this.itemSize,this.normalized)}else return e.interleavedBuffers===void 0&&(e.interleavedBuffers={}),e.interleavedBuffers[this.data.uuid]===void 0&&(e.interleavedBuffers[this.data.uuid]=this.data.clone(e)),new i(e.interleavedBuffers[this.data.uuid],this.itemSize,this.offset,this.normalized)}toJSON(e){if(e===void 0){ys("InterleavedBufferAttribute.toJSON(): Serializing an interleaved buffer attribute will de-interleave buffer data.");let t=[];for(let n=0;n<this.count;n++){let s=n*this.data.stride+this.offset;for(let r=0;r<this.itemSize;r++)t.push(this.data.array[s+r])}return{itemSize:this.itemSize,type:this.array.constructor.name,array:t,normalized:this.normalized}}else return e.interleavedBuffers===void 0&&(e.interleavedBuffers={}),e.interleavedBuffers[this.data.uuid]===void 0&&(e.interleavedBuffers[this.data.uuid]=this.data.toJSON(e)),{isInterleavedBufferAttribute:!0,itemSize:this.itemSize,data:this.data.uuid,offset:this.offset,normalized:this.normalized}}_denormalize(e){let t=this._normalizationScale;return t!==void 0?Math.max(e/t,-1):Mu(e,this.data.array)}_normalize(e){let t=this._normalizationScale;return t!==void 0?Math.round(e*t):wu(e,this.data.array)}},Vo=new I,Qh=new I,ed=new Oe,dn=class{constructor(e=new I(1,0,0),t=0){this.isPlane=!0,this.normal=e,this.constant=t}set(e,t){return this.normal.copy(e),this.constant=t,this}setComponents(e,t,n,s){return this.normal.set(e,t,n),this.constant=s,this}setFromNormalAndCoplanarPoint(e,t){return this.normal.copy(e),this.constant=-t.dot(this.normal),this}setFromCoplanarPoints(e,t,n){let s=Vo.subVectors(n,t).cross(Qh.subVectors(e,t)).normalize();return this.setFromNormalAndCoplanarPoint(s,e),this}copy(e){return this.normal.copy(e.normal),this.constant=e.constant,this}normalize(){let e=1/this.normal.length();return this.normal.multiplyScalar(e),this.constant*=e,this}negate(){return this.constant*=-1,this.normal.negate(),this}distanceToPoint(e){return this.normal.dot(e)+this.constant}distanceToSphere(e){return this.distanceToPoint(e.center)-e.radius}projectPoint(e,t){return t.copy(e).addScaledVector(this.normal,-this.distanceToPoint(e))}intersectLine(e,t,n=!0){let s=e.delta(Vo),r=this.normal.dot(s);if(r===0)return this.distanceToPoint(e.start)===0?t.copy(e.start):null;let a=-(e.start.dot(this.normal)+this.constant)/r;return n===!0&&(a<0||a>1)?null:t.copy(e.start).addScaledVector(s,a)}intersectsLine(e){let t=this.distanceToPoint(e.start),n=this.distanceToPoint(e.end);return t<0&&n>0||n<0&&t>0}intersectsBox(e){return e.intersectsPlane(this)}intersectsSphere(e){return e.intersectsPlane(this)}coplanarPoint(e){return e.copy(this.normal).multiplyScalar(-this.constant)}applyMatrix4(e,t){let n=t||ed.getNormalMatrix(e),s=this.coplanarPoint(Vo).applyMatrix4(e),r=this.normal.applyMatrix3(n).normalize();return this.constant=-s.dot(r),this}translate(e){return this.constant-=e.dot(this.normal),this}equals(e){return e.normal.equals(this.normal)&&e.constant===this.constant}clone(){return new this.constructor().copy(this)}toJSON(){return{normal:this.normal.toArray(),constant:this.constant}}fromJSON(e){return this.normal.fromArray(e.normal),this.constant=e.constant,this}},td=0,ei=class extends In{constructor(){super(),this.isMaterial=!0,Object.defineProperty(this,"id",{value:td++}),this.uuid=Ri(),this.name="",this.type="Material",this.blending=is,this.side=ri,this.vertexColors=!1,this.opacity=1,this.transparent=!1,this.alphaHash=!1,this.blendSrc=rl,this.blendDst=al,this.blendEquation=rn,this.blendSrcAlpha=null,this.blendDstAlpha=null,this.blendEquationAlpha=null,this.blendColor=new Ze(0,0,0),this.blendAlpha=0,this.depthFunc=qi,this.depthTest=!0,this.depthWrite=!0,this.stencilWriteMask=255,this.stencilFunc=fu,this.stencilRef=0,this.stencilFuncMask=255,this.stencilFail=Ur,this.stencilZFail=Ur,this.stencilZPass=Ur,this.stencilWrite=!1,this.clippingPlanes=null,this.clipIntersection=!1,this.clipShadows=!1,this.shadowSide=null,this.colorWrite=!0,this.precision=null,this.polygonOffset=!1,this.polygonOffsetFactor=0,this.polygonOffsetUnits=0,this.dithering=!1,this.alphaToCoverage=!1,this.premultipliedAlpha=!1,this.forceSinglePass=!1,this.allowOverride=!0,this.visible=!0,this.toneMapped=!0,this.userData={},this.version=0,this._alphaTest=0}get alphaTest(){return this._alphaTest}set alphaTest(e){this._alphaTest>0!=e>0&&this.version++,this._alphaTest=e}onBeforeRender(){}onBeforeCompile(){}customProgramCacheKey(){return this.onBeforeCompile.toString()}setValues(e){if(e!==void 0)for(let t in e){let n=e[t];if(n===void 0){Ue(`Material: parameter '${t}' has value of undefined.`);continue}let s=this[t];if(s===void 0){Ue(`Material: '${t}' is not a property of THREE.${this.type}.`);continue}s&&s.isColor?s.set(n):s&&s.isVector2&&n&&n.isVector2||s&&s.isEuler&&n&&n.isEuler||s&&s.isVector3&&n&&n.isVector3?s.copy(n):this[t]=n}}toJSON(e){let t=e===void 0||typeof e=="string";t&&(e={textures:{},images:{}});let n={metadata:{version:4.7,type:"Material",generator:"Material.toJSON"}};n.uuid=this.uuid,n.type=this.type,n.blending=this.blending,n.side=this.side,n.shadowSide=this.shadowSide,n.vertexColors=this.vertexColors,n.opacity=this.opacity,n.transparent=this.transparent,n.blendSrc=this.blendSrc,n.blendDst=this.blendDst,n.blendEquation=this.blendEquation,n.blendSrcAlpha=this.blendSrcAlpha,n.blendDstAlpha=this.blendDstAlpha,n.blendEquationAlpha=this.blendEquationAlpha,n.blendColor=this.blendColor.getHex(),n.blendAlpha=this.blendAlpha,n.depthFunc=this.depthFunc,n.depthTest=this.depthTest,n.depthWrite=this.depthWrite,n.colorWrite=this.colorWrite,n.clipIntersection=this.clipIntersection,n.clipShadows=this.clipShadows,n.stencilWriteMask=this.stencilWriteMask,n.stencilFunc=this.stencilFunc,n.stencilRef=this.stencilRef,n.stencilFuncMask=this.stencilFuncMask,n.stencilFail=this.stencilFail,n.stencilZFail=this.stencilZFail,n.stencilZPass=this.stencilZPass,n.stencilWrite=this.stencilWrite,n.polygonOffset=this.polygonOffset,n.polygonOffsetFactor=this.polygonOffsetFactor,n.polygonOffsetUnits=this.polygonOffsetUnits,n.dithering=this.dithering,n.alphaTest=this.alphaTest,n.alphaHash=this.alphaHash,n.alphaToCoverage=this.alphaToCoverage,n.premultipliedAlpha=this.premultipliedAlpha,n.forceSinglePass=this.forceSinglePass,n.allowOverride=this.allowOverride,n.visible=this.visible,n.toneMapped=this.toneMapped,n.name=this.name,this.color&&this.color.isColor&&(n.color=this.color.getHex()),this.roughness!==void 0&&(n.roughness=this.roughness),this.metalness!==void 0&&(n.metalness=this.metalness),this.sheen!==void 0&&(n.sheen=this.sheen),this.sheenColor&&this.sheenColor.isColor&&(n.sheenColor=this.sheenColor.getHex()),this.sheenRoughness!==void 0&&(n.sheenRoughness=this.sheenRoughness),this.emissive&&this.emissive.isColor&&(n.emissive=this.emissive.getHex()),this.emissiveIntensity!==void 0&&(n.emissiveIntensity=this.emissiveIntensity),this.specular&&this.specular.isColor&&(n.specular=this.specular.getHex()),this.specularIntensity!==void 0&&(n.specularIntensity=this.specularIntensity),this.specularColor&&this.specularColor.isColor&&(n.specularColor=this.specularColor.getHex()),this.shininess!==void 0&&(n.shininess=this.shininess),this.clearcoat!==void 0&&(n.clearcoat=this.clearcoat),this.clearcoatRoughness!==void 0&&(n.clearcoatRoughness=this.clearcoatRoughness),this.diffuseRoughness!==void 0&&(n.diffuseRoughness=this.diffuseRoughness),this.diffuseRoughnessMap&&this.diffuseRoughnessMap.isTexture&&(n.diffuseRoughnessMap=this.diffuseRoughnessMap.toJSON(e).uuid),this.clearcoatMap&&this.clearcoatMap.isTexture&&(n.clearcoatMap=this.clearcoatMap.toJSON(e).uuid),this.clearcoatRoughnessMap&&this.clearcoatRoughnessMap.isTexture&&(n.clearcoatRoughnessMap=this.clearcoatRoughnessMap.toJSON(e).uuid),this.clearcoatNormalMap&&this.clearcoatNormalMap.isTexture&&(n.clearcoatNormalMap=this.clearcoatNormalMap.toJSON(e).uuid,n.clearcoatNormalScale=this.clearcoatNormalScale.toArray()),this.sheenColorMap&&this.sheenColorMap.isTexture&&(n.sheenColorMap=this.sheenColorMap.toJSON(e).uuid),this.sheenRoughnessMap&&this.sheenRoughnessMap.isTexture&&(n.sheenRoughnessMap=this.sheenRoughnessMap.toJSON(e).uuid),this.dispersion!==void 0&&(n.dispersion=this.dispersion),this.retroreflectivity!==void 0&&(n.retroreflectivity=this.retroreflectivity),this.iridescence!==void 0&&(n.iridescence=this.iridescence),this.iridescenceIOR!==void 0&&(n.iridescenceIOR=this.iridescenceIOR),this.iridescenceThicknessMinimum!==void 0&&(n.iridescenceThicknessMinimum=this.iridescenceThicknessMinimum),this.iridescenceThicknessMaximum!==void 0&&(n.iridescenceThicknessMaximum=this.iridescenceThicknessMaximum),this.iridescenceMap&&this.iridescenceMap.isTexture&&(n.iridescenceMap=this.iridescenceMap.toJSON(e).uuid),this.iridescenceThicknessMap&&this.iridescenceThicknessMap.isTexture&&(n.iridescenceThicknessMap=this.iridescenceThicknessMap.toJSON(e).uuid),this.anisotropy!==void 0&&(n.anisotropy=this.anisotropy),this.anisotropyRotation!==void 0&&(n.anisotropyRotation=this.anisotropyRotation),this.anisotropyMap&&this.anisotropyMap.isTexture&&(n.anisotropyMap=this.anisotropyMap.toJSON(e).uuid),this.map&&this.map.isTexture&&(n.map=this.map.toJSON(e).uuid),this.matcap&&this.matcap.isTexture&&(n.matcap=this.matcap.toJSON(e).uuid),this.alphaMap&&this.alphaMap.isTexture&&(n.alphaMap=this.alphaMap.toJSON(e).uuid),this.lightMap&&this.lightMap.isTexture&&(n.lightMap=this.lightMap.toJSON(e).uuid,n.lightMapIntensity=this.lightMapIntensity),this.aoMap&&this.aoMap.isTexture&&(n.aoMap=this.aoMap.toJSON(e).uuid,n.aoMapIntensity=this.aoMapIntensity),this.bumpMap&&this.bumpMap.isTexture&&(n.bumpMap=this.bumpMap.toJSON(e).uuid,n.bumpScale=this.bumpScale),this.normalMap&&this.normalMap.isTexture&&(n.normalMap=this.normalMap.toJSON(e).uuid,n.normalMapType=this.normalMapType,n.normalScale=this.normalScale.toArray()),this.displacementMap&&this.displacementMap.isTexture&&(n.displacementMap=this.displacementMap.toJSON(e).uuid,n.displacementScale=this.displacementScale,n.displacementBias=this.displacementBias),this.roughnessMap&&this.roughnessMap.isTexture&&(n.roughnessMap=this.roughnessMap.toJSON(e).uuid),this.metalnessMap&&this.metalnessMap.isTexture&&(n.metalnessMap=this.metalnessMap.toJSON(e).uuid),this.emissiveMap&&this.emissiveMap.isTexture&&(n.emissiveMap=this.emissiveMap.toJSON(e).uuid),this.specularMap&&this.specularMap.isTexture&&(n.specularMap=this.specularMap.toJSON(e).uuid),this.specularIntensityMap&&this.specularIntensityMap.isTexture&&(n.specularIntensityMap=this.specularIntensityMap.toJSON(e).uuid),this.specularColorMap&&this.specularColorMap.isTexture&&(n.specularColorMap=this.specularColorMap.toJSON(e).uuid),this.envMap&&this.envMap.isTexture&&(n.envMap=this.envMap.toJSON(e).uuid,this.combine!==void 0&&(n.combine=this.combine)),this.envMapRotation!==void 0&&(n.envMapRotation=this.envMapRotation.toArray()),this.envMapIntensity!==void 0&&(n.envMapIntensity=this.envMapIntensity),this.reflectivity!==void 0&&(n.reflectivity=this.reflectivity),this.refractionRatio!==void 0&&(n.refractionRatio=this.refractionRatio),this.gradientMap&&this.gradientMap.isTexture&&(n.gradientMap=this.gradientMap.toJSON(e).uuid),this.transmission!==void 0&&(n.transmission=this.transmission),this.transmissionMap&&this.transmissionMap.isTexture&&(n.transmissionMap=this.transmissionMap.toJSON(e).uuid),this.thickness!==void 0&&(n.thickness=this.thickness),this.thicknessMap&&this.thicknessMap.isTexture&&(n.thicknessMap=this.thicknessMap.toJSON(e).uuid),this.attenuationDistance!==void 0&&(n.attenuationDistance=this.attenuationDistance),this.attenuationColor!==void 0&&(n.attenuationColor=this.attenuationColor.getHex()),this.size!==void 0&&(n.size=this.size),this.sizeAttenuation!==void 0&&(n.sizeAttenuation=this.sizeAttenuation),Array.isArray(this.clippingPlanes)&&this.clippingPlanes.length>0&&(n.clippingPlanes=this.clippingPlanes.map(r=>r.toJSON())),this.rotation!==void 0&&(n.rotation=this.rotation),this.depthPacking!==void 0&&(n.depthPacking=this.depthPacking),this.linewidth!==void 0&&(n.linewidth=this.linewidth),this.linecap!==void 0&&(n.linecap=this.linecap),this.linejoin!==void 0&&(n.linejoin=this.linejoin),this.dashSize!==void 0&&(n.dashSize=this.dashSize),this.gapSize!==void 0&&(n.gapSize=this.gapSize),this.scale!==void 0&&(n.scale=this.scale),this.wireframe!==void 0&&(n.wireframe=this.wireframe),this.wireframeLinewidth!==void 0&&(n.wireframeLinewidth=this.wireframeLinewidth),this.wireframeLinecap!==void 0&&(n.wireframeLinecap=this.wireframeLinecap),this.wireframeLinejoin!==void 0&&(n.wireframeLinejoin=this.wireframeLinejoin),this.flatShading!==void 0&&(n.flatShading=this.flatShading),this.fog!==void 0&&(n.fog=this.fog),Object.keys(this.userData).length>0&&(n.userData=this.userData);function s(r){let a=[];for(let o in r){let l=r[o];delete l.metadata,a.push(l)}return a}if(t){let r=s(e.textures),a=s(e.images);r.length>0&&(n.textures=r),a.length>0&&(n.images=a)}return n}fromJSON(e,t){if(e.uuid!==void 0&&(this.uuid=e.uuid),e.name!==void 0&&(this.name=e.name),e.color!==void 0&&this.color!==void 0&&this.color.setHex(e.color),e.roughness!==void 0&&(this.roughness=e.roughness),e.metalness!==void 0&&(this.metalness=e.metalness),e.sheen!==void 0&&(this.sheen=e.sheen),e.sheenColor!==void 0&&(this.sheenColor=new Ze().setHex(e.sheenColor)),e.sheenRoughness!==void 0&&(this.sheenRoughness=e.sheenRoughness),e.emissive!==void 0&&this.emissive!==void 0&&this.emissive.setHex(e.emissive),e.specular!==void 0&&this.specular!==void 0&&this.specular.setHex(e.specular),e.specularIntensity!==void 0&&(this.specularIntensity=e.specularIntensity),e.specularColor!==void 0&&this.specularColor!==void 0&&this.specularColor.setHex(e.specularColor),e.shininess!==void 0&&(this.shininess=e.shininess),e.clearcoat!==void 0&&(this.clearcoat=e.clearcoat),e.clearcoatRoughness!==void 0&&(this.clearcoatRoughness=e.clearcoatRoughness),e.diffuseRoughness!==void 0&&(this.diffuseRoughness=e.diffuseRoughness),e.dispersion!==void 0&&(this.dispersion=e.dispersion),e.retroreflectivity!==void 0&&(this.retroreflectivity=e.retroreflectivity),e.iridescence!==void 0&&(this.iridescence=e.iridescence),e.iridescenceIOR!==void 0&&(this.iridescenceIOR=e.iridescenceIOR),e.iridescenceThicknessMinimum!==void 0&&(this.iridescenceThicknessMinimum=e.iridescenceThicknessMinimum),e.iridescenceThicknessMaximum!==void 0&&(this.iridescenceThicknessMaximum=e.iridescenceThicknessMaximum),e.iridescenceThicknessRange!==void 0&&(this.iridescenceThicknessMinimum=e.iridescenceThicknessRange[0],this.iridescenceThicknessMaximum=e.iridescenceThicknessRange[1]),e.transmission!==void 0&&(this.transmission=e.transmission),e.thickness!==void 0&&(this.thickness=e.thickness),e.attenuationDistance!==void 0&&(this.attenuationDistance=e.attenuationDistance===null?1/0:e.attenuationDistance),e.attenuationColor!==void 0&&this.attenuationColor!==void 0&&this.attenuationColor.setHex(e.attenuationColor),e.anisotropy!==void 0&&(this.anisotropy=e.anisotropy),e.anisotropyRotation!==void 0&&(this.anisotropyRotation=e.anisotropyRotation),e.fog!==void 0&&(this.fog=e.fog),e.flatShading!==void 0&&(this.flatShading=e.flatShading),e.blending!==void 0&&(this.blending=e.blending),e.combine!==void 0&&(this.combine=e.combine),e.side!==void 0&&(this.side=e.side),e.shadowSide!==void 0&&(this.shadowSide=e.shadowSide),e.opacity!==void 0&&(this.opacity=e.opacity),e.transparent!==void 0&&(this.transparent=e.transparent),e.alphaTest!==void 0&&(this.alphaTest=e.alphaTest),e.alphaHash!==void 0&&(this.alphaHash=e.alphaHash),e.depthFunc!==void 0&&(this.depthFunc=e.depthFunc),e.depthTest!==void 0&&(this.depthTest=e.depthTest),e.depthWrite!==void 0&&(this.depthWrite=e.depthWrite),e.colorWrite!==void 0&&(this.colorWrite=e.colorWrite),e.clippingPlanes!==void 0&&(this.clippingPlanes=e.clippingPlanes.map(n=>new dn().fromJSON(n))),e.clipIntersection!==void 0&&(this.clipIntersection=e.clipIntersection),e.clipShadows!==void 0&&(this.clipShadows=e.clipShadows),e.depthPacking!==void 0&&(this.depthPacking=e.depthPacking),e.blendSrc!==void 0&&(this.blendSrc=e.blendSrc),e.blendDst!==void 0&&(this.blendDst=e.blendDst),e.blendEquation!==void 0&&(this.blendEquation=e.blendEquation),e.blendSrcAlpha!==void 0&&(this.blendSrcAlpha=e.blendSrcAlpha),e.blendDstAlpha!==void 0&&(this.blendDstAlpha=e.blendDstAlpha),e.blendEquationAlpha!==void 0&&(this.blendEquationAlpha=e.blendEquationAlpha),e.blendColor!==void 0&&this.blendColor!==void 0&&this.blendColor.setHex(e.blendColor),e.blendAlpha!==void 0&&(this.blendAlpha=e.blendAlpha),e.stencilWriteMask!==void 0&&(this.stencilWriteMask=e.stencilWriteMask),e.stencilFunc!==void 0&&(this.stencilFunc=e.stencilFunc),e.stencilRef!==void 0&&(this.stencilRef=e.stencilRef),e.stencilFuncMask!==void 0&&(this.stencilFuncMask=e.stencilFuncMask),e.stencilFail!==void 0&&(this.stencilFail=e.stencilFail),e.stencilZFail!==void 0&&(this.stencilZFail=e.stencilZFail),e.stencilZPass!==void 0&&(this.stencilZPass=e.stencilZPass),e.stencilWrite!==void 0&&(this.stencilWrite=e.stencilWrite),e.wireframe!==void 0&&(this.wireframe=e.wireframe),e.wireframeLinewidth!==void 0&&(this.wireframeLinewidth=e.wireframeLinewidth),e.wireframeLinecap!==void 0&&(this.wireframeLinecap=e.wireframeLinecap),e.wireframeLinejoin!==void 0&&(this.wireframeLinejoin=e.wireframeLinejoin),e.rotation!==void 0&&(this.rotation=e.rotation),e.linewidth!==void 0&&(this.linewidth=e.linewidth),e.linecap!==void 0&&(this.linecap=e.linecap),e.linejoin!==void 0&&(this.linejoin=e.linejoin),e.dashSize!==void 0&&(this.dashSize=e.dashSize),e.gapSize!==void 0&&(this.gapSize=e.gapSize),e.scale!==void 0&&(this.scale=e.scale),e.polygonOffset!==void 0&&(this.polygonOffset=e.polygonOffset),e.polygonOffsetFactor!==void 0&&(this.polygonOffsetFactor=e.polygonOffsetFactor),e.polygonOffsetUnits!==void 0&&(this.polygonOffsetUnits=e.polygonOffsetUnits),e.dithering!==void 0&&(this.dithering=e.dithering),e.alphaToCoverage!==void 0&&(this.alphaToCoverage=e.alphaToCoverage),e.premultipliedAlpha!==void 0&&(this.premultipliedAlpha=e.premultipliedAlpha),e.forceSinglePass!==void 0&&(this.forceSinglePass=e.forceSinglePass),e.allowOverride!==void 0&&(this.allowOverride=e.allowOverride),e.visible!==void 0&&(this.visible=e.visible),e.toneMapped!==void 0&&(this.toneMapped=e.toneMapped),e.userData!==void 0&&(this.userData=e.userData),e.vertexColors!==void 0&&(typeof e.vertexColors=="number"?this.vertexColors=e.vertexColors>0:this.vertexColors=e.vertexColors),e.size!==void 0&&(this.size=e.size),e.sizeAttenuation!==void 0&&(this.sizeAttenuation=e.sizeAttenuation),e.map!==void 0&&(this.map=t[e.map]||null),e.matcap!==void 0&&(this.matcap=t[e.matcap]||null),e.alphaMap!==void 0&&(this.alphaMap=t[e.alphaMap]||null),e.bumpMap!==void 0&&(this.bumpMap=t[e.bumpMap]||null),e.bumpScale!==void 0&&(this.bumpScale=e.bumpScale),e.normalMap!==void 0&&(this.normalMap=t[e.normalMap]||null),e.normalMapType!==void 0&&(this.normalMapType=e.normalMapType),e.normalScale!==void 0){let n=e.normalScale;Array.isArray(n)===!1&&(n=[n,n]),this.normalScale=new we().fromArray(n)}return e.displacementMap!==void 0&&(this.displacementMap=t[e.displacementMap]||null),e.displacementScale!==void 0&&(this.displacementScale=e.displacementScale),e.displacementBias!==void 0&&(this.displacementBias=e.displacementBias),e.roughnessMap!==void 0&&(this.roughnessMap=t[e.roughnessMap]||null),e.metalnessMap!==void 0&&(this.metalnessMap=t[e.metalnessMap]||null),e.emissiveMap!==void 0&&(this.emissiveMap=t[e.emissiveMap]||null),e.emissiveIntensity!==void 0&&(this.emissiveIntensity=e.emissiveIntensity),e.specularMap!==void 0&&(this.specularMap=t[e.specularMap]||null),e.specularIntensityMap!==void 0&&(this.specularIntensityMap=t[e.specularIntensityMap]||null),e.specularColorMap!==void 0&&(this.specularColorMap=t[e.specularColorMap]||null),e.envMap!==void 0&&(this.envMap=t[e.envMap]||null),e.envMapRotation!==void 0&&this.envMapRotation.fromArray(e.envMapRotation),e.envMapIntensity!==void 0&&(this.envMapIntensity=e.envMapIntensity),e.reflectivity!==void 0&&(this.reflectivity=e.reflectivity),e.refractionRatio!==void 0&&(this.refractionRatio=e.refractionRatio),e.lightMap!==void 0&&(this.lightMap=t[e.lightMap]||null),e.lightMapIntensity!==void 0&&(this.lightMapIntensity=e.lightMapIntensity),e.aoMap!==void 0&&(this.aoMap=t[e.aoMap]||null),e.aoMapIntensity!==void 0&&(this.aoMapIntensity=e.aoMapIntensity),e.gradientMap!==void 0&&(this.gradientMap=t[e.gradientMap]||null),e.clearcoatMap!==void 0&&(this.clearcoatMap=t[e.clearcoatMap]||null),e.clearcoatRoughnessMap!==void 0&&(this.clearcoatRoughnessMap=t[e.clearcoatRoughnessMap]||null),e.clearcoatNormalMap!==void 0&&(this.clearcoatNormalMap=t[e.clearcoatNormalMap]||null),e.clearcoatNormalScale!==void 0&&(this.clearcoatNormalScale=new we().fromArray(e.clearcoatNormalScale)),e.diffuseRoughnessMap!==void 0&&(this.diffuseRoughnessMap=t[e.diffuseRoughnessMap]||null),e.iridescenceMap!==void 0&&(this.iridescenceMap=t[e.iridescenceMap]||null),e.iridescenceThicknessMap!==void 0&&(this.iridescenceThicknessMap=t[e.iridescenceThicknessMap]||null),e.transmissionMap!==void 0&&(this.transmissionMap=t[e.transmissionMap]||null),e.thicknessMap!==void 0&&(this.thicknessMap=t[e.thicknessMap]||null),e.anisotropyMap!==void 0&&(this.anisotropyMap=t[e.anisotropyMap]||null),e.sheenColorMap!==void 0&&(this.sheenColorMap=t[e.sheenColorMap]||null),e.sheenRoughnessMap!==void 0&&(this.sheenRoughnessMap=t[e.sheenRoughnessMap]||null),this}clone(){return new this.constructor().copy(this)}copy(e){this.name=e.name,this.blending=e.blending,this.side=e.side,this.vertexColors=e.vertexColors,this.opacity=e.opacity,this.transparent=e.transparent,this.blendSrc=e.blendSrc,this.blendDst=e.blendDst,this.blendEquation=e.blendEquation,this.blendSrcAlpha=e.blendSrcAlpha,this.blendDstAlpha=e.blendDstAlpha,this.blendEquationAlpha=e.blendEquationAlpha,this.blendColor.copy(e.blendColor),this.blendAlpha=e.blendAlpha,this.depthFunc=e.depthFunc,this.depthTest=e.depthTest,this.depthWrite=e.depthWrite,this.stencilWriteMask=e.stencilWriteMask,this.stencilFunc=e.stencilFunc,this.stencilRef=e.stencilRef,this.stencilFuncMask=e.stencilFuncMask,this.stencilFail=e.stencilFail,this.stencilZFail=e.stencilZFail,this.stencilZPass=e.stencilZPass,this.stencilWrite=e.stencilWrite;let t=e.clippingPlanes,n=null;if(t!==null){let s=t.length;n=new Array(s);for(let r=0;r!==s;++r)n[r]=t[r].clone()}return this.clippingPlanes=n,this.clipIntersection=e.clipIntersection,this.clipShadows=e.clipShadows,this.shadowSide=e.shadowSide,this.colorWrite=e.colorWrite,this.precision=e.precision,this.polygonOffset=e.polygonOffset,this.polygonOffsetFactor=e.polygonOffsetFactor,this.polygonOffsetUnits=e.polygonOffsetUnits,this.dithering=e.dithering,this.alphaTest=e.alphaTest,this.alphaHash=e.alphaHash,this.alphaToCoverage=e.alphaToCoverage,this.premultipliedAlpha=e.premultipliedAlpha,this.forceSinglePass=e.forceSinglePass,this.allowOverride=e.allowOverride,this.visible=e.visible,this.toneMapped=e.toneMapped,this.userData=JSON.parse(JSON.stringify(e.userData)),this}dispose(){this.dispatchEvent({type:"dispose"})}set needsUpdate(e){e===!0&&this.version++}};var Vn=new I,Go=new I,mr=new I,gr=new I,ti=class{constructor(e=new I,t=new I(0,0,-1)){this.origin=e,this.direction=t}set(e,t){return this.origin.copy(e),this.direction.copy(t),this}copy(e){return this.origin.copy(e.origin),this.direction.copy(e.direction),this}at(e,t){return t.copy(this.origin).addScaledVector(this.direction,e)}lookAt(e){return this.direction.copy(e).sub(this.origin).normalize(),this}recast(e){return this.origin.copy(this.at(e,Vn)),this}closestPointToPoint(e,t){t.subVectors(e,this.origin);let n=t.dot(this.direction);return n<0?t.copy(this.origin):t.copy(this.origin).addScaledVector(this.direction,n)}distanceToPoint(e){return Math.sqrt(this.distanceSqToPoint(e))}distanceSqToPoint(e){let t=Vn.subVectors(e,this.origin).dot(this.direction);return t<0?this.origin.distanceToSquared(e):(Vn.copy(this.origin).addScaledVector(this.direction,t),Vn.distanceToSquared(e))}distanceSqToSegment(e,t,n,s){Go.copy(e).add(t).multiplyScalar(.5),mr.copy(t).sub(e).normalize(),gr.copy(this.origin).sub(Go);let r=e.distanceTo(t)*.5,a=-this.direction.dot(mr),o=gr.dot(this.direction),l=-gr.dot(mr),c=gr.lengthSq(),u=Math.abs(1-a*a),d,h,f,x;if(u>0)if(d=a*l-o,h=a*o-l,x=r*u,d>=0)if(h>=-x)if(h<=x){let y=1/u;d*=y,h*=y,f=d*(d+a*h+2*o)+h*(a*d+h+2*l)+c}else h=r,d=Math.max(0,-(a*h+o)),f=-d*d+h*(h+2*l)+c;else h=-r,d=Math.max(0,-(a*h+o)),f=-d*d+h*(h+2*l)+c;else h<=-x?(d=Math.max(0,-(-a*r+o)),h=d>0?-r:Math.min(Math.max(-r,-l),r),f=-d*d+h*(h+2*l)+c):h<=x?(d=0,h=Math.min(Math.max(-r,-l),r),f=h*(h+2*l)+c):(d=Math.max(0,-(a*r+o)),h=d>0?r:Math.min(Math.max(-r,-l),r),f=-d*d+h*(h+2*l)+c);else h=a>0?-r:r,d=Math.max(0,-(a*h+o)),f=-d*d+h*(h+2*l)+c;return n&&n.copy(this.origin).addScaledVector(this.direction,d),s&&s.copy(Go).addScaledVector(mr,h),f}intersectSphere(e,t){if(e.radius<0)return null;Vn.subVectors(e.center,this.origin);let n=Vn.dot(this.direction),s=Vn.dot(Vn)-n*n,r=e.radius*e.radius;if(s>r)return null;let a=Math.sqrt(r-s),o=n-a,l=n+a;return l<0?null:o<0?this.at(l,t):this.at(o,t)}intersectsSphere(e){return e.radius<0?!1:this.distanceSqToPoint(e.center)<=e.radius*e.radius}distanceToPlane(e){let t=e.normal.dot(this.direction);if(t===0)return e.distanceToPoint(this.origin)===0?0:null;let n=-(this.origin.dot(e.normal)+e.constant)/t;return n>=0?n:null}intersectPlane(e,t){let n=this.distanceToPlane(e);return n===null?null:this.at(n,t)}intersectsPlane(e){let t=e.distanceToPoint(this.origin);return t===0||e.normal.dot(this.direction)*t<0}intersectBox(e,t){let n,s,r,a,o,l,c=1/this.direction.x,u=1/this.direction.y,d=1/this.direction.z,h=this.origin;return c>=0?(n=(e.min.x-h.x)*c,s=(e.max.x-h.x)*c):(n=(e.max.x-h.x)*c,s=(e.min.x-h.x)*c),u>=0?(r=(e.min.y-h.y)*u,a=(e.max.y-h.y)*u):(r=(e.max.y-h.y)*u,a=(e.min.y-h.y)*u),n>a||r>s||((r>n||isNaN(n))&&(n=r),(a<s||isNaN(s))&&(s=a),d>=0?(o=(e.min.z-h.z)*d,l=(e.max.z-h.z)*d):(o=(e.max.z-h.z)*d,l=(e.min.z-h.z)*d),n>l||o>s)||((o>n||n!==n)&&(n=o),(l<s||s!==s)&&(s=l),s<0)?null:this.at(n>=0?n:s,t)}intersectsBox(e){return this.intersectBox(e,Vn)!==null}intersectTriangle(e,t,n,s,r){let a=this.origin,o=this.direction,l=o.x,c=o.y,u=o.z,d=e.x-a.x,h=e.y-a.y,f=e.z-a.z,x=t.x-a.x,y=t.y-a.y,p=t.z-a.z,m=n.x-a.x,M=n.y-a.y,R=n.z-a.z,w=Math.abs(l),E=Math.abs(c),S=Math.abs(u),g,b,L,A,U,O,N,F,G,X,z,K;if(w>=E&&w>=S?(L=l,O=d,G=x,K=m,l>=0?(g=c,b=u,A=h,U=f,N=y,F=p,X=M,z=R):(g=u,b=c,A=f,U=h,N=p,F=y,X=R,z=M)):E>=S?(L=c,O=h,G=y,K=M,c>=0?(g=u,b=l,A=f,U=d,N=p,F=x,X=R,z=m):(g=l,b=u,A=d,U=f,N=x,F=p,X=m,z=R)):(L=u,O=f,G=p,K=R,u>=0?(g=l,b=c,A=d,U=h,N=x,F=y,X=m,z=M):(g=c,b=l,A=h,U=d,N=y,F=x,X=M,z=m)),L===0)return null;let H=g/L,Q=b/L,ce=1/L,xe=A-H*O,Be=U-Q*O,q=N-H*G,re=F-Q*G,ye=X-H*K,Re=z-Q*K,fe=ye*re-Re*q,ze=xe*Re-Be*ye,ut=q*Be-re*xe;if(s){if(fe<0||ze<0||ut<0)return null}else if((fe<0||ze<0||ut<0)&&(fe>0||ze>0||ut>0))return null;let Ie=fe+ze+ut;if(Ie===0)return null;let Ye=ce*(fe*O+ze*G+ut*K);return(Ie>0?Ye<0:Ye>0)?null:this.at(Ye/Ie,r)}applyMatrix4(e){return this.origin.applyMatrix4(e),this.direction.transformDirection(e),this}equals(e){return e.origin.equals(this.origin)&&e.direction.equals(this.direction)}clone(){return new this.constructor().copy(this)}},vi=class extends ei{constructor(e){super(),this.isMeshBasicMaterial=!0,this.type="MeshBasicMaterial",this.color=new Ze(16777215),this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.specularMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new $n,this.combine=ol,this.reflectivity=1,this.refractionRatio=.98,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.fog=!0,this.setValues(e)}copy(e){return super.copy(e),this.color.copy(e.color),this.map=e.map,this.lightMap=e.lightMap,this.lightMapIntensity=e.lightMapIntensity,this.aoMap=e.aoMap,this.aoMapIntensity=e.aoMapIntensity,this.specularMap=e.specularMap,this.alphaMap=e.alphaMap,this.envMap=e.envMap,this.envMapRotation.copy(e.envMapRotation),this.combine=e.combine,this.reflectivity=e.reflectivity,this.refractionRatio=e.refractionRatio,this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this.wireframeLinecap=e.wireframeLinecap,this.wireframeLinejoin=e.wireframeLinejoin,this.fog=e.fog,this}},Sc=new ot,mi=new ti,xr=new _i,Mc=new I,_r=new I,vr=new I,yr=new I,wc=new I,Tc=new I,Ec=new I,br=new we,Sr=new we,Mr=new we,Ho=new nt,wr=new nt,Ac=new I,Tr=new I,vt=class extends pn{constructor(e=new zt,t=new vi){super(),this.isMesh=!0,this.type="Mesh",this.geometry=e,this.material=t,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.count=1,this.updateMorphTargets()}copy(e,t){return super.copy(e,t),e.morphTargetInfluences!==void 0?this.morphTargetInfluences=e.morphTargetInfluences.slice():this.morphTargetInfluences=void 0,e.morphTargetDictionary!==void 0?this.morphTargetDictionary=Object.assign({},e.morphTargetDictionary):this.morphTargetDictionary=void 0,this.material=Array.isArray(e.material)?e.material.slice():e.material,this.geometry=e.geometry,this.count=e.count,this}updateMorphTargets(){let t=this.geometry.morphAttributes,n=Object.keys(t);if(n.length>0){let s=t[n[0]];if(s!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let r=0,a=s.length;r<a;r++){let o=s[r].name||String(r);this.morphTargetInfluences.push(0),this.morphTargetDictionary[o]=r}}}}getVertexPosition(e,t){return this.getVertexAttribute("position",e,t)}getVertexAttribute(e,t,n){let s=this.geometry,r=s.attributes[e],a=s.morphAttributes[e],o=s.morphTargetsRelative;n.fromBufferAttribute(r,t);let l=this.morphTargetInfluences;if(a&&l){wr.setScalar(0);for(let c=0,u=a.length;c<u;c++){let d=l[c];d!==0&&(Ho.fromBufferAttribute(a[c],t),o?wr.addScaledVector(Ho,d):wr.addScaledVector(Ho.sub(n),d))}n.add(wr)}return n}intersectsFrustum(e){return e.intersectsObject(this)}raycast(e,t){let n=this.geometry,s=this.material,r=this.matrixWorld;s!==void 0&&(n.boundingSphere===null&&n.computeBoundingSphere(),xr.copy(n.boundingSphere),xr.applyMatrix4(r),mi.copy(e.ray).recast(e.near),!(xr.containsPoint(mi.origin)===!1&&(mi.intersectSphere(xr,Mc)===null||mi.origin.distanceToSquared(Mc)>(e.far-e.near)**2))&&(Sc.copy(r).invert(),mi.copy(e.ray).applyMatrix4(Sc),!(n.boundingBox!==null&&mi.intersectsBox(n.boundingBox)===!1)&&this._computeIntersections(e,t,mi)))}_computeIntersections(e,t,n){let s,r=this.geometry,a=this.material,o=r.index,l=r.attributes.position,c=r.attributes.uv,u=r.attributes.uv1,d=r.attributes.normal,h=r.groups,f=r.drawRange;if(o!==null)if(Array.isArray(a))for(let x=0,y=h.length;x<y;x++){let p=h[x],m=a[p.materialIndex],M=Math.max(p.start,f.start),R=Math.min(o.count,Math.min(p.start+p.count,f.start+f.count));for(let w=M,E=R;w<E;w+=3){let S=o.getX(w),g=o.getX(w+1),b=o.getX(w+2);s=Er(this,m,e,n,c,u,d,S,g,b),s&&(s.faceIndex=Math.floor(w/3),s.face.materialIndex=p.materialIndex,t.push(s))}}else{let x=Math.max(0,f.start),y=Math.min(o.count,f.start+f.count);for(let p=x,m=y;p<m;p+=3){let M=o.getX(p),R=o.getX(p+1),w=o.getX(p+2);s=Er(this,a,e,n,c,u,d,M,R,w),s&&(s.faceIndex=Math.floor(p/3),t.push(s))}}else if(l!==void 0)if(Array.isArray(a))for(let x=0,y=h.length;x<y;x++){let p=h[x],m=a[p.materialIndex],M=Math.max(p.start,f.start),R=Math.min(l.count,Math.min(p.start+p.count,f.start+f.count));for(let w=M,E=R;w<E;w+=3){let S=w,g=w+1,b=w+2;s=Er(this,m,e,n,c,u,d,S,g,b),s&&(s.faceIndex=Math.floor(w/3),s.face.materialIndex=p.materialIndex,t.push(s))}}else{let x=Math.max(0,f.start),y=Math.min(l.count,f.start+f.count);for(let p=x,m=y;p<m;p+=3){let M=p,R=p+1,w=p+2;s=Er(this,a,e,n,c,u,d,M,R,w),s&&(s.faceIndex=Math.floor(p/3),t.push(s))}}}};function nd(i,e,t,n,s,r,a,o){let l;if(e.side===Ht?l=n.intersectTriangle(a,r,s,!0,o):l=n.intersectTriangle(s,r,a,e.side===ri,o),l===null)return null;Tr.copy(o),Tr.applyMatrix4(i.matrixWorld);let c=t.ray.origin.distanceTo(Tr);return c<t.near||c>t.far?null:{distance:c,point:Tr.clone(),object:i}}function Er(i,e,t,n,s,r,a,o,l,c){i.getVertexAttribute("position",o,_r),i.getVertexAttribute("position",l,vr),i.getVertexAttribute("position",c,yr);let u=nd(i,e,t,n,_r,vr,yr,Ac);if(u){let d=new I;Ss.getBarycoord(Ac,_r,vr,yr,d),s&&(i.getVertexAttribute("uv",o,br),i.getVertexAttribute("uv",l,Sr),i.getVertexAttribute("uv",c,Mr),u.uv=new we().addScaledVector(br,d.x).addScaledVector(Sr,d.y).addScaledVector(Mr,d.z)),r&&(i.getVertexAttribute("uv1",o,br),i.getVertexAttribute("uv1",l,Sr),i.getVertexAttribute("uv1",c,Mr),u.uv1=new we().addScaledVector(br,d.x).addScaledVector(Sr,d.y).addScaledVector(Mr,d.z)),a&&(i.getVertexAttribute("normal",o,wc),i.getVertexAttribute("normal",l,Tc),i.getVertexAttribute("normal",c,Ec),u.normal=new I().addScaledVector(wc,d.x).addScaledVector(Tc,d.y).addScaledVector(Ec,d.z),u.normal.dot(n.direction)>0&&u.normal.multiplyScalar(-1));let h={a:o,b:l,c,normal:new I,materialIndex:0};Ss.getNormal(_r,vr,yr,h.normal),u.face=h,u.barycoord=d}return u}var yi=class extends Ct{constructor(e=null,t=1,n=1,s,r,a,o,l,c=st,u=st,d,h){super(null,a,o,l,c,u,s,r,d,h),this.isDataTexture=!0,this.image={data:e,width:t,height:n},this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}};var gi=new _i,id=new we(.5,.5),Ar=new I,bi=class{constructor(e=new dn,t=new dn,n=new dn,s=new dn,r=new dn,a=new dn){this.planes=[e,t,n,s,r,a]}set(e,t,n,s,r,a){let o=this.planes;return o[0].copy(e),o[1].copy(t),o[2].copy(n),o[3].copy(s),o[4].copy(r),o[5].copy(a),this}copy(e){let t=this.planes;for(let n=0;n<6;n++)t[n].copy(e.planes[n]);return this}setFromProjectionMatrix(e,t=nn,n=!1){let s=this.planes,r=e.elements,a=r[0],o=r[1],l=r[2],c=r[3],u=r[4],d=r[5],h=r[6],f=r[7],x=r[8],y=r[9],p=r[10],m=r[11],M=r[12],R=r[13],w=r[14],E=r[15];if(s[0].setComponents(c-a,f-u,m-x,E-M).normalize(),s[1].setComponents(c+a,f+u,m+x,E+M).normalize(),s[2].setComponents(c+o,f+d,m+y,E+R).normalize(),s[3].setComponents(c-o,f-d,m-y,E-R).normalize(),n)s[4].setComponents(l,h,p,w).normalize(),s[5].setComponents(c-l,f-h,m-p,E-w).normalize();else if(s[4].setComponents(c-l,f-h,m-p,E-w).normalize(),t===nn)s[5].setComponents(c+l,f+h,m+p,E+w).normalize();else if(t===vs)s[5].setComponents(l,h,p,w).normalize();else throw new Error("THREE.Frustum.setFromProjectionMatrix(): Invalid coordinate system: "+t);return this}intersectsObject(e){if(e.boundingSphere!==void 0)e.boundingSphere===null&&e.computeBoundingSphere(),gi.copy(e.boundingSphere).applyMatrix4(e.matrixWorld);else{let t=e.geometry;t.boundingSphere===null&&t.computeBoundingSphere(),gi.copy(t.boundingSphere).applyMatrix4(e.matrixWorld)}return this.intersectsSphere(gi)}intersectsSprite(e){gi.center.set(0,0,0);let t=id.distanceTo(e.center);return gi.radius=.7071067811865476+t,gi.applyMatrix4(e.matrixWorld),this.intersectsSphere(gi)}intersectsSphere(e){let t=this.planes,n=e.center,s=-e.radius;for(let r=0;r<6;r++)if(t[r].distanceToPoint(n)<s)return!1;return!0}intersectsBox(e){let t=this.planes;for(let n=0;n<6;n++){let s=t[n];if(Ar.x=s.normal.x>0?e.max.x:e.min.x,Ar.y=s.normal.y>0?e.max.y:e.min.y,Ar.z=s.normal.z>0?e.max.z:e.min.z,s.distanceToPoint(Ar)<0)return!1}return!0}containsPoint(e){let t=this.planes;for(let n=0;n<6;n++)if(t[n].distanceToPoint(e)<0)return!1;return!0}clone(){return new this.constructor().copy(this)}},Rc=new ot,Jr=class i{constructor(){this.coordinateSystem=nn,this._frustums=[],this._count=0}setFromArrayCamera(e){let t=e.cameras,n=this._frustums;for(let s=0;s<t.length;s++){let r=t[s];Rc.multiplyMatrices(r.projectionMatrix,r.matrixWorldInverse),n[s]===void 0&&(n[s]=new bi),n[s].setFromProjectionMatrix(Rc,r.coordinateSystem,r.reversedDepth)}return this._count=t.length,this}getFrustum(e){return this._frustums[e]}intersectsObject(e){let t=this._frustums;for(let n=0;n<this._count;n++)if(t[n].intersectsObject(e))return!0;return!1}intersectsSprite(e){let t=this._frustums;for(let n=0;n<this._count;n++)if(t[n].intersectsSprite(e))return!0;return!1}intersectsSphere(e){let t=this._frustums;for(let n=0;n<this._count;n++)if(t[n].intersectsSphere(e))return!0;return!1}intersectsBox(e){let t=this._frustums;for(let n=0;n<this._count;n++)if(t[n].intersectsBox(e))return!0;return!1}containsPoint(e){let t=this._frustums;for(let n=0;n<this._count;n++)if(t[n].containsPoint(e))return!0;return!1}copy(e){this.coordinateSystem=e.coordinateSystem;let t=this._frustums,n=e._frustums;for(let s=0;s<e._count;s++)t[s]===void 0&&(t[s]=new bi),t[s].copy(n[s]);return this._count=e._count,this}clone(){return new i().copy(this)}};var $r=class extends ei{constructor(e){super(),this.isPointsMaterial=!0,this.type="PointsMaterial",this.color=new Ze(16777215),this.map=null,this.alphaMap=null,this.size=1,this.sizeAttenuation=!0,this.fog=!0,this.setValues(e)}copy(e){return super.copy(e),this.color.copy(e.color),this.map=e.map,this.alphaMap=e.alphaMap,this.size=e.size,this.sizeAttenuation=e.sizeAttenuation,this.fog=e.fog,this}},Cc=new ot,Jo=new ti,Rr=new _i,Cr=new I,Es=class extends pn{constructor(e=new zt,t=new $r){super(),this.isPoints=!0,this.type="Points",this.geometry=e,this.material=t,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.updateMorphTargets()}copy(e,t){return super.copy(e,t),e.morphTargetInfluences!==void 0?this.morphTargetInfluences=e.morphTargetInfluences.slice():this.morphTargetInfluences=void 0,e.morphTargetDictionary!==void 0?this.morphTargetDictionary=Object.assign({},e.morphTargetDictionary):this.morphTargetDictionary=void 0,this.material=Array.isArray(e.material)?e.material.slice():e.material,this.geometry=e.geometry,this}intersectsFrustum(e){return e.intersectsObject(this)}raycast(e,t){let n=this.geometry,s=this.matrixWorld,r=e.params.Points.threshold,a=n.drawRange;if(n.boundingSphere===null&&n.computeBoundingSphere(),Rr.copy(n.boundingSphere),Rr.applyMatrix4(s),Rr.radius+=r,e.ray.intersectsSphere(Rr)===!1)return;Cc.copy(s).invert(),Jo.copy(e.ray).applyMatrix4(Cc);let o=r/s.getMaxScaleOnAxis(),l=o*o,c=n.index,d=n.attributes.position;if(c!==null){let h=Math.max(0,a.start),f=Math.min(c.count,a.start+a.count);for(let x=h,y=f;x<y;x++){let p=c.getX(x);Cr.fromBufferAttribute(d,p),Ic(Cr,p,l,s,e,t,this)}}else{let h=Math.max(0,a.start),f=Math.min(d.count,a.start+a.count);for(let x=h,y=f;x<y;x++)Cr.fromBufferAttribute(d,x),Ic(Cr,x,l,s,e,t,this)}}updateMorphTargets(){let t=this.geometry.morphAttributes,n=Object.keys(t);if(n.length>0){let s=t[n[0]];if(s!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let r=0,a=s.length;r<a;r++){let o=s[r].name||String(r);this.morphTargetInfluences.push(0),this.morphTargetDictionary[o]=r}}}}};function Ic(i,e,t,n,s,r,a){let o=Jo.distanceSqToPoint(i);if(o<t){let l=new I;Jo.closestPointToPoint(i,l),l.applyMatrix4(n);let c=s.ray.origin.distanceTo(l);if(c<s.near||c>s.far)return;r.push({distance:c,distanceToRay:Math.sqrt(o),point:l,index:e,face:null,faceIndex:null,barycoord:null,object:a})}}var As=class extends Ct{constructor(e,t){super({width:e,height:t}),this.isFramebufferTexture=!0,this.magFilter=st,this.minFilter=st,this.generateMipmaps=!1,this.needsUpdate=!0}copy(e){return super.copy(e),this.source=new xi(Object.assign({},e.image)),this}};var Rs=class extends Ct{constructor(e=[],t=Wn,n,s,r,a,o,l,c,u){super(e,t,n,s,r,a,o,l,c,u),this.isCubeTexture=!0,this.flipY=!1}get images(){return this.image}set images(e){this.image=e}},Cs=class extends Ct{constructor(e,t,n,s,r,a,o,l,c){super(e,t,n,s,r,a,o,l,c),this.isCanvasTexture=!0,this.needsUpdate=!0}};var mn=class extends Ct{constructor(e,t,n=en,s,r,a,o=st,l=st,c,u=Cn,d=1){if(u!==Cn&&u!==Nn)throw new Error("THREE.DepthTexture: format must be either THREE.DepthFormat or THREE.DepthStencilFormat");let h={width:e,height:t,depth:d};super(h,s,r,a,o,l,u,n,c),this.isDepthTexture=!0,this.flipY=!1,this.generateMipmaps=!1,this.compareFunction=null}copy(e){return super.copy(e),this.source=new xi(Object.assign({},e.image)),this.compareFunction=e.compareFunction,this}toJSON(e){let t=super.toJSON(e);return t.compareFunction=this.compareFunction,t}},Is=class extends mn{constructor(e,t=en,n=Wn,s,r,a=st,o=st,l,c=Cn){let u={width:e,height:e,depth:1},d=[u,u,u,u,u,u];super(e,e,t,n,s,r,a,o,l,c),this.image=d,this.isCubeDepthTexture=!0,this.isCubeTexture=!0}get images(){return this.image}set images(e){this.image=e}},Ps=class extends Ct{constructor(e=null){super(),this.sourceTexture=e,this.isExternalTexture=!0}copy(e){return super.copy(e),this.sourceTexture=e.sourceTexture,this}},gn=class i extends zt{constructor(e=1,t=1,n=1,s=1,r=1,a=1){super(),this.type="BoxGeometry",this.parameters={width:e,height:t,depth:n,widthSegments:s,heightSegments:r,depthSegments:a};let o=this;s=Math.floor(s),r=Math.floor(r),a=Math.floor(a);let l=[],c=[],u=[],d=[],h=0,f=0;x("z","y","x",-1,-1,n,t,e,a,r,0),x("z","y","x",1,-1,n,t,-e,a,r,1),x("x","z","y",1,1,e,n,t,s,a,2),x("x","z","y",1,-1,e,n,-t,s,a,3),x("x","y","z",1,-1,e,t,n,s,r,4),x("x","y","z",-1,-1,e,t,-n,s,r,5),this.setIndex(l),this.setAttribute("position",new pt(c,3)),this.setAttribute("normal",new pt(u,3)),this.setAttribute("uv",new pt(d,2));function x(y,p,m,M,R,w,E,S,g,b,L){let A=w/g,U=E/b,O=w/2,N=E/2,F=S/2,G=g+1,X=b+1,z=0,K=0,H=new I;for(let Q=0;Q<X;Q++){let ce=Q*U-N;for(let xe=0;xe<G;xe++){let Be=xe*A-O;H[y]=Be*M,H[p]=ce*R,H[m]=F,c.push(H.x,H.y,H.z),H[y]=0,H[p]=0,H[m]=S>0?1:-1,u.push(H.x,H.y,H.z),d.push(xe/g),d.push(1-Q/b),z+=1}}for(let Q=0;Q<b;Q++)for(let ce=0;ce<g;ce++){let xe=h+ce+G*Q,Be=h+ce+G*(Q+1),q=h+(ce+1)+G*(Q+1),re=h+(ce+1)+G*Q;l.push(xe,Be,re),l.push(Be,q,re),K+=6}o.addGroup(f,K,L),f+=K,h+=z}}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new i(e.width,e.height,e.depth,e.widthSegments,e.heightSegments,e.depthSegments)}};var Si=class i extends zt{constructor(e=1,t=1,n=1,s=32,r=1,a=!1,o=0,l=Math.PI*2){super(),this.type="CylinderGeometry",this.parameters={radiusTop:e,radiusBottom:t,height:n,radialSegments:s,heightSegments:r,openEnded:a,thetaStart:o,thetaLength:l};let c=this;s=Math.floor(s),r=Math.floor(r);let u=[],d=[],h=[],f=[],x=0,y=[],p=n/2,m=0;M(),a===!1&&(e>0&&R(!0),t>0&&R(!1)),this.setIndex(u),this.setAttribute("position",new pt(d,3)),this.setAttribute("normal",new pt(h,3)),this.setAttribute("uv",new pt(f,2));function M(){let w=new I,E=new I,S=0,g=(t-e)/n;for(let b=0;b<=r;b++){let L=[],A=b/r,U=A*(t-e)+e;for(let O=0;O<=s;O++){let N=O/s,F=N*l+o,G=Math.sin(F),X=Math.cos(F);E.x=U*G,E.y=-A*n+p,E.z=U*X,d.push(E.x,E.y,E.z),w.set(G,g,X).normalize(),h.push(w.x,w.y,w.z),f.push(N,1-A),L.push(x++)}y.push(L)}for(let b=0;b<s;b++)for(let L=0;L<r;L++){let A=y[L][b],U=y[L+1][b],O=y[L+1][b+1],N=y[L][b+1];(e>0||L!==0)&&(u.push(A,U,N),S+=3),(t>0||L!==r-1)&&(u.push(U,O,N),S+=3)}c.addGroup(m,S,0),m+=S}function R(w){let E=x,S=new we,g=new I,b=0,L=w===!0?e:t,A=w===!0?1:-1;for(let O=1;O<=s;O++)d.push(0,p*A,0),h.push(0,A,0),f.push(.5,.5),x++;let U=x;for(let O=0;O<=s;O++){let F=O/s*l+o,G=Math.cos(F),X=Math.sin(F);g.x=L*X,g.y=p*A,g.z=L*G,d.push(g.x,g.y,g.z),h.push(0,A,0),S.x=G*.5+.5,S.y=X*.5*A+.5,f.push(S.x,S.y),x++}for(let O=0;O<s;O++){let N=E+O,F=U+O;w===!0?u.push(F,F+1,N):u.push(F+1,F,N),b+=3}c.addGroup(m,b,w===!0?1:2),m+=b}}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new i(e.radiusTop,e.radiusBottom,e.height,e.radialSegments,e.heightSegments,e.openEnded,e.thetaStart,e.thetaLength)}};var sn=class{constructor(){this.type="Curve",this.arcLengthDivisions=200,this.needsUpdate=!1,this.cacheArcLengths=null}getPoint(){Ue("Curve: .getPoint() not implemented.")}getPointAt(e,t){let n=this.getUtoTmapping(e);return this.getPoint(n,t)}getPoints(e=5){let t=[];for(let n=0;n<=e;n++)t.push(this.getPoint(n/e));return t}getSpacedPoints(e=5){let t=[];for(let n=0;n<=e;n++)t.push(this.getPointAt(n/e));return t}getLength(){let e=this.getLengths();return e[e.length-1]}getLengths(e=this.arcLengthDivisions){if(this.cacheArcLengths&&this.cacheArcLengths.length===e+1&&!this.needsUpdate)return this.cacheArcLengths;this.needsUpdate=!1;let t=[],n,s=this.getPoint(0),r=0;t.push(0);for(let a=1;a<=e;a++)n=this.getPoint(a/e),r+=n.distanceTo(s),t.push(r),s=n;return this.cacheArcLengths=t,t}updateArcLengths(){this.needsUpdate=!0,this.getLengths()}getUtoTmapping(e,t=null){let n=this.getLengths(),s=0,r=n.length,a;t?a=t:a=e*n[r-1];let o=0,l=r-1,c;for(;o<=l;)if(s=Math.floor(o+(l-o)/2),c=n[s]-a,c<0)o=s+1;else if(c>0)l=s-1;else{l=s;break}if(s=l,n[s]===a)return s/(r-1);let u=n[s],h=n[s+1]-u,f=(a-u)/h;return(s+f)/(r-1)}getTangent(e,t){let s=e-1e-4,r=e+1e-4;s<0&&(s=0),r>1&&(r=1);let a=this.getPoint(s),o=this.getPoint(r),l=t||(a.isVector2?new we:new I);return l.copy(o).sub(a).normalize(),l}getTangentAt(e,t){let n=this.getUtoTmapping(e);return this.getTangent(n,t)}computeFrenetFrames(e,t=!1){let n=new I,s=[],r=[],a=[],o=new I,l=new ot;for(let f=0;f<=e;f++){let x=f/e;s[f]=this.getTangentAt(x,new I)}r[0]=new I,a[0]=new I;let c=Number.MAX_VALUE,u=Math.abs(s[0].x),d=Math.abs(s[0].y),h=Math.abs(s[0].z);u<=c&&(c=u,n.set(1,0,0)),d<=c&&(c=d,n.set(0,1,0)),h<=c&&n.set(0,0,1),o.crossVectors(s[0],n).normalize(),r[0].crossVectors(s[0],o),a[0].crossVectors(s[0],r[0]);for(let f=1;f<=e;f++){if(r[f]=r[f-1].clone(),a[f]=a[f-1].clone(),o.crossVectors(s[f-1],s[f]),o.length()>Number.EPSILON){o.normalize();let x=Math.acos(We(s[f-1].dot(s[f]),-1,1));r[f].applyMatrix4(l.makeRotationAxis(o,x))}a[f].crossVectors(s[f],r[f])}if(t===!0){let f=Math.acos(We(r[0].dot(r[e]),-1,1));f/=e,s[0].dot(o.crossVectors(r[0],r[e]))>0&&(f=-f);for(let x=1;x<=e;x++)r[x].applyMatrix4(l.makeRotationAxis(s[x],f*x)),a[x].crossVectors(s[x],r[x])}return{tangents:s,normals:r,binormals:a}}clone(){return new this.constructor().copy(this)}copy(e){return this.arcLengthDivisions=e.arcLengthDivisions,this.cacheArcLengths=null,this}toJSON(){let e={metadata:{version:4.7,type:"Curve",generator:"Curve.toJSON"}};return e.arcLengthDivisions=this.arcLengthDivisions,e.type=this.type,e}fromJSON(e){return this.arcLengthDivisions=e.arcLengthDivisions,this.cacheArcLengths=null,this}},Ds=class extends sn{constructor(e=0,t=0,n=1,s=1,r=0,a=Math.PI*2,o=!1,l=0){super(),this.isEllipseCurve=!0,this.type="EllipseCurve",this.aX=e,this.aY=t,this.xRadius=n,this.yRadius=s,this.aStartAngle=r,this.aEndAngle=a,this.aClockwise=o,this.aRotation=l}getPoint(e,t=new we){let n=t,s=Math.PI*2,r=this.aEndAngle-this.aStartAngle,a=Math.abs(r)<Number.EPSILON;for(;r<0;)r+=s;for(;r>s;)r-=s;r<Number.EPSILON&&(a?r=0:r=s),this.aClockwise===!0&&!a&&(r===s?r=-s:r=r-s);let o=this.aStartAngle+e*r,l=this.aX+this.xRadius*Math.cos(o),c=this.aY+this.yRadius*Math.sin(o);if(this.aRotation!==0){let u=Math.cos(this.aRotation),d=Math.sin(this.aRotation),h=l-this.aX,f=c-this.aY;l=h*u-f*d+this.aX,c=h*d+f*u+this.aY}return n.set(l,c)}copy(e){return super.copy(e),this.aX=e.aX,this.aY=e.aY,this.xRadius=e.xRadius,this.yRadius=e.yRadius,this.aStartAngle=e.aStartAngle,this.aEndAngle=e.aEndAngle,this.aClockwise=e.aClockwise,this.aRotation=e.aRotation,this}toJSON(){let e=super.toJSON();return e.aX=this.aX,e.aY=this.aY,e.xRadius=this.xRadius,e.yRadius=this.yRadius,e.aStartAngle=this.aStartAngle,e.aEndAngle=this.aEndAngle,e.aClockwise=this.aClockwise,e.aRotation=this.aRotation,e}fromJSON(e){return super.fromJSON(e),this.aX=e.aX,this.aY=e.aY,this.xRadius=e.xRadius,this.yRadius=e.yRadius,this.aStartAngle=e.aStartAngle,this.aEndAngle=e.aEndAngle,this.aClockwise=e.aClockwise,this.aRotation=e.aRotation,this}},Qr=class extends Ds{constructor(e,t,n,s,r,a){super(e,t,n,n,s,r,a),this.isArcCurve=!0,this.type="ArcCurve"}};function Il(){let i=0,e=0,t=0,n=0;function s(r,a,o,l){i=r,e=o,t=-3*r+3*a-2*o-l,n=2*r-2*a+o+l}return{initCatmullRom:function(r,a,o,l,c){s(a,o,c*(o-r),c*(l-a))},initNonuniformCatmullRom:function(r,a,o,l,c,u,d){let h=(a-r)/c-(o-r)/(c+u)+(o-a)/u,f=(o-a)/u-(l-a)/(u+d)+(l-o)/d;h*=u,f*=u,s(a,o,h,f)},calc:function(r){let a=r*r,o=a*r;return i+e*r+t*a+n*o}}}var Pc=new I,Dc=new I,Wo=new Il,Xo=new Il,qo=new Il,$i=class extends sn{constructor(e=[],t=!1,n="centripetal",s=.5){super(),this.isCatmullRomCurve3=!0,this.type="CatmullRomCurve3",this.points=e,this.closed=t,this.curveType=n,this.tension=s}getPoint(e,t=new I){let n=t,s=this.points,r=s.length,a=(r-(this.closed?0:1))*e,o=Math.floor(a),l=a-o;this.closed?o+=o>0?0:(Math.floor(Math.abs(o)/r)+1)*r:l===0&&o===r-1&&(o=r-2,l=1);let c,u;this.closed||o>0?c=s[(o-1)%r]:(Dc.subVectors(s[0],s[1]).add(s[0]),c=Dc);let d=s[o%r],h=s[(o+1)%r];if(this.closed||o+2<r?u=s[(o+2)%r]:(Pc.subVectors(s[r-1],s[r-2]).add(s[r-1]),u=Pc),this.curveType==="centripetal"||this.curveType==="chordal"){let f=this.curveType==="chordal"?.5:.25,x=Math.pow(c.distanceToSquared(d),f),y=Math.pow(d.distanceToSquared(h),f),p=Math.pow(h.distanceToSquared(u),f);y<1e-4&&(y=1),x<1e-4&&(x=y),p<1e-4&&(p=y),Wo.initNonuniformCatmullRom(c.x,d.x,h.x,u.x,x,y,p),Xo.initNonuniformCatmullRom(c.y,d.y,h.y,u.y,x,y,p),qo.initNonuniformCatmullRom(c.z,d.z,h.z,u.z,x,y,p)}else this.curveType==="catmullrom"&&(Wo.initCatmullRom(c.x,d.x,h.x,u.x,this.tension),Xo.initCatmullRom(c.y,d.y,h.y,u.y,this.tension),qo.initCatmullRom(c.z,d.z,h.z,u.z,this.tension));return n.set(Wo.calc(l),Xo.calc(l),qo.calc(l)),n}copy(e){super.copy(e),this.points=[];for(let t=0,n=e.points.length;t<n;t++){let s=e.points[t];this.points.push(s.clone())}return this.closed=e.closed,this.curveType=e.curveType,this.tension=e.tension,this}toJSON(){let e=super.toJSON();e.points=[];for(let t=0,n=this.points.length;t<n;t++){let s=this.points[t];e.points.push(s.toArray())}return e.closed=this.closed,e.curveType=this.curveType,e.tension=this.tension,e}fromJSON(e){super.fromJSON(e),this.points=[];for(let t=0,n=e.points.length;t<n;t++){let s=e.points[t];this.points.push(new I().fromArray(s))}return this.closed=e.closed,this.curveType=e.curveType,this.tension=e.tension,this}};function Lc(i,e,t,n,s){let r=(n-e)*.5,a=(s-t)*.5,o=i*i,l=i*o;return(2*t-2*n+r+a)*l+(-3*t+3*n-2*r-a)*o+r*i+t}function sd(i,e){let t=1-i;return t*t*e}function rd(i,e){return 2*(1-i)*i*e}function ad(i,e){return i*i*e}function ps(i,e,t,n){return sd(i,e)+rd(i,t)+ad(i,n)}function od(i,e){let t=1-i;return t*t*t*e}function ld(i,e){let t=1-i;return 3*t*t*i*e}function cd(i,e){return 3*(1-i)*i*i*e}function ud(i,e){return i*i*i*e}function ms(i,e,t,n,s){return od(i,e)+ld(i,t)+cd(i,n)+ud(i,s)}var ea=class extends sn{constructor(e=new we,t=new we,n=new we,s=new we){super(),this.isCubicBezierCurve=!0,this.type="CubicBezierCurve",this.v0=e,this.v1=t,this.v2=n,this.v3=s}getPoint(e,t=new we){let n=t,s=this.v0,r=this.v1,a=this.v2,o=this.v3;return n.set(ms(e,s.x,r.x,a.x,o.x),ms(e,s.y,r.y,a.y,o.y)),n}copy(e){return super.copy(e),this.v0.copy(e.v0),this.v1.copy(e.v1),this.v2.copy(e.v2),this.v3.copy(e.v3),this}toJSON(){let e=super.toJSON();return e.v0=this.v0.toArray(),e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e.v3=this.v3.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v0.fromArray(e.v0),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this.v3.fromArray(e.v3),this}},ta=class extends sn{constructor(e=new I,t=new I,n=new I,s=new I){super(),this.isCubicBezierCurve3=!0,this.type="CubicBezierCurve3",this.v0=e,this.v1=t,this.v2=n,this.v3=s}getPoint(e,t=new I){let n=t,s=this.v0,r=this.v1,a=this.v2,o=this.v3;return n.set(ms(e,s.x,r.x,a.x,o.x),ms(e,s.y,r.y,a.y,o.y),ms(e,s.z,r.z,a.z,o.z)),n}copy(e){return super.copy(e),this.v0.copy(e.v0),this.v1.copy(e.v1),this.v2.copy(e.v2),this.v3.copy(e.v3),this}toJSON(){let e=super.toJSON();return e.v0=this.v0.toArray(),e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e.v3=this.v3.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v0.fromArray(e.v0),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this.v3.fromArray(e.v3),this}},na=class extends sn{constructor(e=new we,t=new we){super(),this.isLineCurve=!0,this.type="LineCurve",this.v1=e,this.v2=t}getPoint(e,t=new we){let n=t;return e===1?n.copy(this.v2):(n.copy(this.v2).sub(this.v1),n.multiplyScalar(e).add(this.v1)),n}getPointAt(e,t){return this.getPoint(e,t)}getTangent(e,t=new we){return t.subVectors(this.v2,this.v1).normalize()}getTangentAt(e,t){return this.getTangent(e,t)}copy(e){return super.copy(e),this.v1.copy(e.v1),this.v2.copy(e.v2),this}toJSON(){let e=super.toJSON();return e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this}},ia=class extends sn{constructor(e=new I,t=new I){super(),this.isLineCurve3=!0,this.type="LineCurve3",this.v1=e,this.v2=t}getPoint(e,t=new I){let n=t;return e===1?n.copy(this.v2):(n.copy(this.v2).sub(this.v1),n.multiplyScalar(e).add(this.v1)),n}getPointAt(e,t){return this.getPoint(e,t)}getTangent(e,t=new I){return t.subVectors(this.v2,this.v1).normalize()}getTangentAt(e,t){return this.getTangent(e,t)}copy(e){return super.copy(e),this.v1.copy(e.v1),this.v2.copy(e.v2),this}toJSON(){let e=super.toJSON();return e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this}},sa=class extends sn{constructor(e=new we,t=new we,n=new we){super(),this.isQuadraticBezierCurve=!0,this.type="QuadraticBezierCurve",this.v0=e,this.v1=t,this.v2=n}getPoint(e,t=new we){let n=t,s=this.v0,r=this.v1,a=this.v2;return n.set(ps(e,s.x,r.x,a.x),ps(e,s.y,r.y,a.y)),n}copy(e){return super.copy(e),this.v0.copy(e.v0),this.v1.copy(e.v1),this.v2.copy(e.v2),this}toJSON(){let e=super.toJSON();return e.v0=this.v0.toArray(),e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v0.fromArray(e.v0),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this}},Ls=class extends sn{constructor(e=new I,t=new I,n=new I){super(),this.isQuadraticBezierCurve3=!0,this.type="QuadraticBezierCurve3",this.v0=e,this.v1=t,this.v2=n}getPoint(e,t=new I){let n=t,s=this.v0,r=this.v1,a=this.v2;return n.set(ps(e,s.x,r.x,a.x),ps(e,s.y,r.y,a.y),ps(e,s.z,r.z,a.z)),n}copy(e){return super.copy(e),this.v0.copy(e.v0),this.v1.copy(e.v1),this.v2.copy(e.v2),this}toJSON(){let e=super.toJSON();return e.v0=this.v0.toArray(),e.v1=this.v1.toArray(),e.v2=this.v2.toArray(),e}fromJSON(e){return super.fromJSON(e),this.v0.fromArray(e.v0),this.v1.fromArray(e.v1),this.v2.fromArray(e.v2),this}},ra=class extends sn{constructor(e=[]){super(),this.isSplineCurve=!0,this.type="SplineCurve",this.points=e}getPoint(e,t=new we){let n=t,s=this.points,r=(s.length-1)*e,a=Math.floor(r),o=r-a,l=s[a===0?a:a-1],c=s[a],u=s[a>s.length-2?s.length-1:a+1],d=s[a>s.length-3?s.length-1:a+2];return n.set(Lc(o,l.x,c.x,u.x,d.x),Lc(o,l.y,c.y,u.y,d.y)),n}copy(e){super.copy(e),this.points=[];for(let t=0,n=e.points.length;t<n;t++){let s=e.points[t];this.points.push(s.clone())}return this}toJSON(){let e=super.toJSON();e.points=[];for(let t=0,n=this.points.length;t<n;t++){let s=this.points[t];e.points.push(s.toArray())}return e}fromJSON(e){super.fromJSON(e),this.points=[];for(let t=0,n=e.points.length;t<n;t++){let s=e.points[t];this.points.push(new we().fromArray(s))}return this}},hd=Object.freeze({__proto__:null,ArcCurve:Qr,CatmullRomCurve3:$i,CubicBezierCurve:ea,CubicBezierCurve3:ta,EllipseCurve:Ds,LineCurve:na,LineCurve3:ia,QuadraticBezierCurve:sa,QuadraticBezierCurve3:Ls,SplineCurve:ra});var xn=class i extends zt{constructor(e=1,t=1,n=1,s=1){super(),this.type="PlaneGeometry",this.parameters={width:e,height:t,widthSegments:n,heightSegments:s};let r=e/2,a=t/2,o=Math.floor(n),l=Math.floor(s),c=o+1,u=l+1,d=e/o,h=t/l,f=[],x=[],y=[],p=[];for(let m=0;m<u;m++){let M=m*h-a;for(let R=0;R<c;R++){let w=R*d-r;x.push(w,-M,0),y.push(0,0,1),p.push(R/o),p.push(1-m/l)}}for(let m=0;m<l;m++)for(let M=0;M<o;M++){let R=M+c*m,w=M+c*(m+1),E=M+1+c*(m+1),S=M+1+c*m;f.push(R,w,S),f.push(w,E,S)}this.setIndex(f),this.setAttribute("position",new pt(x,3)),this.setAttribute("normal",new pt(y,3)),this.setAttribute("uv",new pt(p,2))}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new i(e.width,e.height,e.widthSegments,e.heightSegments)}},Ns=class i extends zt{constructor(e=.5,t=1,n=32,s=1,r=0,a=Math.PI*2){super(),this.type="RingGeometry",this.parameters={innerRadius:e,outerRadius:t,thetaSegments:n,phiSegments:s,thetaStart:r,thetaLength:a},n=Math.max(3,n),s=Math.max(1,s);let o=[],l=[],c=[],u=[],d=e,h=(t-e)/s,f=new I,x=new we;for(let y=0;y<=s;y++){for(let p=0;p<=n;p++){let m=r+p/n*a;f.x=d*Math.cos(m),f.y=d*Math.sin(m),l.push(f.x,f.y,f.z),c.push(0,0,1),x.x=(f.x/t+1)/2,x.y=(f.y/t+1)/2,u.push(x.x,x.y)}d+=h}for(let y=0;y<s;y++){let p=y*(n+1);for(let m=0;m<n;m++){let M=m+p,R=M,w=M+n+1,E=M+n+2,S=M+1;o.push(R,w,S),o.push(w,E,S)}}this.setIndex(o),this.setAttribute("position",new pt(l,3)),this.setAttribute("normal",new pt(c,3)),this.setAttribute("uv",new pt(u,2))}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new i(e.innerRadius,e.outerRadius,e.thetaSegments,e.phiSegments,e.thetaStart,e.thetaLength)}};var Us=class i extends zt{constructor(e=1,t=32,n=16,s=0,r=Math.PI*2,a=0,o=Math.PI){super(),this.type="SphereGeometry",this.parameters={radius:e,widthSegments:t,heightSegments:n,phiStart:s,phiLength:r,thetaStart:a,thetaLength:o},t=Math.max(3,Math.floor(t)),n=Math.max(2,Math.floor(n));let l=Math.min(a+o,Math.PI),c=0,u=[],d=new I,h=new I,f=[],x=[],y=[],p=[];for(let m=0;m<=n;m++){let M=[],R=m/n,w=a+R*o,E=e*Math.cos(w),S=Math.sqrt(e*e-E*E),g=0;m===0&&a===0?g=.5/t:m===n&&l===Math.PI&&(g=-.5/t);for(let b=0;b<=t;b++){let L=b/t,A=s+L*r;d.x=-S*Math.cos(A),d.y=E,d.z=S*Math.sin(A),x.push(d.x,d.y,d.z),h.copy(d).normalize(),y.push(h.x,h.y,h.z),p.push(L+g,1-R),M.push(c++)}u.push(M)}for(let m=0;m<n;m++)for(let M=0;M<t;M++){let R=u[m][M+1],w=u[m][M],E=u[m+1][M],S=u[m+1][M+1];(m!==0||a>0)&&f.push(R,w,S),(m!==n-1||l<Math.PI)&&f.push(w,E,S)}this.setIndex(f),this.setAttribute("position",new pt(x,3)),this.setAttribute("normal",new pt(y,3)),this.setAttribute("uv",new pt(p,2))}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new i(e.radius,e.widthSegments,e.heightSegments,e.phiStart,e.phiLength,e.thetaStart,e.thetaLength)}};var zs=class i extends zt{constructor(e=new Ls(new I(-1,-1,0),new I(-1,1,0),new I(1,1,0)),t=64,n=1,s=8,r=!1){super(),this.type="TubeGeometry",this.parameters={path:e,tubularSegments:t,radius:n,radialSegments:s,closed:r};let a=e.computeFrenetFrames(t,r);this.tangents=a.tangents,this.normals=a.normals,this.binormals=a.binormals;let o=new I,l=new I,c=new we,u=new I,d=[],h=[],f=[],x=[];y(),this.setIndex(x),this.setAttribute("position",new pt(d,3)),this.setAttribute("normal",new pt(h,3)),this.setAttribute("uv",new pt(f,2));function y(){for(let R=0;R<t;R++)p(R);p(r===!1?t:0),M(),m()}function p(R){u=e.getPointAt(R/t,u);let w=a.normals[R],E=a.binormals[R];for(let S=0;S<=s;S++){let g=S/s*Math.PI*2,b=Math.sin(g),L=-Math.cos(g);l.x=L*w.x+b*E.x,l.y=L*w.y+b*E.y,l.z=L*w.z+b*E.z,l.normalize(),h.push(l.x,l.y,l.z),o.x=u.x+n*l.x,o.y=u.y+n*l.y,o.z=u.z+n*l.z,d.push(o.x,o.y,o.z)}}function m(){for(let R=1;R<=t;R++)for(let w=1;w<=s;w++){let E=(s+1)*(R-1)+(w-1),S=(s+1)*R+(w-1),g=(s+1)*R+w,b=(s+1)*(R-1)+w;x.push(E,S,b),x.push(S,g,b)}}function M(){for(let R=0;R<=t;R++)for(let w=0;w<=s;w++)c.x=R/t,c.y=w/s,f.push(c.x,c.y)}}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this.tangents=e.tangents,this.normals=e.normals,this.binormals=e.binormals,this}toJSON(){let e=super.toJSON();return e.path=this.parameters.path.toJSON(),e}static fromJSON(e){return new i(new hd[e.path.type]().fromJSON(e.path),e.tubularSegments,e.radius,e.radialSegments,e.closed)}};function Ci(i){let e={};for(let t in i){e[t]={};for(let n in i[t]){let s=i[t][n];if(Nc(s))s.isRenderTargetTexture?(Ue("UniformsUtils: Textures of render targets cannot be cloned via cloneUniforms() or mergeUniforms()."),e[t][n]=null):e[t][n]=s.clone();else if(Array.isArray(s))if(Nc(s[0])){let r=[];for(let a=0,o=s.length;a<o;a++)r[a]=s[a].clone();e[t][n]=r}else e[t][n]=s.slice();else e[t][n]=s}}return e}function Ft(i){let e={};for(let t=0;t<i.length;t++){let n=Ci(i[t]);for(let s in n)e[s]=n[s]}return e}function Nc(i){return i&&(i.isColor||i.isMatrix3||i.isMatrix4||i.isVector2||i.isVector3||i.isVector4||i.isTexture||i.isQuaternion)}function dd(i){let e=[];for(let t=0;t<i.length;t++)e.push(i[t].clone());return e}function Pl(i){let e=i.getRenderTarget();return e===null?i.outputColorSpace:e.isXRRenderTarget===!0?e.texture.colorSpace:qe.workingColorSpace}var Eu={clone:Ci,merge:Ft},fd=`void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,pd=`void main() {
	gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 );
}`,lt=class extends ei{constructor(e){super(),this.isShaderMaterial=!0,this.type="ShaderMaterial",this.defines={},this.uniforms={},this.uniformsGroups=[],this.vertexShader=fd,this.fragmentShader=pd,this.linewidth=1,this.wireframe=!1,this.wireframeLinewidth=1,this.fog=!1,this.lights=!1,this.clipping=!1,this.forceSinglePass=!0,this.extensions={clipCullDistance:!1,multiDraw:!1},this.defaultAttributeValues={color:[1,1,1],uv:[0,0],uv1:[0,0]},this.index0AttributeName=void 0,this.uniformsNeedUpdate=!1,this.glslVersion=null,e!==void 0&&this.setValues(e)}copy(e){return super.copy(e),this.fragmentShader=e.fragmentShader,this.vertexShader=e.vertexShader,this.uniforms=Ci(e.uniforms),this.uniformsGroups=dd(e.uniformsGroups),this.defines=Object.assign({},e.defines),this.linewidth=e.linewidth,this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this.fog=e.fog,this.lights=e.lights,this.clipping=e.clipping,this.extensions=Object.assign({},e.extensions),this.glslVersion=e.glslVersion,this.defaultAttributeValues=Object.assign({},e.defaultAttributeValues),this.index0AttributeName=e.index0AttributeName,this.uniformsNeedUpdate=e.uniformsNeedUpdate,this}toJSON(e){let t=super.toJSON(e);t.glslVersion=this.glslVersion,t.uniforms={};for(let s in this.uniforms){let a=this.uniforms[s].value;a&&a.isTexture?t.uniforms[s]={type:"t",value:a.toJSON(e).uuid}:a&&a.isColor?t.uniforms[s]={type:"c",value:a.getHex()}:a&&a.isVector2?t.uniforms[s]={type:"v2",value:a.toArray()}:a&&a.isVector3?t.uniforms[s]={type:"v3",value:a.toArray()}:a&&a.isVector4?t.uniforms[s]={type:"v4",value:a.toArray()}:a&&a.isMatrix3?t.uniforms[s]={type:"m3",value:a.toArray()}:a&&a.isMatrix4?t.uniforms[s]={type:"m4",value:a.toArray()}:t.uniforms[s]={value:a}}Object.keys(this.defines).length>0&&(t.defines=this.defines),t.vertexShader=this.vertexShader,t.fragmentShader=this.fragmentShader,t.lights=this.lights,t.clipping=this.clipping;let n={};for(let s in this.extensions)this.extensions[s]===!0&&(n[s]=!0);return Object.keys(n).length>0&&(t.extensions=n),t}fromJSON(e,t){if(super.fromJSON(e,t),e.uniforms!==void 0)for(let n in e.uniforms){let s=e.uniforms[n];switch(this.uniforms[n]={},s.type){case"t":this.uniforms[n].value=t[s.value]||null;break;case"c":this.uniforms[n].value=new Ze().setHex(s.value);break;case"v2":this.uniforms[n].value=new we().fromArray(s.value);break;case"v3":this.uniforms[n].value=new I().fromArray(s.value);break;case"v4":this.uniforms[n].value=new nt().fromArray(s.value);break;case"m3":this.uniforms[n].value=new Oe().fromArray(s.value);break;case"m4":this.uniforms[n].value=new ot().fromArray(s.value);break;default:this.uniforms[n].value=s.value}}if(e.defines!==void 0&&(this.defines=e.defines),e.vertexShader!==void 0&&(this.vertexShader=e.vertexShader),e.fragmentShader!==void 0&&(this.fragmentShader=e.fragmentShader),e.glslVersion!==void 0&&(this.glslVersion=e.glslVersion),e.extensions!==void 0)for(let n in e.extensions)this.extensions[n]=e.extensions[n];return e.lights!==void 0&&(this.lights=e.lights),e.clipping!==void 0&&(this.clipping=e.clipping),this}},aa=class extends lt{constructor(e){super(e),this.isRawShaderMaterial=!0,this.type="RawShaderMaterial"}};var oa=class extends ei{constructor(e){super(),this.isMeshDepthMaterial=!0,this.type="MeshDepthMaterial",this.depthPacking=hu,this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.wireframe=!1,this.wireframeLinewidth=1,this.setValues(e)}copy(e){return super.copy(e),this.depthPacking=e.depthPacking,this.map=e.map,this.alphaMap=e.alphaMap,this.displacementMap=e.displacementMap,this.displacementScale=e.displacementScale,this.displacementBias=e.displacementBias,this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this}},la=class extends ei{constructor(e){super(),this.isMeshDistanceMaterial=!0,this.type="MeshDistanceMaterial",this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.setValues(e)}copy(e){return super.copy(e),this.map=e.map,this.alphaMap=e.alphaMap,this.displacementMap=e.displacementMap,this.displacementScale=e.displacementScale,this.displacementBias=e.displacementBias,this}};function Vi(i,e){return!i||i.constructor===e?i:typeof e.BYTES_PER_ELEMENT=="number"?new e(i):Array.prototype.slice.call(i)}function Ir(i){return i!==void 0&&i.inTangents!==void 0&&i.outTangents!==void 0}var ni=class{constructor(e,t,n,s){this.parameterPositions=e,this._cachedIndex=0,this.resultBuffer=s!==void 0?s:new t.constructor(n),this.sampleValues=t,this.valueSize=n,this.settings=null,this.DefaultSettings_={}}evaluate(e){let t=this.parameterPositions,n=this._cachedIndex,s=t[n],r=t[n-1];n:{e:{let a;t:{i:if(!(e<s)){for(let o=n+2;;){if(s===void 0){if(e<r)break i;return n=t.length,this._cachedIndex=n,this.copySampleValue_(n-1)}if(n===o)break;if(r=s,s=t[++n],e<s)break e}a=t.length;break t}if(!(e>=r)){let o=t[1];e<o&&(n=2,r=o);for(let l=n-2;;){if(r===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(n===l)break;if(s=r,r=t[--n-1],e>=r)break e}a=n,n=0;break t}break n}for(;n<a;){let o=n+a>>>1;e<t[o]?a=o:n=o+1}if(s=t[n],r=t[n-1],r===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(s===void 0)return n=t.length,this._cachedIndex=n,this.copySampleValue_(n-1)}this._cachedIndex=n,this.intervalChanged_(n,r,s)}return this.interpolate_(n,r,e,s)}getSettings_(){return this.settings||this.DefaultSettings_}copySampleValue_(e){let t=this.resultBuffer,n=this.sampleValues,s=this.valueSize,r=e*s;for(let a=0;a!==s;++a)t[a]=n[r+a];return t}interpolate_(){throw new Error("THREE.Interpolant: Call to abstract method.")}intervalChanged_(){}},ca=class extends ni{constructor(e,t,n,s){super(e,t,n,s),this._weightPrev=-0,this._offsetPrev=-0,this._weightNext=-0,this._offsetNext=-0,this.DefaultSettings_={endingStart:Yo,endingEnd:Yo}}intervalChanged_(e,t,n){let s=this.parameterPositions,r=e-2,a=e+1,o=s[r],l=s[a];if(o===void 0)switch(this.getSettings_().endingStart){case Zo:r=e,o=2*t-n;break;case Ko:r=s.length-2,o=t+s[r]-s[r+1];break;default:r=e,o=n}if(l===void 0)switch(this.getSettings_().endingEnd){case Zo:a=e,l=2*n-t;break;case Ko:a=1,l=n+s[1]-s[0];break;default:a=e-1,l=t}let c=(n-t)*.5,u=this.valueSize;this._weightPrev=c/(t-o),this._weightNext=c/(l-n),this._offsetPrev=r*u,this._offsetNext=a*u}interpolate_(e,t,n,s){let r=this.resultBuffer,a=this.sampleValues,o=this.valueSize,l=e*o,c=l-o,u=this._offsetPrev,d=this._offsetNext,h=this._weightPrev,f=this._weightNext,x=(n-t)/(s-t),y=x*x,p=y*x,m=-h*p+2*h*y-h*x,M=(1+h)*p+(-1.5-2*h)*y+(-.5+h)*x+1,R=(-1-f)*p+(1.5+f)*y+.5*x,w=f*p-f*y;for(let E=0;E!==o;++E)r[E]=m*a[u+E]+M*a[c+E]+R*a[l+E]+w*a[d+E];return r}},ua=class extends ni{constructor(e,t,n,s){super(e,t,n,s)}interpolate_(e,t,n,s){let r=this.resultBuffer,a=this.sampleValues,o=this.valueSize,l=e*o,c=l-o,u=(n-t)/(s-t),d=1-u;for(let h=0;h!==o;++h)r[h]=a[c+h]*d+a[l+h]*u;return r}},ha=class extends ni{constructor(e,t,n,s){super(e,t,n,s)}interpolate_(e){return this.copySampleValue_(e-1)}},da=class extends ni{interpolate_(e,t,n,s){let r=this.resultBuffer,a=this.sampleValues,o=this.valueSize,l=e*o,c=l-o,u=this.inTangents,d=this.outTangents;if(!u||!d){let x=(n-t)/(s-t),y=1-x;for(let p=0;p!==o;++p)r[p]=a[c+p]*y+a[l+p]*x;return r}let h=o*2,f=e-1;for(let x=0;x!==o;++x){let y=a[c+x],p=a[l+x],m=f*h+x*2,M=d[m],R=d[m+1],w=e*h+x*2,E=u[w],S=u[w+1],g=gd(n,t,M,E,s);r[x]=Au(g,y,R,S,p)}return r}};function Au(i,e,t,n,s){let r=1-i;return r*r*r*e+3*r*r*i*t+3*r*i*i*n+i*i*i*s}function md(i,e,t,n,s){let r=1-i;return 3*r*r*(t-e)+6*r*i*(n-t)+3*i*i*(s-n)}function gd(i,e,t,n,s){let r=(i-e)/(s-e);for(let a=0;a<8;a++){let o=Au(r,e,t,n,s)-i;if(Math.abs(o)<1e-10)break;let l=md(r,e,t,n,s);if(Math.abs(l)<1e-10)break;r=Math.max(0,Math.min(1,r-o/l))}return r}var $t=class{constructor(e,t,n,s){if(e===void 0)throw new Error("THREE.KeyframeTrack: track name is undefined");if(t===void 0||t.length===0)throw new Error("THREE.KeyframeTrack: no keyframes in track named "+e);this.name=e,this.times=Vi(t,this.TimeBufferType),this.values=Vi(n,this.ValueBufferType),this.setInterpolation(s||this.DefaultInterpolation)}static toJSON(e){let t=e.constructor,n;if(t.toJSON!==this.toJSON)n=t.toJSON(e);else{n={name:e.name,times:Vi(e.times,Array),values:Vi(e.values,Array)};let s=e.getInterpolation();s!==e.DefaultInterpolation&&(n.interpolation=s),Ir(e.settings)&&(n.settings={inTangents:Vi(e.settings.inTangents,Array),outTangents:Vi(e.settings.outTangents,Array)})}return n.type=e.ValueTypeName,n}InterpolantFactoryMethodDiscrete(e){return new ha(this.times,this.values,this.getValueSize(),e)}InterpolantFactoryMethodLinear(e){return new ua(this.times,this.values,this.getValueSize(),e)}InterpolantFactoryMethodSmooth(e){return new ca(this.times,this.values,this.getValueSize(),e)}InterpolantFactoryMethodBezier(e){let t=new da(this.times,this.values,this.getValueSize(),e);return this.settings&&(t.inTangents=this.settings.inTangents,t.outTangents=this.settings.outTangents),t}setInterpolation(e){let t;switch(e){case gs:t=this.InterpolantFactoryMethodDiscrete;break;case Xr:t=this.InterpolantFactoryMethodLinear;break;case Nr:t=this.InterpolantFactoryMethodSmooth;break;case jo:t=this.InterpolantFactoryMethodBezier;break}if(t===void 0){let n="unsupported interpolation for "+this.ValueTypeName+" keyframe track named "+this.name;if(this.createInterpolant===void 0)if(e!==this.DefaultInterpolation)this.setInterpolation(this.DefaultInterpolation);else throw new Error(n);return Ue("KeyframeTrack:",n),this}return this.createInterpolant=t,this}getInterpolation(){switch(this.createInterpolant){case this.InterpolantFactoryMethodDiscrete:return gs;case this.InterpolantFactoryMethodLinear:return Xr;case this.InterpolantFactoryMethodSmooth:return Nr;case this.InterpolantFactoryMethodBezier:return jo}}getValueSize(){return this.values.length/this.times.length}shift(e){if(e!==0){let t=this.times;for(let n=0,s=t.length;n!==s;++n)t[n]+=e;Ir(this.settings)&&(Uc(this.settings.inTangents,e),Uc(this.settings.outTangents,e))}return this}scale(e){if(e!==1){let t=this.times;for(let n=0,s=t.length;n!==s;++n)t[n]*=e;Ir(this.settings)&&(zc(this.settings.inTangents,e),zc(this.settings.outTangents,e))}return this}trim(e,t){let n=this.times,s=n.length,r=0,a=s-1;for(;r!==s&&n[r]<e;)++r;for(;a!==-1&&n[a]>t;)--a;if(++a,r!==0||a!==s){r>=a&&(a=Math.max(a,1),r=a-1);let o=this.getValueSize();this.times=n.slice(r,a),this.values=this.values.slice(r*o,a*o)}return this}validate(){let e=!0,t=this.getValueSize();t-Math.floor(t)!==0&&(Ne("KeyframeTrack: Invalid value size in track.",this),e=!1);let n=this.times,s=this.values,r=n.length;r===0&&(Ne("KeyframeTrack: Track is empty.",this),e=!1);let a=null;for(let o=0;o!==r;o++){let l=n[o];if(typeof l=="number"&&isNaN(l)){Ne("KeyframeTrack: Time is not a valid number.",this,o,l),e=!1;break}if(a!==null&&a>l){Ne("KeyframeTrack: Out of order keys.",this,o,l,a),e=!1;break}a=l}if(s!==void 0&&Fh(s))for(let o=0,l=s.length;o!==l;++o){let c=s[o];if(isNaN(c)){Ne("KeyframeTrack: Value is not a valid number.",this,o,c),e=!1;break}}return e}optimize(){let e=this.times.slice(),t=this.values.slice(),n=this.getValueSize(),s=this.getInterpolation()===Nr,r=e.length-1,a=1;for(let o=1;o<r;++o){let l=!1,c=e[o],u=e[o+1];if(c!==u&&(o!==1||c!==e[0]))if(s)l=!0;else{let d=o*n,h=d-n,f=d+n;for(let x=0;x!==n;++x){let y=t[d+x];if(y!==t[h+x]||y!==t[f+x]){l=!0;break}}}if(l){if(o!==a){e[a]=e[o];let d=o*n,h=a*n;for(let f=0;f!==n;++f)t[h+f]=t[d+f]}++a}}if(r>0){e[a]=e[r];for(let o=r*n,l=a*n,c=0;c!==n;++c)t[l+c]=t[o+c];++a}return a!==e.length?(this.times=e.slice(0,a),this.values=t.slice(0,a*n)):(this.times=e,this.values=t),this}clone(){let e=this.times.slice(),t=this.values.slice(),n=this.constructor,s=new n(this.name,e,t);return s.createInterpolant=this.createInterpolant,Ir(this.settings)&&(s.settings={inTangents:this.settings.inTangents.slice(),outTangents:this.settings.outTangents.slice()}),s}};function Uc(i,e){for(let t=0,n=i.length;t!==n;t+=2)i[t]+=e}function zc(i,e){for(let t=0,n=i.length;t!==n;t+=2)i[t]*=e}$t.prototype.ValueTypeName="";$t.prototype.TimeBufferType=Float32Array;$t.prototype.ValueBufferType=Float32Array;$t.prototype.DefaultInterpolation=Xr;var ii=class extends $t{constructor(e,t,n){super(e,t,n)}};ii.prototype.ValueTypeName="bool";ii.prototype.ValueBufferType=Array;ii.prototype.DefaultInterpolation=gs;ii.prototype.InterpolantFactoryMethodLinear=void 0;ii.prototype.InterpolantFactoryMethodSmooth=void 0;var fa=class extends $t{constructor(e,t,n,s){super(e,t,n,s)}};fa.prototype.ValueTypeName="color";var pa=class extends $t{constructor(e,t,n,s){super(e,t,n,s)}};pa.prototype.ValueTypeName="number";var ma=class extends ni{constructor(e,t,n,s){super(e,t,n,s)}interpolate_(e,t,n,s){let r=this.resultBuffer,a=this.sampleValues,o=this.valueSize,l=(n-t)/(s-t),c=e*o;for(let u=c+o;c!==u;c+=4)Xt.slerpFlat(r,0,a,c-o,a,c,l);return r}},Fs=class extends $t{constructor(e,t,n,s){super(e,t,n,s)}InterpolantFactoryMethodLinear(e){return new ma(this.times,this.values,this.getValueSize(),e)}};Fs.prototype.ValueTypeName="quaternion";Fs.prototype.InterpolantFactoryMethodSmooth=void 0;var si=class extends $t{constructor(e,t,n){super(e,t,n)}};si.prototype.ValueTypeName="string";si.prototype.ValueBufferType=Array;si.prototype.DefaultInterpolation=gs;si.prototype.InterpolantFactoryMethodLinear=void 0;si.prototype.InterpolantFactoryMethodSmooth=void 0;var ga=class extends $t{constructor(e,t,n,s){super(e,t,n,s)}};ga.prototype.ValueTypeName="vector";var zr={enabled:!1,files:{},add:function(i,e){this.enabled!==!1&&(Fc(i)||(this.files[i]=e))},get:function(i){if(this.enabled!==!1&&!Fc(i))return this.files[i]},remove:function(i){delete this.files[i]},clear:function(){this.files={}}};function Fc(i){try{let e=i.slice(i.indexOf(":")+1);return new URL(e).protocol==="blob:"}catch{return!1}}var xa=class{constructor(e,t,n){let s=this,r=!1,a=0,o=0,l,c=[];this.onStart=void 0,this.onLoad=e,this.onProgress=t,this.onError=n,this._abortController=null,this.itemStart=function(u){o++,r===!1&&s.onStart!==void 0&&s.onStart(u,a,o),r=!0},this.itemEnd=function(u){a++,s.onProgress!==void 0&&s.onProgress(u,a,o),a===o&&(r=!1,s.onLoad!==void 0&&s.onLoad())},this.itemError=function(u){s.onError!==void 0&&s.onError(u)},this.resolveURL=function(u){return u=u.normalize("NFC"),l?l(u):u},this.setURLModifier=function(u){return l=u,this},this.addHandler=function(u,d){return c.push(u,d),this},this.removeHandler=function(u){let d=c.indexOf(u);return d!==-1&&c.splice(d,2),this},this.getHandler=function(u){for(let d=0,h=c.length;d<h;d+=2){let f=c[d],x=c[d+1];if(f.global&&(f.lastIndex=0),f.test(u))return x}return null},this.abort=function(){return this.abortController.abort(),this._abortController=null,this}}get abortController(){return this._abortController||(this._abortController=new AbortController),this._abortController}},Ru=new xa,Qi=class{constructor(e){this.manager=e!==void 0?e:Ru,this.crossOrigin="anonymous",this.withCredentials=!1,this.path="",this.resourcePath="",this.requestHeader={},this.priority="auto",this.cache="default",typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}load(){}loadAsync(e,t){let n=this;return new Promise(function(s,r){n.load(e,s,t,r)})}parse(){}setCrossOrigin(e){return this.crossOrigin=e,this}setWithCredentials(e){return this.withCredentials=e,this}setPath(e){return this.path=e,this}setResourcePath(e){return this.resourcePath=e,this}setRequestHeader(e){return this.requestHeader=e,this}setPriority(e){return this.priority=e,this}setCache(e){return this.cache=e,this}abort(){return this}};Qi.DEFAULT_MATERIAL_NAME="__DEFAULT";var Gi=new WeakMap,_a=class extends Qi{constructor(e){super(e)}load(e,t,n,s){this.path!==void 0&&(e=this.path+e),e=this.manager.resolveURL(e);let r=this,a=zr.get(`image:${e}`);if(a!==void 0){if(a.complete===!0)r.manager.itemStart(e),setTimeout(function(){t&&t(a),r.manager.itemEnd(e)},0);else{let d=Gi.get(a);d===void 0&&(d=[],Gi.set(a,d)),d.push({onLoad:t,onError:s})}return a}let o=Yi("img");function l(){u(),t&&t(this);let d=Gi.get(this)||[];for(let h=0;h<d.length;h++){let f=d[h];f.onLoad&&f.onLoad(this)}Gi.delete(this),r.manager.itemEnd(e)}function c(d){u(),s&&s(d),zr.remove(`image:${e}`);let h=Gi.get(this)||[];for(let f=0;f<h.length;f++){let x=h[f];x.onError&&x.onError(d)}Gi.delete(this),r.manager.itemError(e),r.manager.itemEnd(e)}function u(){o.removeEventListener("load",l,!1),o.removeEventListener("error",c,!1)}return o.addEventListener("load",l,!1),o.addEventListener("error",c,!1),e.slice(0,5)!=="data:"&&this.crossOrigin!==void 0&&(o.crossOrigin=this.crossOrigin),zr.add(`image:${e}`,o),r.manager.itemStart(e),o.fetchPriority=this.priority,o.src=e,o}};var Os=class extends Qi{constructor(e){super(e)}load(e,t,n,s){let r=new Ct,a=new _a(this.manager);return a.setPriority(this.priority),a.setCache(this.cache),a.setCrossOrigin(this.crossOrigin),a.setPath(this.path),a.load(e,function(o){r.image=o,r.needsUpdate=!0,t!==void 0&&t(r)},n,s),r}};var Pr=new I,Dr=new Xt,En=new I,Bs=class extends pn{constructor(){super(),this.isCamera=!0,this.type="Camera",this.matrixWorldInverse=new ot,this.projectionMatrix=new ot,this.projectionMatrixInverse=new ot,this.coordinateSystem=nn,this._reversedDepth=!1}get reversedDepth(){return this._reversedDepth}copy(e,t){return super.copy(e,t),this.matrixWorldInverse.copy(e.matrixWorldInverse),this.projectionMatrix.copy(e.projectionMatrix),this.projectionMatrixInverse.copy(e.projectionMatrixInverse),this.coordinateSystem=e.coordinateSystem,this}getWorldDirection(e){return super.getWorldDirection(e).negate()}updateMatrixWorld(e){super.updateMatrixWorld(e),this.matrixWorld.decompose(Pr,Dr,En),En.x===1&&En.y===1&&En.z===1?this.matrixWorldInverse.copy(this.matrixWorld).invert():this.matrixWorldInverse.compose(Pr,Dr,En.set(1,1,1)).invert()}updateWorldMatrix(e,t,n=!1){let s=super.updateWorldMatrix(e,t,n);return this.matrixWorld.decompose(Pr,Dr,En),En.x===1&&En.y===1&&En.z===1?this.matrixWorldInverse.copy(this.matrixWorld).invert():this.matrixWorldInverse.compose(Pr,Dr,En.set(1,1,1)).invert(),s}clone(){return new this.constructor().copy(this)}},Jn=new I,Oc=new we,Bc=new we,Gt=class extends Bs{constructor(e=50,t=1,n=.1,s=2e3){super(),this.isPerspectiveCamera=!0,this.type="PerspectiveCamera",this.fov=e,this.zoom=1,this.near=n,this.far=s,this.focus=10,this.aspect=t,this.view=null,this.filmGauge=35,this.filmOffset=0,this.updateProjectionMatrix()}copy(e,t){return super.copy(e,t),this.fov=e.fov,this.zoom=e.zoom,this.near=e.near,this.far=e.far,this.focus=e.focus,this.aspect=e.aspect,this.view=e.view===null?null:Object.assign({},e.view),this.filmGauge=e.filmGauge,this.filmOffset=e.filmOffset,this}setFocalLength(e){let t=.5*this.getFilmHeight()/e;this.fov=qr*2*Math.atan(t),this.updateProjectionMatrix()}getFocalLength(){let e=Math.tan(bo*.5*this.fov);return .5*this.getFilmHeight()/e}getEffectiveFOV(){return qr*2*Math.atan(Math.tan(bo*.5*this.fov)/this.zoom)}getFilmWidth(){return this.filmGauge*Math.min(this.aspect,1)}getFilmHeight(){return this.filmGauge/Math.max(this.aspect,1)}getViewBounds(e,t,n){Jn.set(-1,-1,.5).applyMatrix4(this.projectionMatrixInverse),t.set(Jn.x,Jn.y).multiplyScalar(-e/Jn.z),Jn.set(1,1,.5).applyMatrix4(this.projectionMatrixInverse),n.set(Jn.x,Jn.y).multiplyScalar(-e/Jn.z)}getViewSize(e,t){return this.getViewBounds(e,Oc,Bc),t.subVectors(Bc,Oc)}setViewOffset(e,t,n,s,r,a){this.aspect=e/t,this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=e,this.view.fullHeight=t,this.view.offsetX=n,this.view.offsetY=s,this.view.width=r,this.view.height=a,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){let e=this.near,t=e*Math.tan(bo*.5*this.fov)/this.zoom,n=2*t,s=this.aspect*n,r=-.5*s,a=this.view;if(this.view!==null&&this.view.enabled){let l=a.fullWidth,c=a.fullHeight;r+=a.offsetX*s/l,t-=a.offsetY*n/c,s*=a.width/l,n*=a.height/c}let o=this.filmOffset;o!==0&&(r+=e*o/this.getFilmWidth()),this.projectionMatrix.makePerspective(r,r+s,t,t-n,e,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(e){let t=super.toJSON(e);return t.object.fov=this.fov,t.object.zoom=this.zoom,t.object.near=this.near,t.object.far=this.far,t.object.focus=this.focus,t.object.aspect=this.aspect,this.view!==null&&(t.object.view=Object.assign({},this.view)),t.object.filmGauge=this.filmGauge,t.object.filmOffset=this.filmOffset,t}};var es=class extends Bs{constructor(e=-1,t=1,n=1,s=-1,r=.1,a=2e3){super(),this.isOrthographicCamera=!0,this.type="OrthographicCamera",this.zoom=1,this.view=null,this.left=e,this.right=t,this.top=n,this.bottom=s,this.near=r,this.far=a,this.updateProjectionMatrix()}copy(e,t){return super.copy(e,t),this.left=e.left,this.right=e.right,this.top=e.top,this.bottom=e.bottom,this.near=e.near,this.far=e.far,this.zoom=e.zoom,this.view=e.view===null?null:Object.assign({},e.view),this}setViewOffset(e,t,n,s,r,a){this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=e,this.view.fullHeight=t,this.view.offsetX=n,this.view.offsetY=s,this.view.width=r,this.view.height=a,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){let e=(this.right-this.left)/(2*this.zoom),t=(this.top-this.bottom)/(2*this.zoom),n=(this.right+this.left)/2,s=(this.top+this.bottom)/2,r=n-e,a=n+e,o=s+t,l=s-t;if(this.view!==null&&this.view.enabled){let c=(this.right-this.left)/this.view.fullWidth/this.zoom,u=(this.top-this.bottom)/this.view.fullHeight/this.zoom;r+=c*this.view.offsetX,a=r+c*this.view.width,o-=u*this.view.offsetY,l=o-u*this.view.height}this.projectionMatrix.makeOrthographic(r,a,o,l,this.near,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(e){let t=super.toJSON(e);return t.object.zoom=this.zoom,t.object.left=this.left,t.object.right=this.right,t.object.top=this.top,t.object.bottom=this.bottom,t.object.near=this.near,t.object.far=this.far,this.view!==null&&(t.object.view=Object.assign({},this.view)),t}};var ks=class extends zt{constructor(){super(),this.isInstancedBufferGeometry=!0,this.type="InstancedBufferGeometry",this.instanceCount=1/0}copy(e){return super.copy(e),this.instanceCount=e.instanceCount,this}toJSON(){let e=super.toJSON();return e.instanceCount=this.instanceCount,e.isInstancedBufferGeometry=!0,e}},Vs=class extends Kr{constructor(e,t,n=1){super(e,t),this.isInstancedInterleavedBuffer=!0,this.meshPerAttribute=n}copy(e){return super.copy(e),this.meshPerAttribute=e.meshPerAttribute,this}clone(e){let t=super.clone(e);return t.meshPerAttribute=this.meshPerAttribute,t}toJSON(e){let t=super.toJSON(e);return t.isInstancedInterleavedBuffer=!0,t.meshPerAttribute=this.meshPerAttribute,t}};var Hi=-90,Wi=1,ts=class extends pn{constructor(e,t,n){super(),this.type="CubeCamera",this.renderTarget=n,this.coordinateSystem=null,this.activeMipmapLevel=0;let s=new Gt(Hi,Wi,e,t);s.layers=this.layers,this.add(s);let r=new Gt(Hi,Wi,e,t);r.layers=this.layers,this.add(r);let a=new Gt(Hi,Wi,e,t);a.layers=this.layers,this.add(a);let o=new Gt(Hi,Wi,e,t);o.layers=this.layers,this.add(o);let l=new Gt(Hi,Wi,e,t);l.layers=this.layers,this.add(l);let c=new Gt(Hi,Wi,e,t);c.layers=this.layers,this.add(c)}updateCoordinateSystem(){let e=this.coordinateSystem,t=this.children.concat(),[n,s,r,a,o,l]=t;for(let c of t)this.remove(c);if(e===nn)n.up.set(0,1,0),n.lookAt(1,0,0),s.up.set(0,1,0),s.lookAt(-1,0,0),r.up.set(0,0,-1),r.lookAt(0,1,0),a.up.set(0,0,1),a.lookAt(0,-1,0),o.up.set(0,1,0),o.lookAt(0,0,1),l.up.set(0,1,0),l.lookAt(0,0,-1);else if(e===vs)n.up.set(0,-1,0),n.lookAt(-1,0,0),s.up.set(0,-1,0),s.lookAt(1,0,0),r.up.set(0,0,1),r.lookAt(0,1,0),a.up.set(0,0,-1),a.lookAt(0,-1,0),o.up.set(0,-1,0),o.lookAt(0,0,1),l.up.set(0,-1,0),l.lookAt(0,0,-1);else throw new Error("THREE.CubeCamera.updateCoordinateSystem(): Invalid coordinate system: "+e);for(let c of t)this.add(c),c.updateMatrixWorld()}update(e,t){this.parent===null&&this.updateMatrixWorld();let{renderTarget:n,activeMipmapLevel:s}=this;this.coordinateSystem!==e.coordinateSystem&&(this.coordinateSystem=e.coordinateSystem,this.updateCoordinateSystem());let[r,a,o,l,c,u]=this.children,d=e.getRenderTarget(),h=e.getActiveCubeFace(),f=e.getActiveMipmapLevel(),x=e.xr.enabled;e.xr.enabled=!1;let y=n.texture.mipmapsAutoUpdate;n.texture.mipmapsAutoUpdate=!1;let p=!1;e.isWebGLRenderer===!0?p=e.state.buffers.depth.getReversed():p=e.reversedDepthBuffer,e.setRenderTarget(n,0,s),p&&e.autoClear===!1&&e.clearDepth(),e.render(t,r),e.setRenderTarget(n,1,s),p&&e.autoClear===!1&&e.clearDepth(),e.render(t,a),e.setRenderTarget(n,2,s),p&&e.autoClear===!1&&e.clearDepth(),e.render(t,o),e.setRenderTarget(n,3,s),p&&e.autoClear===!1&&e.clearDepth(),e.render(t,l),e.setRenderTarget(n,4,s),p&&e.autoClear===!1&&e.clearDepth(),e.render(t,c),n.texture.mipmapsAutoUpdate=y,e.setRenderTarget(n,5,s),p&&e.autoClear===!1&&e.clearDepth(),e.render(t,u),e.setRenderTarget(d,h,f),e.xr.enabled=x,n.texture.needsPMREMUpdate=!0}},va=class extends Gt{constructor(e=[]){super(),this.isArrayCamera=!0,this.isMultiViewCamera=!1,this.cameras=e,this.perCameraFrustumCulled=!1}};var Dl="\\[\\]\\.:\\/",xd=new RegExp("["+Dl+"]","g"),Ll="[^"+Dl+"]",_d="[^"+Dl.replace("\\.","")+"]",vd=/((?:WC+[\/:])*)/.source.replace("WC",Ll),yd=/(WCOD+)?/.source.replace("WCOD",_d),bd=/(?:\.(WC+)(?:\[(.+)\])?)?/.source.replace("WC",Ll),Sd=/\.(WC+)(?:\[(.+)\])?/.source.replace("WC",Ll),Md=new RegExp("^"+vd+yd+bd+Sd+"$"),wd=["material","materials","bones","map"],Lr=["__proto__","constructor","prototype"],$o=class{constructor(e,t,n){let s=n||dt.parseTrackName(t);this._targetGroup=e,this._bindings=e.subscribe_(t,s)}getValue(e,t){this.bind();let n=this._targetGroup.nCachedObjects_,s=this._bindings[n];s!==void 0&&s.getValue(e,t)}setValue(e,t){let n=this._bindings;for(let s=this._targetGroup.nCachedObjects_,r=n.length;s!==r;++s)n[s].setValue(e,t)}bind(){let e=this._bindings;for(let t=this._targetGroup.nCachedObjects_,n=e.length;t!==n;++t)e[t].bind()}unbind(){let e=this._bindings;for(let t=this._targetGroup.nCachedObjects_,n=e.length;t!==n;++t)e[t].unbind()}},dt=class i{constructor(e,t,n){this.path=t,this.parsedPath=n||i.parseTrackName(t),this.node=i.findNode(e,this.parsedPath.nodeName),this.rootNode=e,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}static create(e,t,n){return e&&e.isAnimationObjectGroup?new i.Composite(e,t,n):new i(e,t,n)}static sanitizeNodeName(e){return e.replace(/\s/g,"_").replace(xd,"")}static parseTrackName(e){let t=Md.exec(e);if(t===null)throw new Error("THREE.PropertyBinding: Cannot parse trackName: "+e);let n={nodeName:t[2],objectName:t[3],objectIndex:t[4],propertyName:t[5],propertyIndex:t[6]},s=n.nodeName&&n.nodeName.lastIndexOf(".");if(s!==void 0&&s!==-1){let r=n.nodeName.substring(s+1);wd.indexOf(r)!==-1&&(n.nodeName=n.nodeName.substring(0,s),n.objectName=r)}if(n.propertyName===null||n.propertyName.length===0)throw new Error("THREE.PropertyBinding: can not parse propertyName from trackName: "+e);return n}static findNode(e,t){if(t===void 0||t===""||t==="."||t===-1||t===e.name||t===e.uuid)return e;if(e.skeleton){let n=e.skeleton.getBoneByName(t);if(n!==void 0)return n}if(e.children){let n=function(r){for(let a=0;a<r.length;a++){let o=r[a];if(o.name===t||o.uuid===t)return o;let l=n(o.children);if(l)return l}return null},s=n(e.children);if(s)return s}return null}_getValue_unavailable(){}_setValue_unavailable(){}_getValue_direct(e,t){e[t]=this.targetObject[this.propertyName]}_getValue_array(e,t){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)e[t++]=n[s]}_getValue_arrayElement(e,t){e[t]=this.resolvedProperty[this.propertyIndex]}_getValue_toArray(e,t){this.resolvedProperty.toArray(e,t)}_setValue_direct(e,t){this.targetObject[this.propertyName]=e[t]}_setValue_direct_setNeedsUpdate(e,t){this.targetObject[this.propertyName]=e[t],this.targetObject.needsUpdate=!0}_setValue_direct_setMatrixWorldNeedsUpdate(e,t){this.targetObject[this.propertyName]=e[t],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_array(e,t){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=e[t++]}_setValue_array_setNeedsUpdate(e,t){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=e[t++];this.targetObject.needsUpdate=!0}_setValue_array_setMatrixWorldNeedsUpdate(e,t){let n=this.resolvedProperty;for(let s=0,r=n.length;s!==r;++s)n[s]=e[t++];this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_arrayElement(e,t){this.resolvedProperty[this.propertyIndex]=e[t]}_setValue_arrayElement_setNeedsUpdate(e,t){this.resolvedProperty[this.propertyIndex]=e[t],this.targetObject.needsUpdate=!0}_setValue_arrayElement_setMatrixWorldNeedsUpdate(e,t){this.resolvedProperty[this.propertyIndex]=e[t],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_fromArray(e,t){this.resolvedProperty.fromArray(e,t)}_setValue_fromArray_setNeedsUpdate(e,t){this.resolvedProperty.fromArray(e,t),this.targetObject.needsUpdate=!0}_setValue_fromArray_setMatrixWorldNeedsUpdate(e,t){this.resolvedProperty.fromArray(e,t),this.targetObject.matrixWorldNeedsUpdate=!0}_getValue_unbound(e,t){this.bind(),this.getValue(e,t)}_setValue_unbound(e,t){this.bind(),this.setValue(e,t)}bind(){let e=this.node,t=this.parsedPath,n=t.objectName,s=t.propertyName,r=t.propertyIndex;if(e||(e=i.findNode(this.rootNode,t.nodeName),this.node=e),this.getValue=this._getValue_unavailable,this.setValue=this._setValue_unavailable,!e){Ue("PropertyBinding: No target node found for track: "+this.path+".");return}if(Lr.includes(n)||Lr.includes(t.objectIndex)||Lr.includes(s)||Lr.includes(r)){Ne("PropertyBinding: Can not bind to unsafe property for track: "+this.path+".");return}if(n){let c=t.objectIndex;switch(n){case"materials":if(!e.material){Ne("PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!e.material.materials){Ne("PropertyBinding: Can not bind to material.materials as node.material does not have a materials array.",this);return}e=e.material.materials;break;case"bones":if(!e.skeleton){Ne("PropertyBinding: Can not bind to bones as node does not have a skeleton.",this);return}e=e.skeleton.bones;for(let u=0;u<e.length;u++)if(e[u].name===c){c=u;break}break;case"map":if("map"in e){e=e.map;break}if(!e.material){Ne("PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!e.material.map){Ne("PropertyBinding: Can not bind to material.map as node.material does not have a map.",this);return}e=e.material.map;break;default:if(e[n]===void 0){Ne("PropertyBinding: Can not bind to objectName of node undefined.",this);return}e=e[n]}if(c!==void 0){if(e[c]===void 0){Ne("PropertyBinding: Trying to bind to objectIndex of objectName, but is undefined.",this,e);return}e=e[c]}}let a=e[s];if(a===void 0){let c=t.nodeName;Ne("PropertyBinding: Trying to update property for track: "+c+"."+s+" but it wasn't found.",e);return}let o=this.Versioning.None;this.targetObject=e,e.isMaterial===!0?o=this.Versioning.NeedsUpdate:e.isObject3D===!0&&(o=this.Versioning.MatrixWorldNeedsUpdate);let l=this.BindingType.Direct;if(r!==void 0){if(s==="morphTargetInfluences"){if(!e.geometry){Ne("PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.",this);return}if(!e.geometry.morphAttributes){Ne("PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.morphAttributes.",this);return}e.morphTargetDictionary[r]!==void 0&&(r=e.morphTargetDictionary[r])}if(a[r]===void 0){Ne("PropertyBinding: Trying to update property index for track: "+this.path+" but it wasn't found.",e);return}l=this.BindingType.ArrayElement,this.resolvedProperty=a,this.propertyIndex=r}else a.fromArray!==void 0&&a.toArray!==void 0?(l=this.BindingType.HasFromToArray,this.resolvedProperty=a):Array.isArray(a)?(l=this.BindingType.EntireArray,this.resolvedProperty=a):this.propertyName=s;this.getValue=this.GetterByBindingType[l],this.setValue=this.SetterByBindingTypeAndVersioning[l][o]}unbind(){this.node=null,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}};dt.Composite=$o;dt.prototype.BindingType={Direct:0,EntireArray:1,ArrayElement:2,HasFromToArray:3};dt.prototype.Versioning={None:0,NeedsUpdate:1,MatrixWorldNeedsUpdate:2};dt.prototype.GetterByBindingType=[dt.prototype._getValue_direct,dt.prototype._getValue_array,dt.prototype._getValue_arrayElement,dt.prototype._getValue_toArray];dt.prototype.SetterByBindingTypeAndVersioning=[[dt.prototype._setValue_direct,dt.prototype._setValue_direct_setNeedsUpdate,dt.prototype._setValue_direct_setMatrixWorldNeedsUpdate],[dt.prototype._setValue_array,dt.prototype._setValue_array_setNeedsUpdate,dt.prototype._setValue_array_setMatrixWorldNeedsUpdate],[dt.prototype._setValue_arrayElement,dt.prototype._setValue_arrayElement_setNeedsUpdate,dt.prototype._setValue_arrayElement_setMatrixWorldNeedsUpdate],[dt.prototype._setValue_fromArray,dt.prototype._setValue_fromArray_setNeedsUpdate,dt.prototype._setValue_fromArray_setMatrixWorldNeedsUpdate]];var Ug=new Float32Array(1);var kc=new ot,Gs=class{constructor(e,t,n=0,s=1/0){this.ray=new ti(e,t),this.near=n,this.far=s,this.camera=null,this.layers=new Ki,this.params={Mesh:{},Line:{threshold:1},LOD:{},Points:{threshold:1},Sprite:{}}}set(e,t){this.ray.set(e,t)}setFromCamera(e,t){t.isPerspectiveCamera?(this.ray.origin.setFromMatrixPosition(t.matrixWorld),this.ray.direction.set(e.x,e.y,.5).unproject(t).sub(this.ray.origin).normalize(),this.camera=t):t.isOrthographicCamera?(this.ray.origin.set(e.x,e.y,t.projectionMatrix.elements[14]).unproject(t),this.ray.direction.set(0,0,-1).transformDirection(t.matrixWorld),this.camera=t):Ne("Raycaster: Unsupported camera type: "+t.type)}setFromXRController(e){return kc.identity().extractRotation(e.matrixWorld),this.ray.origin.setFromMatrixPosition(e.matrixWorld),this.ray.direction.set(0,0,-1).applyMatrix4(kc),this}intersectObject(e,t=!0,n=[]){return Qo(e,this,n,t),n.sort(Vc),n}intersectObjects(e,t=!0,n=[]){for(let s=0,r=e.length;s<r;s++)Qo(e[s],this,n,t);return n.sort(Vc),n}};function Vc(i,e){return i.distance-e.distance}function Qo(i,e,t,n){let s=!0;if(i.layers.test(e.layers)&&i.raycast(e,t)===!1&&(s=!1),s===!0&&n===!0){let r=i.children;for(let a=0,o=r.length;a<o;a++)Qo(r[a],e,t,!0)}}var el=class{static{this.prototype.isMatrix2=!0}constructor(e,t,n,s){this.elements=[1,0,0,1],e!==void 0&&this.set(e,t,n,s)}identity(){return this.set(1,0,0,1),this}fromArray(e,t=0){for(let n=0;n<4;n++)this.elements[n]=e[n+t];return this}set(e,t,n,s){let r=this.elements;return r[0]=e,r[2]=t,r[1]=n,r[3]=s,this}},Gc=new we,Mi=class{constructor(e=new we(1/0,1/0),t=new we(-1/0,-1/0)){this.isBox2=!0,this.min=e,this.max=t}set(e,t){return this.min.copy(e),this.max.copy(t),this}setFromPoints(e){this.makeEmpty();for(let t=0,n=e.length;t<n;t++)this.expandByPoint(e[t]);return this}setFromCenterAndSize(e,t){let n=Gc.copy(t).multiplyScalar(.5);return this.min.copy(e).sub(n),this.max.copy(e).add(n),this}clone(){return new this.constructor().copy(this)}copy(e){return this.min.copy(e.min),this.max.copy(e.max),this}makeEmpty(){return this.min.x=this.min.y=1/0,this.max.x=this.max.y=-1/0,this}isEmpty(){return this.max.x<this.min.x||this.max.y<this.min.y}getCenter(e){return this.isEmpty()?e.set(0,0):e.addVectors(this.min,this.max).multiplyScalar(.5)}getSize(e){return this.isEmpty()?e.set(0,0):e.subVectors(this.max,this.min)}expandByPoint(e){return this.min.min(e),this.max.max(e),this}expandByVector(e){return this.min.sub(e),this.max.add(e),this}expandByScalar(e){return this.min.addScalar(-e),this.max.addScalar(e),this}containsPoint(e){return e.x>=this.min.x&&e.x<=this.max.x&&e.y>=this.min.y&&e.y<=this.max.y}containsBox(e){return this.min.x<=e.min.x&&e.max.x<=this.max.x&&this.min.y<=e.min.y&&e.max.y<=this.max.y}getParameter(e,t){return t.set((e.x-this.min.x)/(this.max.x-this.min.x),(e.y-this.min.y)/(this.max.y-this.min.y))}intersectsBox(e){return e.max.x>=this.min.x&&e.min.x<=this.max.x&&e.max.y>=this.min.y&&e.min.y<=this.max.y}clampPoint(e,t){return t.copy(e).clamp(this.min,this.max)}distanceToPoint(e){return this.clampPoint(e,Gc).distanceTo(e)}intersect(e){return this.min.max(e.min),this.max.min(e.max),this.isEmpty()&&this.makeEmpty(),this}union(e){return this.min.min(e.min),this.max.max(e.max),this}translate(e){return this.min.add(e),this.max.add(e),this}equals(e){return e.min.equals(this.min)&&e.max.equals(this.max)}};function Nl(i,e,t,n){let s=Td(n);switch(t){case bl:return i*e;case rs:return i*e/s.components*s.byteLength;case wa:return i*e/s.components*s.byteLength;case oi:return i*e*2/s.components*s.byteLength;case Ta:return i*e*2/s.components*s.byteLength;case Sl:return i*e*3/s.components*s.byteLength;case yn:return i*e*4/s.components*s.byteLength;case Ea:return i*e*4/s.components*s.byteLength;case qs:case js:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*8;case Ys:case Zs:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*16;case Ra:case Ia:return Math.max(i,16)*Math.max(e,8)/4;case Aa:case Ca:return Math.max(i,8)*Math.max(e,8)/2;case Pa:case Da:case Na:case Ua:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*8;case La:case Ks:case za:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*16;case Fa:return Math.floor((i+3)/4)*Math.floor((e+3)/4)*16;case Oa:return Math.floor((i+4)/5)*Math.floor((e+3)/4)*16;case Ba:return Math.floor((i+4)/5)*Math.floor((e+4)/5)*16;case ka:return Math.floor((i+5)/6)*Math.floor((e+4)/5)*16;case Va:return Math.floor((i+5)/6)*Math.floor((e+5)/6)*16;case Ga:return Math.floor((i+7)/8)*Math.floor((e+4)/5)*16;case Ha:return Math.floor((i+7)/8)*Math.floor((e+5)/6)*16;case Wa:return Math.floor((i+7)/8)*Math.floor((e+7)/8)*16;case Xa:return Math.floor((i+9)/10)*Math.floor((e+4)/5)*16;case qa:return Math.floor((i+9)/10)*Math.floor((e+5)/6)*16;case ja:return Math.floor((i+9)/10)*Math.floor((e+7)/8)*16;case Ya:return Math.floor((i+9)/10)*Math.floor((e+9)/10)*16;case Za:return Math.floor((i+11)/12)*Math.floor((e+9)/10)*16;case Ka:return Math.floor((i+11)/12)*Math.floor((e+11)/12)*16;case Ja:case $a:case Qa:return Math.ceil(i/4)*Math.ceil(e/4)*16;case eo:case to:return Math.ceil(i/4)*Math.ceil(e/4)*8;case Js:case no:return Math.ceil(i/4)*Math.ceil(e/4)*16}throw new Error(`Unable to determine texture byte length for ${t} format.`)}function Td(i){switch(i){case Qt:case xl:return{byteLength:1,components:1};case ss:case _l:case vn:return{byteLength:2,components:1};case Sa:case Ma:return{byteLength:2,components:4};case en:case ba:case Wt:return{byteLength:4,components:1};case vl:case yl:return{byteLength:4,components:3}}throw new Error(`THREE.TextureUtils: Unknown texture type ${i}.`)}typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("register",{detail:{revision:"188"}}));typeof window<"u"&&(window.__THREE__?Ue("WARNING: Multiple instances of Three.js being imported."):window.__THREE__="188");/**
 * @license
 * Copyright 2010-2026 Three.js Authors
 * SPDX-License-Identifier: MIT
 */function Ku(){let i=null,e=!1,t=null,n=null;function s(r,a){n=i.requestAnimationFrame(s),t(r,a)}return{start:function(){e!==!0&&t!==null&&i!==null&&(n=i.requestAnimationFrame(s),e=!0)},stop:function(){i!==null&&i.cancelAnimationFrame(n),e=!1},setAnimationLoop:function(r){t=r},setContext:function(r){i=r}}}function Ad(i){let e=new WeakMap;function t(l,c){let u=l.array,d=l.usage,h=u.byteLength,f=i.createBuffer();i.bindBuffer(c,f),i.bufferData(c,u,d),l.onUploadCallback();let x;if(u instanceof Float32Array)x=i.FLOAT;else if(typeof Float16Array<"u"&&u instanceof Float16Array)x=i.HALF_FLOAT;else if(u instanceof Uint16Array)x=i.UNSIGNED_SHORT;else if(u instanceof Int16Array)x=i.SHORT;else if(u instanceof Uint32Array)x=i.UNSIGNED_INT;else if(u instanceof Int32Array)x=i.INT;else if(u instanceof Int8Array)x=i.BYTE;else if(u instanceof Uint8Array)x=i.UNSIGNED_BYTE;else if(u instanceof Uint8ClampedArray)x=i.UNSIGNED_BYTE;else throw new Error("THREE.WebGLAttributes: Unsupported buffer data format: "+u);return{buffer:f,type:x,bytesPerElement:u.BYTES_PER_ELEMENT,version:l.version,size:h}}function n(l,c,u){let d=c.array,h=c.updateRanges;if(i.bindBuffer(u,l),h.length===0)i.bufferSubData(u,0,d);else{h.sort(s);let f=0;for(let x=1;x<h.length;x++){let y=h[f],p=h[x];p.start<=y.start+y.count+1?y.count=Math.max(y.count,p.start+p.count-y.start):(++f,h[f]=p)}h.length=f+1;for(let x=0,y=h.length;x<y;x++){let p=h[x];i.bufferSubData(u,p.start*d.BYTES_PER_ELEMENT,d,p.start,p.count)}c.clearUpdateRanges()}c.onUploadCallback()}function s(l,c){return l.start-c.start}function r(l){return l.isInterleavedBufferAttribute&&(l=l.data),e.get(l)}function a(l){l.isInterleavedBufferAttribute&&(l=l.data);let c=e.get(l);c&&(i.deleteBuffer(c.buffer),e.delete(l))}function o(l,c){if(l.isInterleavedBufferAttribute&&(l=l.data),l.isGLBufferAttribute){let d=e.get(l);(!d||d.version<l.version)&&e.set(l,{buffer:l.buffer,type:l.type,bytesPerElement:l.elementSize,version:l.version});return}let u=e.get(l);if(u===void 0)e.set(l,t(l,c));else if(u.version<l.version){if(u.size!==l.array.byteLength)throw new Error("THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.");n(u.buffer,l,c),u.version=l.version}}return{get:r,remove:a,update:o}}var Rd=`#ifdef USE_ALPHAHASH
	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;
#endif`,Cd=`#ifdef USE_ALPHAHASH
	const float ALPHA_HASH_SCALE = 0.05;
	float hash2D( vec2 value ) {
		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );
	}
	float hash3D( vec3 value ) {
		return hash2D( vec2( hash2D( value.xy ), value.z ) );
	}
	float getAlphaHashThreshold( vec3 position ) {
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);
		float lerpFactor = fract( log2( pixScale ) );
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;
		return clamp( threshold , 1.0e-6, 1.0 );
	}
#endif`,Id=`#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
#endif`,Pd=`#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,Dd=`#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif`,Ld=`#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif`,Nd=`#ifdef USE_AOMAP
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	#if defined( STANDARD )
		reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion( ambientOcclusion, material.diffuseContribution );
	#else
		reflectedLight.indirectDiffuse *= ambientOcclusion;
	#endif
	#if defined( USE_CLEARCOAT ) 
		clearcoatSpecularIndirect *= computeSpecularOcclusion( saturate( dot( geometryClearcoatNormal, geometryViewDir ) ), ambientOcclusion, material.clearcoatRoughness );
	#endif
	#if defined( USE_SHEEN ) 
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		float specularOcclusion = computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
		reflectedLight.indirectSpecular *= computeMultiBounceOcclusion( specularOcclusion, material.specularColorBlended );
	#endif
#endif`,Ud=`#ifdef USE_AOMAP
	uniform sampler2D aoMap;
	uniform float aoMapIntensity;
#endif`,zd=`#ifdef USE_BATCHING
	#if ! defined( GL_ANGLE_multi_draw )
	#define gl_DrawID _gl_DrawID
	uniform int _gl_DrawID;
	#endif
	uniform highp sampler2D batchingTexture;
	uniform highp usampler2D batchingIdTexture;
	mat4 getBatchingMatrix( const in float i ) {
		int size = textureSize( batchingTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
	float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x;
		int x = i % size;
		int y = i / size;
		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );
	}
#endif
#ifdef USE_BATCHING_COLOR
	uniform sampler2D batchingColorTexture;
	vec4 getBatchingColor( const in float i ) {
		int size = textureSize( batchingColorTexture, 0 ).x;
		int j = int( i );
		int x = j % size;
		int y = j / size;
		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 );
	}
#endif`,Fd=`#ifdef USE_BATCHING
	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );
#endif`,Od=`vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif`,Bd=`vec3 objectNormal = vec3( normal );
#ifdef USE_TANGENT
	vec3 objectTangent = vec3( tangent.xyz );
#endif`,kd=`float G_BlinnPhong_Implicit( ) {
	return 0.25;
}
float D_BlinnPhong( const in float shininess, const in float dotNH ) {
	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );
}
vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( specularColor, 1.0, dotVH );
	float G = G_BlinnPhong_Implicit( );
	float D = D_BlinnPhong( shininess, dotNH );
	return F * ( G * D );
} // validated`,Vd=`#ifdef USE_IRIDESCENCE
	const mat3 XYZ_TO_REC709 = mat3(
		 3.2404542, -0.9692660,  0.0556434,
		-1.5371385,  1.8760108, -0.2040259,
		-0.4985314,  0.0415560,  1.0572252
	);
	vec3 Fresnel0ToIor( vec3 fresnel0 ) {
		vec3 sqrtF0 = sqrt( fresnel0 );
		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );
	}
	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );
	}
	float IorToFresnel0( float transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));
	}
	vec3 evalSensitivity( float OPD, vec3 shift ) {
		float phase = 2.0 * PI * OPD * 1.0e-9;
		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );
		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );
		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );
		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );
		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );
		xyz /= 1.0685e-7;
		vec3 rgb = XYZ_TO_REC709 * xyz;
		return rgb;
	}
	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {
		vec3 I;
		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );
		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );
		float cosTheta2Sq = 1.0 - sinTheta2Sq;
		if ( cosTheta2Sq < 0.0 ) {
			return vec3( 1.0 );
		}
		float cosTheta2 = sqrt( cosTheta2Sq );
		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );
		float R12 = F_Schlick( R0, 1.0, cosTheta1 );
		float T121 = 1.0 - R12;
		float phi12 = 0.0;
		if ( iridescenceIOR < outsideIOR ) phi12 = PI;
		float phi21 = PI - phi12;
		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );
		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );
		vec3 phi23 = vec3( 0.0 );
		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;
		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;
		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;
		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;
		vec3 phi = vec3( phi21 ) + phi23;
		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );
		vec3 r123 = sqrt( R123 );
		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );
		vec3 C0 = R12 + Rs;
		I = C0;
		vec3 Cm = Rs - T121;
		for ( int m = 1; m <= 2; ++ m ) {
			Cm *= r123;
			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );
			I += Cm * Sm;
		}
		return max( I, vec3( 0.0 ) );
	}
#endif`,Gd=`#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,Hd=`#if NUM_CLIPPING_PLANES > 0
	vec4 plane;
	#ifdef ALPHA_TO_COVERAGE
		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
			distanceGradient = fwidth( distanceToPlane ) / 2.0;
			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			if ( clipOpacity == 0.0 ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			float unionClipOpacity = 1.0;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
				distanceGradient = fwidth( distanceToPlane ) / 2.0;
				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			}
			#pragma unroll_loop_end
			clipOpacity *= 1.0 - unionClipOpacity;
		#endif
		diffuseColor.a *= clipOpacity;
		if ( diffuseColor.a == 0.0 ) discard;
	#else
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			bool clipped = true;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;
			}
			#pragma unroll_loop_end
			if ( clipped ) discard;
		#endif
	#endif
#endif`,Wd=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];
#endif`,Xd=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
#endif`,qd=`#if NUM_CLIPPING_PLANES > 0
	vClipPosition = - mvPosition.xyz;
#endif`,jd=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	diffuseColor *= vColor;
#endif`,Yd=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#endif`,Zd=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	varying vec4 vColor;
#endif`,Kd=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	vColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR_ALPHA
	vColor *= color;
#elif defined( USE_COLOR )
	vColor.rgb *= color;
#endif
#ifdef USE_INSTANCING_COLOR
	vColor.rgb *= instanceColor.rgb;
#endif
#ifdef USE_BATCHING_COLOR
	vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );
#endif`,Jd=`#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )
float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }
highp float rand( const in vec2 uv ) {
	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );
	return fract( sin( sn ) * c );
}
#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif
struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};
struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};
#ifdef USE_ALPHAHASH
	varying vec3 vPosition;
#endif
vec3 transformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );
}
#define inverseTransformDirection transformDirectionByInverseViewMatrix
vec3 transformNormalByInverseViewMatrix( in vec3 normal, in mat4 viewMatrix ) {
	return normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
}
vec3 transformDirectionByInverseViewMatrix( in vec3 dir, in mat4 viewMatrix ) {
	return normalize( ( vec4( dir, 0.0 ) * viewMatrix ).xyz );
}
bool isPerspectiveMatrix( mat4 m ) {
	return m[ 2 ][ 3 ] == - 1.0;
}
vec2 equirectUv( in vec3 dir ) {
	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;
	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;
	return vec2( u, v );
}
vec3 BRDF_Lambert( const in vec3 diffuseColor ) {
	return RECIPROCAL_PI * diffuseColor;
}
vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
}
float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
} // validated`,$d=`vec3 transformedNormal = objectNormal;
#ifdef USE_TANGENT
	vec3 transformedTangent = objectTangent;
#endif
#ifdef USE_BATCHING
	mat3 bm = mat3( batchingMatrix );
	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );
	transformedNormal = bm * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = bm * transformedTangent;
	#endif
#endif
#ifdef USE_INSTANCING
	mat3 im = mat3( instanceMatrix );
	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );
	transformedNormal = im * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = im * transformedTangent;
	#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
	transformedNormal = - transformedNormal;
#endif
#ifdef USE_TANGENT
	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;
#endif`,Qd=`#ifdef USE_DISPLACEMENTMAP
	uniform sampler2D displacementMap;
	uniform float displacementScale;
	uniform float displacementBias;
#endif`,ef=`#ifdef USE_DISPLACEMENTMAP
	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );
#endif`,tf=`#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE
		emissiveColor = sRGBTransferEOTF( emissiveColor );
	#endif
	totalEmissiveRadiance *= emissiveColor.rgb;
#endif`,nf=`#ifdef USE_EMISSIVEMAP
	uniform sampler2D emissiveMap;
#endif`,sf="gl_FragColor = linearToOutputTexel( gl_FragColor );",rf=`vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}
vec4 sRGBTransferEOTF( in vec4 value ) {
	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );
}
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,af=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vec3 cameraToFrag;
		if ( isOrthographic ) {
			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToFrag = normalize( vWorldPosition - cameraPosition );
		}
		vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vec3 reflectVec = reflect( cameraToFrag, worldNormal );
		#else
			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );
		#endif
	#else
		vec3 reflectVec = vReflect;
	#endif
	#ifdef ENVMAP_TYPE_CUBE
		vec4 envColor = textureCube( envMap, envMapRotation * reflectVec );
		#ifdef ENVMAP_BLENDING_MULTIPLY
			outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );
		#elif defined( ENVMAP_BLENDING_MIX )
			outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );
		#elif defined( ENVMAP_BLENDING_ADD )
			outgoingLight += envColor.xyz * specularStrength * reflectivity;
		#endif
	#endif
#endif`,of=`#ifdef USE_ENVMAP
	uniform float envMapIntensity;
	uniform mat3 envMapRotation;
	uniform samplerCube envMap;
	#ifdef ENVMAP_TYPE_PMREM
		float roughnessToMip( const in float roughness ) {
			float r = clamp( roughness, 0.0, 1.0 );
			return ENVMAP_MAX_LOD * r * ( 2.0 - r );
		}
	#endif
#endif`,lf=`#ifdef USE_ENVMAP
	uniform float reflectivity;
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif
#endif`,cf=`#ifdef USE_ENVMAP
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		
		varying vec3 vWorldPosition;
	#else
		varying vec3 vReflect;
		uniform float refractionRatio;
	#endif
#endif`,uf=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vWorldPosition = worldPosition.xyz;
	#else
		vec3 cameraToVertex;
		if ( isOrthographic ) {
			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );
		}
		vec3 worldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vReflect = reflect( cameraToVertex, worldNormal );
		#else
			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );
		#endif
	#endif
#endif`,hf=`#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
#endif`,df=`#ifdef USE_FOG
	varying float vFogDepth;
#endif`,ff=`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`,pf=`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`,mf=`#ifdef USE_GRADIENTMAP
	uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
	float dotNL = dot( normal, lightDirection );
	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
	#ifdef USE_GRADIENTMAP
		return vec3( textureLod( gradientMap, coord, 0.0 ).r );
	#else
		vec2 fw = fwidth( coord ) * 0.5;
		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );
	#endif
}`,gf=`#ifdef USE_LIGHTMAP
	uniform sampler2D lightMap;
	uniform float lightMapIntensity;
#endif`,xf=`LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;`,_f=`varying vec3 vViewPosition;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert`,vf=`uniform bool receiveShadow;
uniform vec3 ambientLightColor;
vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {
	vec3 irradiance = ambientLightColor;
	return irradiance;
}
float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
	if ( cutoffDistance > 0.0 ) {
		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
	}
	return distanceFalloff;
}
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
	return smoothstep( coneCosine, penumbraCosine, angleCosine );
}
#if NUM_SUN_LIGHTS > 0
	struct SunLight {
		vec3 direction;
		vec3 color;
	};
	uniform SunLight sunLights[ NUM_SUN_LIGHTS ];
	void getSunLightInfo( const in SunLight sunLight, out IncidentLight light ) {
		light.color = sunLight.color;
		light.direction = sunLight.direction;
		light.visible = true;
	}
#endif
#if NUM_DIR_LIGHTS > 0
	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};
	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;
	}
#endif
#if NUM_POINT_LIGHTS > 0
	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};
	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );
		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );
	}
#endif
#if NUM_SPOT_LIGHTS > 0
	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};
	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = spotLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float angleCos = dot( light.direction, spotLight.direction );
		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );
		if ( spotAttenuation > 0.0 ) {
			float lightDistance = length( lVector );
			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );
		} else {
			light.color = vec3( 0.0 );
			light.visible = false;
		}
	}
#endif
#if NUM_RECT_AREA_LIGHTS > 0
	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};
	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;
	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];
#endif
#if NUM_HEMI_LIGHTS > 0
	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};
	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];
	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {
		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;
		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );
		return irradiance;
	}
	vec3 getHemisphereLightRadiance( const in HemisphereLight hemiLight, const in vec3 radianceVec, const in float roughness ) {
		float alpha = pow2( roughness );
		float t = 2.0 * alpha / ( 1.0 + alpha );
		float dotRL = dot( radianceVec, hemiLight.direction );
		float pixelHalfWidth = 0.5 * length( vec2( dFdx( dotRL ), dFdy( dotRL ) ) );
		float lobeWidth2 = pow2( t ) * ( 1.0 - pow2( dotRL ) );
		float upper = sqrt( pow2( dotRL + pixelHalfWidth ) + lobeWidth2 );
		float lower = sqrt( pow2( dotRL - pixelHalfWidth ) + lobeWidth2 );
		float hemiSpecularWeight = saturate( dotRL / max( upper + lower, 2e-4 ) + 0.5 );
		return mix( hemiLight.groundColor, hemiLight.skyColor, hemiSpecularWeight ) * RECIPROCAL_PI;
	}
#endif
vec3 getIndirectLightRadiance( const in vec3 lookupVec, const in vec3 lookupNormal, const in float roughness ) {
	vec3 radiance = getAmbientLightIrradiance( ambientLightColor ) * RECIPROCAL_PI;
	#if ( NUM_HEMI_LIGHTS > 0 )
		vec3 radianceVec = normalize( mix( lookupVec, lookupNormal, pow4( roughness ) ) );
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			radiance += getHemisphereLightRadiance( hemisphereLights[ i ], radianceVec, roughness );
		}
		#pragma unroll_loop_end
	#endif
	return radiance;
}
#include <lightprobes_pars_fragment>`,yf=`#ifdef USE_ANISOTROPY
	vec3 getAnisotropyBentNormal( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
		vec3 bentNormal = cross( bitangent, viewDir );
		bentNormal = normalize( cross( bentNormal, bitangent ) );
		return normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
	}
#endif
#ifdef USE_ENVMAP
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_PMREM
			vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
			vec4 envMapColor = textureLod( envMap, envMapRotation * worldNormal, ENVMAP_MAX_LOD );
			return PI * envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#ifdef ENVMAP_TYPE_PMREM
			vec3 reflectVec = reflect( - viewDir, normal );
			reflectVec = normalize( mix( reflectVec, normal, pow4( roughness ) ) );
			reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
			vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );
			return envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	#ifdef USE_RETROREFLECTION
		vec3 getIBLRetroRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
			#ifdef ENVMAP_TYPE_PMREM
				vec3 retroVec = normalize( mix( viewDir, normal, pow4( roughness ) ) );
				retroVec = transformDirectionByInverseViewMatrix( retroVec, viewMatrix );
				vec4 envMapColor = textureLod( envMap, envMapRotation * retroVec, roughnessToMip( roughness ) );
				return envMapColor.rgb * envMapIntensity;
			#else
				return vec3( 0.0 );
			#endif
		}
	#endif
	#ifdef USE_ANISOTROPY
		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
			#ifdef ENVMAP_TYPE_PMREM
				return getIBLRadiance( viewDir, getAnisotropyBentNormal( viewDir, normal, roughness, bitangent, anisotropy ), roughness );
			#else
				return vec3( 0.0 );
			#endif
		}
		#ifdef USE_RETROREFLECTION
			vec3 getIBLAnisotropyRetroRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
				#ifdef ENVMAP_TYPE_PMREM
					return getIBLRetroRadiance( viewDir, getAnisotropyBentNormal( viewDir, normal, roughness, bitangent, anisotropy ), roughness );
				#else
					return vec3( 0.0 );
				#endif
			}
		#endif
	#endif
#endif`,bf=`ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;`,Sf=`varying vec3 vViewPosition;
struct ToonMaterial {
	vec3 diffuseColor;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Toon
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon`,Mf=`BlinnPhongMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularColor = specular;
material.specularShininess = shininess;
material.specularStrength = specularStrength;`,wf=`varying vec3 vViewPosition;
struct BlinnPhongMaterial {
	vec3 diffuseColor;
	vec3 specularColor;
	float specularShininess;
	float specularStrength;
};
void RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;
}
void RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_BlinnPhong
#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong`,Tf=`PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.diffuseContribution = diffuseColor.rgb * ( 1.0 - metalnessFactor );
material.metalness = metalnessFactor;
vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );
material.roughness = max( roughnessFactor, 0.045 );
material.roughness += geometryRoughness;
material.roughness = min( material.roughness, 1.0 );
#ifdef USE_DIFFUSE_ROUGHNESS
	float diffuseRoughnessFactor = diffuseRoughness;
	#ifdef USE_DIFFUSE_ROUGHNESSMAP
		diffuseRoughnessFactor *= texture2D( diffuseRoughnessMap, vDiffuseRoughnessMapUv ).r;
	#endif
	material.diffuseRoughness = saturate( diffuseRoughnessFactor );
#endif
#ifdef IOR
	material.ior = ior;
	#ifdef USE_SPECULAR
		float specularIntensityFactor = specularIntensity;
		vec3 specularColorFactor = specularColor;
		#ifdef USE_SPECULAR_COLORMAP
			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;
		#endif
		#ifdef USE_SPECULAR_INTENSITYMAP
			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;
		#endif
		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );
	#else
		float specularIntensityFactor = 1.0;
		vec3 specularColorFactor = vec3( 1.0 );
		material.specularF90 = 1.0;
	#endif
	material.specularColor = min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor;
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
#else
	material.specularColor = vec3( 0.04 );
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
	material.specularF90 = 1.0;
#endif
#ifdef USE_CLEARCOAT
	material.clearcoat = clearcoat;
	material.clearcoatRoughness = clearcoatRoughness;
	material.clearcoatF0 = vec3( 0.04 );
	material.clearcoatF90 = 1.0;
	#ifdef USE_CLEARCOATMAP
		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;
	#endif
	#ifdef USE_CLEARCOAT_ROUGHNESSMAP
		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;
	#endif
	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.045 );
	material.clearcoatRoughness += geometryRoughness;
	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#endif
#ifdef USE_DISPERSION
	material.dispersion = dispersion;
#endif
#ifdef USE_RETROREFLECTION
	material.retroreflectivity = retroreflectivity;
#endif
#ifdef USE_IRIDESCENCE
	material.iridescence = iridescence;
	material.iridescenceIOR = iridescenceIOR;
	#ifdef USE_IRIDESCENCEMAP
		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;
	#endif
	#ifdef USE_IRIDESCENCE_THICKNESSMAP
		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;
	#else
		material.iridescenceThickness = iridescenceThicknessMaximum;
	#endif
#endif
#ifdef USE_SHEEN
	material.sheenColor = sheenColor;
	#ifdef USE_SHEEN_COLORMAP
		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;
	#endif
	material.sheenRoughness = clamp( sheenRoughness, 0.0001, 1.0 );
	#ifdef USE_SHEEN_ROUGHNESSMAP
		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;
	#endif
#endif
#ifdef USE_ANISOTROPY
	#ifdef USE_ANISOTROPYMAP
		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );
		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;
		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;
	#else
		vec2 anisotropyV = anisotropyVector;
	#endif
	material.anisotropy = length( anisotropyV );
	if( material.anisotropy == 0.0 ) {
		anisotropyV = vec2( 1.0, 0.0 );
	} else {
		anisotropyV /= material.anisotropy;
		material.anisotropy = saturate( material.anisotropy );
	}
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;
	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;
#endif`,Ef=`uniform sampler2D dfgLUT;
struct PhysicalMaterial {
	vec3 diffuseColor;
	vec3 diffuseContribution;
	vec3 specularColor;
	vec3 specularColorBlended;
	float roughness;
	float metalness;
	float specularF90;
	float dispersion;
	vec2 dfg;
	vec3 multiScatteringCompensation;
	#ifdef USE_DIFFUSE_ROUGHNESS
		float diffuseRoughness;
	#endif
	#ifdef USE_RETROREFLECTION
		float retroreflectivity;
	#endif
	#ifdef USE_CLEARCOAT
		float clearcoat;
		float clearcoatRoughness;
		vec3 clearcoatF0;
		float clearcoatF90;
	#endif
	#ifdef USE_IRIDESCENCE
		float iridescence;
		float iridescenceIOR;
		float iridescenceThickness;
		vec3 iridescenceFresnel;
		vec3 iridescenceF0Dielectric;
		vec3 iridescenceF0Metallic;
	#endif
	#ifdef USE_SHEEN
		vec3 sheenColor;
		float sheenRoughness;
	#endif
	#ifdef IOR
		float ior;
	#endif
	#ifdef USE_TRANSMISSION
		float transmission;
		float transmissionAlpha;
		float thickness;
		float attenuationDistance;
		vec3 attenuationColor;
	#endif
	#ifdef USE_ANISOTROPY
		float anisotropy;
		float alphaT;
		vec3 anisotropyT;
		vec3 anisotropyB;
	#endif
};
vec3 clearcoatSpecularDirect = vec3( 0.0 );
vec3 clearcoatSpecularIndirect = vec3( 0.0 );
vec3 sheenSpecularDirect = vec3( 0.0 );
vec3 sheenSpecularIndirect = vec3(0.0 );
vec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {
    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );
    float x2 = x * x;
    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );
    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );
}
#ifdef USE_DIFFUSE_ROUGHNESS
	const float EON_EPSILON = 1e-7;
	float FON_DirectionalAlbedo( const in float mu, const in float roughness, const in float A ) {
		float muComp = 1.0 - mu;
		float gOverPi = muComp * ( 0.0571085289 + muComp * ( 0.491881867 + muComp * ( - 0.332181442 + muComp * 0.0714429953 ) ) );
		return A * ( 1.0 + roughness * gOverPi );
	}
	vec3 BRDF_EON( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 diffuseColor, const in float roughness ) {
		vec3 rho = saturate( diffuseColor );
		if ( roughness <= EON_EPSILON ) return BRDF_Lambert( rho );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float s = dot( lightDir, viewDir ) - dotNL * dotNV;
		float sOverT = ( s > 0.0 ) ? s / max( max( dotNL, dotNV ), EON_EPSILON ) : s;
		float A = 1.0 / ( 1.0 + ( 0.5 - 2.0 / ( 3.0 * PI ) ) * roughness );
		vec3 singleScatter = rho * RECIPROCAL_PI * A * ( 1.0 + roughness * sOverT );
		float averageAlbedo = A * ( 1.0 + ( 2.0 / 3.0 - 28.0 / ( 15.0 * PI ) ) * roughness );
		float albedoV = FON_DirectionalAlbedo( dotNV, roughness, A );
		float albedoL = FON_DirectionalAlbedo( dotNL, roughness, A );
		vec3 rhoMultiScatter = rho * rho * averageAlbedo / max( vec3( EON_EPSILON ), vec3( 1.0 ) - rho * ( 1.0 - averageAlbedo ) );
		vec3 multiScatter = rhoMultiScatter * RECIPROCAL_PI
			* max( EON_EPSILON, 1.0 - albedoV )
			* max( EON_EPSILON, 1.0 - albedoL )
			/ max( EON_EPSILON, 1.0 - averageAlbedo );
		return singleScatter + multiScatter;
	}
	vec3 EON_DirectionalAlbedo( const in vec3 diffuseColor, const in float roughness, const in float dotNV ) {
		vec3 rho = saturate( diffuseColor );
		if ( roughness <= EON_EPSILON ) return rho;
		float A = 1.0 / ( 1.0 + ( 0.5 - 2.0 / ( 3.0 * PI ) ) * roughness );
		float directionalAlbedo = FON_DirectionalAlbedo( dotNV, roughness, A );
		float averageAlbedo = A * ( 1.0 + ( 2.0 / 3.0 - 28.0 / ( 15.0 * PI ) ) * roughness );
		vec3 rhoMultiScatter = rho * rho * averageAlbedo / max( vec3( EON_EPSILON ), vec3( 1.0 ) - rho * ( 1.0 - averageAlbedo ) );
		return rho * directionalAlbedo + rhoMultiScatter * ( 1.0 - directionalAlbedo );
	}
#endif
float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
	float a2 = pow2( alpha );
	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
	return 0.5 / max( gv + gl, EPSILON );
}
float D_GGX( const in float alpha, const in float dotNH ) {
	float a2 = pow2( alpha );
	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
	return RECIPROCAL_PI * a2 / pow2( denom );
}
#ifdef USE_ANISOTROPY
	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {
		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );
		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );
		return 0.5 / max( gv + gl, EPSILON );
	}
	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {
		float a2 = alphaT * alphaB;
		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );
		highp float v2 = dot( v, v );
		float w2 = a2 / v2;
		return RECIPROCAL_PI * a2 * pow2 ( w2 );
	}
#endif
#ifdef USE_CLEARCOAT
	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {
		vec3 f0 = material.clearcoatF0;
		float f90 = material.clearcoatF90;
		float roughness = max( material.clearcoatRoughness, 0.045 );
		float alpha = pow2( roughness );
		vec3 halfDir = normalize( lightDir + viewDir );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float dotNH = saturate( dot( normal, halfDir ) );
		float dotVH = saturate( dot( viewDir, halfDir ) );
		vec3 F = F_Schlick( f0, f90, dotVH );
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
		return F * ( V * D );
	}
#endif
vec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {
	vec3 f0 = material.specularColorBlended;
	float f90 = material.specularF90;
	float roughness = max( material.roughness, 0.045 );
	float alpha = pow2( roughness );
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( f0, f90, dotVH );
	#ifdef USE_IRIDESCENCE
		F = mix( F, material.iridescenceFresnel, material.iridescence );
	#endif
	#ifdef USE_ANISOTROPY
		float dotTL = dot( material.anisotropyT, lightDir );
		float dotTV = dot( material.anisotropyT, viewDir );
		float dotTH = dot( material.anisotropyT, halfDir );
		float dotBL = dot( material.anisotropyB, lightDir );
		float dotBV = dot( material.anisotropyB, viewDir );
		float dotBH = dot( material.anisotropyB, halfDir );
		float alphaT = max( material.alphaT, alpha );
		float V = V_GGX_SmithCorrelated_Anisotropic( alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );
		float D = D_GGX_Anisotropic( alphaT, alpha, dotNH, dotTH, dotBH );
	#else
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
	#endif
	return F * ( V * D );
}
vec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {
	const float LUT_SIZE = 64.0;
	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;
	const float LUT_BIAS = 0.5 / LUT_SIZE;
	float dotNV = saturate( dot( N, V ) );
	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );
	uv = uv * LUT_SCALE + LUT_BIAS;
	return uv;
}
float LTC_ClippedSphereFormFactor( const in vec3 f ) {
	float l = length( f );
	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );
}
vec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {
	float x = dot( v1, v2 );
	float y = abs( x );
	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
	float b = 3.4175940 + ( 4.1616724 + y ) * y;
	float v = a / b;
	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
	return cross( v1, v2 ) * theta_sintheta;
}
vec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {
	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];
	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];
	vec3 lightNormal = cross( v1, v2 );
	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );
	vec3 T1, T2;
	T1 = normalize( V - N * dot( V, N ) );
	T2 = - cross( N, T1 );
	mat3 mat = mInv * transpose( mat3( T1, T2, N ) );
	vec3 coords[ 4 ];
	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );
	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );
	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );
	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );
	coords[ 0 ] = normalize( coords[ 0 ] );
	coords[ 1 ] = normalize( coords[ 1 ] );
	coords[ 2 ] = normalize( coords[ 2 ] );
	coords[ 3 ] = normalize( coords[ 3 ] );
	vec3 vectorFormFactor = vec3( 0.0 );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );
	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );
	return vec3( result );
}
#if defined( USE_SHEEN )
float D_Charlie( float roughness, float dotNH ) {
	float alpha = pow2( roughness );
	float invAlpha = 1.0 / alpha;
	float cos2h = dotNH * dotNH;
	float sin2h = max( 1.0 - cos2h, 0.0078125 );
	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float V_Neubelt( float dotNV, float dotNL ) {
	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );
}
vec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float D = D_Charlie( sheenRoughness, dotNH );
	float V = V_Neubelt( dotNV, dotNL );
	return sheenColor * ( D * V );
}
#endif
float IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	float r2 = roughness * roughness;
	float rInv = 1.0 / ( roughness + 0.1 );
	float a = -1.9362 + 1.0678 * roughness + 0.4573 * r2 - 0.8469 * rInv;
	float b = -0.6014 + 0.5538 * roughness - 0.4670 * r2 - 0.1255 * rInv;
	float DG = exp( a * dotNV + b );
	return saturate( DG );
}
vec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	vec2 fab = textureLod( dfgLUT, vec2( roughness, dotNV ), 0.0 ).rg;
	return specularColor * fab.x + specularF90 * fab.y;
}
#ifdef USE_IRIDESCENCE
void computeMultiscatteringIridescence( const in vec2 fab, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, inout vec3 singleScatter, inout vec3 multiScatter ) {
#else
void computeMultiscattering( const in vec2 fab, const in vec3 specularColor, const in float specularF90, inout vec3 singleScatter, inout vec3 multiScatter ) {
#endif
	#ifdef USE_IRIDESCENCE
		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );
	#else
		vec3 Fr = specularColor;
	#endif
	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;
	float Ess = fab.x + fab.y;
	float Ems = 1.0 - Ess;
	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );
	singleScatter += FssEss;
	multiScatter += Fms * Ems;
}
#if NUM_RECT_AREA_LIGHTS > 0
	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
		vec3 normal = geometryNormal;
		vec3 viewDir = geometryViewDir;
		vec3 position = geometryPosition;
		vec3 lightPos = rectAreaLight.position;
		vec3 halfWidth = rectAreaLight.halfWidth;
		vec3 halfHeight = rectAreaLight.halfHeight;
		vec3 lightColor = rectAreaLight.color;
		float roughness = material.roughness;
		vec3 rectCoords[ 4 ];
		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;
		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;
		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;
		vec2 uv = LTC_Uv( normal, viewDir, roughness );
		vec4 t1 = textureLod( ltc_1, uv, 0.0 );
		vec4 t2 = textureLod( ltc_2, uv, 0.0 );
		mat3 mInv = mat3(
			vec3( t1.x, 0, t1.y ),
			vec3(    0, 1,    0 ),
			vec3( t1.z, 0, t1.w )
		);
		vec3 fresnel = ( material.specularColorBlended * t2.x + ( material.specularF90 - material.specularColorBlended ) * t2.y );
		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );
		reflectedLight.directDiffuse += lightColor * material.diffuseContribution * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );
		#ifdef USE_CLEARCOAT
			vec3 Ncc = geometryClearcoatNormal;
			vec2 uvClearcoat = LTC_Uv( Ncc, viewDir, material.clearcoatRoughness );
			vec4 t1Clearcoat = textureLod( ltc_1, uvClearcoat, 0.0 );
			vec4 t2Clearcoat = textureLod( ltc_2, uvClearcoat, 0.0 );
			mat3 mInvClearcoat = mat3(
				vec3( t1Clearcoat.x, 0, t1Clearcoat.y ),
				vec3(             0, 1,             0 ),
				vec3( t1Clearcoat.z, 0, t1Clearcoat.w )
			);
			vec3 fresnelClearcoat = material.clearcoatF0 * t2Clearcoat.x + ( material.clearcoatF90 - material.clearcoatF0 ) * t2Clearcoat.y;
			clearcoatSpecularDirect += lightColor * fresnelClearcoat * LTC_Evaluate( Ncc, viewDir, position, mInvClearcoat, rectCoords );
		#endif
	}
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef USE_CLEARCOAT
		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );
		vec3 ccIrradiance = dotNLcc * directLight.color;
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
	#endif
	#ifdef USE_SHEEN
 
 		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
 
 		float sheenAlbedoV = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
 		float sheenAlbedoL = IBLSheenBRDF( geometryNormal, directLight.direction, material.sheenRoughness );
 
 		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * max( sheenAlbedoV, sheenAlbedoL );
 
 		irradiance *= sheenEnergyComp;
 
 	#endif
	vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
	#ifdef USE_RETROREFLECTION
		vec3 retroViewDir = reflect( - geometryViewDir, geometryNormal );
		vec3 retroSpecularBRDF = BRDF_GGX( directLight.direction, retroViewDir, geometryNormal, material );
		specularBRDF = mix( specularBRDF, retroSpecularBRDF, saturate( material.retroreflectivity ) );
	#endif
	reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;
	vec3 halfDir = normalize( directLight.direction + geometryViewDir );
	float dotVH = saturate( dot( geometryViewDir, halfDir ) );
	vec3 F = F_Schlick( material.specularColor, material.specularF90, dotVH );
	#ifdef USE_RETROREFLECTION
		vec3 retroHalfDir = normalize( directLight.direction + retroViewDir );
		float dotRetroVH = saturate( dot( retroViewDir, retroHalfDir ) );
		vec3 retroF = F_Schlick( material.specularColor, material.specularF90, dotRetroVH );
		F = mix( F, retroF, saturate( material.retroreflectivity ) );
	#endif
	#ifdef USE_DIFFUSE_ROUGHNESS
		vec3 diffuseBRDF = BRDF_EON( directLight.direction, geometryViewDir, geometryNormal, material.diffuseColor, material.diffuseRoughness ) * ( 1.0 - material.metalness );
	#else
		vec3 diffuseBRDF = BRDF_Lambert( material.diffuseContribution );
	#endif
	reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 singleScattering = vec3( 0.0 );
	vec3 multiScattering = vec3( 0.0 );
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( material.dfg, material.specularColor, material.specularF90, material.iridescence, material.iridescenceF0Dielectric, singleScattering, multiScattering );
	#else
		computeMultiscattering( material.dfg, material.specularColor, material.specularF90, singleScattering, multiScattering );
	#endif
	#ifdef USE_DIFFUSE_ROUGHNESS
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		vec3 diffuseAlbedo = EON_DirectionalAlbedo( material.diffuseColor, material.diffuseRoughness, dotNV ) * ( 1.0 - material.metalness );
		vec3 diffuse = irradiance * RECIPROCAL_PI * diffuseAlbedo * ( 1.0 - singleScattering - multiScattering );
	#else
		vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );
	#endif
	#ifdef USE_SHEEN
		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
		sheenSpecularIndirect += irradiance * material.sheenColor * sheenAlbedo * RECIPROCAL_PI;
		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;
		diffuse *= sheenEnergyComp;
	#endif
	reflectedLight.indirectDiffuse += diffuse;
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
	#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
	#endif
	vec3 singleScatteringDielectric = vec3( 0.0 );
	vec3 multiScatteringDielectric = vec3( 0.0 );
	vec3 singleScatteringMetallic = vec3( 0.0 );
	vec3 multiScatteringMetallic = vec3( 0.0 );
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( material.dfg, material.specularColor, material.specularF90, material.iridescence, material.iridescenceF0Dielectric, singleScatteringDielectric, multiScatteringDielectric );
		computeMultiscatteringIridescence( material.dfg, material.diffuseColor, material.specularF90, material.iridescence, material.iridescenceF0Metallic, singleScatteringMetallic, multiScatteringMetallic );
	#else
		computeMultiscattering( material.dfg, material.specularColor, material.specularF90, singleScatteringDielectric, multiScatteringDielectric );
		computeMultiscattering( material.dfg, material.diffuseColor, material.specularF90, singleScatteringMetallic, multiScatteringMetallic );
	#endif
	vec3 singleScattering = mix( singleScatteringDielectric, singleScatteringMetallic, material.metalness );
	vec3 multiScattering = mix( multiScatteringDielectric, multiScatteringMetallic, material.metalness );
	vec3 indirectSpecular = radiance * ( singleScattering + multiScattering );
	#ifdef USE_SHEEN
		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;
		indirectSpecular *= sheenEnergyComp;
	#endif
	reflectedLight.indirectSpecular += indirectSpecular;
}
#define RE_Direct				RE_Direct_Physical
#define RE_Direct_RectArea		RE_Direct_RectArea_Physical
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical
#define RE_IndirectSpecular		RE_IndirectSpecular_Physical
float computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {
	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );
}
vec3 computeMultiBounceOcclusion( const in float visibility, const in vec3 albedo ) {
	vec3 a = 2.0404 * albedo - 0.3324;
	vec3 b = - 4.7951 * albedo + 0.6417;
	vec3 c = 2.7552 * albedo + 0.6903;
	return max( vec3( visibility ), ( ( visibility * a + b ) * visibility + c ) * visibility );
}`,Af=`
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		vec3 iridescenceFresnelDielectric = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		vec3 iridescenceFresnelMetallic = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.diffuseColor );
		material.iridescenceFresnel = mix( iridescenceFresnelDielectric, iridescenceFresnelMetallic, material.metalness );
		material.iridescenceF0Dielectric = Schlick_to_F0( iridescenceFresnelDielectric, 1.0, dotNVi );
		material.iridescenceF0Metallic = Schlick_to_F0( iridescenceFresnelMetallic, 1.0, dotNVi );
	}
#endif
#ifdef STANDARD
	float dotNVms = saturate( dot( geometryNormal, geometryViewDir ) );
	material.dfg = textureLod( dfgLUT, vec2( material.roughness, dotNVms ), 0.0 ).rg;
	#if ( NUM_SUN_LIGHTS > 0 || NUM_DIR_LIGHTS > 0 || NUM_POINT_LIGHTS > 0 || NUM_SPOT_LIGHTS > 0 )
		float EssMs = material.dfg.x + material.dfg.y;
		material.multiScatteringCompensation = 1.0 + material.specularColorBlended * ( 1.0 / EssMs - 1.0 );
	#endif
#endif
IncidentLight directLight;
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS ) && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )
	SunLight sunLight;
	#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
	SunLightShadow sunLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHTS; i ++ ) {
		sunLight = sunLights[ i ];
		getSunLightInfo( sunLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SUN_LIGHT_SHADOWS )
		sunLightShadow = sunLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if defined( RE_IndirectDiffuse )
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_LIGHT_PROBE_GRIDS > 0
		vec3 probeWorldPos = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
		vec3 probeWorldNormal = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
		int probeGrid = - 1;
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_LIGHT_PROBE_GRIDS; i ++ ) {
			if ( isInsideLightProbeGrid( probeWorldPos, probeWorldNormal, probesMin[ i ], probesMax[ i ], probesResolution[ i ] ) ) probeGrid = UNROLLED_LOOP_INDEX;
		}
		#pragma unroll_loop_end
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_LIGHT_PROBE_GRIDS; i ++ ) {
			if ( probeGrid == UNROLLED_LOOP_INDEX ) irradiance += getLightProbeGridIrradiance( probesSH[ i ], probesMin[ i ], probesMax[ i ], probesResolution[ i ], probeWorldPos, probeWorldNormal ) * probesIntensity[ i ];
		}
		#pragma unroll_loop_end
	#endif
#endif
#if defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		vec3 radianceNormal = getAnisotropyBentNormal( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		vec3 radianceNormal = geometryNormal;
	#endif
	vec3 radiance = getIndirectLightRadiance( reflect( - geometryViewDir, radianceNormal ), radianceNormal, material.roughness );
	#ifdef USE_RETROREFLECTION
		radiance = mix( radiance, getIndirectLightRadiance( geometryViewDir, radianceNormal, material.roughness ), saturate( material.retroreflectivity ) );
	#endif
	vec3 clearcoatRadiance = vec3( 0.0 );
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIndirectLightRadiance( reflect( - geometryViewDir, geometryClearcoatNormal ), geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,Rf=`#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
		#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG )
			irradiance += getIBLIrradiance( geometryNormal );
		#endif
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		vec3 iblRadiance = getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_RETROREFLECTION
		#ifdef USE_ANISOTROPY
			vec3 retroIBLRadiance = getIBLAnisotropyRetroRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
		#else
			vec3 retroIBLRadiance = getIBLRetroRadiance( geometryViewDir, geometryNormal, material.roughness );
		#endif
		iblRadiance = mix( iblRadiance, retroIBLRadiance, saturate( material.retroreflectivity ) );
	#endif
	radiance += iblRadiance;
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,Cf=`#if defined( RE_IndirectDiffuse )
	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#if defined( RE_IndirectSpecular )
	RE_IndirectSpecular( radiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif`,If=`#if NUM_LIGHT_PROBE_GRIDS > 0
uniform highp sampler3D probesSH[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMin[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMax[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesResolution[ NUM_LIGHT_PROBE_GRIDS ];
uniform float probesIntensity[ NUM_LIGHT_PROBE_GRIDS ];
bool isInsideLightProbeGrid( vec3 worldPos, vec3 worldNormal, vec3 probesMin, vec3 probesMax, vec3 probesResolution ) {
	vec3 spacing = ( probesMax - probesMin ) / probesResolution;
	vec3 samplePos = worldPos + worldNormal * spacing * 0.5 * step( 1.5, probesResolution );
	vec3 margin = spacing * 0.01;
	return all( greaterThanEqual( samplePos, probesMin - margin ) ) && all( lessThanEqual( samplePos, probesMax + margin ) );
}
vec3 getLightProbeGridIrradiance( highp sampler3D probesSH, vec3 probesMin, vec3 probesMax, vec3 probesResolution, vec3 worldPos, vec3 worldNormal ) {
	vec3 res = probesResolution;
	vec3 gridRange = probesMax - probesMin;
	vec3 probeSpacing = gridRange / res;
	vec3 samplePos = worldPos + worldNormal * probeSpacing * 0.5;
	vec3 uvw = clamp( ( samplePos - probesMin ) / gridRange, 0.5 / res, 1.0 - 0.5 / res );
	float nz          = res.z;
	float paddedSlices = nz + 2.0;
	float atlasDepth  = 7.0 * paddedSlices;
	float uvZBase     = uvw.z * nz + 1.0;
	vec4 s0 = textureLod( probesSH, vec3( uvw.xy, ( uvZBase                       ) / atlasDepth ), 0.0 );
	vec4 s1 = textureLod( probesSH, vec3( uvw.xy, ( uvZBase +       paddedSlices   ) / atlasDepth ), 0.0 );
	vec4 s2 = textureLod( probesSH, vec3( uvw.xy, ( uvZBase + 2.0 * paddedSlices   ) / atlasDepth ), 0.0 );
	vec4 s3 = textureLod( probesSH, vec3( uvw.xy, ( uvZBase + 3.0 * paddedSlices   ) / atlasDepth ), 0.0 );
	vec4 s4 = textureLod( probesSH, vec3( uvw.xy, ( uvZBase + 4.0 * paddedSlices   ) / atlasDepth ), 0.0 );
	vec4 s5 = textureLod( probesSH, vec3( uvw.xy, ( uvZBase + 5.0 * paddedSlices   ) / atlasDepth ), 0.0 );
	vec4 s6 = textureLod( probesSH, vec3( uvw.xy, ( uvZBase + 6.0 * paddedSlices   ) / atlasDepth ), 0.0 );
	vec3 c0 = s0.xyz;
	vec3 c1 = vec3( s0.w, s1.xy );
	vec3 c2 = vec3( s1.zw, s2.x );
	vec3 c3 = s2.yzw;
	vec3 c4 = s3.xyz;
	vec3 c5 = vec3( s3.w, s4.xy );
	vec3 c6 = vec3( s4.zw, s5.x );
	vec3 c7 = s5.yzw;
	vec3 c8 = s6.xyz;
	float x = worldNormal.x, y = worldNormal.y, z = worldNormal.z;
	vec3 result = c0 * 0.886227;
	result += c1 * 2.0 * 0.511664 * y;
	result += c2 * 2.0 * 0.511664 * z;
	result += c3 * 2.0 * 0.511664 * x;
	result += c4 * 2.0 * 0.429043 * x * y;
	result += c5 * 2.0 * 0.429043 * y * z;
	result += c6 * ( 0.743125 * z * z - 0.247708 );
	result += c7 * 2.0 * 0.429043 * x * z;
	result += c8 * 0.429043 * ( x * x - y * y );
	return max( result, vec3( 0.0 ) );
}
#endif`,Pf=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
#endif`,Df=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,Lf=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,Nf=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	vFragDepth = 1.0 + gl_Position.w;
	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );
#endif`,Uf=`#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`,zf=`#ifdef USE_MAP
	uniform sampler2D map;
#endif`,Ff=`#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
	#if defined( USE_POINTS_UV )
		vec2 uv = vUv;
	#else
		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;
	#endif
#endif
#ifdef USE_MAP
	diffuseColor *= texture2D( map, uv );
#endif
#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, uv ).g;
#endif`,Of=`#if defined( USE_POINTS_UV )
	varying vec2 vUv;
#else
	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
		uniform mat3 uvTransform;
	#endif
#endif
#ifdef USE_MAP
	uniform sampler2D map;
#endif
#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,Bf=`float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	metalnessFactor *= texelMetalness.b;
#endif`,kf=`#ifdef USE_METALNESSMAP
	uniform sampler2D metalnessMap;
#endif`,Vf=`#ifdef USE_INSTANCING_MORPH
	float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;
	}
#endif`,Gf=`#if defined( USE_MORPHCOLORS )
	#if defined( USE_COLOR_ALPHA )
		vColor *= morphTargetBaseInfluence;
	#elif defined( USE_COLOR )
		vColor.rgb *= morphTargetBaseInfluence;
	#endif
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		#if defined( USE_COLOR_ALPHA )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];
		#elif defined( USE_COLOR )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor.rgb += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];
		#endif
	}
#endif`,Hf=`#ifdef USE_MORPHNORMALS
	objectNormal *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,Wf=`#ifdef USE_MORPHTARGETS
	#ifndef USE_INSTANCING_MORPH
		uniform float morphTargetBaseInfluence;
		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	#endif
	uniform sampler2DArray morphTargetsTexture;
	uniform ivec2 morphTargetsTextureSize;
	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {
		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;
		int y = texelIndex / morphTargetsTextureSize.x;
		int x = texelIndex - y * morphTargetsTextureSize.x;
		ivec3 morphUV = ivec3( x, y, morphTargetIndex );
		return texelFetch( morphTargetsTexture, morphUV, 0 );
	}
#endif`,Xf=`#ifdef USE_MORPHTARGETS
	transformed *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,qf=`float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );
#else
	vec3 normal = normalize( vNormal );
	#ifdef DOUBLE_SIDED
		normal *= faceDirection;
	#endif
#endif
#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )
	#ifdef USE_TANGENT
		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);
	#endif
	#ifdef DOUBLE_SIDED
		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;
	#endif
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	#ifdef USE_TANGENT
		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );
	#endif
	#ifdef DOUBLE_SIDED
		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;
	#endif
#endif
vec3 nonPerturbedNormal = normal;`,jf=`#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#if defined( USE_PACKED_NORMALMAP )
		mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
	#endif
	mapN.xy *= normalScale;
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,Yf=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Zf=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Kf=`#ifndef FLAT_SHADED
	vNormal = normalize( transformedNormal );
	#ifdef USE_TANGENT
		vTangent = normalize( transformedTangent );
		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );
		#ifdef FLIP_SIDED
			vBitangent = - vBitangent;
		#endif
	#endif
#endif`,Jf=`#ifdef USE_NORMALMAP
	uniform sampler2D normalMap;
	uniform vec2 normalScale;
#endif
#ifdef USE_NORMALMAP_OBJECTSPACE
	uniform mat3 normalMatrix;
#endif
#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )
	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {
		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );
		vec3 N = surf_norm;
		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );
		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );
		return mat3( T * scale, B * scale, N );
	}
#endif`,$f=`#ifdef USE_CLEARCOAT
	vec3 clearcoatNormal = nonPerturbedNormal;
#endif`,Qf=`#ifdef USE_CLEARCOAT_NORMALMAP
	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;
	clearcoatNormal = normalize( tbn2 * clearcoatMapN );
#endif`,ep=`#ifdef USE_CLEARCOATMAP
	uniform sampler2D clearcoatMap;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform sampler2D clearcoatNormalMap;
	uniform vec2 clearcoatNormalScale;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform sampler2D clearcoatRoughnessMap;
#endif`,tp=`#ifdef USE_IRIDESCENCEMAP
	uniform sampler2D iridescenceMap;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform sampler2D iridescenceThicknessMap;
#endif`,np=`#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif
#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`,ip=`vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}
vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}
const float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;
const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );
const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );
vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}
vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}
vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}
float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}
float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}
float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}
vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}
vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}
float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	return ( viewZ + near ) / ( near - far );
}
float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	#ifdef USE_REVERSED_DEPTH_BUFFER
	
		return depth * ( far - near ) - far;
	#else
		return depth * ( near - far ) - near;
	#endif
}
float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}
float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	
	#ifdef USE_REVERSED_DEPTH_BUFFER
		return ( near * far ) / ( ( near - far ) * depth - near );
	#else
		return ( near * far ) / ( ( far - near ) * depth - far );
	#endif
}`,sp=`#ifdef PREMULTIPLIED_ALPHA
	gl_FragColor.rgb *= gl_FragColor.a;
#endif`,rp=`vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,ap=`#ifdef DITHERING
	gl_FragColor.rgb = dithering( gl_FragColor.rgb );
#endif`,op=`#ifdef DITHERING
	vec3 dithering( vec3 color ) {
		float grid_position = rand( gl_FragCoord.xy );
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );
		return color + dither_shift_RGB;
	}
#endif`,lp=`float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	roughnessFactor *= texelRoughness.g;
#endif`,cp=`#ifdef USE_ROUGHNESSMAP
	uniform sampler2D roughnessMap;
#endif`,up=`#if NUM_SPOT_LIGHT_COORDS > 0
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#if NUM_SPOT_LIGHT_MAPS > 0
	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
		#define SUN_LIGHT_CASCADES 2
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
		#else
			uniform sampler2D sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
		#endif
		uniform mat4 sunShadowMatrix[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		uniform vec4 sunShadowCascade[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		varying vec4 vSunShadowWorldPosition;
		varying vec3 vSunShadowWorldNormal;
		struct SunLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SunLightShadow sunLightShadows[ NUM_SUN_LIGHT_SHADOWS ];
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		#else
			uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		#endif
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		#else
			uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		#endif
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform samplerCubeShadow pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		#elif defined( SHADOWMAP_TYPE_BASIC )
			uniform samplerCube pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		#endif
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
	#if defined( SHADOWMAP_TYPE_PCF )
		float interleavedGradientNoise( vec2 position ) {
			return fract( 52.9829189 * fract( dot( position, vec2( 0.06711056, 0.00583715 ) ) ) );
		}
		vec2 vogelDiskSample( int sampleIndex, int samplesCount, float phi ) {
			const float goldenAngle = 2.399963229728653;
			float r = sqrt( ( float( sampleIndex ) + 0.5 ) / float( samplesCount ) );
			float theta = float( sampleIndex ) * goldenAngle + phi;
			return vec2( cos( theta ), sin( theta ) ) * r;
		}
	#endif
	#if defined( SHADOWMAP_TYPE_PCF )
		float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
				vec2 radius = shadowRadius * texelSize;
				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				shadow = (
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 1, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 2, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 3, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 4, 5, phi ) * radius, shadowCoord.z ) )
				) * 0.2;
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#elif defined( SHADOWMAP_TYPE_VSM )
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				vec2 distribution = textureLod( shadowMap, shadowCoord.xy, 0.0 ).rg;
				float mean = distribution.x;
				float variance = distribution.y * distribution.y;
				#ifdef USE_REVERSED_DEPTH_BUFFER
					float hard_shadow = step( mean, shadowCoord.z );
				#else
					float hard_shadow = step( shadowCoord.z, mean );
				#endif
				
				if ( hard_shadow == 1.0 ) {
					shadow = 1.0;
				} else {
					variance = max( variance, 0.0000001 );
					float d = shadowCoord.z - mean;
					float p_max = variance / ( variance + d * d );
					p_max = clamp( ( p_max - 0.3 ) / 0.65, 0.0, 1.0 );
					shadow = max( hard_shadow, p_max );
				}
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#else
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				float depth = textureLod( shadowMap, shadowCoord.xy, 0.0 ).r;
				#ifdef USE_REVERSED_DEPTH_BUFFER
					shadow = step( depth, shadowCoord.z );
				#else
					shadow = step( shadowCoord.z, depth );
				#endif
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#endif
	#if NUM_SUN_LIGHT_SHADOWS > 0
		float getSunShadow(
			#if defined( SHADOWMAP_TYPE_PCF )
				sampler2DShadow shadowMap,
			#else
				sampler2D shadowMap,
			#endif
			SunLightShadow sunLightShadow,
			int shadowIndex
		) {
			vec4 shadowWorldPosition = vec4( vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * sunLightShadow.shadowNormalBias, 1.0 );
			float viewDepth = vSunShadowWorldPosition.w;
			int cascadeOffset = shadowIndex * SUN_LIGHT_CASCADES;
			float shadow = 1.0;
			for ( int i = SUN_LIGHT_CASCADES - 1; i >= 0; i -- ) {
				vec4 cascade = sunShadowCascade[ cascadeOffset + i ];
				if ( viewDepth >= cascade.x && viewDepth < cascade.y ) {
					float cascadeShadow = getShadow(
						shadowMap,
						sunLightShadow.shadowMapSize,
						sunLightShadow.shadowIntensity,
						sunLightShadow.shadowBias,
						sunLightShadow.shadowRadius,
						sunShadowMatrix[ cascadeOffset + i ] * shadowWorldPosition
					);
					shadow = mix( cascadeShadow, shadow, smoothstep( cascade.z, cascade.y, viewDepth ) );
				}
			}
			return shadow;
		}
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
	#if defined( SHADOWMAP_TYPE_PCF )
	float getPointShadow( samplerCubeShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		vec3 bd3D = normalize( lightToPosition );
		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );
		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {
			float lightDistance = length( lightToPosition );
			float depthRange = shadowCameraFar - shadowCameraNear;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				float depthA = - shadowCameraNear / depthRange - shadowBias;
				float depthB = shadowCameraNear * shadowCameraFar / ( depthRange * lightDistance );
			#else
				float depthA = shadowCameraFar / depthRange + shadowBias;
				float depthB = - shadowCameraNear * shadowCameraFar / ( depthRange * lightDistance );
			#endif
			float texelSize = shadowRadius / shadowMapSize.x;
			vec3 absDir = abs( bd3D );
			vec3 tangent = absDir.x > absDir.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
			tangent = normalize( cross( bd3D, tangent ) );
			vec3 bitangent = cross( bd3D, tangent );
			float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
			shadow = 0.0;
			for ( int i = 0; i < 5; i ++ ) {
				vec2 offset = vogelDiskSample( i, 5, phi );
				vec3 direction = bd3D + ( tangent * offset.x + bitangent * offset.y ) * texelSize;
				vec3 absDirection = abs( direction );
				float dp = depthA + depthB / max( max( absDirection.x, absDirection.y ), absDirection.z );
				shadow += texture( shadowMap, vec4( direction, dp ) );
			}
			shadow *= 0.2;
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	#elif defined( SHADOWMAP_TYPE_BASIC )
	float getPointShadow( samplerCube shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );
		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {
			float dp = ( shadowCameraFar * ( viewSpaceZ - shadowCameraNear ) ) / ( viewSpaceZ * ( shadowCameraFar - shadowCameraNear ) );
			dp += shadowBias;
			vec3 bd3D = normalize( lightToPosition );
			float depth = textureLod( shadowMap, bd3D, 0.0 ).r;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				depth = 1.0 - depth;
			#endif
			shadow = step( dp, depth );
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	#endif
	#endif
#endif`,hp=`#if NUM_SPOT_LIGHT_COORDS > 0
	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
		varying vec4 vSunShadowWorldPosition;
		varying vec3 vSunShadowWorldNormal;
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
#endif`,dp=`#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_SUN_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )
	#ifdef HAS_NORMAL
		vec3 shadowWorldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );
	#else
		vec3 shadowWorldNormal = vec3( 0.0 );
	#endif
	vec4 shadowWorldPosition;
#endif
#if defined( USE_SHADOWMAP )
	#if NUM_SUN_LIGHT_SHADOWS > 0
		vSunShadowWorldPosition = vec4( worldPosition.xyz, - mvPosition.z );
		vSunShadowWorldNormal = shadowWorldNormal;
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );
			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );
			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`,fp=`float getShadowMask() {
	float shadow = 1.0;
	#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
	SunLightShadow sunLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHT_SHADOWS; i ++ ) {
		sunLight = sunLightShadows[ i ];
		shadow *= receiveShadow ? getSunShadow( sunShadowMap[ i ], sunLight, UNROLLED_LOOP_INDEX ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		directionalLight = directionalLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotLight = spotLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0 && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )
	PointLightShadow pointLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
		pointLight = pointLightShadows[ i ];
		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#endif
	return shadow;
}`,pp=`#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = getBoneMatrix( skinIndex.y );
	mat4 boneMatZ = getBoneMatrix( skinIndex.z );
	mat4 boneMatW = getBoneMatrix( skinIndex.w );
#endif`,mp=`#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif`,gp=`#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = vec4( 0.0 );
	skinned += boneMatX * skinVertex * skinWeight.x;
	skinned += boneMatY * skinVertex * skinWeight.y;
	skinned += boneMatZ * skinVertex * skinWeight.z;
	skinned += boneMatW * skinVertex * skinWeight.w;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`,xp=`#ifdef USE_SKINNING
	mat4 skinMatrix = mat4( 0.0 );
	skinMatrix += skinWeight.x * boneMatX;
	skinMatrix += skinWeight.y * boneMatY;
	skinMatrix += skinWeight.z * boneMatZ;
	skinMatrix += skinWeight.w * boneMatW;
	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
	#ifdef USE_TANGENT
		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
	#endif
#endif`,_p=`float specularStrength;
#ifdef USE_SPECULARMAP
	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;
#else
	specularStrength = 1.0;
#endif`,vp=`#ifdef USE_SPECULARMAP
	uniform sampler2D specularMap;
#endif`,yp=`#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,bp=`#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
vec3 LinearToneMapping( vec3 color ) {
	return saturate( toneMappingExposure * color );
}
vec3 ReinhardToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );
}
vec3 CineonToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );
}
vec3 RRTAndODTFit( vec3 v ) {
	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;
}
vec3 ACESFilmicToneMapping( vec3 color ) {
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);
	color *= toneMappingExposure / 0.6;
	color = ACESInputMat * color;
	color = RRTAndODTFit( color );
	color = ACESOutputMat * color;
	return saturate( color );
}
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);
const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);
vec3 agxDefaultContrastApprox( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;
}
vec3 AgXToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	color = clamp( color, 0.0, 1.0 );
	return color;
}
vec3 NeutralToneMapping( vec3 color ) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min( color.r, min( color.g, color.b ) );
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak < StartCompression ) return color;
	float d = 1. - StartCompression;
	float newPeak = 1. - d * d / ( peak + d - StartCompression );
	color *= newPeak / peak;
	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
	return mix( color, vec3( newPeak ), g );
}
vec3 CustomToneMapping( vec3 color ) { return color; }`,Sp=`#ifdef USE_TRANSMISSION
	material.transmission = transmission;
	material.transmissionAlpha = 1.0;
	material.thickness = thickness;
	material.attenuationDistance = attenuationDistance;
	material.attenuationColor = attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
	#endif
	#ifdef USE_THICKNESSMAP
		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;
	#endif
	vec3 pos = vWorldPosition;
	vec3 v = normalize( cameraPosition - pos );
	vec3 n = transformNormalByInverseViewMatrix( normal, viewMatrix );
	vec4 transmitted = getIBLVolumeRefraction(
		n, v, material.roughness, material.diffuseContribution, material.specularColorBlended, material.specularF90,
		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,
		material.attenuationColor, material.attenuationDistance );
	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );
	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );
#endif`,Mp=`#ifdef USE_TRANSMISSION
	uniform float transmission;
	uniform float thickness;
	uniform float attenuationDistance;
	uniform vec3 attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		uniform sampler2D transmissionMap;
	#endif
	#ifdef USE_THICKNESSMAP
		uniform sampler2D thicknessMap;
	#endif
	uniform vec2 transmissionSamplerSize;
	uniform sampler2D transmissionSamplerMap;
	uniform mat4 modelMatrix;
	uniform mat4 projectionMatrix;
	varying vec3 vWorldPosition;
	float w0( float a ) {
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );
	}
	float w1( float a ) {
		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );
	}
	float w2( float a ){
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );
	}
	float w3( float a ) {
		return ( 1.0 / 6.0 ) * ( a * a * a );
	}
	float g0( float a ) {
		return w0( a ) + w1( a );
	}
	float g1( float a ) {
		return w2( a ) + w3( a );
	}
	float h0( float a ) {
		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );
	}
	float h1( float a ) {
		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );
	}
	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {
		uv = uv * texelSize.zw + 0.5;
		vec2 iuv = floor( uv );
		vec2 fuv = fract( uv );
		float g0x = g0( fuv.x );
		float g1x = g1( fuv.x );
		float h0x = h0( fuv.x );
		float h1x = h1( fuv.x );
		float h0y = h0( fuv.y );
		float h1y = h1( fuv.y );
		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +
			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );
	}
	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {
		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );
		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );
		vec2 fLodSizeInv = 1.0 / fLodSize;
		vec2 cLodSizeInv = 1.0 / cLodSize;
		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );
		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );
		return mix( fSample, cSample, fract( lod ) );
	}
	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {
		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );
		vec3 modelScale;
		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );
		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );
		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );
		return normalize( refractionVector ) * thickness * modelScale;
	}
	float applyIorToRoughness( const in float roughness, const in float ior ) {
		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
	}
	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );
	}
	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {
		if ( isinf( attenuationDistance ) ) {
			return vec3( 1.0 );
		} else {
			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;
			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;
		}
	}
	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,
		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,
		const in vec3 attenuationColor, const in float attenuationDistance ) {
		vec4 transmittedLight;
		vec3 transmittance;
		#ifdef USE_DISPERSION
			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
			for ( int i = 0; i < 3; i ++ ) {
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ndcPos.xy / ndcPos.w;
				refractionCoords += 1.0;
				refractionCoords /= 2.0;
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );
				transmittedLight[ i ] = transmissionSample[ i ];
				transmittedLight.a += transmissionSample.a;
				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];
			}
			transmittedLight.a /= 3.0;
		#else
			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );
			vec3 refractedRayExit = position + transmissionRay;
			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
			vec2 refractionCoords = ndcPos.xy / ndcPos.w;
			refractionCoords += 1.0;
			refractionCoords /= 2.0;
			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
		#endif
		vec3 attenuatedColor = transmittance * transmittedLight.rgb;
		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );
		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;
		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );
	}
#endif`,wp=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	varying vec2 vDiffuseRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_SPECULARMAP
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Tp=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	uniform mat3 mapTransform;
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	uniform mat3 alphaMapTransform;
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	uniform mat3 lightMapTransform;
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	uniform mat3 aoMapTransform;
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	uniform mat3 bumpMapTransform;
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	uniform mat3 normalMapTransform;
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_DISPLACEMENTMAP
	uniform mat3 displacementMapTransform;
	varying vec2 vDisplacementMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	uniform mat3 emissiveMapTransform;
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	uniform mat3 metalnessMapTransform;
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	uniform mat3 roughnessMapTransform;
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	uniform mat3 diffuseRoughnessMapTransform;
	varying vec2 vDiffuseRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	uniform mat3 anisotropyMapTransform;
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	uniform mat3 clearcoatMapTransform;
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform mat3 clearcoatNormalMapTransform;
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform mat3 clearcoatRoughnessMapTransform;
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	uniform mat3 sheenColorMapTransform;
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	uniform mat3 sheenRoughnessMapTransform;
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	uniform mat3 iridescenceMapTransform;
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform mat3 iridescenceThicknessMapTransform;
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SPECULARMAP
	uniform mat3 specularMapTransform;
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	uniform mat3 specularColorMapTransform;
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	uniform mat3 specularIntensityMapTransform;
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Ep=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	vUv = vec3( uv, 1 ).xy;
#endif
#ifdef USE_MAP
	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ALPHAMAP
	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_LIGHTMAP
	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_AOMAP
	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_BUMPMAP
	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_NORMALMAP
	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DISPLACEMENTMAP
	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_EMISSIVEMAP
	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_METALNESSMAP
	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	vDiffuseRoughnessMapUv = ( diffuseRoughnessMapTransform * vec3( DIFFUSE_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ANISOTROPYMAP
	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOATMAP
	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCEMAP
	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_COLORMAP
	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULARMAP
	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_COLORMAP
	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_TRANSMISSIONMAP
	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_THICKNESSMAP
	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;
#endif`,Ap=`#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
	vec4 worldPosition = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		worldPosition = batchingMatrix * worldPosition;
	#endif
	#ifdef USE_INSTANCING
		worldPosition = instanceMatrix * worldPosition;
	#endif
	worldPosition = modelMatrix * worldPosition;
#endif`,Rp=`varying vec2 vUv;
uniform mat3 uvTransform;
void main() {
	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`,Cp=`uniform sampler2D t2D;
uniform float backgroundIntensity;
varying vec2 vUv;
void main() {
	vec4 texColor = texture2D( t2D, vUv );
	#ifdef DECODE_VIDEO_TEXTURE
		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Ip=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,Pp=`uniform float backgroundBlurriness;
uniform float backgroundIntensity;
uniform mat3 backgroundRotation;
varying vec3 vWorldDirection;
#include <envmap_common_pars_fragment>
#ifndef ENVMAP_TYPE_PMREM
vec3 cubeDirection( int axis, float side, vec2 uv ) {
	vec3 d = vec3( 2.0 * uv - 1.0, side );
	return axis == 0 ? d.zxy : axis == 1 ? d.yzx : d;
}
vec4 sampleBlurred( vec3 direction ) {
	vec3 a = abs( direction );
	int axis = a.x > a.z && a.x > a.y ? 0 : a.z > a.y ? 2 : 1;
	vec3 d = direction / max( max( a.x, a.y ), a.z );
	float side = d[ axis ];
	vec2 uv = 0.5 * ( axis == 0 ? d.yz : axis == 1 ? d.zx : d.xy ) + 0.5;
	float size = float( textureSize( envMap, 0 ).x );
	vec2 p = uv * size - 0.5;
	vec2 i = floor( p );
	vec2 f = p - i;
	vec2 s1 = ( 1.0 + f * ( 3.0 + f * ( 3.0 - 2.0 * f ) ) ) / 6.0;
	vec2 s0 = 1.0 - s1;
	vec2 q = 1.0 - f;
	vec2 t0 = ( i + 0.5 - q * q * q / ( 6.0 * s0 ) ) / size;
	vec2 t1 = ( i + 1.5 + f * f * f / ( 6.0 * s1 ) ) / size;
	return mix(
		mix( textureCube( envMap, cubeDirection( axis, side, t0 ) ), textureCube( envMap, cubeDirection( axis, side, vec2( t1.x, t0.y ) ) ), s1.x ),
		mix( textureCube( envMap, cubeDirection( axis, side, vec2( t0.x, t1.y ) ) ), textureCube( envMap, cubeDirection( axis, side, t1 ) ), s1.x ),
		s1.y
	);
}
#endif
void main() {
	#ifdef ENVMAP_TYPE_PMREM
		vec4 texColor = textureLod( envMap, backgroundRotation * vWorldDirection, roughnessToMip( backgroundBlurriness ) );
	#else
		vec3 direction = backgroundRotation * vWorldDirection;
		vec4 texColor;
		if ( backgroundBlurriness > 0.0 ) {
			texColor = sampleBlurred( direction );
		} else {
			texColor = textureCube( envMap, direction );
		}
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Dp=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,Lp=`uniform samplerCube tCube;
uniform float tFlip;
uniform float opacity;
varying vec3 vWorldDirection;
void main() {
	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );
	gl_FragColor = texColor;
	gl_FragColor.a *= opacity;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Np=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec2 vHighPrecisionZW;
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vHighPrecisionZW = gl_Position.zw;
}`,Up=`#if DEPTH_PACKING == 3200
	uniform float opacity;
#endif
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
varying vec2 vHighPrecisionZW;
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#if DEPTH_PACKING == 3200
		diffuseColor.a = opacity;
	#endif
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <logdepthbuf_fragment>
	#ifdef USE_REVERSED_DEPTH_BUFFER
		float fragCoordZ = vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ];
	#else
		float fragCoordZ = 0.5 * vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ] + 0.5;
	#endif
	#if DEPTH_PACKING == 3200
		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );
	#elif DEPTH_PACKING == 3201
		gl_FragColor = packDepthToRGBA( fragCoordZ );
	#elif DEPTH_PACKING == 3202
		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );
	#elif DEPTH_PACKING == 3203
		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );
	#endif
}`,zp=`#define DISTANCE
varying vec3 vWorldPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <clipping_planes_vertex>
	vWorldPosition = worldPosition.xyz;
}`,Fp=`#define DISTANCE
uniform vec3 referencePosition;
uniform float nearDistance;
uniform float farDistance;
varying vec3 vWorldPosition;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	float dist = length( vWorldPosition - referencePosition );
	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );
	dist = saturate( dist );
	gl_FragColor = vec4( dist, 0.0, 0.0, 1.0 );
}`,Op=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
}`,Bp=`uniform sampler2D tEquirect;
varying vec3 vWorldDirection;
#include <common>
void main() {
	vec3 direction = normalize( vWorldDirection );
	vec2 sampleUV = equirectUv( direction );
	gl_FragColor = texture2D( tEquirect, sampleUV );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,kp=`uniform float scale;
attribute float lineDistance;
varying float vLineDistance;
#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	vLineDistance = scale * lineDistance;
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,Vp=`uniform vec3 diffuse;
uniform float opacity;
uniform float dashSize;
uniform float totalSize;
varying float vLineDistance;
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	if ( mod( vLineDistance, totalSize ) > dashSize ) {
		discard;
	}
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,Gp=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinbase_vertex>
		#include <skinnormal_vertex>
		#include <defaultnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <fog_vertex>
}`,Hp=`uniform vec3 diffuse;
uniform float opacity;
#ifndef FLAT_SHADED
	varying vec3 vNormal;
#endif
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
	#else
		reflectedLight.indirectDiffuse += vec3( 1.0 );
	#endif
	#include <aomap_fragment>
	reflectedLight.indirectDiffuse *= diffuseColor.rgb;
	vec3 outgoingLight = reflectedLight.indirectDiffuse;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Wp=`#define LAMBERT
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Xp=`#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_lambert_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_lambert_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,qp=`#define MATCAP
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <displacementmap_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
	vViewPosition = - mvPosition.xyz;
}`,jp=`#define MATCAP
uniform vec3 diffuse;
uniform float opacity;
uniform sampler2D matcap;
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	vec3 viewDir = normalize( vViewPosition );
	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );
	vec3 y = cross( viewDir, x );
	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;
	#ifdef USE_MATCAP
		vec4 matcapColor = texture2D( matcap, uv );
	#else
		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );
	#endif
	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Yp=`#define NORMAL
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	vViewPosition = - mvPosition.xyz;
#endif
}`,Zp=`#define NORMAL
uniform float opacity;
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <uv_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	gl_FragColor = vec4( normalize( normal ) * 0.5 + 0.5, diffuseColor.a );
	#ifdef OPAQUE
		gl_FragColor.a = 1.0;
	#endif
}`,Kp=`#define PHONG
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Jp=`#define PHONG
uniform vec3 diffuse;
uniform vec3 emissive;
uniform vec3 specular;
uniform float shininess;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_phong_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_phong_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,$p=`#define STANDARD
varying vec3 vViewPosition;
#ifdef USE_TRANSMISSION
	varying vec3 vWorldPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
#ifdef USE_TRANSMISSION
	vWorldPosition = worldPosition.xyz;
#endif
}`,Qp=`#define STANDARD
#ifdef PHYSICAL
	#define IOR
	#define USE_SPECULAR
#endif
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
#ifdef IOR
	uniform float ior;
#endif
#ifdef USE_SPECULAR
	uniform float specularIntensity;
	uniform vec3 specularColor;
	#ifdef USE_SPECULAR_COLORMAP
		uniform sampler2D specularColorMap;
	#endif
	#ifdef USE_SPECULAR_INTENSITYMAP
		uniform sampler2D specularIntensityMap;
	#endif
#endif
#ifdef USE_CLEARCOAT
	uniform float clearcoat;
	uniform float clearcoatRoughness;
#endif
#ifdef USE_DIFFUSE_ROUGHNESS
	uniform float diffuseRoughness;
	#ifdef USE_DIFFUSE_ROUGHNESSMAP
		uniform sampler2D diffuseRoughnessMap;
	#endif
#endif
#ifdef USE_DISPERSION
	uniform float dispersion;
#endif
#ifdef USE_RETROREFLECTION
	uniform float retroreflectivity;
#endif
#ifdef USE_IRIDESCENCE
	uniform float iridescence;
	uniform float iridescenceIOR;
	uniform float iridescenceThicknessMinimum;
	uniform float iridescenceThicknessMaximum;
#endif
#ifdef USE_SHEEN
	uniform vec3 sheenColor;
	uniform float sheenRoughness;
	#ifdef USE_SHEEN_COLORMAP
		uniform sampler2D sheenColorMap;
	#endif
	#ifdef USE_SHEEN_ROUGHNESSMAP
		uniform sampler2D sheenRoughnessMap;
	#endif
#endif
#ifdef USE_ANISOTROPY
	uniform vec2 anisotropyVector;
	#ifdef USE_ANISOTROPYMAP
		uniform sampler2D anisotropyMap;
	#endif
#endif
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <iridescence_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_physical_pars_fragment>
#include <transmission_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <clearcoat_pars_fragment>
#include <iridescence_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <roughnessmap_fragment>
	#include <metalnessmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <clearcoat_normal_fragment_begin>
	#include <clearcoat_normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_physical_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
	#include <transmission_fragment>
	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
	#ifdef USE_SHEEN
 
		outgoingLight = outgoingLight + sheenSpecularDirect + sheenSpecularIndirect;
 
 	#endif
	#ifdef USE_CLEARCOAT
		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );
		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;
	#endif
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,em=`#define TOON
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,tm=`#define TOON
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <gradientmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_toon_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_toon_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,nm=`uniform float size;
uniform float scale;
#include <common>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_POINTS_UV
	varying vec2 vUv;
	uniform mat3 uvTransform;
#endif
void main() {
	#ifdef USE_POINTS_UV
		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	#endif
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	gl_PointSize = size;
	#ifdef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	#endif
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <fog_vertex>
}`,im=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <map_particle_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_particle_fragment>
	#include <color_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,sm=`#include <common>
#include <batching_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,rm=`uniform vec3 color;
uniform float opacity;
#include <common>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	#include <logdepthbuf_fragment>
	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,am=`uniform float rotation;
uniform vec2 center;
#include <common>
#include <uv_pars_vertex>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	vec4 mvPosition = modelViewMatrix[ 3 ];
	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
	#ifndef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) scale *= - mvPosition.z;
	#endif
	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;
	vec2 rotatedPosition;
	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;
	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;
	mvPosition.xy += rotatedPosition;
	gl_Position = projectionMatrix * mvPosition;
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,om=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,Ve={alphahash_fragment:Rd,alphahash_pars_fragment:Cd,alphamap_fragment:Id,alphamap_pars_fragment:Pd,alphatest_fragment:Dd,alphatest_pars_fragment:Ld,aomap_fragment:Nd,aomap_pars_fragment:Ud,batching_pars_vertex:zd,batching_vertex:Fd,begin_vertex:Od,beginnormal_vertex:Bd,bsdfs:kd,iridescence_fragment:Vd,bumpmap_pars_fragment:Gd,clipping_planes_fragment:Hd,clipping_planes_pars_fragment:Wd,clipping_planes_pars_vertex:Xd,clipping_planes_vertex:qd,color_fragment:jd,color_pars_fragment:Yd,color_pars_vertex:Zd,color_vertex:Kd,common:Jd,defaultnormal_vertex:$d,displacementmap_pars_vertex:Qd,displacementmap_vertex:ef,emissivemap_fragment:tf,emissivemap_pars_fragment:nf,colorspace_fragment:sf,colorspace_pars_fragment:rf,envmap_fragment:af,envmap_common_pars_fragment:of,envmap_pars_fragment:lf,envmap_pars_vertex:cf,envmap_physical_pars_fragment:yf,envmap_vertex:uf,fog_vertex:hf,fog_pars_vertex:df,fog_fragment:ff,fog_pars_fragment:pf,gradientmap_pars_fragment:mf,lightmap_pars_fragment:gf,lights_lambert_fragment:xf,lights_lambert_pars_fragment:_f,lights_pars_begin:vf,lights_toon_fragment:bf,lights_toon_pars_fragment:Sf,lights_phong_fragment:Mf,lights_phong_pars_fragment:wf,lights_physical_fragment:Tf,lights_physical_pars_fragment:Ef,lights_fragment_begin:Af,lights_fragment_maps:Rf,lights_fragment_end:Cf,lightprobes_pars_fragment:If,logdepthbuf_fragment:Pf,logdepthbuf_pars_fragment:Df,logdepthbuf_pars_vertex:Lf,logdepthbuf_vertex:Nf,map_fragment:Uf,map_pars_fragment:zf,map_particle_fragment:Ff,map_particle_pars_fragment:Of,metalnessmap_fragment:Bf,metalnessmap_pars_fragment:kf,morphinstance_vertex:Vf,morphcolor_vertex:Gf,morphnormal_vertex:Hf,morphtarget_pars_vertex:Wf,morphtarget_vertex:Xf,normal_fragment_begin:qf,normal_fragment_maps:jf,normal_pars_fragment:Yf,normal_pars_vertex:Zf,normal_vertex:Kf,normalmap_pars_fragment:Jf,clearcoat_normal_fragment_begin:$f,clearcoat_normal_fragment_maps:Qf,clearcoat_pars_fragment:ep,iridescence_pars_fragment:tp,opaque_fragment:np,packing:ip,premultiplied_alpha_fragment:sp,project_vertex:rp,dithering_fragment:ap,dithering_pars_fragment:op,roughnessmap_fragment:lp,roughnessmap_pars_fragment:cp,shadowmap_pars_fragment:up,shadowmap_pars_vertex:hp,shadowmap_vertex:dp,shadowmask_pars_fragment:fp,skinbase_vertex:pp,skinning_pars_vertex:mp,skinning_vertex:gp,skinnormal_vertex:xp,specularmap_fragment:_p,specularmap_pars_fragment:vp,tonemapping_fragment:yp,tonemapping_pars_fragment:bp,transmission_fragment:Sp,transmission_pars_fragment:Mp,uv_pars_fragment:wp,uv_pars_vertex:Tp,uv_vertex:Ep,worldpos_vertex:Ap,background_vert:Rp,background_frag:Cp,backgroundCube_vert:Ip,backgroundCube_frag:Pp,cube_vert:Dp,cube_frag:Lp,depth_vert:Np,depth_frag:Up,distance_vert:zp,distance_frag:Fp,equirect_vert:Op,equirect_frag:Bp,linedashed_vert:kp,linedashed_frag:Vp,meshbasic_vert:Gp,meshbasic_frag:Hp,meshlambert_vert:Wp,meshlambert_frag:Xp,meshmatcap_vert:qp,meshmatcap_frag:jp,meshnormal_vert:Yp,meshnormal_frag:Zp,meshphong_vert:Kp,meshphong_frag:Jp,meshphysical_vert:$p,meshphysical_frag:Qp,meshtoon_vert:em,meshtoon_frag:tm,points_vert:nm,points_frag:im,shadow_vert:sm,shadow_frag:rm,sprite_vert:am,sprite_frag:om},er=class extends St{constructor(e=1,t={}){super(e,e,t),this.isWebGLCubeRenderTarget=!0;let n={width:e,height:e,depth:1},s=[n,n,n,n,n,n];this.texture=new Rs(s),this._setTextureOptions(t),this.texture.isRenderTargetTexture=!0}fromEquirectangularTexture(e,t){this.texture.type=t.type,this.texture.colorSpace=t.colorSpace,this.texture.generateMipmaps=t.generateMipmaps,this.texture.minFilter=t.minFilter,this.texture.magFilter=t.magFilter;let n={uniforms:{tEquirect:{value:null}},vertexShader:`

				varying vec3 vWorldDirection;

				vec3 transformDirection( in vec3 dir, in mat4 matrix ) {

					return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );

				}

				void main() {

					vWorldDirection = transformDirection( position, modelMatrix );

					#include <begin_vertex>
					#include <project_vertex>

				}
			`,fragmentShader:`

				uniform sampler2D tEquirect;

				varying vec3 vWorldDirection;

				#include <common>

				void main() {

					vec3 direction = normalize( vWorldDirection );

					vec2 sampleUV = equirectUv( direction );

					gl_FragColor = texture2D( tEquirect, sampleUV );

				}
			`},s=new gn(5,5,5),r=new lt({name:"CubemapFromEquirect",uniforms:Ci(n.uniforms),vertexShader:n.vertexShader,fragmentShader:n.fragmentShader,side:Ht,blending:wi});r.uniforms.tEquirect.value=t;let a=new vt(s,r),o=t.minFilter;return t.minFilter===Ei&&(t.minFilter=_t),new ts(1,10,this).update(e,a),t.minFilter=o,a.geometry.dispose(),a.material.dispose(),this}clear(e,t=!0,n=!0,s=!0){let r=e.getRenderTarget();for(let a=0;a<6;a++)e.setRenderTarget(this,a),e.clear(t,n,s);e.setRenderTarget(r)}},oo=class{constructor(e,t){this._renderer=e,this._name=t,this._cubeCamera=new ts(1,10,null),this._boxMesh=new vt(new gn(5,5,5),null),this._cubemapMaterial=null,this._equirectMaterial=null}fromTexture(e,t){let n;return e.mapping===Wn||e.mapping===ai?(this._cubemapMaterial===null&&(this._cubemapMaterial=Iu(this._name)),n=this._cubemapMaterial,n.uniforms.flipEnvMap.value=e.isRenderTargetTexture===!1?-1:1):(this._equirectMaterial===null&&(this._equirectMaterial=Cu(this._name)),n=this._equirectMaterial),n.uniforms.envMap.value=e,this.render(t,0,n),t}render(e,t,n){let s=this._boxMesh,r=this._cubeCamera;s.material=n,r.renderTarget=e,r.activeMipmapLevel=t;let a=e.width>>t;e.viewport.set(0,0,a,a),r.update(this._renderer,s),e.viewport.set(0,0,e.width,e.height)}compileCubemapShader(){this._cubemapMaterial===null&&(this._cubemapMaterial=Iu(this._name),this._compileMaterial(this._cubemapMaterial))}compileEquirectangularShader(){this._equirectMaterial===null&&(this._equirectMaterial=Cu(this._name),this._compileMaterial(this._equirectMaterial))}dispose(){this._cubemapMaterial!==null&&this._cubemapMaterial.dispose(),this._equirectMaterial!==null&&this._equirectMaterial.dispose(),this._boxMesh.geometry.dispose()}_compileMaterial(e){this._boxMesh.material=e,this._renderer.compile(this._boxMesh,this._cubeCamera.children[0])}};function lo(i,e,t){return new er(i,{minFilter:Ei,generateMipmaps:e,type:vn,colorSpace:xs,depthBuffer:t})}function os(i,e,t){return new lt({name:i,uniforms:e,vertexShader:Ve.cube_vert,fragmentShader:t,side:Ht,blending:wi,depthTest:!1,depthWrite:!1})}function Cu(i){return os(i+"EquirectangularToCubemap",{envMap:{value:null}},`

		varying vec3 vWorldDirection;

		uniform sampler2D envMap;

		#include <common>

		void main() {

			// Average four subpixel samples to preserve small, bright features.
			vec3 direction = normalize( vWorldDirection );
			vec3 dx = dFdx( direction ) * 0.25;
			vec3 dy = dFdy( direction ) * 0.25;

			vec3 color = textureLod( envMap, equirectUv( normalize( direction - dx - dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction + dx - dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction - dx + dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction + dx + dy ) ), 0.0 ).rgb;
			gl_FragColor = vec4( color * 0.25, 1.0 );

		}
	`)}function Iu(i){return os(i+"CubemapToCubemap",{envMap:{value:null},flipEnvMap:{value:-1}},`

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float flipEnvMap;

		void main() {

			gl_FragColor = vec4( textureLod( envMap, vec3( flipEnvMap * vWorldDirection.x, vWorldDirection.yz ), 0.0 ).rgb, 1.0 );

		}
	`)}var lm=256,Pu=256,cm=512,Fl=class{constructor(e){this._cubeMapGenerator=new oo(e,"BackgroundBlur"),this._sourceTarget=null,this._blurMaterial=null}fromTexture(e,t,n=null){let s=t*9-1,r=(s<0?Math.max(s+1,0):Math.pow(2,s))/64,a=Math.min(Math.max(io(6/r),16),lm),o=Math.min(2*a,Pu),l=2/o,c=2/a,u=Math.max(Math.sqrt(Math.max(r*r-c*c/3-l*l/6,0)),.25*c);n!==null&&n.width!==a&&(n.dispose(),n=null),n===null&&(n=lo(a,!1,!1),n.texture.minFilter=_t);let d=this._getSourceTarget(e);this._blurMaterial===null&&(this._blurMaterial=um());let h=this._blurMaterial.uniforms;return h.envMap.value=d.texture,h.falloff.value=-.5/(u*u),h.level.value=Math.log2(d.width/o),h.sourceSize.value=o,h.radius.value=a>16?Math.ceil(4*u/l):0,this._cubeMapGenerator.render(n,0,this._blurMaterial),n}dispose(){this._sourceTarget!==null&&this._sourceTarget.dispose(),this._blurMaterial!==null&&this._blurMaterial.dispose(),this._cubeMapGenerator.dispose()}_getSourceTarget(e){let t=e.image,s=e.mapping===Wn||e.mapping===ai?t[0].width||t[0].image.width:t.width/8,r=Math.min(Math.max(io(s),Pu),cm);return this._sourceTarget!==null&&this._sourceTarget.width!==r&&(this._sourceTarget.dispose(),this._sourceTarget=null),this._sourceTarget===null&&(this._sourceTarget=lo(r,!0,!1)),this._cubeMapGenerator.fromTexture(e,this._sourceTarget),this._sourceTarget}};function um(){return os("BackgroundBlur",{envMap:{value:null},falloff:{value:0},level:{value:0},sourceSize:{value:0},radius:{value:0}},`

		#include <common>

		uniform samplerCube envMap;
		uniform float falloff;
		uniform float level;
		uniform int sourceSize;
		uniform int radius;

		varying vec3 vWorldDirection;

		// The texels of a cube map get smaller towards the edges of a face.
		// Taps read a coarser level there, so that they do not skip texels.
		vec3 sampleSource( vec3 tap ) {

			vec3 a = abs( tap );

			float m = max( a.x, max( a.y, a.z ) );

			return textureLod( envMap, tap, m < 1.0 ? level - 2.0 * log2( m ) : level ).rgb;

		}

		void main() {

			vec3 direction = normalize( vWorldDirection );
			float spacing = 2.0 / float( sourceSize );
			vec3 color = vec3( 0.0 );
			float weightSum = 0.0;

			if ( radius > 0 ) {

				vec3 up = abs( direction.z ) < 0.999 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
				vec3 tangent = normalize( cross( up, direction ) );
				vec3 bitangent = cross( direction, tangent );

				// Weight tangent-plane taps by angular Gaussian and solid angle.
				// Uniform bounds prevent loop unrolling.
				int radius2 = radius * radius;

				for ( int i = - radius; i <= radius; i ++ ) {

					int jMax = int( sqrt( float( radius2 - i * i ) + 0.5 ) );
					float ox = float( i ) * spacing;
					vec3 row = direction + ox * tangent;

					for ( int j = 0; j <= jMax; j ++ ) {

						float oy = float( j ) * spacing;
						float r2 = ox * ox + oy * oy;
						float theta = atan( sqrt( r2 ) );
						float invR = inversesqrt( 1.0 + r2 );
						float weight = exp( falloff * theta * theta ) * invR * invR * invR;
						vec3 dy = oy * bitangent;

						color += weight * sampleSource( row + dy );
						weightSum += weight;

						// Mirrored taps share Gaussian and solid angle weights.
						if ( j > 0 ) {

							color += weight * sampleSource( row - dy );
							weightSum += weight;

						}

					}

				}

			} else {

				// Wide blurs pair every texel of the source with its antipode.
				for ( int axis = 0; axis < 3; axis ++ ) {

					for ( int y = 0; y < sourceSize; y ++ ) {

						for ( int x = 0; x < sourceSize; x ++ ) {

							vec2 st = ( vec2( float( x ), float( y ) ) + 0.5 ) * spacing - 1.0;

							vec3 d = axis == 0 ? vec3( 1.0, st ) : axis == 1 ? vec3( st.x, 1.0, st.y ) : vec3( st, 1.0 );
							float r2 = dot( d, d );
							float solidAngle = inversesqrt( r2 * r2 * r2 );
							float theta = acos( clamp( dot( direction, d * inversesqrt( r2 ) ), - 1.0, 1.0 ) );
							float weight = exp( falloff * theta * theta ) * solidAngle;

							color += weight * textureLod( envMap, d, level ).rgb;
							weightSum += weight;

							theta = PI - theta;
							weight = exp( falloff * theta * theta ) * solidAngle;

							color += weight * textureLod( envMap, - d, level ).rgb;
							weightSum += weight;

						}

					}

				}

			}

			gl_FragColor = vec4( color / weightSum, 1.0 );

		}
	`)}var _e={common:{diffuse:{value:new Ze(16777215)},opacity:{value:1},map:{value:null},mapTransform:{value:new Oe},alphaMap:{value:null},alphaMapTransform:{value:new Oe},alphaTest:{value:0}},specularmap:{specularMap:{value:null},specularMapTransform:{value:new Oe}},envmap:{envMap:{value:null},envMapRotation:{value:new Oe},reflectivity:{value:1},ior:{value:1.5},refractionRatio:{value:.98},dfgLUT:{value:null}},aomap:{aoMap:{value:null},aoMapIntensity:{value:1},aoMapTransform:{value:new Oe}},lightmap:{lightMap:{value:null},lightMapIntensity:{value:1},lightMapTransform:{value:new Oe}},bumpmap:{bumpMap:{value:null},bumpMapTransform:{value:new Oe},bumpScale:{value:1}},normalmap:{normalMap:{value:null},normalMapTransform:{value:new Oe},normalScale:{value:new we(1,1)}},displacementmap:{displacementMap:{value:null},displacementMapTransform:{value:new Oe},displacementScale:{value:1},displacementBias:{value:0}},emissivemap:{emissiveMap:{value:null},emissiveMapTransform:{value:new Oe}},metalnessmap:{metalnessMap:{value:null},metalnessMapTransform:{value:new Oe}},roughnessmap:{roughnessMap:{value:null},roughnessMapTransform:{value:new Oe}},gradientmap:{gradientMap:{value:null}},fog:{fogDensity:{value:25e-5},fogNear:{value:1},fogFar:{value:2e3},fogColor:{value:new Ze(16777215)}},lights:{ambientLightColor:{value:[]},sunLights:{value:[],properties:{direction:{},color:{}}},sunLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},sunShadowMatrix:{value:[]},sunShadowCascade:{value:[]},directionalLights:{value:[],properties:{direction:{},color:{}}},directionalLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},directionalShadowMatrix:{value:[]},spotLights:{value:[],properties:{color:{},position:{},direction:{},distance:{},coneCos:{},penumbraCos:{},decay:{}}},spotLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},spotLightMap:{value:[]},spotLightMatrix:{value:[]},pointLights:{value:[],properties:{color:{},position:{},decay:{},distance:{}}},pointLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{},shadowCameraNear:{},shadowCameraFar:{}}},pointShadowMatrix:{value:[]},hemisphereLights:{value:[],properties:{direction:{},skyColor:{},groundColor:{}}},rectAreaLights:{value:[],properties:{color:{},position:{},width:{},height:{}}},ltc_1:{value:null},ltc_2:{value:null},probesSH:{value:[]},probesMin:{value:[]},probesMax:{value:[]},probesResolution:{value:[]},probesIntensity:{value:[]}},points:{diffuse:{value:new Ze(16777215)},opacity:{value:1},size:{value:1},scale:{value:1},map:{value:null},alphaMap:{value:null},alphaMapTransform:{value:new Oe},alphaTest:{value:0},uvTransform:{value:new Oe}},sprite:{diffuse:{value:new Ze(16777215)},opacity:{value:1},center:{value:new we(.5,.5)},rotation:{value:0},map:{value:null},mapTransform:{value:new Oe},alphaMap:{value:null},alphaMapTransform:{value:new Oe},alphaTest:{value:0}}},zn={basic:{uniforms:Ft([_e.common,_e.specularmap,_e.envmap,_e.aomap,_e.lightmap,_e.fog]),vertexShader:Ve.meshbasic_vert,fragmentShader:Ve.meshbasic_frag},lambert:{uniforms:Ft([_e.common,_e.specularmap,_e.envmap,_e.aomap,_e.lightmap,_e.emissivemap,_e.bumpmap,_e.normalmap,_e.displacementmap,_e.fog,_e.lights,{emissive:{value:new Ze(0)},envMapIntensity:{value:1}}]),vertexShader:Ve.meshlambert_vert,fragmentShader:Ve.meshlambert_frag},phong:{uniforms:Ft([_e.common,_e.specularmap,_e.envmap,_e.aomap,_e.lightmap,_e.emissivemap,_e.bumpmap,_e.normalmap,_e.displacementmap,_e.fog,_e.lights,{emissive:{value:new Ze(0)},specular:{value:new Ze(1118481)},shininess:{value:30},envMapIntensity:{value:1}}]),vertexShader:Ve.meshphong_vert,fragmentShader:Ve.meshphong_frag},standard:{uniforms:Ft([_e.common,_e.envmap,_e.aomap,_e.lightmap,_e.emissivemap,_e.bumpmap,_e.normalmap,_e.displacementmap,_e.roughnessmap,_e.metalnessmap,_e.fog,_e.lights,{emissive:{value:new Ze(0)},roughness:{value:1},metalness:{value:0},envMapIntensity:{value:1}}]),vertexShader:Ve.meshphysical_vert,fragmentShader:Ve.meshphysical_frag},toon:{uniforms:Ft([_e.common,_e.aomap,_e.lightmap,_e.emissivemap,_e.bumpmap,_e.normalmap,_e.displacementmap,_e.gradientmap,_e.fog,_e.lights,{emissive:{value:new Ze(0)}}]),vertexShader:Ve.meshtoon_vert,fragmentShader:Ve.meshtoon_frag},matcap:{uniforms:Ft([_e.common,_e.bumpmap,_e.normalmap,_e.displacementmap,_e.fog,{matcap:{value:null}}]),vertexShader:Ve.meshmatcap_vert,fragmentShader:Ve.meshmatcap_frag},points:{uniforms:Ft([_e.points,_e.fog]),vertexShader:Ve.points_vert,fragmentShader:Ve.points_frag},dashed:{uniforms:Ft([_e.common,_e.fog,{scale:{value:1},dashSize:{value:1},totalSize:{value:2}}]),vertexShader:Ve.linedashed_vert,fragmentShader:Ve.linedashed_frag},depth:{uniforms:Ft([_e.common,_e.displacementmap]),vertexShader:Ve.depth_vert,fragmentShader:Ve.depth_frag},normal:{uniforms:Ft([_e.common,_e.bumpmap,_e.normalmap,_e.displacementmap,{opacity:{value:1}}]),vertexShader:Ve.meshnormal_vert,fragmentShader:Ve.meshnormal_frag},sprite:{uniforms:Ft([_e.sprite,_e.fog]),vertexShader:Ve.sprite_vert,fragmentShader:Ve.sprite_frag},background:{uniforms:{uvTransform:{value:new Oe},t2D:{value:null},backgroundIntensity:{value:1}},vertexShader:Ve.background_vert,fragmentShader:Ve.background_frag},backgroundCube:{uniforms:{envMap:{value:null},backgroundBlurriness:{value:0},backgroundIntensity:{value:1},backgroundRotation:{value:new Oe}},vertexShader:Ve.backgroundCube_vert,fragmentShader:Ve.backgroundCube_frag},cube:{uniforms:{tCube:{value:null},tFlip:{value:-1},opacity:{value:1}},vertexShader:Ve.cube_vert,fragmentShader:Ve.cube_frag},equirect:{uniforms:{tEquirect:{value:null}},vertexShader:Ve.equirect_vert,fragmentShader:Ve.equirect_frag},distance:{uniforms:Ft([_e.common,_e.displacementmap,{referencePosition:{value:new I},nearDistance:{value:1},farDistance:{value:1e3}}]),vertexShader:Ve.distance_vert,fragmentShader:Ve.distance_frag},shadow:{uniforms:Ft([_e.lights,_e.fog,{color:{value:new Ze(0)},opacity:{value:1}}]),vertexShader:Ve.shadow_vert,fragmentShader:Ve.shadow_frag}};zn.physical={uniforms:Ft([zn.standard.uniforms,{clearcoat:{value:0},clearcoatMap:{value:null},clearcoatMapTransform:{value:new Oe},clearcoatNormalMap:{value:null},clearcoatNormalMapTransform:{value:new Oe},clearcoatNormalScale:{value:new we(1,1)},clearcoatRoughness:{value:0},clearcoatRoughnessMap:{value:null},clearcoatRoughnessMapTransform:{value:new Oe},diffuseRoughness:{value:0},diffuseRoughnessMap:{value:null},diffuseRoughnessMapTransform:{value:new Oe},dispersion:{value:0},retroreflectivity:{value:0},iridescence:{value:0},iridescenceMap:{value:null},iridescenceMapTransform:{value:new Oe},iridescenceIOR:{value:1.3},iridescenceThicknessMinimum:{value:100},iridescenceThicknessMaximum:{value:400},iridescenceThicknessMap:{value:null},iridescenceThicknessMapTransform:{value:new Oe},sheen:{value:0},sheenColor:{value:new Ze(0)},sheenColorMap:{value:null},sheenColorMapTransform:{value:new Oe},sheenRoughness:{value:1},sheenRoughnessMap:{value:null},sheenRoughnessMapTransform:{value:new Oe},transmission:{value:0},transmissionMap:{value:null},transmissionMapTransform:{value:new Oe},transmissionSamplerSize:{value:new we},transmissionSamplerMap:{value:null},thickness:{value:0},thicknessMap:{value:null},thicknessMapTransform:{value:new Oe},attenuationDistance:{value:0},attenuationColor:{value:new Ze(0)},specularColor:{value:new Ze(1,1,1)},specularColorMap:{value:null},specularColorMapTransform:{value:new Oe},specularIntensity:{value:1},specularIntensityMap:{value:null},specularIntensityMapTransform:{value:new Oe},anisotropyVector:{value:new we},anisotropyMap:{value:null},anisotropyMapTransform:{value:new Oe}}]),vertexShader:Ve.meshphysical_vert,fragmentShader:Ve.meshphysical_frag};var ro={r:0,b:0,g:0},hm=new ot,Ju=new Oe;Ju.set(-1,0,0,0,1,0,0,0,1);function dm(i,e,t,n,s,r){let a=new Ze(0),o=s===!0?0:1,l,c,u=null,d=0,h=null,f=new WeakMap,x=null;function y(E){let S=E.isScene===!0?E.background:null;if(S&&S.isTexture){let g=S.mapping;(g===Wn||g===ai||g===Ws||g===Xs)&&E.backgroundBlurriness>0&&S.isPMREMTexture===!1?S=p(E):S=e.get(S)}return S}function p(E){let S=E.background,g=f.get(E);g===void 0&&(g={texture:null,version:0,blurriness:0,renderTarget:null,onTextureDispose:function(){g.texture.removeEventListener("dispose",g.onTextureDispose),g.texture=null,g.renderTarget.dispose(),g.renderTarget=null}},f.set(E,g));let b=E.backgroundBlurriness;if(g.texture!==S||g.version!==S.pmremVersion||g.blurriness!==b){let L=S.image;if(!(L&&(S.isCubeTexture===!0?L.length===6&&L.includes(void 0)===!1:L.height>0)))return null;x===null&&(x=new Fl(i)),g.renderTarget=x.fromTexture(S,b,g.renderTarget),g.texture!==S&&(g.texture!==null&&g.texture.removeEventListener("dispose",g.onTextureDispose),S.addEventListener("dispose",g.onTextureDispose),g.texture=S),g.version=S.pmremVersion,g.blurriness=b}return g.renderTarget.texture}function m(E){let S=!1,g=y(E);g===null?R(a,o):g&&g.isColor&&(R(g,1),S=!0);let b=i.xr.getEnvironmentBlendMode();b==="additive"?t.buffers.color.setClear(0,0,0,1,r):b==="alpha-blend"&&t.buffers.color.setClear(0,0,0,0,r),(i.autoClear||S)&&(t.buffers.depth.setTest(!0),t.buffers.depth.setMask(!0),t.buffers.color.setMask(!0),i.clear(i.autoClearColor,i.autoClearDepth,i.autoClearStencil))}function M(E,S){let g=y(S);g&&g.isCubeTexture?(c===void 0&&(c=new vt(new gn(1,1,1),new lt({name:"BackgroundCubeMaterial",uniforms:Ci(zn.backgroundCube.uniforms),vertexShader:zn.backgroundCube.vertexShader,fragmentShader:zn.backgroundCube.fragmentShader,side:Ht,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),c.geometry.deleteAttribute("normal"),c.geometry.deleteAttribute("uv"),c.onBeforeRender=function(b,L,A){this.matrixWorld.copyPosition(A.matrixWorld)},Object.defineProperty(c.material,"envMap",{get:function(){return this.uniforms.envMap.value}}),n.update(c)),c.material.uniforms.envMap.value=g,c.material.uniforms.backgroundBlurriness.value=S.backgroundBlurriness,c.material.uniforms.backgroundIntensity.value=S.backgroundIntensity,c.material.uniforms.backgroundRotation.value.setFromMatrix4(hm.makeRotationFromEuler(S.backgroundRotation)).transpose(),g.isRenderTargetTexture===!1&&c.material.uniforms.backgroundRotation.value.premultiply(Ju),c.material.toneMapped=qe.getTransfer(g.colorSpace)!==et,(u!==g||d!==g.version||h!==i.toneMapping)&&(c.material.needsUpdate=!0,u=g,d=g.version,h=i.toneMapping),c.layers.enableAll(),E.unshift(c,c.geometry,c.material,0,0,null)):g&&g.isTexture&&(l===void 0&&(l=new vt(new xn(2,2),new lt({name:"BackgroundMaterial",uniforms:Ci(zn.background.uniforms),vertexShader:zn.background.vertexShader,fragmentShader:zn.background.fragmentShader,side:ri,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),l.geometry.deleteAttribute("normal"),Object.defineProperty(l.material,"map",{get:function(){return this.uniforms.t2D.value}}),n.update(l)),l.material.uniforms.t2D.value=g,l.material.uniforms.backgroundIntensity.value=S.backgroundIntensity,l.material.toneMapped=qe.getTransfer(g.colorSpace)!==et,g.matrixAutoUpdate===!0&&g.updateMatrix(),l.material.uniforms.uvTransform.value.copy(g.matrix),(u!==g||d!==g.version||h!==i.toneMapping)&&(l.material.needsUpdate=!0,u=g,d=g.version,h=i.toneMapping),l.layers.enableAll(),E.unshift(l,l.geometry,l.material,0,0,null))}function R(E,S){E.getRGB(ro,Pl(i)),t.buffers.color.setClear(ro.r,ro.g,ro.b,S,r)}function w(){c!==void 0&&(c.geometry.dispose(),c.material.dispose(),c=void 0),l!==void 0&&(l.geometry.dispose(),l.material.dispose(),l=void 0),f=new WeakMap,x!==null&&(x.dispose(),x=null)}return{getClearColor:function(){return a},setClearColor:function(E,S=1){a.set(E),o=S,R(a,o)},getClearAlpha:function(){return o},setClearAlpha:function(E){o=E,R(a,o)},render:m,addToRenderList:M,dispose:w}}function fm(i,e){let t=i.getParameter(i.MAX_VERTEX_ATTRIBS),n={},s=h(null),r=s,a=!1;function o(U,O,N,F,G){let X=!1,z=d(U,F,N,O);r!==z&&(r=z,c(r.object)),X=f(U,F,N,G),X&&x(U,F,N,G),G!==null&&e.update(G,i.ELEMENT_ARRAY_BUFFER),(X||a)&&(a=!1,w(U,O,N,F),G!==null&&i.bindBuffer(i.ELEMENT_ARRAY_BUFFER,e.get(G).buffer))}function l(){return i.createVertexArray()}function c(U){return i.bindVertexArray(U)}function u(U){return i.deleteVertexArray(U)}function d(U,O,N,F){let G=F.wireframe===!0,X=n[O.id];X===void 0&&(X={},n[O.id]=X);let z=U.isInstancedMesh===!0?U.id:0,K=X[z];K===void 0&&(K={},X[z]=K);let H=K[N.id];H===void 0&&(H={},K[N.id]=H);let Q=H[G];return Q===void 0&&(Q=h(l()),H[G]=Q),Q}function h(U){let O=[],N=[],F=[];for(let G=0;G<t;G++)O[G]=0,N[G]=0,F[G]=0;return{geometry:null,program:null,wireframe:!1,newAttributes:O,enabledAttributes:N,attributeDivisors:F,object:U,attributes:{},index:null}}function f(U,O,N,F){let G=r.attributes,X=O.attributes,z=0,K=N.getAttributes();for(let H in K)if(K[H].location>=0){let ce=G[H],xe=X[H];if(xe===void 0&&(H==="instanceMatrix"&&U.instanceMatrix&&(xe=U.instanceMatrix),H==="instanceColor"&&U.instanceColor&&(xe=U.instanceColor)),ce===void 0||ce.attribute!==xe||xe&&ce.data!==xe.data)return!0;z++}return r.attributesNum!==z||r.index!==F}function x(U,O,N,F){let G={},X=O.attributes,z=0,K=N.getAttributes();for(let H in K)if(K[H].location>=0){let ce=X[H];ce===void 0&&(H==="instanceMatrix"&&U.instanceMatrix&&(ce=U.instanceMatrix),H==="instanceColor"&&U.instanceColor&&(ce=U.instanceColor));let xe={};xe.attribute=ce,ce&&ce.data&&(xe.data=ce.data),G[H]=xe,z++}r.attributes=G,r.attributesNum=z,r.index=F}function y(){let U=r.newAttributes;for(let O=0,N=U.length;O<N;O++)U[O]=0}function p(U){m(U,0)}function m(U,O){let N=r.newAttributes,F=r.enabledAttributes,G=r.attributeDivisors;N[U]=1,F[U]===0&&(i.enableVertexAttribArray(U),F[U]=1),G[U]!==O&&(i.vertexAttribDivisor(U,O),G[U]=O)}function M(){let U=r.newAttributes,O=r.enabledAttributes;for(let N=0,F=O.length;N<F;N++)O[N]!==U[N]&&(i.disableVertexAttribArray(N),O[N]=0)}function R(U,O,N,F,G,X,z){z===!0?i.vertexAttribIPointer(U,O,N,G,X):i.vertexAttribPointer(U,O,N,F,G,X)}function w(U,O,N,F){y();let G=F.attributes,X=N.getAttributes(),z=O.defaultAttributeValues;for(let K in X){let H=X[K];if(H.location>=0){let Q=G[K];if(Q===void 0&&(K==="instanceMatrix"&&U.instanceMatrix&&(Q=U.instanceMatrix),K==="instanceColor"&&U.instanceColor&&(Q=U.instanceColor)),Q!==void 0){let ce=Q.normalized,xe=Q.itemSize,Be=e.get(Q);if(Be===void 0)continue;let q=Be.buffer,re=Be.type,ye=Be.bytesPerElement,Re=re===i.INT||re===i.UNSIGNED_INT||Q.gpuType===ba;if(Q.isInterleavedBufferAttribute){let fe=Q.data,ze=fe.isInterleavedBuffer===!0?fe.stride:fe.itemSize,ut=Q.offset;if(fe.isInstancedInterleavedBuffer||fe.isInstancedBufferAttribute){for(let Ie=0;Ie<H.locationSize;Ie++)m(H.location+Ie,fe.meshPerAttribute);U.isInstancedMesh!==!0&&F._maxInstanceCount===void 0&&(F._maxInstanceCount=fe.meshPerAttribute*fe.count)}else for(let Ie=0;Ie<H.locationSize;Ie++)p(H.location+Ie);i.bindBuffer(i.ARRAY_BUFFER,q);for(let Ie=0;Ie<H.locationSize;Ie++)R(H.location+Ie,xe/H.locationSize,re,ce,ze*ye,(ut+xe/H.locationSize*Ie)*ye,Re)}else{if(Q.isInstancedBufferAttribute){for(let fe=0;fe<H.locationSize;fe++)m(H.location+fe,Q.meshPerAttribute);U.isInstancedMesh!==!0&&F._maxInstanceCount===void 0&&(F._maxInstanceCount=Q.meshPerAttribute*Q.count)}else for(let fe=0;fe<H.locationSize;fe++)p(H.location+fe);i.bindBuffer(i.ARRAY_BUFFER,q);for(let fe=0;fe<H.locationSize;fe++)R(H.location+fe,xe/H.locationSize,re,ce,xe*ye,xe/H.locationSize*fe*ye,Re)}}else if(z!==void 0){let ce=z[K];if(ce!==void 0)switch(ce.length){case 2:i.vertexAttrib2fv(H.location,ce);break;case 3:i.vertexAttrib3fv(H.location,ce);break;case 4:i.vertexAttrib4fv(H.location,ce);break;default:i.vertexAttrib1fv(H.location,ce)}}}}M()}function E(){L();for(let U in n){let O=n[U];for(let N in O){let F=O[N];for(let G in F){let X=F[G];for(let z in X)u(X[z].object),delete X[z];delete F[G]}}delete n[U]}}function S(U){if(n[U.id]===void 0)return;let O=n[U.id];for(let N in O){let F=O[N];for(let G in F){let X=F[G];for(let z in X)u(X[z].object),delete X[z];delete F[G]}}delete n[U.id]}function g(U){for(let O in n){let N=n[O];for(let F in N){let G=N[F];if(G[U.id]===void 0)continue;let X=G[U.id];for(let z in X)u(X[z].object),delete X[z];delete G[U.id]}}}function b(U){for(let O in n){let N=n[O],F=U.isInstancedMesh===!0?U.id:0,G=N[F];if(G!==void 0){for(let X in G){let z=G[X];for(let K in z)u(z[K].object),delete z[K];delete G[X]}delete N[F],Object.keys(N).length===0&&delete n[O]}}}function L(){A(),a=!0,r!==s&&(r=s,c(r.object))}function A(){s.geometry=null,s.program=null,s.wireframe=!1}return{setup:o,reset:L,resetDefaultState:A,dispose:E,releaseStatesOfGeometry:S,releaseStatesOfObject:b,releaseStatesOfProgram:g,initAttributes:y,enableAttribute:p,disableUnusedAttributes:M}}function pm(i,e,t){let n;function s(l){n=l}function r(l,c){i.drawArrays(n,l,c),t.update(c,n,1)}function a(l,c,u){u!==0&&(i.drawArraysInstanced(n,l,c,u),t.update(c,n,u))}function o(l,c,u){if(u===0)return;e.get("WEBGL_multi_draw").multiDrawArraysWEBGL(n,l,0,c,0,u);let h=0;for(let f=0;f<u;f++)h+=c[f];t.update(h,n,1)}this.setMode=s,this.render=r,this.renderInstances=a,this.renderMultiDraw=o}function mm(i,e,t,n){let s;function r(){if(s!==void 0)return s;if(e.has("EXT_texture_filter_anisotropic")===!0){let g=e.get("EXT_texture_filter_anisotropic");s=i.getParameter(g.MAX_TEXTURE_MAX_ANISOTROPY_EXT)}else s=0;return s}function a(g){return!(g!==yn&&n.convert(g)!==i.getParameter(i.IMPLEMENTATION_COLOR_READ_FORMAT))}function o(g){let b=g===vn&&(e.has("EXT_color_buffer_half_float")||e.has("EXT_color_buffer_float"));return!(g!==Qt&&g!==Wt&&!b&&n.convert(g)!==i.getParameter(i.IMPLEMENTATION_COLOR_READ_TYPE))}function l(g){if(g==="highp"){if(i.getShaderPrecisionFormat(i.VERTEX_SHADER,i.HIGH_FLOAT).precision>0&&i.getShaderPrecisionFormat(i.FRAGMENT_SHADER,i.HIGH_FLOAT).precision>0)return"highp";g="mediump"}return g==="mediump"&&i.getShaderPrecisionFormat(i.VERTEX_SHADER,i.MEDIUM_FLOAT).precision>0&&i.getShaderPrecisionFormat(i.FRAGMENT_SHADER,i.MEDIUM_FLOAT).precision>0?"mediump":"lowp"}let c=t.precision!==void 0?t.precision:"highp",u=l(c);u!==c&&(Ue("WebGLRenderer:",c,"not supported, using",u,"instead."),c=u);let d=t.reversedDepthBuffer===!0&&e.has("EXT_clip_control"),h=t.logarithmicDepthBuffer===!0&&d===!1;t.reversedDepthBuffer===!0&&d===!1&&Ue("WebGLRenderer: Unable to use reversed depth buffer due to missing EXT_clip_control extension. Fallback to default depth buffer."),t.logarithmicDepthBuffer===!0&&d===!0&&Ue("WebGLRenderer: Logarithmic depth buffer is ignored when reversed depth buffer is enabled.");let f=i.getParameter(i.MAX_TEXTURE_IMAGE_UNITS),x=i.getParameter(i.MAX_VERTEX_TEXTURE_IMAGE_UNITS),y=i.getParameter(i.MAX_TEXTURE_SIZE),p=i.getParameter(i.MAX_CUBE_MAP_TEXTURE_SIZE),m=i.getParameter(i.MAX_VERTEX_ATTRIBS),M=i.getParameter(i.MAX_VERTEX_UNIFORM_VECTORS),R=i.getParameter(i.MAX_VARYING_VECTORS),w=i.getParameter(i.MAX_FRAGMENT_UNIFORM_VECTORS),E=i.getParameter(i.MAX_SAMPLES),S=i.getParameter(i.SAMPLES);return{isWebGL2:!0,getMaxAnisotropy:r,getMaxPrecision:l,textureFormatReadable:a,textureTypeReadable:o,precision:c,logarithmicDepthBuffer:h,reversedDepthBuffer:d,maxTextures:f,maxVertexTextures:x,maxTextureSize:y,maxCubemapSize:p,maxAttributes:m,maxVertexUniforms:M,maxVaryings:R,maxFragmentUniforms:w,maxSamples:E,samples:S}}function gm(i){let e=this,t=null,n=0,s=!1,r=!1,a=new dn,o=new Oe,l={value:null,needsUpdate:!1};this.uniform=l,this.numPlanes=0,this.numIntersection=0,this.init=function(d,h){let f=d.length!==0||h||n!==0||s;return s=h,n=d.length,f},this.beginShadows=function(){r=!0,u(null)},this.endShadows=function(){r=!1},this.setGlobalState=function(d,h){t=u(d,h,0)},this.setState=function(d,h,f){let x=d.clippingPlanes,y=d.clipIntersection,p=d.clipShadows,m=i.get(d);if(!s||x===null||x.length===0||r&&!p)r?u(null):c();else{let M=r?0:n,R=M*4,w=m.clippingState||null;l.value=w,w=u(x,h,R,f);for(let E=0;E!==R;++E)w[E]=t[E];m.clippingState=w,this.numIntersection=y?this.numPlanes:0,this.numPlanes+=M}};function c(){l.value!==t&&(l.value=t,l.needsUpdate=n>0),e.numPlanes=n,e.numIntersection=0}function u(d,h,f,x){let y=d!==null?d.length:0,p=null;if(y!==0){if(p=l.value,x!==!0||p===null){let m=f+y*4,M=h.matrixWorldInverse;o.getNormalMatrix(M),(p===null||p.length<m)&&(p=new Float32Array(m));for(let R=0,w=f;R!==y;++R,w+=4)a.copy(d[R]).applyMatrix4(M,o),a.normal.toArray(p,w),p[w+3]=a.constant}l.value=p,l.needsUpdate=!0}return e.numPlanes=y,e.numIntersection=0,p}}var Du=256,xm=3,_m=20,$u=256,Qu=16,vm=3,ym=new I,bm=new Ze,co=class i{constructor(e){this._renderer=e,this._cubeSize=0,this._sourceTarget=null,this._cubeMapGenerator=new oo(e,"PMREM"),this._blurMaterial=null,this._ggxMaterial=null,this._integrationMaterial=null}fromScene(e,t=0,n=.1,s=100,r={}){let{size:a=256,position:o=ym}=r,l=this._renderer;this._setSize(a);let c=this._allocateTarget(),u=this._getSourceTarget(!0);t>0&&(u.texture.mipmapsAutoUpdate=!1);let d=l.autoClear,h=l.autoClearColor,f=l.autoClearDepth,x=l.autoClearStencil,y=e.background;l.autoClear=!0,l.autoClearColor=!0,l.autoClearDepth=!0,l.autoClearStencil=!0,y===null&&(e.background=l.getClearColor(bm));let p=new ts(n,s,u);return p.position.copy(o),p.update(l,e),l.autoClear=d,l.autoClearColor=h,l.autoClearDepth=f,l.autoClearStencil=x,e.background=y,t>0&&(u.texture.mipmapsAutoUpdate=!0,this._blur(c,t)),this._applyPMREM(c),c}fromEquirectangular(e,t=null){return this._fromTexture(e,t)}fromCubemap(e,t=null){return this._fromTexture(e,t)}compileCubemapShader(){this._cubeMapGenerator.compileCubemapShader()}compileEquirectangularShader(){this._cubeMapGenerator.compileEquirectangularShader()}dispose(){this._sourceTarget!==null&&this._sourceTarget.dispose(),this._blurMaterial!==null&&this._blurMaterial.dispose(),this._ggxMaterial!==null&&this._ggxMaterial.dispose(),this._integrationMaterial!==null&&this._integrationMaterial.dispose(),this._cubeMapGenerator.dispose()}static lodToRoughness(e,t){return t>0?1-Math.sqrt(1-e/t):0}_setSize(e){this._cubeSize=Math.max(Du,io(e))}_fromTexture(e,t){e.mapping===Wn||e.mapping===ai?this._setSize(e.image.length===0?Du:e.image[0].width||e.image[0].image.width):this._setSize(e.image.width/4);let n=t||this._allocateTarget();return this._cubeMapGenerator.fromTexture(e,this._getSourceTarget()),this._applyPMREM(n),n}_allocateTarget(){let e=this._cubeSize,t=lo(e,!1,!1),n=Math.log2(e)-xm;for(let s=0;s<=n;s++)t.texture.mipmaps.push({width:e>>s,height:e>>s});return t.texture.name="PMREM",t.texture.isPMREMTexture=!0,t}_getSourceTarget(e=!1){let t=this._cubeSize,n=this._sourceTarget;return(n===null||n.width!==t||e&&n.depthBuffer===!1)&&(n!==null&&n.dispose(),this._sourceTarget=lo(t,!0,e)),this._sourceTarget}_applyPMREM(e){this._ggxMaterial===null&&(this._ggxMaterial=Sm(),this._integrationMaterial=Mm());let t=this._cubeSize,n=e.texture.mipmaps.length-1,s=this._ggxMaterial.uniforms;s.envMap.value=this._sourceTarget.texture;let r=this._integrationMaterial.uniforms;r.envMap.value=this._sourceTarget.texture,r.sourceLod.value=Math.log2(t/Qu);for(let a=0;a<=n;a++){let o=i.lodToRoughness(a,n);if(a>n-vm)r.roughness.value=o,this._cubeMapGenerator.render(e,a,this._integrationMaterial);else{let l=o>0?Math.log2(t)+.5*Math.log2(6/($u*Math.pow(o,4)))+.5:0;s.roughness.value=o,s.lodBias.value=l,this._cubeMapGenerator.render(e,a,this._ggxMaterial)}}}_blur(e,t){this._blurMaterial===null&&(this._blurMaterial=wm());let n=this._blurMaterial,s=n.uniforms,r=this._sourceTarget;s.sigma.value=Math.min(t,Math.PI)/Math.SQRT2,s.envMap.value=r.texture,this._cubeMapGenerator.render(e,0,n),s.envMap.value=e.texture,this._cubeMapGenerator.render(r,0,n)}};function Sm(){return os("PMREMGGXConvolution",{envMap:{value:null},roughness:{value:0},lodBias:{value:0}},`

		#define GGX_SAMPLES ${$u}u

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float roughness;
		uniform float lodBias;

		#include <common>

		// Van der Corput radical inverse
		float radicalInverse_VdC( uint bits ) {

			bits = ( bits << 16u ) | ( bits >> 16u );
			bits = ( ( bits & 0x55555555u ) << 1u ) | ( ( bits & 0xAAAAAAAAu ) >> 1u );
			bits = ( ( bits & 0x33333333u ) << 2u ) | ( ( bits & 0xCCCCCCCCu ) >> 2u );
			bits = ( ( bits & 0x0F0F0F0Fu ) << 4u ) | ( ( bits & 0xF0F0F0F0u ) >> 4u );
			bits = ( ( bits & 0x00FF00FFu ) << 8u ) | ( ( bits & 0xFF00FF00u ) >> 8u );
			return float( bits ) * 2.3283064365386963e-10; // / 0x100000000

		}

		// Hammersley sequence
		vec2 hammersley( uint i, uint N ) {

			return vec2( float( i ) / float( N ), radicalInverse_VdC( i ) );

		}

		void main() {

			vec3 N = normalize( vWorldDirection );

			// For very low roughness, just sample the environment directly
			if ( roughness < 0.001 ) {

				gl_FragColor = vec4( textureLod( envMap, N, 0.0 ).rgb, 1.0 );
				return;

			}

			float alpha = roughness * roughness;
			float alpha2 = alpha * alpha;

			// Tangent space basis for VNDF sampling
			vec3 up = abs( N.z ) < 0.999 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
			vec3 tangent = normalize( cross( up, N ) );
			vec3 bitangent = cross( N, tangent );

			vec3 prefilteredColor = vec3( 0.0 );
			float totalWeight = 0.0;

			for ( uint i = 0u; i < GGX_SAMPLES; i ++ ) {

				vec2 Xi = hammersley( i, GGX_SAMPLES );

				// With V = N, sample the reflected direction directly.
				float invQ = 1.0 / ( 1.0 - Xi.x + alpha2 * Xi.x );
				float NdotL = ( 1.0 - Xi.x - alpha2 * Xi.x ) * invQ;

				if ( NdotL > 0.0 ) {

					float phi = 2.0 * PI * Xi.y;
					float sinTheta = 2.0 * alpha * sqrt( Xi.x * ( 1.0 - Xi.x ) ) * invQ;
					vec3 L = N * NdotL + ( tangent * cos( phi ) + bitangent * sin( phi ) ) * sinTheta;

					// Match the source mip to the sample's solid angle. The terms
					// independent of the sample are precomputed in lodBias.
					float d = alpha2 * invQ;
					float lod = max( log2( d ) + lodBias, 0.0 );

					// Weight by NdotL for the split-sum approximation
					prefilteredColor += textureLod( envMap, L, lod ).rgb * NdotL;
					totalWeight += NdotL;

				}

			}

			gl_FragColor = vec4( prefilteredColor / totalWeight, 1.0 );

		}
	`)}function Mm(){return os("PMREMGGXIntegration",{envMap:{value:null},roughness:{value:0},sourceLod:{value:0},sourceSize:{value:Qu}},`

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float roughness;
		uniform float sourceLod;
		uniform int sourceSize;

		void main() {

			vec3 N = normalize( vWorldDirection );

			float alpha = roughness * roughness;
			float alpha2 = alpha * alpha;

			float texelSize = 2.0 / float( sourceSize );

			vec3 prefilteredColor = vec3( 0.0 );
			float totalWeight = 0.0;

			// Pair opposite texels: only the one in N's hemisphere contributes.
			for ( int face = 0; face < 3; face ++ ) {

				for ( int y = 0; y < sourceSize; y ++ ) {

					for ( int x = 0; x < sourceSize; x ++ ) {

						vec2 uv = ( vec2( x, y ) + 0.5 ) * texelSize - 1.0;
						vec3 texelDirection = face == 0 ? vec3( 1.0, uv ) : ( face == 1 ? vec3( uv.x, 1.0, uv.y ) : vec3( uv, 1.0 ) );

						float invDistance = inversesqrt( 1.0 + dot( uv, uv ) );
						float NdotL = dot( N, texelDirection );
						texelDirection *= NdotL < 0.0 ? - 1.0 : 1.0;
						NdotL = abs( NdotL ) * invDistance;

						// With V = N, NdotH squared is ( 1 + NdotL ) / 2. Common factors
						// in the GGX distribution and texel solid angle cancel when normalized.
						float d = 1.0 + alpha2 + ( alpha2 - 1.0 ) * NdotL;
						float weight = NdotL * invDistance * invDistance * invDistance / ( d * d );

						prefilteredColor += textureLod( envMap, texelDirection, sourceLod ).rgb * weight;
						totalWeight += weight;

					}

				}

			}

			gl_FragColor = vec4( prefilteredColor / totalWeight, 1.0 );

		}
	`)}function wm(){return os("PMREMSphericalGaussianBlur",{envMap:{value:null},sigma:{value:0}},`

		#define SAMPLES ${_m}
		#define GOLDEN_ANGLE 2.39996322973

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float sigma;

		#include <common>

		void main() {

			vec3 outputDirection = normalize( vWorldDirection );

			vec3 up = abs( outputDirection.z ) < 0.999 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
			vec3 tangent = normalize( cross( up, outputDirection ) );
			vec3 bitangent = cross( outputDirection, tangent );

			// Truncate the kernel at three standard deviations or at the antipode.
			float thetaMax = min( 3.0 * sigma, PI );
			float truncation = 1.0 - exp( - 0.5 * thetaMax * thetaMax / ( sigma * sigma ) );

			vec3 accumColor = vec3( 0.0 );
			float accumWeight = 0.0;

			for ( int i = 0; i < SAMPLES; i ++ ) {

				// Stratified inverse-CDF sampling of the Gaussian, placed on a golden-angle spiral.
				float stratum = ( float( i ) + 0.5 ) / float( SAMPLES );
				float theta = sigma * sqrt( - 2.0 * log( 1.0 - stratum * truncation ) );
				float phi = float( i ) * GOLDEN_ANGLE;

				vec3 offset = cos( phi ) * tangent + sin( phi ) * bitangent;
				vec3 sampleDirection = cos( theta ) * outputDirection + sin( theta ) * offset;

				// Correct the planar sample density to solid angle.
				float weight = sin( theta ) / theta;

				accumColor += weight * textureLod( envMap, sampleDirection, 0.0 ).rgb;
				accumWeight += weight;

			}

			gl_FragColor = vec4( accumColor / accumWeight, 1.0 );

		}
	`)}function Tm(i){let e=new WeakMap,t=new WeakMap,n=null;function s(h,f=!1){return h==null?null:f?a(h):r(h)}function r(h){if(h&&h.isTexture){let f=h.mapping;if(f===Ws||f===Xs)if(e.has(h)){let x=e.get(h).texture;return o(x,h.mapping)}else{let x=h.image;if(x&&x.height>0){let y=new er(x.height);return y.fromEquirectangularTexture(i,h),e.set(h,y),h.addEventListener("dispose",c),o(y.texture,h.mapping)}else return null}}return h}function a(h){if(h&&h.isTexture&&h.isPMREMTexture!==!0){let f=h.mapping,x=f===Ws||f===Xs,y=f===Wn||f===ai;if(x||y){let p=t.get(h),m=p!==void 0?p.texture.pmremVersion:0;if(h.isRenderTargetTexture&&h.pmremVersion!==m)return n===null&&(n=new co(i)),p=x?n.fromEquirectangular(h,p):n.fromCubemap(h,p),p.texture.pmremVersion=h.pmremVersion,t.set(h,p),p.texture;if(p!==void 0)return p.texture;{let M=h.image;return x&&M&&M.height>0||y&&M&&l(M)?(n===null&&(n=new co(i)),p=x?n.fromEquirectangular(h):n.fromCubemap(h),p.texture.pmremVersion=h.pmremVersion,t.set(h,p),h.addEventListener("dispose",u),p.texture):null}}}return h}function o(h,f){return f===Ws?h.mapping=Wn:f===Xs&&(h.mapping=ai),h}function l(h){let f=0,x=6;for(let y=0;y<x;y++)h[y]!==void 0&&f++;return f===x}function c(h){let f=h.target;f.removeEventListener("dispose",c);let x=e.get(f);x!==void 0&&(e.delete(f),x.dispose())}function u(h){let f=h.target;f.removeEventListener("dispose",u);let x=t.get(f);x!==void 0&&(t.delete(f),x.dispose())}function d(){e=new WeakMap,t=new WeakMap,n!==null&&(n.dispose(),n=null)}return{get:s,dispose:d}}function Em(i){let e={};function t(n){if(e[n]!==void 0)return e[n];let s=i.getExtension(n);return e[n]=s,s}return{has:function(n){return t(n)!==null},init:function(){t("EXT_color_buffer_float"),t("WEBGL_clip_cull_distance"),t("OES_texture_float_linear"),t("EXT_color_buffer_half_float"),t("WEBGL_multisampled_render_to_texture"),t("WEBGL_render_shared_exponent")},get:function(n){let s=t(n);return s===null&&Rn("WebGLRenderer: "+n+" extension not supported."),s}}}function Am(i,e,t,n){let s={},r=new WeakMap,a=new FinalizationRegistry(x=>delete s[x]);function o(x){l(x.target)}function l(x){x.index!==null&&e.remove(x.index);for(let p in x.attributes)e.remove(x.attributes[p]);x.removeEventListener("dispose",o),delete s[x.id],a.unregister(x);let y=r.get(x);y&&(e.remove(y),r.delete(x)),n.releaseStatesOfGeometry(x),x.isInstancedBufferGeometry===!0&&delete x._maxInstanceCount,t.memory.geometries--}function c(x,y){return s[y.id]!==void 0||(y.addEventListener("dispose",o),s[y.id]=new WeakRef(y),a.register(y,y.id,y),t.memory.geometries++),y}function u(x){let y=x.attributes;for(let p in y)e.update(y[p],i.ARRAY_BUFFER)}function d(x){let y=x.index,p=x.attributes.position,m=0;if(p===void 0)return;let M=y!==null?y.count:p.count-1,R=p.count>=65535?ws:Ms,w=new R(Math.ceil(M/3)*6,1),E=w.array;if(y!==null){let g=y.array;m=y.version;for(let b=0,L=0;b<M;b+=3){let A=g[b+0],U=g[b+1],O=g[b+2];E[L++]=A,E[L++]=U,E[L++]=U,E[L++]=O,E[L++]=O,E[L++]=A}}else{m=p.version;for(let g=0,b=0;g<M;g+=3){let L=g+0,A=g+1,U=g+2;E[b++]=L,E[b++]=A,E[b++]=A,E[b++]=U,E[b++]=U,E[b++]=L}}w.version=m;let S=r.get(x);S&&e.remove(S),r.set(x,w)}function h(x){let y=r.get(x);if(y){let p=x.index;p!==null&&y.version<p.version&&d(x)}else d(x);return r.get(x)}function f(){for(let x in s){let y=s[x].deref();y!==void 0&&l(y)}}return{get:c,update:u,getWireframeAttribute:h,dispose:f}}function Rm(i,e,t){let n;function s(d){n=d}let r,a;function o(d){r=d.type,a=d.bytesPerElement}function l(d,h){i.drawElements(n,h,r,d*a),t.update(h,n,1)}function c(d,h,f){f!==0&&(i.drawElementsInstanced(n,h,r,d*a,f),t.update(h,n,f))}function u(d,h,f){if(f===0)return;e.get("WEBGL_multi_draw").multiDrawElementsWEBGL(n,h,0,r,d,0,f);let y=0;for(let p=0;p<f;p++)y+=h[p];t.update(y,n,1)}this.setMode=s,this.setIndex=o,this.render=l,this.renderInstances=c,this.renderMultiDraw=u}function Cm(i){let e={geometries:0,textures:0},t={frame:0,calls:0,triangles:0,points:0,lines:0};function n(r,a,o){switch(t.calls++,a){case i.TRIANGLES:t.triangles+=o*(r/3);break;case i.LINES:t.lines+=o*(r/2);break;case i.LINE_STRIP:t.lines+=o*(r-1);break;case i.LINE_LOOP:t.lines+=o*r;break;case i.POINTS:t.points+=o*r;break;default:Ne("WebGLInfo: Unknown draw mode:",a);break}}function s(){t.calls=0,t.triangles=0,t.points=0,t.lines=0}return{memory:e,render:t,programs:null,autoReset:!0,reset:s,update:n}}function Im(i,e,t){let n=new WeakMap,s=new nt;function r(a,o,l){let c=a.morphTargetInfluences,u=o.morphAttributes.position||o.morphAttributes.normal||o.morphAttributes.color,d=u!==void 0?u.length:0,h=n.get(o);if(h===void 0||h.count!==d){let L=function(){g.dispose(),n.delete(o),o.removeEventListener("dispose",L)};h!==void 0&&h.texture.dispose();let f=o.morphAttributes.position!==void 0,x=o.morphAttributes.normal!==void 0,y=o.morphAttributes.color!==void 0,p=o.morphAttributes.position||[],m=o.morphAttributes.normal||[],M=o.morphAttributes.color||[],R=0;f===!0&&(R=1),x===!0&&(R=2),y===!0&&(R=3);let w=o.attributes.position.count*R,E=1;w>e.maxTextureSize&&(E=Math.ceil(w/e.maxTextureSize),w=e.maxTextureSize);let S=new Float32Array(w*E*4*d),g=new bs(S,w,E,d);g.type=Wt,g.needsUpdate=!0;let b=R*4;for(let A=0;A<d;A++){let U=p[A],O=m[A],N=M[A],F=w*E*4*A;for(let G=0;G<U.count;G++){let X=G*b;f===!0&&(s.fromBufferAttribute(U,G),S[F+X+0]=s.x,S[F+X+1]=s.y,S[F+X+2]=s.z,S[F+X+3]=0),x===!0&&(s.fromBufferAttribute(O,G),S[F+X+4]=s.x,S[F+X+5]=s.y,S[F+X+6]=s.z,S[F+X+7]=0),y===!0&&(s.fromBufferAttribute(N,G),S[F+X+8]=s.x,S[F+X+9]=s.y,S[F+X+10]=s.z,S[F+X+11]=N.itemSize===4?s.w:1)}}h={count:d,texture:g,size:new we(w,E)},n.set(o,h),o.addEventListener("dispose",L)}if(a.isInstancedMesh===!0&&a.morphTexture!==null)l.getUniforms().setValue(i,"morphTexture",a.morphTexture,t);else{let f=0;for(let y=0;y<c.length;y++)f+=c[y];let x=o.morphTargetsRelative?1:1-f;l.getUniforms().setValue(i,"morphTargetBaseInfluence",x),l.getUniforms().setValue(i,"morphTargetInfluences",c)}l.getUniforms().setValue(i,"morphTargetsTexture",h.texture,t),l.getUniforms().setValue(i,"morphTargetsTextureSize",h.size)}return{update:r}}function Pm(i,e,t,n,s){let r=new WeakMap;function a(c){let u=s.render.frame,d=c.geometry,h=e.get(c,d);if(r.get(h)!==u&&(e.update(h),r.set(h,u)),c.isInstancedMesh&&(c.hasEventListener("dispose",l)===!1&&c.addEventListener("dispose",l),r.get(c)!==u&&(t.update(c.instanceMatrix,i.ARRAY_BUFFER),c.instanceColor!==null&&t.update(c.instanceColor,i.ARRAY_BUFFER),r.set(c,u))),c.isSkinnedMesh){let f=c.skeleton;r.get(f)!==u&&(f.update(),r.set(f,u))}return h}function o(){r=new WeakMap}function l(c){let u=c.target;u.removeEventListener("dispose",l),n.releaseStatesOfObject(u),t.remove(u.instanceMatrix),u.instanceColor!==null&&t.remove(u.instanceColor)}return{update:a,dispose:o}}var Dm={[ll]:"LINEAR_TONE_MAPPING",[cl]:"REINHARD_TONE_MAPPING",[ul]:"CINEON_TONE_MAPPING",[hl]:"ACES_FILMIC_TONE_MAPPING",[fl]:"AGX_TONE_MAPPING",[pl]:"NEUTRAL_TONE_MAPPING",[dl]:"CUSTOM_TONE_MAPPING"};function Lm(i,e,t,n,s,r){let a=new St(e,t,{type:i,depthBuffer:s,stencilBuffer:r,samples:n?4:0,storeMultisampledDepthBuffer:!1,storeMultisampledStencilBuffer:!1,resolveDepthBuffer:!1,resolveStencilBuffer:!1}),o=null,l=null,c=null,u=new zt;u.setAttribute("position",new pt([-1,3,0,-1,-1,0,3,-1,0],3)),u.setAttribute("uv",new pt([0,2,0,0,2,0],2));let d=new aa({uniforms:{tDiffuse:{value:null}},vertexShader:`
			precision highp float;

			uniform mat4 modelViewMatrix;
			uniform mat4 projectionMatrix;

			attribute vec3 position;
			attribute vec2 uv;

			varying vec2 vUv;

			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,fragmentShader:`
			precision highp float;

			uniform sampler2D tDiffuse;

			varying vec2 vUv;

			#include <tonemapping_pars_fragment>
			#include <colorspace_pars_fragment>

			void main() {
				gl_FragColor = texture2D( tDiffuse, vUv );

				#ifdef LINEAR_TONE_MAPPING
					gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );
				#elif defined( REINHARD_TONE_MAPPING )
					gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );
				#elif defined( CINEON_TONE_MAPPING )
					gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );
				#elif defined( ACES_FILMIC_TONE_MAPPING )
					gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );
				#elif defined( AGX_TONE_MAPPING )
					gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );
				#elif defined( NEUTRAL_TONE_MAPPING )
					gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );
				#elif defined( CUSTOM_TONE_MAPPING )
					gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );
				#endif

				#ifdef SRGB_TRANSFER
					gl_FragColor = sRGBTransferOETF( gl_FragColor );
				#endif
			}`,depthTest:!1,depthWrite:!1}),h=new vt(u,d),f=new es(-1,1,1,-1,0,1),x=null,y=null,p=!1,m,M=null,R=[],w=!1,E=performance.now();this.setSize=function(S,g){a.setSize(S,g),o!==null&&o.setSize(S,g),l!==null&&l.setSize(S,g);for(let b=0;b<R.length;b++){let L=R[b];L.setSize&&L.setSize(S,g)}},this.setEffects=function(S){R=S,w=R.length>0&&R[0].isRenderPass===!0;let g=a.width,b=a.height;R.length>0&&o===null&&(o=new St(g,b,{type:vn,depthBuffer:!1,stencilBuffer:!1}),l=new St(g,b,{type:vn,depthBuffer:!1,stencilBuffer:!1}));let L=s===!0&&R.some(A=>A.needsDepthTexture===!0);L!==(a.depthTexture!==null)&&(L===!0&&c===null&&(c=new mn(g,b),r===!0&&(c.format=Nn,c.type=Ai)),a.dispose(),a.depthTexture=L?c:null,a.resolveDepthBuffer=L,a.storeMultisampledDepthBuffer=L);for(let A=0;A<R.length;A++){let U=R[A];U.setSize&&U.setSize(g,b),L&&U.needsDepthTexture===!0&&U.setDepthTexture&&U.setDepthTexture(c)}},this.begin=function(S,g){if(p||S.toneMapping===Ln&&R.length===0)return!1;if(M=g,g!==null){let b=g.width,L=g.height;(a.width!==b||a.height!==L)&&this.setSize(b,L)}return w===!1&&S.setRenderTarget(a),m=S.toneMapping,S.toneMapping=Ln,!0},this.hasRenderPass=function(){return w},this.end=function(S){S.toneMapping=m,p=!0;let g=performance.now(),b=(g-E)/1e3;E=g;let L=a,A=o;for(let U=0;U<R.length;U++){let O=R[U];O.enabled!==!1&&(O.render(S,A,L,b),O.needsSwap!==!1&&(L=A,A=A===o?l:o))}if(x!==S.outputColorSpace||y!==S.toneMapping){x=S.outputColorSpace,y=S.toneMapping,d.defines={},qe.getTransfer(x)===et&&(d.defines.SRGB_TRANSFER="");let U=Dm[y];U&&(d.defines[U]=""),d.needsUpdate=!0}d.uniforms.tDiffuse.value=L.texture,S.setRenderTarget(M),S.render(h,f),M=null,p=!1},this.isCompositing=function(){return p},this.dispose=function(){a.dispose(),o!==null&&o.dispose(),l!==null&&l.dispose(),c!==null&&c.dispose(),u.dispose(),d.dispose()}}var eh=new Ct,th=new mn(1,1),nh=new Is(1),ih=new bs,sh=new Zr,rh=new Rs,Lu=[],Nu=[],Uu=new Float32Array(16),zu=new Float32Array(9),Fu=new Float32Array(4);function ls(i,e,t){let n=i[0];if(n<=0||n>0)return i;let s=e*t,r=Lu[s];if(r===void 0&&(r=new Float32Array(s),Lu[s]=r),e!==0){n.toArray(r,0);for(let a=1,o=0;a!==e;++a)o+=t,i[a].toArray(r,o)}return r}function wt(i,e){if(i.length!==e.length)return!1;for(let t=0,n=i.length;t<n;t++)if(i[t]!==e[t])return!1;return!0}function Tt(i,e){for(let t=0,n=e.length;t<n;t++)i[t]=e[t]}function ho(i,e){let t=Nu[e];t===void 0&&(t=new Int32Array(e),Nu[e]=t);for(let n=0;n!==e;++n)t[n]=i.allocateTextureUnit();return t}function Nm(i,e){let t=this.cache;t[0]!==e&&(i.uniform1f(this.addr,e),t[0]=e)}function Um(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(i.uniform2f(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(wt(t,e))return;i.uniform2fv(this.addr,e),Tt(t,e)}}function zm(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(i.uniform3f(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else if(e.r!==void 0)(t[0]!==e.r||t[1]!==e.g||t[2]!==e.b)&&(i.uniform3f(this.addr,e.r,e.g,e.b),t[0]=e.r,t[1]=e.g,t[2]=e.b);else{if(wt(t,e))return;i.uniform3fv(this.addr,e),Tt(t,e)}}function Fm(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(i.uniform4f(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(wt(t,e))return;i.uniform4fv(this.addr,e),Tt(t,e)}}function Om(i,e){let t=this.cache,n=e.elements;if(n===void 0){if(wt(t,e))return;i.uniformMatrix2fv(this.addr,!1,e),Tt(t,e)}else{if(wt(t,n))return;Fu.set(n),i.uniformMatrix2fv(this.addr,!1,Fu),Tt(t,n)}}function Bm(i,e){let t=this.cache,n=e.elements;if(n===void 0){if(wt(t,e))return;i.uniformMatrix3fv(this.addr,!1,e),Tt(t,e)}else{if(wt(t,n))return;zu.set(n),i.uniformMatrix3fv(this.addr,!1,zu),Tt(t,n)}}function km(i,e){let t=this.cache,n=e.elements;if(n===void 0){if(wt(t,e))return;i.uniformMatrix4fv(this.addr,!1,e),Tt(t,e)}else{if(wt(t,n))return;Uu.set(n),i.uniformMatrix4fv(this.addr,!1,Uu),Tt(t,n)}}function Vm(i,e){let t=this.cache;e=Number(e),t[0]!==e&&(i.uniform1i(this.addr,e),t[0]=e)}function Gm(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(i.uniform2i(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(wt(t,e))return;i.uniform2iv(this.addr,e),Tt(t,e)}}function Hm(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(i.uniform3i(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else{if(wt(t,e))return;i.uniform3iv(this.addr,e),Tt(t,e)}}function Wm(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(i.uniform4i(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(wt(t,e))return;i.uniform4iv(this.addr,e),Tt(t,e)}}function Xm(i,e){let t=this.cache;t[0]!==e&&(i.uniform1ui(this.addr,e),t[0]=e)}function qm(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(i.uniform2ui(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(wt(t,e))return;i.uniform2uiv(this.addr,e),Tt(t,e)}}function jm(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(i.uniform3ui(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else{if(wt(t,e))return;i.uniform3uiv(this.addr,e),Tt(t,e)}}function Ym(i,e){let t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(i.uniform4ui(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(wt(t,e))return;i.uniform4uiv(this.addr,e),Tt(t,e)}}function fo(i){return i.version===0&&(i.compareFunction=El,i.needsUpdate=!0),i}function Zm(i,e,t){let n=this.cache,s=t.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s);let r;this.type===i.SAMPLER_2D_SHADOW?r=fo(th):r=eh,t.setTexture2D(e||r,s)}function Km(i,e,t){let n=this.cache,s=t.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s),t.setTexture3D(e||sh,s)}function Jm(i,e,t){let n=this.cache,s=t.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s);let r;this.type===i.SAMPLER_CUBE_SHADOW?r=fo(nh):r=rh,t.setTextureCube(e||r,s)}function $m(i,e,t){let n=this.cache,s=t.allocateTextureUnit();n[0]!==s&&(i.uniform1i(this.addr,s),n[0]=s),t.setTexture2DArray(e||ih,s)}function Qm(i){switch(i){case 5126:return Nm;case 35664:return Um;case 35665:return zm;case 35666:return Fm;case 35674:return Om;case 35675:return Bm;case 35676:return km;case 5124:case 35670:return Vm;case 35667:case 35671:return Gm;case 35668:case 35672:return Hm;case 35669:case 35673:return Wm;case 5125:return Xm;case 36294:return qm;case 36295:return jm;case 36296:return Ym;case 35678:case 36198:case 36298:case 36306:case 35682:return Zm;case 35679:case 36299:case 36307:return Km;case 35680:case 36300:case 36308:case 36293:return Jm;case 36289:case 36303:case 36311:case 36292:return $m}}function e0(i,e){i.uniform1fv(this.addr,e)}function t0(i,e){let t=ls(e,this.size,2);i.uniform2fv(this.addr,t)}function n0(i,e){let t=ls(e,this.size,3);i.uniform3fv(this.addr,t)}function i0(i,e){let t=ls(e,this.size,4);i.uniform4fv(this.addr,t)}function s0(i,e){let t=ls(e,this.size,4);i.uniformMatrix2fv(this.addr,!1,t)}function r0(i,e){let t=ls(e,this.size,9);i.uniformMatrix3fv(this.addr,!1,t)}function a0(i,e){let t=ls(e,this.size,16);i.uniformMatrix4fv(this.addr,!1,t)}function o0(i,e){i.uniform1iv(this.addr,e)}function l0(i,e){i.uniform2iv(this.addr,e)}function c0(i,e){i.uniform3iv(this.addr,e)}function u0(i,e){i.uniform4iv(this.addr,e)}function h0(i,e){i.uniform1uiv(this.addr,e)}function d0(i,e){i.uniform2uiv(this.addr,e)}function f0(i,e){i.uniform3uiv(this.addr,e)}function p0(i,e){i.uniform4uiv(this.addr,e)}function m0(i,e,t){let n=this.cache,s=e.length,r=ho(t,s);wt(n,r)||(i.uniform1iv(this.addr,r),Tt(n,r));let a;this.type===i.SAMPLER_2D_SHADOW?a=fo(th):a=eh;for(let o=0;o!==s;++o)t.setTexture2D(e[o]||a,r[o])}function g0(i,e,t){let n=this.cache,s=e.length,r=ho(t,s);wt(n,r)||(i.uniform1iv(this.addr,r),Tt(n,r));for(let a=0;a!==s;++a)t.setTexture3D(e[a]||sh,r[a])}function x0(i,e,t){let n=this.cache,s=e.length,r=ho(t,s);wt(n,r)||(i.uniform1iv(this.addr,r),Tt(n,r));let a;this.type===i.SAMPLER_CUBE_SHADOW?a=fo(nh):a=rh;for(let o=0;o!==s;++o)t.setTextureCube(e[o]||a,r[o])}function _0(i,e,t){let n=this.cache,s=e.length,r=ho(t,s);wt(n,r)||(i.uniform1iv(this.addr,r),Tt(n,r));for(let a=0;a!==s;++a)t.setTexture2DArray(e[a]||ih,r[a])}function v0(i){switch(i){case 5126:return e0;case 35664:return t0;case 35665:return n0;case 35666:return i0;case 35674:return s0;case 35675:return r0;case 35676:return a0;case 5124:case 35670:return o0;case 35667:case 35671:return l0;case 35668:case 35672:return c0;case 35669:case 35673:return u0;case 5125:return h0;case 36294:return d0;case 36295:return f0;case 36296:return p0;case 35678:case 36198:case 36298:case 36306:case 35682:return m0;case 35679:case 36299:case 36307:return g0;case 35680:case 36300:case 36308:case 36293:return x0;case 36289:case 36303:case 36311:case 36292:return _0}}var Ol=class{constructor(e,t,n){this.id=e,this.addr=n,this.cache=[],this.type=t.type,this.setValue=Qm(t.type)}},Bl=class{constructor(e,t,n){this.id=e,this.addr=n,this.cache=[],this.type=t.type,this.size=t.size,this.setValue=v0(t.type)}},kl=class{constructor(e){this.id=e,this.seq=[],this.map={}}setValue(e,t,n){let s=this.seq;for(let r=0,a=s.length;r!==a;++r){let o=s[r];o.setValue(e,t[o.id],n)}}},Ul=/(\w+)(\])?(\[|\.)?/g;function Ou(i,e){i.seq.push(e),i.map[e.id]=e}function y0(i,e,t){let n=i.name,s=n.length;for(Ul.lastIndex=0;;){let r=Ul.exec(n),a=Ul.lastIndex,o=r[1],l=r[2]==="]",c=r[3];if(l&&(o=o|0),c===void 0||c==="["&&a+2===s){Ou(t,c===void 0?new Ol(o,i,e):new Bl(o,i,e));break}else{let d=t.map[o];d===void 0&&(d=new kl(o),Ou(t,d)),t=d}}}var as=class{constructor(e,t){this.seq=[],this.map={};let n=e.getProgramParameter(t,e.ACTIVE_UNIFORMS);for(let a=0;a<n;++a){let o=e.getActiveUniform(t,a),l=e.getUniformLocation(t,o.name);y0(o,l,this)}let s=[],r=[];for(let a of this.seq)a.type===e.SAMPLER_2D_SHADOW||a.type===e.SAMPLER_CUBE_SHADOW||a.type===e.SAMPLER_2D_ARRAY_SHADOW?s.push(a):r.push(a);s.length>0&&(this.seq=s.concat(r))}setValue(e,t,n,s){let r=this.map[t];r!==void 0&&r.setValue(e,n,s)}setOptional(e,t,n){let s=t[n];s!==void 0&&this.setValue(e,n,s)}static upload(e,t,n,s){for(let r=0,a=t.length;r!==a;++r){let o=t[r],l=n[o.id];l.needsUpdate!==!1&&o.setValue(e,l.value,s)}}static seqWithValue(e,t){let n=[];for(let s=0,r=e.length;s!==r;++s){let a=e[s];a.id in t&&n.push(a)}return n}};function Bu(i,e,t){let n=i.createShader(e);return i.shaderSource(n,t),i.compileShader(n),n}var b0=37297,S0=0;function M0(i,e){let t=i.split(`
`),n=[],s=Math.max(e-6,0),r=Math.min(e+6,t.length);for(let a=s;a<r;a++){let o=a+1;n.push(`${o===e?">":" "} ${o}: ${t[a]}`)}return n.join(`
`)}var ku=new Oe;function w0(i){qe._getMatrix(ku,qe.workingColorSpace,i);let e=`mat3( ${ku.elements.map(t=>t.toFixed(4))} )`;switch(qe.getTransfer(i)){case _s:return[e,"LinearTransferOETF"];case et:return[e,"sRGBTransferOETF"];default:return Ue("WebGLProgram: Unsupported color space: ",i),[e,"LinearTransferOETF"]}}function Vu(i,e,t){let n=i.getShaderParameter(e,i.COMPILE_STATUS),r=(i.getShaderInfoLog(e)||"").trim();if(n&&r==="")return"";let a=/ERROR: 0:(\d+)/.exec(r);if(a){let o=parseInt(a[1]);return t.toUpperCase()+`

`+r+`

`+M0(i.getShaderSource(e),o)}else return r}function T0(i,e){let t=w0(e);return[`vec4 ${i}( vec4 value ) {`,`	return ${t[1]}( vec4( ${t[0]} * value.rgb, value.a ) );`,"}"].join(`
`)}var E0={[ll]:"Linear",[cl]:"Reinhard",[ul]:"Cineon",[hl]:"ACESFilmic",[fl]:"AgX",[pl]:"Neutral",[dl]:"Custom"};function A0(i,e){let t=E0[e];return t===void 0?(Ue("WebGLProgram: Unsupported toneMapping:",e),"vec3 "+i+"( vec3 color ) { return LinearToneMapping( color ); }"):"vec3 "+i+"( vec3 color ) { return "+t+"ToneMapping( color ); }"}var ao=new I;function R0(){qe.getLuminanceCoefficients(ao);let i=ao.x.toFixed(4),e=ao.y.toFixed(4),t=ao.z.toFixed(4);return["float luminance( const in vec3 rgb ) {",`	const vec3 weights = vec3( ${i}, ${e}, ${t} );`,"	return dot( weights, rgb );","}"].join(`
`)}function C0(i){return[i.extensionClipCullDistance?"#extension GL_ANGLE_clip_cull_distance : require":"",i.extensionMultiDraw?"#extension GL_ANGLE_multi_draw : require":""].filter(Qs).join(`
`)}function I0(i){let e=[];for(let t in i){let n=i[t];n!==!1&&e.push("#define "+t+" "+n)}return e.join(`
`)}function P0(i,e){let t={},n=i.getProgramParameter(e,i.ACTIVE_ATTRIBUTES);for(let s=0;s<n;s++){let r=i.getActiveAttrib(e,s),a=r.name,o=1;r.type===i.FLOAT_MAT2&&(o=2),r.type===i.FLOAT_MAT3&&(o=3),r.type===i.FLOAT_MAT4&&(o=4),t[a]={type:r.type,location:i.getAttribLocation(e,a),locationSize:o}}return t}function Qs(i){return i!==""}function Gu(i,e){let t=e.numSpotLightShadows+e.numSpotLightMaps-e.numSpotLightShadowsWithMaps;return i.replace(/NUM_SUN_LIGHTS/g,e.numSunLights).replace(/NUM_DIR_LIGHTS/g,e.numDirLights).replace(/NUM_SPOT_LIGHTS/g,e.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g,e.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g,t).replace(/NUM_RECT_AREA_LIGHTS/g,e.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g,e.numPointLights).replace(/NUM_HEMI_LIGHTS/g,e.numHemiLights).replace(/NUM_SUN_LIGHT_SHADOWS/g,e.numSunLightShadows).replace(/NUM_DIR_LIGHT_SHADOWS/g,e.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g,e.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g,e.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g,e.numPointLightShadows).replace(/NUM_LIGHT_PROBE_GRIDS/g,e.numLightProbeGrids)}function Hu(i,e){return i.replace(/NUM_CLIPPING_PLANES/g,e.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g,e.numClippingPlanes-e.numClipIntersection)}var D0=/^[ \t]*#include +<([\w\d./]+)>/gm;function Vl(i){return i.replace(D0,L0)}function L0(i,e){let t=Ve[e];if(t===void 0)throw new Error("THREE.WebGLProgram: Can not resolve #include <"+e+">");return Vl(t)}var N0=/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;function Wu(i){return i.replace(N0,U0)}function U0(i,e,t,n){let s="";for(let r=parseInt(e);r<parseInt(t);r++)s+=n.replace(/\[\s*i\s*\]/g,"[ "+r+" ]").replace(/UNROLLED_LOOP_INDEX/g,r);return s}function Xu(i){let e=`precision ${i.precision} float;
	precision ${i.precision} int;
	precision ${i.precision} sampler2D;
	precision ${i.precision} samplerCube;
	precision ${i.precision} sampler3D;
	precision ${i.precision} sampler2DArray;
	precision ${i.precision} sampler2DShadow;
	precision ${i.precision} samplerCubeShadow;
	precision ${i.precision} sampler2DArrayShadow;
	precision ${i.precision} isampler2D;
	precision ${i.precision} isampler3D;
	precision ${i.precision} isamplerCube;
	precision ${i.precision} isampler2DArray;
	precision ${i.precision} usampler2D;
	precision ${i.precision} usampler3D;
	precision ${i.precision} usamplerCube;
	precision ${i.precision} usampler2DArray;
	`;return i.precision==="highp"?e+=`
#define HIGH_PRECISION`:i.precision==="mediump"?e+=`
#define MEDIUM_PRECISION`:i.precision==="lowp"&&(e+=`
#define LOW_PRECISION`),e}var z0={[Hs]:"SHADOWMAP_TYPE_PCF",[ns]:"SHADOWMAP_TYPE_VSM"};function F0(i){return z0[i.shadowMapType]||"SHADOWMAP_TYPE_BASIC"}var O0={[ai]:"ENVMAP_MODE_REFRACTION"};function B0(i){return i.envMap===!1?"ENVMAP_MODE_REFLECTION":O0[i.envMapMode]||"ENVMAP_MODE_REFLECTION"}var k0={[ol]:"ENVMAP_BLENDING_MULTIPLY",[lu]:"ENVMAP_BLENDING_MIX",[cu]:"ENVMAP_BLENDING_ADD"};function V0(i){return i.envMap===!1?"ENVMAP_BLENDING_NONE":k0[i.combine]||"ENVMAP_BLENDING_NONE"}function G0(i,e,t,n){let s=i.getContext(),r=t.defines,a=t.vertexShader,o=t.fragmentShader,l=F0(t),c=t.envMapPMREM===!0?"ENVMAP_TYPE_PMREM":"ENVMAP_TYPE_CUBE",u=B0(t),d=V0(t),h=C0(t),f=I0(r),x=s.createProgram(),y,p,m=t.glslVersion?"#version "+t.glslVersion+`
`:"";t.isRawShaderMaterial?(y=["#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,f].filter(Qs).join(`
`),y.length>0&&(y+=`
`),p=["#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,f].filter(Qs).join(`
`),p.length>0&&(p+=`
`)):(y=[Xu(t),"#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,f,t.extensionClipCullDistance?"#define USE_CLIP_DISTANCE":"",t.batching?"#define USE_BATCHING":"",t.batchingColor?"#define USE_BATCHING_COLOR":"",t.instancing?"#define USE_INSTANCING":"",t.instancingColor?"#define USE_INSTANCING_COLOR":"",t.instancingMorph?"#define USE_INSTANCING_MORPH":"",t.useFog&&t.fog?"#define USE_FOG":"",t.useFog&&t.fogExp2?"#define FOG_EXP2":"",t.map?"#define USE_MAP":"",t.envMap?"#define USE_ENVMAP":"",t.envMap?"#define "+u:"",t.lightMap?"#define USE_LIGHTMAP":"",t.aoMap?"#define USE_AOMAP":"",t.bumpMap?"#define USE_BUMPMAP":"",t.normalMap?"#define USE_NORMALMAP":"",t.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",t.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",t.displacementMap?"#define USE_DISPLACEMENTMAP":"",t.emissiveMap?"#define USE_EMISSIVEMAP":"",t.anisotropy?"#define USE_ANISOTROPY":"",t.anisotropyMap?"#define USE_ANISOTROPYMAP":"",t.clearcoatMap?"#define USE_CLEARCOATMAP":"",t.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",t.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",t.diffuseRoughnessMap?"#define USE_DIFFUSE_ROUGHNESSMAP":"",t.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",t.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",t.specularMap?"#define USE_SPECULARMAP":"",t.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",t.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",t.roughnessMap?"#define USE_ROUGHNESSMAP":"",t.metalnessMap?"#define USE_METALNESSMAP":"",t.alphaMap?"#define USE_ALPHAMAP":"",t.alphaHash?"#define USE_ALPHAHASH":"",t.transmission?"#define USE_TRANSMISSION":"",t.transmissionMap?"#define USE_TRANSMISSIONMAP":"",t.thicknessMap?"#define USE_THICKNESSMAP":"",t.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",t.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",t.mapUv?"#define MAP_UV "+t.mapUv:"",t.alphaMapUv?"#define ALPHAMAP_UV "+t.alphaMapUv:"",t.lightMapUv?"#define LIGHTMAP_UV "+t.lightMapUv:"",t.aoMapUv?"#define AOMAP_UV "+t.aoMapUv:"",t.emissiveMapUv?"#define EMISSIVEMAP_UV "+t.emissiveMapUv:"",t.bumpMapUv?"#define BUMPMAP_UV "+t.bumpMapUv:"",t.normalMapUv?"#define NORMALMAP_UV "+t.normalMapUv:"",t.displacementMapUv?"#define DISPLACEMENTMAP_UV "+t.displacementMapUv:"",t.metalnessMapUv?"#define METALNESSMAP_UV "+t.metalnessMapUv:"",t.roughnessMapUv?"#define ROUGHNESSMAP_UV "+t.roughnessMapUv:"",t.anisotropyMapUv?"#define ANISOTROPYMAP_UV "+t.anisotropyMapUv:"",t.clearcoatMapUv?"#define CLEARCOATMAP_UV "+t.clearcoatMapUv:"",t.clearcoatNormalMapUv?"#define CLEARCOAT_NORMALMAP_UV "+t.clearcoatNormalMapUv:"",t.clearcoatRoughnessMapUv?"#define CLEARCOAT_ROUGHNESSMAP_UV "+t.clearcoatRoughnessMapUv:"",t.diffuseRoughnessMapUv?"#define DIFFUSE_ROUGHNESSMAP_UV "+t.diffuseRoughnessMapUv:"",t.iridescenceMapUv?"#define IRIDESCENCEMAP_UV "+t.iridescenceMapUv:"",t.iridescenceThicknessMapUv?"#define IRIDESCENCE_THICKNESSMAP_UV "+t.iridescenceThicknessMapUv:"",t.sheenColorMapUv?"#define SHEEN_COLORMAP_UV "+t.sheenColorMapUv:"",t.sheenRoughnessMapUv?"#define SHEEN_ROUGHNESSMAP_UV "+t.sheenRoughnessMapUv:"",t.specularMapUv?"#define SPECULARMAP_UV "+t.specularMapUv:"",t.specularColorMapUv?"#define SPECULAR_COLORMAP_UV "+t.specularColorMapUv:"",t.specularIntensityMapUv?"#define SPECULAR_INTENSITYMAP_UV "+t.specularIntensityMapUv:"",t.transmissionMapUv?"#define TRANSMISSIONMAP_UV "+t.transmissionMapUv:"",t.thicknessMapUv?"#define THICKNESSMAP_UV "+t.thicknessMapUv:"",t.vertexTangents&&t.flatShading===!1?"#define USE_TANGENT":"",t.vertexNormals?"#define HAS_NORMAL":"",t.vertexColors?"#define USE_COLOR":"",t.vertexAlphas?"#define USE_COLOR_ALPHA":"",t.vertexUv1s?"#define USE_UV1":"",t.vertexUv2s?"#define USE_UV2":"",t.vertexUv3s?"#define USE_UV3":"",t.pointsUvs?"#define USE_POINTS_UV":"",t.flatShading?"#define FLAT_SHADED":"",t.skinning?"#define USE_SKINNING":"",t.morphTargets?"#define USE_MORPHTARGETS":"",t.morphNormals&&t.flatShading===!1?"#define USE_MORPHNORMALS":"",t.morphColors?"#define USE_MORPHCOLORS":"",t.morphTargetsCount>0?"#define MORPHTARGETS_TEXTURE_STRIDE "+t.morphTextureStride:"",t.morphTargetsCount>0?"#define MORPHTARGETS_COUNT "+t.morphTargetsCount:"",t.doubleSided?"#define DOUBLE_SIDED":"",t.flipSided?"#define FLIP_SIDED":"",t.shadowMapEnabled?"#define USE_SHADOWMAP":"",t.shadowMapEnabled?"#define "+l:"",t.sizeAttenuation?"#define USE_SIZEATTENUATION":"",t.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",t.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 modelMatrix;","uniform mat4 modelViewMatrix;","uniform mat4 projectionMatrix;","uniform mat4 viewMatrix;","uniform mat3 normalMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;","#ifdef USE_INSTANCING","	attribute mat4 instanceMatrix;","#endif","#ifdef USE_INSTANCING_COLOR","	attribute vec3 instanceColor;","#endif","#ifdef USE_INSTANCING_MORPH","	uniform sampler2D morphTexture;","#endif","attribute vec3 position;","attribute vec3 normal;","attribute vec2 uv;","#ifdef USE_UV1","	attribute vec2 uv1;","#endif","#ifdef USE_UV2","	attribute vec2 uv2;","#endif","#ifdef USE_UV3","	attribute vec2 uv3;","#endif","#ifdef USE_TANGENT","	attribute vec4 tangent;","#endif","#if defined( USE_COLOR_ALPHA )","	attribute vec4 color;","#elif defined( USE_COLOR )","	attribute vec3 color;","#endif","#ifdef USE_SKINNING","	attribute vec4 skinIndex;","	attribute vec4 skinWeight;","#endif",`
`].filter(Qs).join(`
`),p=[Xu(t),"#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,f,t.useFog&&t.fog?"#define USE_FOG":"",t.useFog&&t.fogExp2?"#define FOG_EXP2":"",t.alphaToCoverage?"#define ALPHA_TO_COVERAGE":"",t.map?"#define USE_MAP":"",t.matcap?"#define USE_MATCAP":"",t.envMap?"#define USE_ENVMAP":"",t.envMap?"#define "+c:"",t.envMap?"#define "+u:"",t.envMap?"#define "+d:"",t.envMapPMREM?"#define ENVMAP_MAX_LOD "+t.envMapMaxLod+".0":"",t.envMapPMREM?"#define ENVMAP_SIZE "+t.envMapSize+".0":"",t.lightMap?"#define USE_LIGHTMAP":"",t.aoMap?"#define USE_AOMAP":"",t.bumpMap?"#define USE_BUMPMAP":"",t.normalMap?"#define USE_NORMALMAP":"",t.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",t.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",t.packedNormalMap?"#define USE_PACKED_NORMALMAP":"",t.emissiveMap?"#define USE_EMISSIVEMAP":"",t.anisotropy?"#define USE_ANISOTROPY":"",t.anisotropyMap?"#define USE_ANISOTROPYMAP":"",t.clearcoat?"#define USE_CLEARCOAT":"",t.clearcoatMap?"#define USE_CLEARCOATMAP":"",t.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",t.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",t.diffuseRoughness?"#define USE_DIFFUSE_ROUGHNESS":"",t.diffuseRoughnessMap?"#define USE_DIFFUSE_ROUGHNESSMAP":"",t.dispersion?"#define USE_DISPERSION":"",t.retroreflection?"#define USE_RETROREFLECTION":"",t.iridescence?"#define USE_IRIDESCENCE":"",t.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",t.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",t.specularMap?"#define USE_SPECULARMAP":"",t.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",t.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",t.roughnessMap?"#define USE_ROUGHNESSMAP":"",t.metalnessMap?"#define USE_METALNESSMAP":"",t.alphaMap?"#define USE_ALPHAMAP":"",t.alphaTest?"#define USE_ALPHATEST":"",t.alphaHash?"#define USE_ALPHAHASH":"",t.sheen?"#define USE_SHEEN":"",t.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",t.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",t.transmission?"#define USE_TRANSMISSION":"",t.transmissionMap?"#define USE_TRANSMISSIONMAP":"",t.thicknessMap?"#define USE_THICKNESSMAP":"",t.vertexTangents&&t.flatShading===!1?"#define USE_TANGENT":"",t.vertexColors||t.instancingColor?"#define USE_COLOR":"",t.vertexAlphas||t.batchingColor?"#define USE_COLOR_ALPHA":"",t.vertexUv1s?"#define USE_UV1":"",t.vertexUv2s?"#define USE_UV2":"",t.vertexUv3s?"#define USE_UV3":"",t.pointsUvs?"#define USE_POINTS_UV":"",t.gradientMap?"#define USE_GRADIENTMAP":"",t.flatShading?"#define FLAT_SHADED":"",t.doubleSided?"#define DOUBLE_SIDED":"",t.flipSided?"#define FLIP_SIDED":"",t.shadowMapEnabled?"#define USE_SHADOWMAP":"",t.shadowMapEnabled?"#define "+l:"",t.premultipliedAlpha?"#define PREMULTIPLIED_ALPHA":"",t.decodeVideoTexture?"#define DECODE_VIDEO_TEXTURE":"",t.decodeVideoTextureEmissive?"#define DECODE_VIDEO_TEXTURE_EMISSIVE":"",t.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",t.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 viewMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;",t.toneMapping!==Ln?"#define TONE_MAPPING":"",t.toneMapping!==Ln?Ve.tonemapping_pars_fragment:"",t.toneMapping!==Ln?A0("toneMapping",t.toneMapping):"",t.dithering?"#define DITHERING":"",t.opaque?"#define OPAQUE":"",Ve.colorspace_pars_fragment,T0("linearToOutputTexel",t.outputColorSpace),R0(),t.useDepthPacking?"#define DEPTH_PACKING "+t.depthPacking:"",`
`].filter(Qs).join(`
`)),a=Vl(a),a=Gu(a,t),a=Hu(a,t),o=Vl(o),o=Gu(o,t),o=Hu(o,t),a=Wu(a),o=Wu(o),t.isRawShaderMaterial!==!0&&(m=`#version 300 es
`,y=[h,"#define attribute in","#define varying out","#define texture2D texture"].join(`
`)+`
`+y,p=["#define varying in",t.glslVersion===Cl?"":"layout(location = 0) out highp vec4 pc_fragColor;",t.glslVersion===Cl?"":"#define gl_FragColor pc_fragColor","#define gl_FragDepthEXT gl_FragDepth","#define texture2D texture","#define textureCube texture","#define texture2DProj textureProj","#define texture2DLodEXT textureLod","#define texture2DProjLodEXT textureProjLod","#define textureCubeLodEXT textureLod","#define texture2DGradEXT textureGrad","#define texture2DProjGradEXT textureProjGrad","#define textureCubeGradEXT textureGrad"].join(`
`)+`
`+p);let M=m+y+a,R=m+p+o,w=Bu(s,s.VERTEX_SHADER,M),E=Bu(s,s.FRAGMENT_SHADER,R);s.attachShader(x,w),s.attachShader(x,E),t.index0AttributeName!==void 0?s.bindAttribLocation(x,0,t.index0AttributeName):t.hasPositionAttribute===!0&&s.bindAttribLocation(x,0,"position"),s.linkProgram(x);function S(A){if(i.debug.checkShaderErrors){let U=s.getProgramInfoLog(x)||"",O=s.getShaderInfoLog(w)||"",N=s.getShaderInfoLog(E)||"",F=U.trim(),G=O.trim(),X=N.trim(),z=!0,K=!0;if(s.getProgramParameter(x,s.LINK_STATUS)===!1)if(z=!1,typeof i.debug.onShaderError=="function")i.debug.onShaderError(s,x,w,E);else{let H=Vu(s,w,"vertex"),Q=Vu(s,E,"fragment");Ne("WebGLProgram: Shader Error "+s.getError()+" - VALIDATE_STATUS "+s.getProgramParameter(x,s.VALIDATE_STATUS)+`

Material Name: `+A.name+`
Material Type: `+A.type+`

Program Info Log: `+F+`
`+H+`
`+Q)}else F!==""?Ue("WebGLProgram: Program Info Log:",F):(G===""||X==="")&&(K=!1);K&&(A.diagnostics={runnable:z,programLog:F,vertexShader:{log:G,prefix:y},fragmentShader:{log:X,prefix:p}})}s.deleteShader(w),s.deleteShader(E),g=new as(s,x),b=P0(s,x)}let g;this.getUniforms=function(){return g===void 0&&S(this),g};let b;this.getAttributes=function(){return b===void 0&&S(this),b};let L=t.rendererExtensionParallelShaderCompile===!1;return this.isReady=function(){return L===!1&&(L=s.getProgramParameter(x,b0)),L},this.destroy=function(){n.releaseStatesOfProgram(this),s.deleteProgram(x),this.program=void 0},this.type=t.shaderType,this.name=t.shaderName,this.id=S0++,this.cacheKey=e,this.usedTimes=1,this.program=x,this.vertexShader=w,this.fragmentShader=E,this}var H0=0,Gl=class{constructor(){this.shaderCache=new Map,this.materialCache=new Map}update(e,t,n){let s=this._getShaderCacheForMaterial(e);return s.has(t)===!1&&(s.add(t),t.usedTimes++),s.has(n)===!1&&(s.add(n),n.usedTimes++),this}remove(e){let t=this.materialCache.get(e);for(let n of t)n.usedTimes--,n.usedTimes===0&&this.shaderCache.delete(n.code);return this.materialCache.delete(e),this}getVertexShaderStage(e){return this._getShaderStage(e.vertexShader)}getFragmentShaderStage(e){return this._getShaderStage(e.fragmentShader)}dispose(){this.shaderCache.clear(),this.materialCache.clear()}_getShaderCacheForMaterial(e){let t=this.materialCache,n=t.get(e);return n===void 0&&(n=new Set,t.set(e,n)),n}_getShaderStage(e){let t=this.shaderCache,n=t.get(e);return n===void 0&&(n=new Hl(e),t.set(e,n)),n}},Hl=class{constructor(e){this.id=H0++,this.code=e,this.usedTimes=0}};function W0(i){return i===oi||i===Ks||i===Js}function X0(i,e,t,n,s,r){let a=new Ki,o=new Gl,l=new Set,c=[],u=new Map,d=n.logarithmicDepthBuffer,h={MeshDepthMaterial:"depth",MeshDistanceMaterial:"distance",MeshNormalMaterial:"normal",MeshBasicMaterial:"basic",MeshLambertMaterial:"lambert",MeshPhongMaterial:"phong",MeshToonMaterial:"toon",MeshStandardMaterial:"physical",MeshPhysicalMaterial:"physical",MeshMatcapMaterial:"matcap",LineBasicMaterial:"basic",LineDashedMaterial:"dashed",PointsMaterial:"points",ShadowMaterial:"shadow",SpriteMaterial:"sprite"};function f(g){return l.add(g),g===0?"uv":`uv${g}`}function x(g,b,L,A,U,O){let N=A.fog,F=U.geometry,G=g.isMeshStandardMaterial||g.isMeshLambertMaterial||g.isMeshPhongMaterial?A.environment:null,X=g.isMeshStandardMaterial||g.isMeshLambertMaterial&&!g.envMap||g.isMeshPhongMaterial&&!g.envMap,z=e.get(g.envMap||G,X),K=h[g.type],H=n.precision;g.precision!==null&&(H=n.getMaxPrecision(g.precision),H!==g.precision&&Ue("WebGLProgram.getParameters:",g.precision,"not supported, using",H,"instead."));let Q=F.morphAttributes.position||F.morphAttributes.normal||F.morphAttributes.color,ce=Q!==void 0?Q.length:0,xe=0;F.morphAttributes.position!==void 0&&(xe=1),F.morphAttributes.normal!==void 0&&(xe=2),F.morphAttributes.color!==void 0&&(xe=3);let Be,q,re,ye;if(K){let te=zn[K];Be=te.vertexShader,q=te.fragmentShader}else{Be=g.vertexShader,q=g.fragmentShader;let te=o.getVertexShaderStage(g),Me=o.getFragmentShaderStage(g);o.update(g,te,Me),re=te.id,ye=Me.id}let Re=i.getRenderTarget(),fe=i.state.buffers.depth.getReversed(),ze=U.isInstancedMesh===!0,ut=U.isBatchedMesh===!0,Ie=!!g.map,Ye=!!g.matcap,tt=!!z,Ge=tt&&z.isPMREMTexture===!0,mt=!!g.aoMap,it=!!g.lightMap,It=!!g.bumpMap&&g.wireframe===!1,Je=!!g.normalMap,Et=!!g.displacementMap,ft=!!g.emissiveMap,Rt=!!g.metalnessMap,Ot=!!g.roughnessMap,gt=g.anisotropy>0,D=g.clearcoat>0,Pt=g.diffuseRoughness>0,Qe=g.dispersion>0,ke=g.retroreflectivity>0,ue=g.iridescence>0,xt=g.sheen>0,Pe=g.transmission>0,De=gt&&!!g.anisotropyMap,T=D&&!!g.clearcoatMap,_=D&&!!g.clearcoatNormalMap,B=D&&!!g.clearcoatRoughnessMap,ie=Pt&&!!g.diffuseRoughnessMap,ee=ue&&!!g.iridescenceMap,he=ue&&!!g.iridescenceThicknessMap,oe=xt&&!!g.sheenColorMap,J=xt&&!!g.sheenRoughnessMap,Z=!!g.specularMap,ae=!!g.specularColorMap,be=!!g.specularIntensityMap,C=Pe&&!!g.transmissionMap,Y=Pe&&!!g.thicknessMap,ne=!!g.gradientMap,le=!!g.alphaMap,de=g.alphaTest>0,ge=!!g.alphaHash,Le=!!g.extensions,se=Ln;g.toneMapped&&(Re===null||Re.isXRRenderTarget===!0)&&(se=i.toneMapping);let j=Ge?z.isCompressedCubeTexture?z.image[0].mipmaps:z.mipmaps:null,$={shaderID:K,shaderType:g.type,shaderName:g.name,vertexShader:Be,fragmentShader:q,defines:g.defines,customVertexShaderID:re,customFragmentShaderID:ye,isRawShaderMaterial:g.isRawShaderMaterial===!0,glslVersion:g.glslVersion,precision:H,batching:ut,batchingColor:ut&&U._colorsTexture!==null,instancing:ze,instancingColor:ze&&U.instanceColor!==null,instancingMorph:ze&&U.morphTexture!==null,outputColorSpace:Re===null?i.outputColorSpace:Re.isXRRenderTarget===!0?Re.texture.colorSpace:qe.workingColorSpace,alphaToCoverage:!!g.alphaToCoverage,map:Ie,matcap:Ye,envMap:tt,envMapMode:tt&&z.mapping,envMapPMREM:Ge,envMapMaxLod:Ge?j.length-1:null,envMapSize:Ge?j[0].width:null,aoMap:mt,lightMap:it,bumpMap:It,normalMap:Je,displacementMap:Et,emissiveMap:ft,normalMapObjectSpace:Je&&g.normalMapType===du,normalMapTangentSpace:Je&&g.normalMapType===Ml,packedNormalMap:Je&&g.normalMapType===Ml&&W0(g.normalMap.format),metalnessMap:Rt,roughnessMap:Ot,anisotropy:gt,anisotropyMap:De,clearcoat:D,clearcoatMap:T,clearcoatNormalMap:_,clearcoatRoughnessMap:B,diffuseRoughness:Pt,diffuseRoughnessMap:ie,dispersion:Qe,retroreflection:ke,iridescence:ue,iridescenceMap:ee,iridescenceThicknessMap:he,sheen:xt,sheenColorMap:oe,sheenRoughnessMap:J,specularMap:Z,specularColorMap:ae,specularIntensityMap:be,transmission:Pe,transmissionMap:C,thicknessMap:Y,gradientMap:ne,opaque:g.transparent===!1&&g.blending===is&&g.alphaToCoverage===!1,alphaMap:le,alphaTest:de,alphaHash:ge,combine:g.combine,mapUv:Ie&&f(g.map.channel),aoMapUv:mt&&f(g.aoMap.channel),lightMapUv:it&&f(g.lightMap.channel),bumpMapUv:It&&f(g.bumpMap.channel),normalMapUv:Je&&f(g.normalMap.channel),displacementMapUv:Et&&f(g.displacementMap.channel),emissiveMapUv:ft&&f(g.emissiveMap.channel),metalnessMapUv:Rt&&f(g.metalnessMap.channel),roughnessMapUv:Ot&&f(g.roughnessMap.channel),anisotropyMapUv:De&&f(g.anisotropyMap.channel),clearcoatMapUv:T&&f(g.clearcoatMap.channel),clearcoatNormalMapUv:_&&f(g.clearcoatNormalMap.channel),clearcoatRoughnessMapUv:B&&f(g.clearcoatRoughnessMap.channel),diffuseRoughnessMapUv:ie&&f(g.diffuseRoughnessMap.channel),iridescenceMapUv:ee&&f(g.iridescenceMap.channel),iridescenceThicknessMapUv:he&&f(g.iridescenceThicknessMap.channel),sheenColorMapUv:oe&&f(g.sheenColorMap.channel),sheenRoughnessMapUv:J&&f(g.sheenRoughnessMap.channel),specularMapUv:Z&&f(g.specularMap.channel),specularColorMapUv:ae&&f(g.specularColorMap.channel),specularIntensityMapUv:be&&f(g.specularIntensityMap.channel),transmissionMapUv:C&&f(g.transmissionMap.channel),thicknessMapUv:Y&&f(g.thicknessMap.channel),alphaMapUv:le&&f(g.alphaMap.channel),vertexTangents:!!F.attributes.tangent&&(Je||gt),vertexNormals:!!F.attributes.normal,vertexColors:g.vertexColors,vertexAlphas:g.vertexColors===!0&&!!F.attributes.color&&F.attributes.color.itemSize===4,pointsUvs:U.isPoints===!0&&!!F.attributes.uv&&(Ie||le),fog:!!N,useFog:g.fog===!0,fogExp2:!!N&&N.isFogExp2,flatShading:g.wireframe===!1&&(g.flatShading===!0||F.attributes.normal===void 0&&Je===!1&&(g.isMeshLambertMaterial||g.isMeshPhongMaterial||g.isMeshStandardMaterial||g.isMeshPhysicalMaterial)),sizeAttenuation:g.sizeAttenuation===!0,logarithmicDepthBuffer:d,reversedDepthBuffer:fe,skinning:U.isSkinnedMesh===!0,hasPositionAttribute:F.attributes.position!==void 0,morphTargets:F.morphAttributes.position!==void 0,morphNormals:F.morphAttributes.normal!==void 0,morphColors:F.morphAttributes.color!==void 0,morphTargetsCount:ce,morphTextureStride:xe,numSunLights:b.sun.length,numDirLights:b.directional.length,numPointLights:b.point.length,numSpotLights:b.spot.length,numSpotLightMaps:b.spotLightMap.length,numRectAreaLights:b.rectArea.length,numHemiLights:b.hemi.length,numSunLightShadows:b.sunShadowMap.length,numDirLightShadows:b.directionalShadowMap.length,numPointLightShadows:b.pointShadowMap.length,numSpotLightShadows:b.spotShadowMap.length,numSpotLightShadowsWithMaps:b.numSpotLightShadowsWithMaps,numLightProbeGrids:O.filter(te=>te.texture!==null).length,numClippingPlanes:r.numPlanes,numClipIntersection:r.numIntersection,dithering:g.dithering,shadowMapEnabled:i.shadowMap.enabled&&L.length>0,shadowMapType:i.shadowMap.type,toneMapping:se,decodeVideoTexture:Ie&&g.map.isVideoTexture===!0&&qe.getTransfer(g.map.colorSpace)===et,decodeVideoTextureEmissive:ft&&g.emissiveMap.isVideoTexture===!0&&qe.getTransfer(g.emissiveMap.colorSpace)===et,premultipliedAlpha:g.premultipliedAlpha,doubleSided:g.side===qt,flipSided:g.side===Ht,useDepthPacking:g.depthPacking>=0,depthPacking:g.depthPacking||0,index0AttributeName:g.index0AttributeName,extensionClipCullDistance:Le&&g.extensions.clipCullDistance===!0&&t.has("WEBGL_clip_cull_distance"),extensionMultiDraw:(Le&&g.extensions.multiDraw===!0||ut)&&t.has("WEBGL_multi_draw"),rendererExtensionParallelShaderCompile:t.has("KHR_parallel_shader_compile"),customProgramCacheKey:g.customProgramCacheKey()};return $.vertexUv1s=l.has(1),$.vertexUv2s=l.has(2),$.vertexUv3s=l.has(3),l.clear(),$}function y(g){let b=[];if(g.shaderID?b.push(g.shaderID):(b.push(g.customVertexShaderID),b.push(g.customFragmentShaderID)),g.defines!==void 0)for(let L in g.defines)b.push(L),b.push(g.defines[L]);return g.isRawShaderMaterial===!1&&(p(b,g),m(b,g)),b.push(g.customProgramCacheKey),b.join()}function p(g,b){g.push(b.precision),g.push(b.outputColorSpace),g.push(b.envMapMode),g.push(b.envMapPMREM),g.push(b.envMapMaxLod),g.push(b.envMapSize),g.push(b.mapUv),g.push(b.alphaMapUv),g.push(b.lightMapUv),g.push(b.aoMapUv),g.push(b.bumpMapUv),g.push(b.normalMapUv),g.push(b.displacementMapUv),g.push(b.emissiveMapUv),g.push(b.metalnessMapUv),g.push(b.roughnessMapUv),g.push(b.anisotropyMapUv),g.push(b.clearcoatMapUv),g.push(b.clearcoatNormalMapUv),g.push(b.clearcoatRoughnessMapUv),g.push(b.diffuseRoughnessMapUv),g.push(b.iridescenceMapUv),g.push(b.iridescenceThicknessMapUv),g.push(b.sheenColorMapUv),g.push(b.sheenRoughnessMapUv),g.push(b.specularMapUv),g.push(b.specularColorMapUv),g.push(b.specularIntensityMapUv),g.push(b.transmissionMapUv),g.push(b.thicknessMapUv),g.push(b.combine),g.push(b.fogExp2),g.push(b.sizeAttenuation),g.push(b.morphTargetsCount),g.push(b.numSunLights),g.push(b.numDirLights),g.push(b.numPointLights),g.push(b.numSpotLights),g.push(b.numSpotLightMaps),g.push(b.numHemiLights),g.push(b.numRectAreaLights),g.push(b.numSunLightShadows),g.push(b.numDirLightShadows),g.push(b.numPointLightShadows),g.push(b.numSpotLightShadows),g.push(b.numSpotLightShadowsWithMaps),g.push(b.numLightProbeGrids),g.push(b.shadowMapType),g.push(b.toneMapping),g.push(b.numClippingPlanes),g.push(b.numClipIntersection),g.push(b.depthPacking)}function m(g,b){a.disableAll(),b.instancing&&a.enable(0),b.instancingColor&&a.enable(1),b.instancingMorph&&a.enable(2),b.matcap&&a.enable(3),b.envMap&&a.enable(4),b.normalMapObjectSpace&&a.enable(5),b.normalMapTangentSpace&&a.enable(6),b.clearcoat&&a.enable(7),b.iridescence&&a.enable(8),b.alphaTest&&a.enable(9),b.vertexColors&&a.enable(10),b.vertexAlphas&&a.enable(11),b.vertexUv1s&&a.enable(12),b.vertexUv2s&&a.enable(13),b.vertexUv3s&&a.enable(14),b.vertexTangents&&a.enable(15),b.anisotropy&&a.enable(16),b.alphaHash&&a.enable(17),b.batching&&a.enable(18),b.dispersion&&a.enable(19),b.retroreflection&&a.enable(24),b.diffuseRoughness&&a.enable(25),b.batchingColor&&a.enable(20),b.gradientMap&&a.enable(21),b.packedNormalMap&&a.enable(22),b.vertexNormals&&a.enable(23),g.push(a.mask),a.disableAll(),b.fog&&a.enable(0),b.useFog&&a.enable(1),b.flatShading&&a.enable(2),b.logarithmicDepthBuffer&&a.enable(3),b.reversedDepthBuffer&&a.enable(4),b.skinning&&a.enable(5),b.morphTargets&&a.enable(6),b.morphNormals&&a.enable(7),b.morphColors&&a.enable(8),b.premultipliedAlpha&&a.enable(9),b.shadowMapEnabled&&a.enable(10),b.doubleSided&&a.enable(11),b.flipSided&&a.enable(12),b.useDepthPacking&&a.enable(13),b.dithering&&a.enable(14),b.transmission&&a.enable(15),b.sheen&&a.enable(16),b.opaque&&a.enable(17),b.pointsUvs&&a.enable(18),b.decodeVideoTexture&&a.enable(19),b.decodeVideoTextureEmissive&&a.enable(20),b.alphaToCoverage&&a.enable(21),b.numLightProbeGrids>0&&a.enable(22),b.hasPositionAttribute&&a.enable(23),g.push(a.mask)}function M(g){let b=h[g.type],L;if(b){let A=zn[b];L=Eu.clone(A.uniforms)}else L=g.uniforms;return L}function R(g,b){let L=u.get(b);return L!==void 0?++L.usedTimes:(L=new G0(i,b,g,s),c.push(L),u.set(b,L)),L}function w(g){if(--g.usedTimes===0){let b=c.indexOf(g);c[b]=c[c.length-1],c.pop(),u.delete(g.cacheKey),g.destroy()}}function E(g){o.remove(g)}function S(){o.dispose()}return{getParameters:x,getProgramCacheKey:y,getUniforms:M,acquireProgram:R,releaseProgram:w,releaseShaderCache:E,programs:c,dispose:S}}function q0(){let i=new WeakMap;function e(a){return i.has(a)}function t(a){let o=i.get(a);return o===void 0&&(o={},i.set(a,o)),o}function n(a){i.delete(a)}function s(a,o,l){i.get(a)[o]=l}function r(){i=new WeakMap}return{has:e,get:t,remove:n,update:s,dispose:r}}function j0(i,e){return i.groupOrder!==e.groupOrder?i.groupOrder-e.groupOrder:i.renderOrder!==e.renderOrder?i.renderOrder-e.renderOrder:i.material.id!==e.material.id?i.material.id-e.material.id:i.materialVariant!==e.materialVariant?i.materialVariant-e.materialVariant:i.z!==e.z?i.z-e.z:i.id-e.id}function qu(i,e){return i.groupOrder!==e.groupOrder?i.groupOrder-e.groupOrder:i.renderOrder!==e.renderOrder?i.renderOrder-e.renderOrder:i.z!==e.z?e.z-i.z:i.id-e.id}function ju(){let i=[],e=0,t=[],n=[],s=[];function r(){e=0,t.length=0,n.length=0,s.length=0}function a(h){let f=0;return h.isInstancedMesh&&(f+=2),h.isSkinnedMesh&&(f+=1),f}function o(h,f,x,y,p,m){let M=i[e];return M===void 0?(M={id:h.id,object:h,geometry:f,material:x,materialVariant:a(h),groupOrder:y,renderOrder:h.renderOrder,z:p,group:m},i[e]=M):(M.id=h.id,M.object=h,M.geometry=f,M.material=x,M.materialVariant=a(h),M.groupOrder=y,M.renderOrder=h.renderOrder,M.z=p,M.group=m),e++,M}function l(h,f,x,y,p,m,M){M.reversedDepth===!0&&(p=-p);let R=o(h,f,x,y,p,m);x.transmission>0?n.push(R):x.transparent===!0?s.push(R):t.push(R)}function c(h,f,x,y,p,m){let M=o(h,f,x,y,p,m);x.transmission>0?n.unshift(M):x.transparent===!0?s.unshift(M):t.unshift(M)}function u(h,f){t.length>1&&t.sort(h||j0),n.length>1&&n.sort(f||qu),s.length>1&&s.sort(f||qu)}function d(){for(let h=e,f=i.length;h<f;h++){let x=i[h];if(x.id===null)break;x.id=null,x.object=null,x.geometry=null,x.material=null,x.group=null}}return{opaque:t,transmissive:n,transparent:s,init:r,push:l,unshift:c,finish:d,sort:u}}function Y0(){let i=new WeakMap;function e(n,s){let r=i.get(n),a;return r===void 0?(a=new ju,i.set(n,[a])):s>=r.length?(a=new ju,r.push(a)):a=r[s],a}function t(){i=new WeakMap}return{get:e,dispose:t}}function Z0(){let i={};return{get:function(e){if(i[e.id]!==void 0)return i[e.id];let t;switch(e.type){case"SunLight":case"DirectionalLight":t={direction:new I,color:new Ze};break;case"SpotLight":t={position:new I,direction:new I,color:new Ze,distance:0,coneCos:0,penumbraCos:0,decay:0};break;case"PointLight":t={position:new I,color:new Ze,distance:0,decay:0};break;case"HemisphereLight":t={direction:new I,skyColor:new Ze,groundColor:new Ze};break;case"RectAreaLight":t={color:new Ze,position:new I,halfWidth:new I,halfHeight:new I};break}return i[e.id]=t,t}}}function K0(){let i={};return{get:function(e){if(i[e.id]!==void 0)return i[e.id];let t;switch(e.type){case"SunLight":case"DirectionalLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new we};break;case"SpotLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new we};break;case"PointLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new we,shadowCameraNear:1,shadowCameraFar:1e3};break}return i[e.id]=t,t}}}var J0=0;function $0(i,e){return(e.castShadow?2:0)-(i.castShadow?2:0)+(e.map?1:0)-(i.map?1:0)}function Q0(i){let e=new Z0,t=K0(),n={version:0,hash:{sunLength:-1,directionalLength:-1,pointLength:-1,spotLength:-1,rectAreaLength:-1,hemiLength:-1,numSunShadows:-1,numDirectionalShadows:-1,numPointShadows:-1,numSpotShadows:-1,numSpotMaps:-1},ambient:[0,0,0],sun:[],sunShadow:[],sunShadowMap:[],sunShadowMatrix:[],sunShadowCascade:[],directional:[],directionalShadow:[],directionalShadowMap:[],directionalShadowMatrix:[],spot:[],spotLightMap:[],spotShadow:[],spotShadowMap:[],spotLightMatrix:[],rectArea:[],rectAreaLTC1:null,rectAreaLTC2:null,point:[],pointShadow:[],pointShadowMap:[],pointShadowMatrix:[],hemi:[],numSpotLightShadowsWithMaps:0},s=new I,r=new ot,a=new ot;function o(c){let u=0,d=0,h=0,f=0,x=0,y=0,p=0,m=0,M=0,R=0,w=0,E=0,S=0,g=0,b=0,L=0;c.sort($0);for(let U=0,O=c.length;U<O;U++){let N=c[U],F=N.color,G=N.intensity,X=N.distance,z=null;if(N.shadow&&N.shadow.map&&(N.shadow.map.texture.format===oi?z=N.shadow.map.texture:z=N.shadow.map.depthTexture||N.shadow.map.texture),N.isAmbientLight)u+=F.r*G,d+=F.g*G,h+=F.b*G;else if(N.isSunLight){let K=e.get(N);if(K.color.copy(N.color).multiplyScalar(N.intensity),N.castShadow){let H=N.shadow,Q=t.get(N);Q.shadowIntensity=H.intensity,Q.shadowBias=H.bias,Q.shadowNormalBias=H.normalBias,Q.shadowRadius=H.radius,Q.shadowMapSize.copy(H.mapSize).multiply(H.getFrameExtents()),n.sunShadow[x]=Q,n.sunShadowMap[x]=z;let ce=H.getViewportCount();for(let xe=0;xe<ce;xe++)n.sunShadowMatrix[y+xe]=H.getMatrix(xe),n.sunShadowCascade[y+xe]=H._cascadeData[xe];y+=ce,x++}n.sun[f]=K,f++}else if(N.isDirectionalLight){let K=e.get(N);if(K.color.copy(N.color).multiplyScalar(N.intensity),N.castShadow){let H=N.shadow,Q=t.get(N);Q.shadowIntensity=H.intensity,Q.shadowBias=H.bias,Q.shadowNormalBias=H.normalBias,Q.shadowRadius=H.radius,Q.shadowMapSize=H.mapSize,n.directionalShadow[p]=Q,n.directionalShadowMap[p]=z,n.directionalShadowMatrix[p]=N.shadow.matrix,E++}n.directional[p]=K,p++}else if(N.isSpotLight){let K=e.get(N);K.position.setFromMatrixPosition(N.matrixWorld),K.color.copy(F).multiplyScalar(G),K.distance=X,K.coneCos=Math.cos(N.angle),K.penumbraCos=Math.cos(N.angle*(1-N.penumbra)),K.decay=N.decay,n.spot[M]=K;let H=N.shadow;if(N.map&&(n.spotLightMap[b]=N.map,b++,H.updateMatrices(N),N.castShadow&&L++),n.spotLightMatrix[M]=H.matrix,N.castShadow){let Q=t.get(N);Q.shadowIntensity=H.intensity,Q.shadowBias=H.bias,Q.shadowNormalBias=H.normalBias,Q.shadowRadius=H.radius,Q.shadowMapSize=H.mapSize,n.spotShadow[M]=Q,n.spotShadowMap[M]=z,g++}M++}else if(N.isRectAreaLight){let K=e.get(N);K.color.copy(F).multiplyScalar(G),K.halfWidth.set(N.width*.5,0,0),K.halfHeight.set(0,N.height*.5,0),n.rectArea[R]=K,R++}else if(N.isPointLight){let K=e.get(N);if(K.color.copy(N.color).multiplyScalar(N.intensity),K.distance=N.distance,K.decay=N.decay,N.castShadow){let H=N.shadow,Q=t.get(N);Q.shadowIntensity=H.intensity,Q.shadowBias=H.bias,Q.shadowNormalBias=H.normalBias,Q.shadowRadius=H.radius,Q.shadowMapSize=H.mapSize,Q.shadowCameraNear=H.camera.near,Q.shadowCameraFar=H.camera.far,n.pointShadow[m]=Q,n.pointShadowMap[m]=z,n.pointShadowMatrix[m]=N.shadow.matrix,S++}n.point[m]=K,m++}else if(N.isHemisphereLight){let K=e.get(N);K.skyColor.copy(N.color).multiplyScalar(G),K.groundColor.copy(N.groundColor).multiplyScalar(G),n.hemi[w]=K,w++}}R>0&&(i.has("OES_texture_float_linear")===!0?(n.rectAreaLTC1=_e.LTC_FLOAT_1,n.rectAreaLTC2=_e.LTC_FLOAT_2):(n.rectAreaLTC1=_e.LTC_HALF_1,n.rectAreaLTC2=_e.LTC_HALF_2)),n.ambient[0]=u,n.ambient[1]=d,n.ambient[2]=h;let A=n.hash;(A.sunLength!==f||A.directionalLength!==p||A.pointLength!==m||A.spotLength!==M||A.rectAreaLength!==R||A.hemiLength!==w||A.numSunShadows!==x||A.numDirectionalShadows!==E||A.numPointShadows!==S||A.numSpotShadows!==g||A.numSpotMaps!==b)&&(n.sun.length=f,n.directional.length=p,n.spot.length=M,n.rectArea.length=R,n.point.length=m,n.hemi.length=w,n.sunShadow.length=x,n.sunShadowMap.length=x,n.sunShadowMatrix.length=y,n.sunShadowCascade.length=y,n.directionalShadow.length=E,n.directionalShadowMap.length=E,n.directionalShadowMatrix.length=E,n.pointShadow.length=S,n.pointShadowMap.length=S,n.pointShadowMatrix.length=S,n.spotShadow.length=g,n.spotShadowMap.length=g,n.spotLightMatrix.length=g+b-L,n.spotLightMap.length=b,n.numSpotLightShadowsWithMaps=L,A.sunLength=f,A.directionalLength=p,A.pointLength=m,A.spotLength=M,A.rectAreaLength=R,A.hemiLength=w,A.numSunShadows=x,A.numDirectionalShadows=E,A.numPointShadows=S,A.numSpotShadows=g,A.numSpotMaps=b,n.version=J0++)}function l(c,u){let d=0,h=0,f=0,x=0,y=0,p=0,m=u.matrixWorldInverse;for(let M=0,R=c.length;M<R;M++){let w=c[M];if(w.isSunLight){let E=n.sun[d];E.direction.setFromMatrixPosition(w.matrixWorld),E.direction.transformDirection(m),d++}else if(w.isDirectionalLight){let E=n.directional[h];E.direction.setFromMatrixPosition(w.matrixWorld),s.setFromMatrixPosition(w.target.matrixWorld),E.direction.sub(s),E.direction.transformDirection(m),h++}else if(w.isSpotLight){let E=n.spot[x];E.position.setFromMatrixPosition(w.matrixWorld),E.position.applyMatrix4(m),E.direction.setFromMatrixPosition(w.matrixWorld),s.setFromMatrixPosition(w.target.matrixWorld),E.direction.sub(s),E.direction.transformDirection(m),x++}else if(w.isRectAreaLight){let E=n.rectArea[y];E.position.setFromMatrixPosition(w.matrixWorld),E.position.applyMatrix4(m),a.identity(),r.copy(w.matrixWorld),r.premultiply(m),a.extractRotation(r),E.halfWidth.set(w.width*.5,0,0),E.halfHeight.set(0,w.height*.5,0),E.halfWidth.applyMatrix4(a),E.halfHeight.applyMatrix4(a),y++}else if(w.isPointLight){let E=n.point[f];E.position.setFromMatrixPosition(w.matrixWorld),E.position.applyMatrix4(m),f++}else if(w.isHemisphereLight){let E=n.hemi[p];E.direction.setFromMatrixPosition(w.matrixWorld),E.direction.transformDirection(m),p++}}}return{setup:o,setupView:l,state:n}}function Yu(i){let e=new Q0(i),t=[],n=[],s=[];function r(d){u.camera=d,t.length=0,n.length=0,s.length=0}function a(d){d.isLightProbeGrid?s.push(d):t.push(d)}function o(d){n.push(d)}function l(){e.setup(t),s.sort((d,h)=>d.priority-h.priority||d.id-h.id)}function c(d){e.setupView(t,d)}let u={lightsArray:t,shadowsArray:n,lightProbeGridArray:s,camera:null,lights:e,transmissionRenderTarget:{},textureUnits:0};return{init:r,state:u,setupLights:l,setupLightsView:c,pushLight:a,pushShadow:o}}function eg(i){let e=new WeakMap;function t(s,r=0){let a=e.get(s),o;return a===void 0?(o=new Yu(i),e.set(s,[o])):r>=a.length?(o=new Yu(i),a.push(o)):o=a[r],o}function n(){e=new WeakMap}return{get:t,dispose:n}}var tg=`void main() {
	gl_Position = vec4( position, 1.0 );
}`,ng=`uniform sampler2D shadow_pass;
uniform vec2 resolution;
uniform float radius;
void main() {
	const float samples = float( VSM_SAMPLES );
	float mean = 0.0;
	float squared_mean = 0.0;
	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );
	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;
	for ( float i = 0.0; i < samples; i ++ ) {
		float uvOffset = uvStart + i * uvStride;
		#ifdef HORIZONTAL_PASS
			vec2 distribution = textureLod( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution, 0.0 ).rg;
			mean += distribution.x;
			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;
		#else
			float depth = textureLod( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution, 0.0 ).r;
			mean += depth;
			squared_mean += depth * depth;
		#endif
	}
	mean = mean / samples;
	squared_mean = squared_mean / samples;
	float std_dev = sqrt( max( 0.0, squared_mean - mean * mean ) );
	gl_FragColor = vec4( mean, std_dev, 0.0, 1.0 );
}`,ig=[new I(1,0,0),new I(-1,0,0),new I(0,1,0),new I(0,-1,0),new I(0,0,1),new I(0,0,-1)],sg=[new I(0,-1,0),new I(0,-1,0),new I(0,0,1),new I(0,0,-1),new I(0,-1,0),new I(0,-1,0)],Zu=new ot,$s=new I,zl=new I;function rg(i,e,t){let n=new bi,s=new we,r=new we,a=new nt,o=new oa,l=new la,c={},u=t.maxTextureSize,d={[ri]:Ht,[Ht]:ri,[qt]:qt},h=new lt({defines:{VSM_SAMPLES:8},uniforms:{shadow_pass:{value:null},resolution:{value:new we},radius:{value:4}},vertexShader:tg,fragmentShader:ng}),f=h.clone();f.defines.HORIZONTAL_PASS=1;let x=new zt;x.setAttribute("position",new fn(new Float32Array([-1,-1,.5,3,-1,.5,-1,3,.5]),3));let y=new vt(x,h),p=this;this.enabled=!1,this.autoUpdate=!0,this.needsUpdate=!1,this.type=Hs;let m=this.type;this.render=function(S,g,b){if(p.enabled===!1||p.autoUpdate===!1&&p.needsUpdate===!1||S.length===0)return;this.type===Xc&&(Ue("WebGLShadowMap: PCFSoftShadowMap has been removed. Using PCFShadowMap instead."),this.type=Hs);let L=i.getRenderTarget(),A=i.getActiveCubeFace(),U=i.getActiveMipmapLevel(),O=i.state;O.setBlending(wi),O.buffers.depth.getReversed()===!0?O.buffers.color.setClear(0,0,0,0):O.buffers.color.setClear(1,1,1,1),O.buffers.depth.setTest(!0),O.setScissorTest(!1);let N=m!==this.type;N&&g.traverse(function(F){F.material&&(Array.isArray(F.material)?F.material.forEach(G=>G.needsUpdate=!0):F.material.needsUpdate=!0)});for(let F=0,G=S.length;F<G;F++){let X=S[F],z=X.shadow;if(z===void 0){Ue("WebGLShadowMap:",X,"has no shadow.");continue}if(z.autoUpdate===!1&&z.needsUpdate===!1)continue;s.copy(z.mapSize);let K=z.getFrameExtents();s.multiply(K),r.copy(z.mapSize),(s.x>u||s.y>u)&&(s.x>u&&(r.x=Math.floor(u/K.x),s.x=r.x*K.x,z.mapSize.x=r.x),s.y>u&&(r.y=Math.floor(u/K.y),s.y=r.y*K.y,z.mapSize.y=r.y));let H=i.state.buffers.depth.getReversed();if(z.camera._reversedDepth=H,z.map===null||N===!0){if(z.map!==null&&(z.map.depthTexture!==null&&(z.map.depthTexture.dispose(),z.map.depthTexture=null),z.map.dispose()),this.type===ns){if(X.isPointLight){Ue("WebGLShadowMap: VSM shadow maps are not supported for PointLights. Use PCF or BasicShadowMap instead.");continue}z.map=new St(s.x,s.y,{format:oi,type:vn,minFilter:_t,magFilter:_t,generateMipmaps:!1}),z.map.texture.name=X.name+".shadowMap",z.map.depthTexture=new mn(s.x,s.y,Wt),z.map.depthTexture.name=X.name+".shadowMapDepth",z.map.depthTexture.format=Cn,z.map.depthTexture.compareFunction=null,z.map.depthTexture.minFilter=st,z.map.depthTexture.magFilter=st}else X.isPointLight?(z.map=new er(s.x),z.map.depthTexture=new Is(s.x,en)):(z.map=new St(s.x,s.y),z.map.depthTexture=new mn(s.x,s.y,en)),z.map.depthTexture.name=X.name+".shadowMap",z.map.depthTexture.format=Cn,this.type===Hs?(z.map.depthTexture.compareFunction=H?Tl:wl,z.map.depthTexture.minFilter=_t,z.map.depthTexture.magFilter=_t):(z.map.depthTexture.compareFunction=null,z.map.depthTexture.minFilter=st,z.map.depthTexture.magFilter=st);z.camera.updateProjectionMatrix()}z.map.isWebGLCubeRenderTarget!==!0&&(z.map.width!==s.x||z.map.height!==s.y)&&z.map.setSize(s.x,s.y);let Q=z.map.isWebGLCubeRenderTarget?6:z.getViewportCount();X.isPointLight!==!0&&z.updateMatrices(X,b);let ce=(z.camera.layers.mask&4294967294)!==0?z.camera.layers:b.layers;for(let xe=0;xe<Q;xe++){let Be=z.getCamera(xe);if(X.isPointLight){let q=z.camera,re=z.matrix,ye=X.distance||q.far;ye!==q.far&&(q.far=ye,q.updateProjectionMatrix()),$s.setFromMatrixPosition(X.matrixWorld),q.position.copy($s),zl.copy(q.position),zl.add(ig[xe]),q.up.copy(sg[xe]),q.lookAt(zl),q.updateMatrixWorld(),re.makeTranslation(-$s.x,-$s.y,-$s.z),Zu.multiplyMatrices(q.projectionMatrix,q.matrixWorldInverse),z._frustum.setFromProjectionMatrix(Zu,q.coordinateSystem,q.reversedDepth)}if(z.map.isWebGLCubeRenderTarget)i.setRenderTarget(z.map,xe),i.clear();else{xe===0&&(i.setRenderTarget(z.map),i.clear());let q=z.getViewport(xe);a.set(r.x*q.x,r.y*q.y,r.x*q.z,r.y*q.w),O.viewport(a)}n=z.getFrustum(xe),w(g,b,Be,X,ce,this.type)}z.isPointLightShadow!==!0&&this.type===ns&&M(z,b),z.needsUpdate=!1}m=this.type,p.needsUpdate=!1,i.setRenderTarget(L,A,U)};function M(S,g){let b=e.update(y);h.defines.VSM_SAMPLES!==S.blurSamples&&(h.defines.VSM_SAMPLES=S.blurSamples,f.defines.VSM_SAMPLES=S.blurSamples,h.needsUpdate=!0,f.needsUpdate=!0),S.mapPass===null?S.mapPass=new St(s.x,s.y,{format:oi,type:vn}):(S.mapPass.width!==S.map.width||S.mapPass.height!==S.map.height)&&S.mapPass.setSize(S.map.width,S.map.height),h.uniforms.shadow_pass.value=S.map.depthTexture,h.uniforms.resolution.value.set(S.map.width,S.map.height),h.uniforms.radius.value=S.radius,i.setRenderTarget(S.mapPass),i.clear(),i.renderBufferDirect(g,null,b,h,y,null),f.uniforms.shadow_pass.value=S.mapPass.texture,f.uniforms.resolution.value.set(S.map.width,S.map.height),f.uniforms.radius.value=S.radius,i.setRenderTarget(S.map),i.clear(),i.renderBufferDirect(g,null,b,f,y,null)}function R(S,g,b,L){let A=null,U=b.isPointLight===!0?S.customDistanceMaterial:S.customDepthMaterial;if(U!==void 0)A=U;else if(A=b.isPointLight===!0?l:o,i.localClippingEnabled&&g.clipShadows===!0&&Array.isArray(g.clippingPlanes)&&g.clippingPlanes.length!==0||g.displacementMap&&g.displacementScale!==0||g.alphaMap&&g.alphaTest>0||g.map&&g.alphaTest>0||g.alphaToCoverage===!0){let O=A.uuid,N=g.uuid,F=c[O];F===void 0&&(F={},c[O]=F);let G=F[N];G===void 0&&(G=A.clone(),F[N]=G,g.addEventListener("dispose",E)),A=G}if(A.visible=g.visible,A.wireframe=g.wireframe,L===ns?A.side=g.shadowSide!==null?g.shadowSide:g.side:A.side=g.shadowSide!==null?g.shadowSide:d[g.side],A.alphaMap=g.alphaMap,A.alphaTest=g.alphaToCoverage===!0?.5:g.alphaTest,A.map=g.map,A.clipShadows=g.clipShadows,A.clippingPlanes=g.clippingPlanes,A.clipIntersection=g.clipIntersection,A.displacementMap=g.displacementMap,A.displacementScale=g.displacementScale,A.displacementBias=g.displacementBias,A.wireframeLinewidth=g.wireframeLinewidth,A.linewidth=g.linewidth,b.isPointLight===!0&&A.isMeshDistanceMaterial===!0){let O=i.properties.get(A);O.light=b}return A}function w(S,g,b,L,A,U){if(S.visible===!1)return;if(S.layers.test(A)&&(S.isMesh||S.isLine||S.isPoints)&&(S.castShadow||S.receiveShadow&&U===ns)&&(!S.frustumCulled||S.intersectsFrustum(n))){S.modelViewMatrix.multiplyMatrices(b.matrixWorldInverse,S.matrixWorld);let F=e.update(S),G=S.material;if(Array.isArray(G)){let X=F.groups;for(let z=0,K=X.length;z<K;z++){let H=X[z],Q=G[H.materialIndex];if(Q&&Q.visible){let ce=R(S,Q,L,U);S.onBeforeShadow(i,S,g,b,F,ce,H),i.renderBufferDirect(b,null,F,ce,S,H),S.onAfterShadow(i,S,g,b,F,ce,H)}}}else if(G.visible){let X=R(S,G,L,U);S.onBeforeShadow(i,S,g,b,F,X,null),i.renderBufferDirect(b,null,F,X,S,null),S.onAfterShadow(i,S,g,b,F,X,null)}}let N=S.children;for(let F=0,G=N.length;F<G;F++)w(N[F],g,b,L,A,U)}function E(S){S.target.removeEventListener("dispose",E);for(let b in c){let L=c[b],A=S.target.uuid;A in L&&(L[A].dispose(),delete L[A])}}}function ag(i,e){function t(){let C=!1,Y=new nt,ne=null,le=new nt(0,0,0,0);return{setMask:function(de){ne!==de&&!C&&(i.colorMask(de,de,de,de),ne=de)},setLocked:function(de){C=de},setClear:function(de,ge,Le,se,j){j===!0&&(de*=se,ge*=se,Le*=se),Y.set(de,ge,Le,se),le.equals(Y)===!1&&(i.clearColor(de,ge,Le,se),le.copy(Y))},reset:function(){C=!1,ne=null,le.set(-1,0,0,0)}}}function n(){let C=!1,Y=!1,ne=null,le=null,de=null;return{setReversed:function(ge){if(Y!==ge){let Le=e.get("EXT_clip_control");ge?Le.clipControlEXT(Le.LOWER_LEFT_EXT,Le.ZERO_TO_ONE_EXT):Le.clipControlEXT(Le.LOWER_LEFT_EXT,Le.NEGATIVE_ONE_TO_ONE_EXT),Y=ge;let se=de;de=null,this.setClear(se)}},getReversed:function(){return Y},setTest:function(ge){ge?fe(i.DEPTH_TEST):ze(i.DEPTH_TEST)},setMask:function(ge){ne!==ge&&!C&&(i.depthMask(ge),ne=ge)},setFunc:function(ge){if(Y&&(ge=Su[ge]),le!==ge){switch(ge){case Fr:i.depthFunc(i.NEVER);break;case Or:i.depthFunc(i.ALWAYS);break;case Br:i.depthFunc(i.LESS);break;case qi:i.depthFunc(i.LEQUAL);break;case kr:i.depthFunc(i.EQUAL);break;case Vr:i.depthFunc(i.GEQUAL);break;case Gr:i.depthFunc(i.GREATER);break;case Hr:i.depthFunc(i.NOTEQUAL);break;default:i.depthFunc(i.LEQUAL)}le=ge}},setLocked:function(ge){C=ge},setClear:function(ge){de!==ge&&(de=ge,Y&&(ge=1-ge),i.clearDepth(ge))},reset:function(){C=!1,ne=null,le=null,de=null,Y=!1}}}function s(){let C=!1,Y=null,ne=null,le=null,de=null,ge=null,Le=null,se=null,j=null;return{setTest:function($){C||($?fe(i.STENCIL_TEST):ze(i.STENCIL_TEST))},setMask:function($){Y!==$&&!C&&(i.stencilMask($),Y=$)},setFunc:function($,te,Me){(ne!==$||le!==te||de!==Me)&&(i.stencilFunc($,te,Me),ne=$,le=te,de=Me)},setOp:function($,te,Me){(ge!==$||Le!==te||se!==Me)&&(i.stencilOp($,te,Me),ge=$,Le=te,se=Me)},setLocked:function($){C=$},setClear:function($){j!==$&&(i.clearStencil($),j=$)},reset:function(){C=!1,Y=null,ne=null,le=null,de=null,ge=null,Le=null,se=null,j=null}}}let r=new t,a=new n,o=new s,l={},c=new WeakMap,u={},d={},h={},f=new WeakMap,x=[],y=null,p=!1,m=null,M=null,R=null,w=null,E=null,S=null,g=null,b=new Ze(0,0,0),L=0,A=!1,U=null,O=null,N=null,F=null,G=null,X=i.getParameter(i.MAX_COMBINED_TEXTURE_IMAGE_UNITS),z=!1,K=0,H=i.getParameter(i.VERSION);H.indexOf("WebGL")!==-1?(K=parseFloat(/^WebGL (\d)/.exec(H)[1]),z=K>=1):H.indexOf("OpenGL ES")!==-1&&(K=parseFloat(/^OpenGL ES (\d)/.exec(H)[1]),z=K>=2);let Q=null,ce={},xe=i.getParameter(i.SCISSOR_BOX),Be=i.getParameter(i.VIEWPORT),q=new nt().fromArray(xe),re=new nt().fromArray(Be);function ye(C,Y,ne,le){let de=new Uint8Array(4),ge=i.createTexture();i.bindTexture(C,ge),i.texParameteri(C,i.TEXTURE_MIN_FILTER,i.NEAREST),i.texParameteri(C,i.TEXTURE_MAG_FILTER,i.NEAREST);for(let Le=0;Le<ne;Le++)C===i.TEXTURE_3D||C===i.TEXTURE_2D_ARRAY?i.texImage3D(Y,0,i.RGBA,1,1,le,0,i.RGBA,i.UNSIGNED_BYTE,de):i.texImage2D(Y+Le,0,i.RGBA,1,1,0,i.RGBA,i.UNSIGNED_BYTE,de);return ge}let Re={};Re[i.TEXTURE_2D]=ye(i.TEXTURE_2D,i.TEXTURE_2D,1),Re[i.TEXTURE_CUBE_MAP]=ye(i.TEXTURE_CUBE_MAP,i.TEXTURE_CUBE_MAP_POSITIVE_X,6),Re[i.TEXTURE_2D_ARRAY]=ye(i.TEXTURE_2D_ARRAY,i.TEXTURE_2D_ARRAY,1,1),Re[i.TEXTURE_3D]=ye(i.TEXTURE_3D,i.TEXTURE_3D,1,1),r.setClear(0,0,0,1),a.setClear(1),o.setClear(0),fe(i.DEPTH_TEST),a.setFunc(qi),Je(!1),Et(tl),fe(i.CULL_FACE),it(wi);function fe(C){u[C]!==!0&&(i.enable(C),u[C]=!0)}function ze(C){u[C]!==!1&&(i.disable(C),u[C]=!1)}function ut(C,Y){return C===i.FRAMEBUFFER?h[i.DRAW_FRAMEBUFFER]===Y&&h[i.READ_FRAMEBUFFER]===Y?!1:(i.bindFramebuffer(i.FRAMEBUFFER,Y),h[i.DRAW_FRAMEBUFFER]=Y,h[i.READ_FRAMEBUFFER]=Y,!0):h[C]===Y?!1:(i.bindFramebuffer(C,Y),h[C]=Y,!0)}function Ie(C){return C===i.FRAMEBUFFER&&(C=i.DRAW_FRAMEBUFFER),h[C]||null}function Ye(C,Y){let ne=x,le=!1;if(C){ne=f.get(Y),ne===void 0&&(ne=[],f.set(Y,ne));let de=C.textures;if(ne.length!==de.length||ne[0]!==i.COLOR_ATTACHMENT0){for(let ge=0,Le=de.length;ge<Le;ge++)ne[ge]=i.COLOR_ATTACHMENT0+ge;ne.length=de.length,le=!0}}else ne[0]!==i.BACK&&(ne[0]=i.BACK,le=!0);le&&i.drawBuffers(ne)}function tt(C){return y!==C?(i.useProgram(C),y=C,!0):!1}let Ge={[rn]:i.FUNC_ADD,[qc]:i.FUNC_SUBTRACT,[jc]:i.FUNC_REVERSE_SUBTRACT};Ge[Yc]=i.MIN,Ge[Zc]=i.MAX;let mt={[Kc]:i.ZERO,[Dn]:i.ONE,[Jc]:i.SRC_COLOR,[rl]:i.SRC_ALPHA,[iu]:i.SRC_ALPHA_SATURATE,[tu]:i.DST_COLOR,[Qc]:i.DST_ALPHA,[$c]:i.ONE_MINUS_SRC_COLOR,[al]:i.ONE_MINUS_SRC_ALPHA,[nu]:i.ONE_MINUS_DST_COLOR,[eu]:i.ONE_MINUS_DST_ALPHA,[su]:i.CONSTANT_COLOR,[ru]:i.ONE_MINUS_CONSTANT_COLOR,[au]:i.CONSTANT_ALPHA,[ou]:i.ONE_MINUS_CONSTANT_ALPHA};function it(C,Y,ne,le,de,ge,Le,se,j,$){if(C===wi){p===!0&&(ze(i.BLEND),p=!1);return}if(p===!1&&(fe(i.BLEND),p=!0),C!==Ti){if(C!==m||$!==A){if((M!==rn||E!==rn)&&(i.blendEquation(i.FUNC_ADD),M=rn,E=rn),$)switch(C){case is:i.blendFuncSeparate(i.ONE,i.ONE_MINUS_SRC_ALPHA,i.ONE,i.ONE_MINUS_SRC_ALPHA);break;case nl:i.blendFunc(i.ONE,i.ONE);break;case il:i.blendFuncSeparate(i.ZERO,i.ONE_MINUS_SRC_COLOR,i.ZERO,i.ONE);break;case sl:i.blendFuncSeparate(i.DST_COLOR,i.ONE_MINUS_SRC_ALPHA,i.ZERO,i.ONE);break;default:Ne("WebGLState: Invalid blending: ",C);break}else switch(C){case is:i.blendFuncSeparate(i.SRC_ALPHA,i.ONE_MINUS_SRC_ALPHA,i.ONE,i.ONE_MINUS_SRC_ALPHA);break;case nl:i.blendFuncSeparate(i.SRC_ALPHA,i.ONE,i.ONE,i.ONE);break;case il:Ne("WebGLState: SubtractiveBlending requires material.premultipliedAlpha = true");break;case sl:Ne("WebGLState: MultiplyBlending requires material.premultipliedAlpha = true");break;default:Ne("WebGLState: Invalid blending: ",C);break}R=null,w=null,S=null,g=null,b.set(0,0,0),L=0,m=C,A=$}return}de=de||Y,ge=ge||ne,Le=Le||le,(Y!==M||de!==E)&&(i.blendEquationSeparate(Ge[Y],Ge[de]),M=Y,E=de),(ne!==R||le!==w||ge!==S||Le!==g)&&(i.blendFuncSeparate(mt[ne],mt[le],mt[ge],mt[Le]),R=ne,w=le,S=ge,g=Le),(se.equals(b)===!1||j!==L)&&(i.blendColor(se.r,se.g,se.b,j),b.copy(se),L=j),m=C,A=!1}function It(C,Y){C.side===qt?ze(i.CULL_FACE):fe(i.CULL_FACE);let ne=C.side===Ht;Y&&(ne=!ne),Je(ne),C.blending===is&&C.transparent===!1?it(wi):it(C.blending,C.blendEquation,C.blendSrc,C.blendDst,C.blendEquationAlpha,C.blendSrcAlpha,C.blendDstAlpha,C.blendColor,C.blendAlpha,C.premultipliedAlpha),a.setFunc(C.depthFunc),a.setTest(C.depthTest),a.setMask(C.depthWrite),r.setMask(C.colorWrite);let le=C.stencilWrite;o.setTest(le),le&&(o.setMask(C.stencilWriteMask),o.setFunc(C.stencilFunc,C.stencilRef,C.stencilFuncMask),o.setOp(C.stencilFail,C.stencilZFail,C.stencilZPass)),Rt(C.polygonOffset,C.polygonOffsetFactor,C.polygonOffsetUnits),C.alphaToCoverage===!0?fe(i.SAMPLE_ALPHA_TO_COVERAGE):ze(i.SAMPLE_ALPHA_TO_COVERAGE)}function Je(C){U!==C&&(C?i.frontFace(i.CW):i.frontFace(i.CCW),U=C)}function Et(C){C!==Hc?(fe(i.CULL_FACE),C!==O&&(C===tl?i.cullFace(i.BACK):C===Wc?i.cullFace(i.FRONT):i.cullFace(i.FRONT_AND_BACK))):ze(i.CULL_FACE),O=C}function ft(C){C!==N&&(z&&i.lineWidth(C),N=C)}function Rt(C,Y,ne){C?(fe(i.POLYGON_OFFSET_FILL),(F!==Y||G!==ne)&&(F=Y,G=ne,a.getReversed()&&(Y=-Y,ne=-ne),i.polygonOffset(Y,ne))):ze(i.POLYGON_OFFSET_FILL)}function Ot(C){C?fe(i.SCISSOR_TEST):ze(i.SCISSOR_TEST)}function gt(C){C===void 0&&(C=i.TEXTURE0+X-1),Q!==C&&(i.activeTexture(C),Q=C)}function D(C,Y,ne){ne===void 0&&(Q===null?ne=i.TEXTURE0+X-1:ne=Q);let le=ce[ne];le===void 0&&(le={type:void 0,texture:void 0},ce[ne]=le),(le.type!==C||le.texture!==Y)&&(Q!==ne&&(i.activeTexture(ne),Q=ne),i.bindTexture(C,Y||Re[C]),le.type=C,le.texture=Y)}function Pt(){let C=ce[Q];C!==void 0&&C.type!==void 0&&(i.bindTexture(C.type,null),C.type=void 0,C.texture=void 0)}function Qe(){try{i.compressedTexImage2D(...arguments)}catch(C){Ne("WebGLState:",C)}}function ke(){try{i.compressedTexImage3D(...arguments)}catch(C){Ne("WebGLState:",C)}}function ue(){try{i.texSubImage2D(...arguments)}catch(C){Ne("WebGLState:",C)}}function xt(){try{i.texSubImage3D(...arguments)}catch(C){Ne("WebGLState:",C)}}function Pe(){try{i.compressedTexSubImage2D(...arguments)}catch(C){Ne("WebGLState:",C)}}function De(){try{i.compressedTexSubImage3D(...arguments)}catch(C){Ne("WebGLState:",C)}}function T(){try{i.texStorage2D(...arguments)}catch(C){Ne("WebGLState:",C)}}function _(){try{i.texStorage3D(...arguments)}catch(C){Ne("WebGLState:",C)}}function B(){try{i.texImage2D(...arguments)}catch(C){Ne("WebGLState:",C)}}function ie(){try{i.texImage3D(...arguments)}catch(C){Ne("WebGLState:",C)}}function ee(C){return d[C]!==void 0?d[C]:i.getParameter(C)}function he(C,Y){d[C]!==Y&&(i.pixelStorei(C,Y),d[C]=Y)}function oe(C){q.equals(C)===!1&&(i.scissor(C.x,C.y,C.z,C.w),q.copy(C))}function J(C){re.equals(C)===!1&&(i.viewport(C.x,C.y,C.z,C.w),re.copy(C))}function Z(C,Y){let ne=c.get(Y);ne===void 0&&(ne=new WeakMap,c.set(Y,ne));let le=ne.get(C);le===void 0&&(le=i.getUniformBlockIndex(Y,C.name),i.uniformBlockBinding(Y,le,le),ne.set(C,le))}function ae(C,Y,ne){let de=c.get(Y).get(C);l[de]!==ne&&(i.bindBufferBase(i.UNIFORM_BUFFER,de,ne),l[de]=ne)}function be(){i.disable(i.BLEND),i.disable(i.CULL_FACE),i.disable(i.DEPTH_TEST),i.disable(i.POLYGON_OFFSET_FILL),i.disable(i.SCISSOR_TEST),i.disable(i.STENCIL_TEST),i.disable(i.SAMPLE_ALPHA_TO_COVERAGE),i.blendEquation(i.FUNC_ADD),i.blendFunc(i.ONE,i.ZERO),i.blendFuncSeparate(i.ONE,i.ZERO,i.ONE,i.ZERO),i.blendColor(0,0,0,0),i.colorMask(!0,!0,!0,!0),i.clearColor(0,0,0,0),i.depthMask(!0),i.depthFunc(i.LESS),a.setReversed(!1),i.clearDepth(1),i.stencilMask(4294967295),i.stencilFunc(i.ALWAYS,0,4294967295),i.stencilOp(i.KEEP,i.KEEP,i.KEEP),i.clearStencil(0),i.cullFace(i.BACK),i.frontFace(i.CCW),i.polygonOffset(0,0),i.activeTexture(i.TEXTURE0),i.bindFramebuffer(i.FRAMEBUFFER,null),i.bindFramebuffer(i.DRAW_FRAMEBUFFER,null),i.bindFramebuffer(i.READ_FRAMEBUFFER,null),i.useProgram(null),i.lineWidth(1),i.scissor(0,0,i.canvas.width,i.canvas.height),i.viewport(0,0,i.canvas.width,i.canvas.height),i.pixelStorei(i.PACK_ALIGNMENT,4),i.pixelStorei(i.UNPACK_ALIGNMENT,4),i.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,!1),i.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),i.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,i.BROWSER_DEFAULT_WEBGL),i.pixelStorei(i.PACK_ROW_LENGTH,0),i.pixelStorei(i.PACK_SKIP_PIXELS,0),i.pixelStorei(i.PACK_SKIP_ROWS,0),i.pixelStorei(i.UNPACK_ROW_LENGTH,0),i.pixelStorei(i.UNPACK_IMAGE_HEIGHT,0),i.pixelStorei(i.UNPACK_SKIP_PIXELS,0),i.pixelStorei(i.UNPACK_SKIP_ROWS,0),i.pixelStorei(i.UNPACK_SKIP_IMAGES,0),u={},d={},Q=null,ce={},h={},l={},f=new WeakMap,x=[],y=null,p=!1,m=null,M=null,R=null,w=null,E=null,S=null,g=null,b=new Ze(0,0,0),L=0,A=!1,U=null,O=null,N=null,F=null,G=null,q.set(0,0,i.canvas.width,i.canvas.height),re.set(0,0,i.canvas.width,i.canvas.height),r.reset(),a.reset(),o.reset()}return{buffers:{color:r,depth:a,stencil:o},enable:fe,disable:ze,bindFramebuffer:ut,getBoundFramebuffer:Ie,drawBuffers:Ye,useProgram:tt,setBlending:it,setMaterial:It,setFlipSided:Je,setCullFace:Et,setLineWidth:ft,setPolygonOffset:Rt,setScissorTest:Ot,activeTexture:gt,bindTexture:D,unbindTexture:Pt,compressedTexImage2D:Qe,compressedTexImage3D:ke,texImage2D:B,texImage3D:ie,pixelStorei:he,getParameter:ee,updateUBOMapping:Z,uniformBlockBinding:ae,texStorage2D:T,texStorage3D:_,texSubImage2D:ue,texSubImage3D:xt,compressedTexSubImage2D:Pe,compressedTexSubImage3D:De,scissor:oe,viewport:J,reset:be}}function og(i,e,t,n,s,r,a){let o=e.has("WEBGL_multisampled_render_to_texture")?e.get("WEBGL_multisampled_render_to_texture"):null,l=typeof navigator>"u"?!1:/OculusBrowser/g.test(navigator.userAgent),c=new we,u=new WeakMap,d=new Set,h,f=new WeakMap,x=new Set,y=new FinalizationRegistry(T=>x.delete(T)),p=!1;try{p=typeof OffscreenCanvas<"u"&&new OffscreenCanvas(1,1).getContext("2d")!==null}catch{}function m(T,_){return p?new OffscreenCanvas(T,_):Yi("canvas")}function M(T,_,B){let ie=1,ee=De(T);if((ee.width>B||ee.height>B)&&(ie=B/Math.max(ee.width,ee.height)),ie<1)if(typeof HTMLImageElement<"u"&&T instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&T instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&T instanceof ImageBitmap||typeof VideoFrame<"u"&&T instanceof VideoFrame){let he=Math.floor(ie*ee.width),oe=Math.floor(ie*ee.height);h===void 0&&(h=m(he,oe));let J=_?m(he,oe):h;return J.width=he,J.height=oe,J.getContext("2d").drawImage(T,0,0,he,oe),Ue("WebGLRenderer: Texture has been resized from ("+ee.width+"x"+ee.height+") to ("+he+"x"+oe+")."),J}else return"data"in T&&Ue("WebGLRenderer: Image in DataTexture is too big ("+ee.width+"x"+ee.height+")."),T;return T}function R(T){return T.type===Wt&&(e.has("OES_texture_float_linear")===!1||e.has("EXT_color_buffer_float")===!1)?!1:T.generateMipmaps}function w(T){i.generateMipmap(T)}function E(T){return T.isWebGLCubeRenderTarget?i.TEXTURE_CUBE_MAP:T.isWebGL3DRenderTarget?i.TEXTURE_3D:T.isWebGLArrayRenderTarget||T.isCompressedArrayTexture?i.TEXTURE_2D_ARRAY:i.TEXTURE_2D}function S(T,_,B,ie,ee,he=!1){if(T!==null){if(i[T]!==void 0)return i[T];Ue("WebGLRenderer: Attempt to use non-existing WebGL internal format '"+T+"'")}let oe;ie&&(oe=e.get("EXT_texture_norm16"),oe||Ue("WebGLRenderer: Unable to use normalized textures without EXT_texture_norm16 extension"));let J=_;if(_===i.RED&&(B===i.FLOAT&&(J=i.R32F),B===i.HALF_FLOAT&&(J=i.R16F),B===i.UNSIGNED_BYTE&&(J=i.R8),B===i.UNSIGNED_SHORT&&oe&&(J=oe.R16_EXT),B===i.SHORT&&oe&&(J=oe.R16_SNORM_EXT)),_===i.RED_INTEGER&&(B===i.UNSIGNED_BYTE&&(J=i.R8UI),B===i.UNSIGNED_SHORT&&(J=i.R16UI),B===i.UNSIGNED_INT&&(J=i.R32UI),B===i.BYTE&&(J=i.R8I),B===i.SHORT&&(J=i.R16I),B===i.INT&&(J=i.R32I)),_===i.RG&&(B===i.FLOAT&&(J=i.RG32F),B===i.HALF_FLOAT&&(J=i.RG16F),B===i.UNSIGNED_BYTE&&(J=i.RG8),B===i.UNSIGNED_SHORT&&oe&&(J=oe.RG16_EXT),B===i.SHORT&&oe&&(J=oe.RG16_SNORM_EXT)),_===i.RG_INTEGER&&(B===i.UNSIGNED_BYTE&&(J=i.RG8UI),B===i.UNSIGNED_SHORT&&(J=i.RG16UI),B===i.UNSIGNED_INT&&(J=i.RG32UI),B===i.BYTE&&(J=i.RG8I),B===i.SHORT&&(J=i.RG16I),B===i.INT&&(J=i.RG32I)),_===i.RGB_INTEGER&&(B===i.UNSIGNED_BYTE&&(J=i.RGB8UI),B===i.UNSIGNED_SHORT&&(J=i.RGB16UI),B===i.UNSIGNED_INT&&(J=i.RGB32UI),B===i.BYTE&&(J=i.RGB8I),B===i.SHORT&&(J=i.RGB16I),B===i.INT&&(J=i.RGB32I)),_===i.RGBA_INTEGER&&(B===i.UNSIGNED_BYTE&&(J=i.RGBA8UI),B===i.UNSIGNED_SHORT&&(J=i.RGBA16UI),B===i.UNSIGNED_INT&&(J=i.RGBA32UI),B===i.BYTE&&(J=i.RGBA8I),B===i.SHORT&&(J=i.RGBA16I),B===i.INT&&(J=i.RGBA32I)),_===i.RGB&&(B===i.UNSIGNED_SHORT&&oe&&(J=oe.RGB16_EXT),B===i.SHORT&&oe&&(J=oe.RGB16_SNORM_EXT),B===i.UNSIGNED_INT_5_9_9_9_REV&&(J=i.RGB9_E5),B===i.UNSIGNED_INT_10F_11F_11F_REV&&(J=i.R11F_G11F_B10F)),_===i.RGBA){let Z=he?_s:qe.getTransfer(ee);B===i.FLOAT&&(J=i.RGBA32F),B===i.HALF_FLOAT&&(J=i.RGBA16F),B===i.UNSIGNED_BYTE&&(J=Z===et?i.SRGB8_ALPHA8:i.RGBA8),B===i.UNSIGNED_SHORT&&oe&&(J=oe.RGBA16_EXT),B===i.SHORT&&oe&&(J=oe.RGBA16_SNORM_EXT),B===i.UNSIGNED_SHORT_4_4_4_4&&(J=i.RGBA4),B===i.UNSIGNED_SHORT_5_5_5_1&&(J=i.RGB5_A1)}return(J===i.R16F||J===i.R32F||J===i.RG16F||J===i.RG32F||J===i.RGBA16F||J===i.RGBA32F)&&e.get("EXT_color_buffer_float"),J}function g(T,_){let B;return T?_===null||_===en||_===Ai?B=i.DEPTH24_STENCIL8:_===Wt?B=i.DEPTH32F_STENCIL8:_===ss&&(B=i.DEPTH24_STENCIL8,Ue("DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.")):_===null||_===en||_===Ai?B=i.DEPTH_COMPONENT24:_===Wt?B=i.DEPTH_COMPONENT32F:_===ss&&(B=i.DEPTH_COMPONENT16),B}function b(T,_){return R(T)===!0||T.isFramebufferTexture&&T.minFilter!==st&&T.minFilter!==_t?Math.log2(Math.max(_.width,_.height))+1:T.mipmaps.length>0?T.mipmaps.length:T.isCompressedTexture&&Array.isArray(T.image)?_.mipmaps.length:1}function L(T){let _=new WeakRef(T);n.get(T).__ref=_,x.add(_),y.register(T,_,_)}function A(T){let _=n.get(T).__ref;_!==void 0&&(x.delete(_),y.unregister(_))}function U(T){N(T.target)}function O(T){F(T.target)}function N(T){T.removeEventListener("dispose",U),A(T),X(T),T.isVideoTexture&&u.delete(T),T.isHTMLTexture&&d.delete(T)}function F(T){T.removeEventListener("dispose",O),A(T),K(T)}function G(){for(let T of x){let _=T.deref();_!==void 0&&(_.isRenderTarget===!0?F(_):N(_))}x.clear(),d.clear()}function X(T){let _=n.get(T);if(_.__webglInit===void 0)return;let B=T.source,ie=f.get(B);if(ie){let ee=ie[_.__cacheKey];ee.usedTimes--,ee.usedTimes===0&&z(T),Object.keys(ie).length===0&&f.delete(B)}n.remove(T)}function z(T){let _=n.get(T);i.deleteTexture(_.__webglTexture);let B=T.source,ie=f.get(B);delete ie[_.__cacheKey],a.memory.textures--}function K(T){let _=n.get(T);_.__depthDisposeCallback&&_.__depthDisposeCallback();let B=T.depthTexture;if(B&&B.renderTarget===T&&N(B),T.isWebGLCubeRenderTarget)for(let ee=0;ee<6;ee++){if(Array.isArray(_.__webglFramebuffer[ee]))for(let he=0;he<_.__webglFramebuffer[ee].length;he++)i.deleteFramebuffer(_.__webglFramebuffer[ee][he]);else i.deleteFramebuffer(_.__webglFramebuffer[ee]);_.__webglDepthbuffer&&i.deleteRenderbuffer(_.__webglDepthbuffer[ee])}else{if(Array.isArray(_.__webglFramebuffer))for(let ee=0;ee<_.__webglFramebuffer.length;ee++)i.deleteFramebuffer(_.__webglFramebuffer[ee]);else i.deleteFramebuffer(_.__webglFramebuffer);if(_.__webglDepthbuffer&&i.deleteRenderbuffer(_.__webglDepthbuffer),_.__webglMultisampledFramebuffer&&i.deleteFramebuffer(_.__webglMultisampledFramebuffer),_.__webglColorRenderbuffer)for(let ee=0;ee<_.__webglColorRenderbuffer.length;ee++)_.__webglColorRenderbuffer[ee]&&i.deleteRenderbuffer(_.__webglColorRenderbuffer[ee]);_.__webglDepthRenderbuffer&&i.deleteRenderbuffer(_.__webglDepthRenderbuffer)}let ie=T.textures;for(let ee=0,he=ie.length;ee<he;ee++){let oe=n.get(ie[ee]);oe.__webglTexture&&(i.deleteTexture(oe.__webglTexture),a.memory.textures--),n.remove(ie[ee])}n.remove(T)}let H=0;function Q(){H=0}function ce(){return H}function xe(T){H=T}function Be(){let T=H;return T>=s.maxTextures&&Ue("WebGLTextures: Trying to use "+(T+1)+" texture units while this GPU supports only "+s.maxTextures),H+=1,T}function q(T){let _=[];return _.push(T.wrapS),_.push(T.wrapT),_.push(T.wrapR||0),_.push(T.magFilter),_.push(T.minFilter),_.push(T.anisotropy),_.push(T.internalFormat),_.push(T.format),_.push(T.type),_.push(T.generateMipmaps),_.push(T.mipmapsAutoUpdate),_.push(T.premultiplyAlpha),_.push(T.flipY),_.push(T.unpackAlignment),_.push(T.colorSpace),_.join()}function re(T,_){let B=n.get(T);if(T.isVideoTexture&&xt(T),T.isRenderTargetTexture===!1&&T.isExternalTexture!==!0&&T.version>0&&B.__version!==T.version){let ie=T.image;if(ie===null)Ue("WebGLRenderer: Texture marked for update but no image data found.");else if(ie.complete===!1)Ue("WebGLRenderer: Texture marked for update but image is incomplete");else{it(B,T,_);return}}else T.isExternalTexture&&(B.__webglTexture=T.sourceTexture?T.sourceTexture:null);t.bindTexture(i.TEXTURE_2D,B.__webglTexture,i.TEXTURE0+_)}function ye(T,_){let B=n.get(T);if(T.isRenderTargetTexture===!1&&T.version>0&&B.__version!==T.version){it(B,T,_);return}else T.isExternalTexture&&(B.__webglTexture=T.sourceTexture?T.sourceTexture:null);t.bindTexture(i.TEXTURE_2D_ARRAY,B.__webglTexture,i.TEXTURE0+_)}function Re(T,_){let B=n.get(T);if(T.isRenderTargetTexture===!1&&T.version>0&&B.__version!==T.version){it(B,T,_);return}t.bindTexture(i.TEXTURE_3D,B.__webglTexture,i.TEXTURE0+_)}function fe(T,_){let B=n.get(T);if(T.version>0&&B.__version!==T.version){It(B,T,_);return}t.bindTexture(i.TEXTURE_CUBE_MAP,B.__webglTexture,i.TEXTURE0+_)}let ze={[Wr]:i.REPEAT,[An]:i.CLAMP_TO_EDGE,[ji]:i.MIRRORED_REPEAT},ut={[st]:i.NEAREST,[ya]:i.NEAREST_MIPMAP_NEAREST,[gl]:i.NEAREST_MIPMAP_LINEAR,[_t]:i.LINEAR,[uu]:i.LINEAR_MIPMAP_NEAREST,[Ei]:i.LINEAR_MIPMAP_LINEAR},Ie={[pu]:i.NEVER,[El]:i.ALWAYS,[mu]:i.LESS,[wl]:i.LEQUAL,[gu]:i.EQUAL,[Tl]:i.GEQUAL,[xu]:i.GREATER,[_u]:i.NOTEQUAL};function Ye(T,_){let B=_.magFilter,ie=_.minFilter;if(_.type===Wt&&_.format!==Cn&&_.format!==Nn&&e.has("OES_texture_float_linear")===!1&&((B!==st||ie!==st&&ie!==ya)&&Rn("WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device. Falling back to nearest filtering."),B=st,ie=ie!==st&&ie!==_t&&_.mipmaps.length>0?ya:st),i.texParameteri(T,i.TEXTURE_WRAP_S,ze[_.wrapS]),i.texParameteri(T,i.TEXTURE_WRAP_T,ze[_.wrapT]),(T===i.TEXTURE_3D||T===i.TEXTURE_2D_ARRAY)&&i.texParameteri(T,i.TEXTURE_WRAP_R,ze[_.wrapR]),i.texParameteri(T,i.TEXTURE_MAG_FILTER,ut[B]),i.texParameteri(T,i.TEXTURE_MIN_FILTER,ut[ie]),_.compareFunction&&(i.texParameteri(T,i.TEXTURE_COMPARE_MODE,i.COMPARE_REF_TO_TEXTURE),i.texParameteri(T,i.TEXTURE_COMPARE_FUNC,Ie[_.compareFunction])),e.has("EXT_texture_filter_anisotropic")===!0){if(_.magFilter===st||_.minFilter!==gl&&_.minFilter!==Ei||_.type===Wt&&e.has("OES_texture_float_linear")===!1)return;if(_.anisotropy>1||n.get(_).__currentAnisotropy){let ee=e.get("EXT_texture_filter_anisotropic");i.texParameterf(T,ee.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(_.anisotropy,s.getMaxAnisotropy())),n.get(_).__currentAnisotropy=_.anisotropy}}}function tt(T,_){let B=!1;T.__webglInit===void 0&&(T.__webglInit=!0,_.addEventListener("dispose",U),L(_));let ie=_.source,ee=f.get(ie);ee===void 0&&(ee={},f.set(ie,ee));let he=q(_);if(he!==T.__cacheKey){ee[he]===void 0&&(ee[he]={texture:i.createTexture(),usedTimes:0},a.memory.textures++,B=!0),ee[he].usedTimes++;let oe=ee[T.__cacheKey];oe!==void 0&&(ee[T.__cacheKey].usedTimes--,oe.usedTimes===0&&z(_)),T.__cacheKey=he,T.__webglTexture=ee[he].texture}return B}function Ge(T,_,B){return Math.floor(Math.floor(T/B)/_)}function mt(T,_,B,ie){let he=T.updateRanges;if(he.length===0)t.texSubImage2D(i.TEXTURE_2D,0,0,0,_.width,_.height,B,ie,_.data);else{he.sort((be,C)=>be.start-C.start);let oe=0;for(let be=1;be<he.length;be++){let C=he[oe],Y=he[be],ne=C.start+C.count,le=Ge(Y.start,_.width,4),de=Ge(C.start,_.width,4);Y.start<=ne+1&&le===de&&Ge(Y.start+Y.count-1,_.width,4)===le?C.count=Math.max(C.count,Y.start+Y.count-C.start):(++oe,he[oe]=Y)}he.length=oe+1;let J=t.getParameter(i.UNPACK_ROW_LENGTH),Z=t.getParameter(i.UNPACK_SKIP_PIXELS),ae=t.getParameter(i.UNPACK_SKIP_ROWS);t.pixelStorei(i.UNPACK_ROW_LENGTH,_.width);for(let be=0,C=he.length;be<C;be++){let Y=he[be],ne=Math.floor(Y.start/4),le=Math.ceil(Y.count/4),de=ne%_.width,ge=Math.floor(ne/_.width),Le=le,se=1;t.pixelStorei(i.UNPACK_SKIP_PIXELS,de),t.pixelStorei(i.UNPACK_SKIP_ROWS,ge),t.texSubImage2D(i.TEXTURE_2D,0,de,ge,Le,se,B,ie,_.data)}T.clearUpdateRanges(),t.pixelStorei(i.UNPACK_ROW_LENGTH,J),t.pixelStorei(i.UNPACK_SKIP_PIXELS,Z),t.pixelStorei(i.UNPACK_SKIP_ROWS,ae)}}function it(T,_,B){let ie=i.TEXTURE_2D;(_.isDataArrayTexture||_.isCompressedArrayTexture)&&(ie=i.TEXTURE_2D_ARRAY),_.isData3DTexture&&(ie=i.TEXTURE_3D);let ee=tt(T,_),he=_.source;t.bindTexture(ie,T.__webglTexture,i.TEXTURE0+B);let oe=n.get(he);if(he.version!==oe.__version||ee===!0){if(t.activeTexture(i.TEXTURE0+B),(typeof ImageBitmap<"u"&&_.image instanceof ImageBitmap)===!1){let se=qe.getPrimaries(qe.workingColorSpace),j=_.colorSpace===Xn?null:qe.getPrimaries(_.colorSpace),$=_.colorSpace===Xn||se===j?i.NONE:i.BROWSER_DEFAULT_WEBGL;t.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,_.flipY),t.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,_.premultiplyAlpha),t.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,$)}t.pixelStorei(i.UNPACK_ALIGNMENT,_.unpackAlignment);let Z=M(_.image,!1,s.maxTextureSize);Z=Pe(_,Z);let ae=r.convert(_.format,_.colorSpace),be=r.convert(_.type),C=S(_.internalFormat,ae,be,_.normalized,_.colorSpace,_.isVideoTexture);Ye(ie,_);let Y,ne=_.mipmaps,le=_.isVideoTexture!==!0,de=oe.__version===void 0||ee===!0,ge=he.dataReady,Le=b(_,Z);if(_.isDepthTexture)C=g(_.format===Nn,_.type),de&&(le?t.texStorage2D(i.TEXTURE_2D,1,C,Z.width,Z.height):t.texImage2D(i.TEXTURE_2D,0,C,Z.width,Z.height,0,ae,be,null));else if(_.isDataTexture)if(ne.length>0){le&&de&&t.texStorage2D(i.TEXTURE_2D,Le,C,ne[0].width,ne[0].height);for(let se=0,j=ne.length;se<j;se++)Y=ne[se],le?ge&&t.texSubImage2D(i.TEXTURE_2D,se,0,0,Y.width,Y.height,ae,be,Y.data):t.texImage2D(i.TEXTURE_2D,se,C,Y.width,Y.height,0,ae,be,Y.data);_.generateMipmaps=!1}else le?(de&&t.texStorage2D(i.TEXTURE_2D,Le,C,Z.width,Z.height),ge&&mt(_,Z,ae,be)):t.texImage2D(i.TEXTURE_2D,0,C,Z.width,Z.height,0,ae,be,Z.data);else if(_.isCompressedTexture)if(_.isCompressedArrayTexture){le&&de&&t.texStorage3D(i.TEXTURE_2D_ARRAY,Le,C,ne[0].width,ne[0].height,Z.depth);for(let se=0,j=ne.length;se<j;se++)if(Y=ne[se],_.format!==yn)if(ae!==null)if(le){if(ge)if(_.layerUpdates.size>0){let $=Nl(Y.width,Y.height,_.format,_.type);for(let te of _.layerUpdates){let Me=Y.data.subarray(te*$/Y.data.BYTES_PER_ELEMENT,(te+1)*$/Y.data.BYTES_PER_ELEMENT);t.compressedTexSubImage3D(i.TEXTURE_2D_ARRAY,se,0,0,te,Y.width,Y.height,1,ae,Me)}}else t.compressedTexSubImage3D(i.TEXTURE_2D_ARRAY,se,0,0,0,Y.width,Y.height,Z.depth,ae,Y.data)}else t.compressedTexImage3D(i.TEXTURE_2D_ARRAY,se,C,Y.width,Y.height,Z.depth,0,Y.data,0,0);else Ue("WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()");else le?ge&&t.texSubImage3D(i.TEXTURE_2D_ARRAY,se,0,0,0,Y.width,Y.height,Z.depth,ae,be,Y.data):t.texImage3D(i.TEXTURE_2D_ARRAY,se,C,Y.width,Y.height,Z.depth,0,ae,be,Y.data);_.layerUpdates.size>0&&_.clearLayerUpdates()}else{le&&de&&t.texStorage2D(i.TEXTURE_2D,Le,C,ne[0].width,ne[0].height);for(let se=0,j=ne.length;se<j;se++)Y=ne[se],_.format!==yn?ae!==null?le?ge&&t.compressedTexSubImage2D(i.TEXTURE_2D,se,0,0,Y.width,Y.height,ae,Y.data):t.compressedTexImage2D(i.TEXTURE_2D,se,C,Y.width,Y.height,0,Y.data):Ue("WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()"):le?ge&&t.texSubImage2D(i.TEXTURE_2D,se,0,0,Y.width,Y.height,ae,be,Y.data):t.texImage2D(i.TEXTURE_2D,se,C,Y.width,Y.height,0,ae,be,Y.data)}else if(_.isDataArrayTexture)if(le){if(de&&t.texStorage3D(i.TEXTURE_2D_ARRAY,Le,C,Z.width,Z.height,Z.depth),ge)if(_.layerUpdates.size>0){let se=Nl(Z.width,Z.height,_.format,_.type);for(let j of _.layerUpdates){let $=Z.data.subarray(j*se/Z.data.BYTES_PER_ELEMENT,(j+1)*se/Z.data.BYTES_PER_ELEMENT);t.texSubImage3D(i.TEXTURE_2D_ARRAY,0,0,0,j,Z.width,Z.height,1,ae,be,$)}_.clearLayerUpdates()}else t.texSubImage3D(i.TEXTURE_2D_ARRAY,0,0,0,0,Z.width,Z.height,Z.depth,ae,be,Z.data)}else t.texImage3D(i.TEXTURE_2D_ARRAY,0,C,Z.width,Z.height,Z.depth,0,ae,be,Z.data);else if(_.isData3DTexture)le?(de&&t.texStorage3D(i.TEXTURE_3D,Le,C,Z.width,Z.height,Z.depth),ge&&t.texSubImage3D(i.TEXTURE_3D,0,0,0,0,Z.width,Z.height,Z.depth,ae,be,Z.data)):t.texImage3D(i.TEXTURE_3D,0,C,Z.width,Z.height,Z.depth,0,ae,be,Z.data);else if(_.isFramebufferTexture){if(de)if(le)t.texStorage2D(i.TEXTURE_2D,Le,C,Z.width,Z.height);else{let se=Z.width,j=Z.height;for(let $=0;$<Le;$++)t.texImage2D(i.TEXTURE_2D,$,C,se,j,0,ae,be,null),se>>=1,j>>=1}}else if(_.isHTMLTexture){if(typeof i.texElementSubImage2D=="function"){let se=i.canvas;if(se.getAttribute("content")!=="drawable"&&se.setAttribute("content","drawable"),Z.hasAttribute("drawable")||Z.setAttribute("drawable",""),Z.parentNode!==se){se.appendChild(Z),d.add(_),se.onpaint=Me=>{let je=Me.changedElements;for(let rt of d)je.includes(rt.image)&&(rt.needsUpdate=!0)},se.requestPaint();return}let j;try{j=se.getElementImageDefaultSize(Z)}catch(Me){if(Me.name!=="InvalidStateError")throw Me;se.requestPaint();return}let $=Math.ceil(j.width),te=Math.ceil(j.height);if($===0||te===0)return;(de||T.__width!==$||T.__height!==te)&&(t.texImage2D(i.TEXTURE_2D,0,i.RGBA8,$,te,0,i.RGBA,i.UNSIGNED_BYTE,null),T.__width=$,T.__height=te),i.texElementSubImage2D(i.TEXTURE_2D,0,0,0,Z,{width:$,height:te}),i.texParameteri(i.TEXTURE_2D,i.TEXTURE_MIN_FILTER,i.LINEAR),i.texParameteri(i.TEXTURE_2D,i.TEXTURE_WRAP_S,i.CLAMP_TO_EDGE),i.texParameteri(i.TEXTURE_2D,i.TEXTURE_WRAP_T,i.CLAMP_TO_EDGE)}}else if(ne.length>0){if(le&&de){let se=De(ne[0]);t.texStorage2D(i.TEXTURE_2D,Le,C,se.width,se.height)}for(let se=0,j=ne.length;se<j;se++)Y=ne[se],le?ge&&t.texSubImage2D(i.TEXTURE_2D,se,0,0,ae,be,Y):t.texImage2D(i.TEXTURE_2D,se,C,ae,be,Y);_.generateMipmaps=!1}else if(le){if(de){let se=De(Z);t.texStorage2D(i.TEXTURE_2D,Le,C,se.width,se.height)}ge&&t.texSubImage2D(i.TEXTURE_2D,0,0,0,ae,be,Z)}else t.texImage2D(i.TEXTURE_2D,0,C,ae,be,Z);R(_)&&_.mipmapsAutoUpdate===!0&&w(ie),oe.__version=he.version,_.onUpdate&&_.onUpdate(_)}T.__version=_.version}function It(T,_,B){if(_.image.length!==6)return;let ie=tt(T,_),ee=_.source;t.bindTexture(i.TEXTURE_CUBE_MAP,T.__webglTexture,i.TEXTURE0+B);let he=n.get(ee);if(ee.version!==he.__version||ie===!0){t.activeTexture(i.TEXTURE0+B);let oe=qe.getPrimaries(qe.workingColorSpace),J=_.colorSpace===Xn?null:qe.getPrimaries(_.colorSpace),Z=_.colorSpace===Xn||oe===J?i.NONE:i.BROWSER_DEFAULT_WEBGL;t.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,_.flipY),t.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,_.premultiplyAlpha),t.pixelStorei(i.UNPACK_ALIGNMENT,_.unpackAlignment),t.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,Z);let ae=_.isCompressedTexture||_.image[0].isCompressedTexture,be=_.image[0]&&_.image[0].isDataTexture,C=[];for(let te=0;te<6;te++)!ae&&!be?C[te]=M(_.image[te],!0,s.maxCubemapSize):C[te]=be?_.image[te].image:_.image[te],C[te]=Pe(_,C[te]);let Y=C[0],ne=r.convert(_.format,_.colorSpace),le=r.convert(_.type),de=S(_.internalFormat,ne,le,_.normalized,_.colorSpace),ge=_.isVideoTexture!==!0,Le=he.__version===void 0||ie===!0,se=ee.dataReady,j=b(_,Y);Ye(i.TEXTURE_CUBE_MAP,_);let $;if(_.isDepthTexture){if(de=g(_.format===Nn,_.type),Le)if(ge)t.texStorage2D(i.TEXTURE_CUBE_MAP,1,de,Y.width,Y.height);else for(let te=0;te<6;te++)t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,0,de,Y.width,Y.height,0,ne,le,null)}else if(ae){ge&&Le&&t.texStorage2D(i.TEXTURE_CUBE_MAP,j,de,Y.width,Y.height);for(let te=0;te<6;te++){$=C[te].mipmaps;for(let Me=0;Me<$.length;Me++){let je=$[Me];_.format!==yn?ne!==null?ge?se&&t.compressedTexSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,Me,0,0,je.width,je.height,ne,je.data):t.compressedTexImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,Me,de,je.width,je.height,0,je.data):Ue("WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()"):ge?se&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,Me,0,0,je.width,je.height,ne,le,je.data):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,Me,de,je.width,je.height,0,ne,le,je.data)}}}else{if($=_.mipmaps,ge&&Le){$.length>0&&j++;let te=De(C[0]);t.texStorage2D(i.TEXTURE_CUBE_MAP,j,de,te.width,te.height)}for(let te=0;te<6;te++)if(be){ge?se&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,0,0,0,C[te].width,C[te].height,ne,le,C[te].data):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,0,de,C[te].width,C[te].height,0,ne,le,C[te].data);for(let Me=0;Me<$.length;Me++){let rt=$[Me].image[te].image;ge?se&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,Me+1,0,0,rt.width,rt.height,ne,le,rt.data):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,Me+1,de,rt.width,rt.height,0,ne,le,rt.data)}}else{ge?se&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,0,0,0,ne,le,C[te]):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,0,de,ne,le,C[te]);for(let Me=0;Me<$.length;Me++){let je=$[Me];ge?se&&t.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,Me+1,0,0,ne,le,je.image[te]):t.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+te,Me+1,de,ne,le,je.image[te])}}}R(_)&&_.mipmapsAutoUpdate===!0&&w(i.TEXTURE_CUBE_MAP),he.__version=ee.version,_.onUpdate&&_.onUpdate(_)}T.__version=_.version}function Je(T,_,B,ie,ee,he){let oe=r.convert(B.format,B.colorSpace),J=r.convert(B.type),Z=S(B.internalFormat,oe,J,B.normalized,B.colorSpace),ae=n.get(_),be=n.get(B);if(be.__renderTarget=_,!ae.__hasExternalTextures){let C=Math.max(1,_.width>>he),Y=Math.max(1,_.height>>he);ee===i.TEXTURE_3D||ee===i.TEXTURE_2D_ARRAY?t.texImage3D(ee,he,Z,C,Y,_.depth,0,oe,J,null):t.texImage2D(ee,he,Z,C,Y,0,oe,J,null)}t.bindFramebuffer(i.FRAMEBUFFER,T),ue(_)?o.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,ie,ee,be.__webglTexture,0,ke(_)):(ee===i.TEXTURE_2D||ee>=i.TEXTURE_CUBE_MAP_POSITIVE_X&&ee<=i.TEXTURE_CUBE_MAP_NEGATIVE_Z)&&i.framebufferTexture2D(i.FRAMEBUFFER,ie,ee,be.__webglTexture,he),t.bindFramebuffer(i.FRAMEBUFFER,null)}function Et(T,_,B){if(i.bindRenderbuffer(i.RENDERBUFFER,T),_.depthBuffer){let ie=_.depthTexture,ee=ie&&ie.isDepthTexture?ie.type:null,he=g(_.stencilBuffer,ee),oe=_.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;ue(_)?o.renderbufferStorageMultisampleEXT(i.RENDERBUFFER,ke(_),he,_.width,_.height):B?i.renderbufferStorageMultisample(i.RENDERBUFFER,ke(_),he,_.width,_.height):i.renderbufferStorage(i.RENDERBUFFER,he,_.width,_.height),i.framebufferRenderbuffer(i.FRAMEBUFFER,oe,i.RENDERBUFFER,T)}else{let ie=_.textures;for(let ee=0;ee<ie.length;ee++){let he=ie[ee],oe=r.convert(he.format,he.colorSpace),J=r.convert(he.type),Z=S(he.internalFormat,oe,J,he.normalized,he.colorSpace);ue(_)?o.renderbufferStorageMultisampleEXT(i.RENDERBUFFER,ke(_),Z,_.width,_.height):B?i.renderbufferStorageMultisample(i.RENDERBUFFER,ke(_),Z,_.width,_.height):i.renderbufferStorage(i.RENDERBUFFER,Z,_.width,_.height)}}i.bindRenderbuffer(i.RENDERBUFFER,null)}function ft(T,_,B){let ie=_.isWebGLCubeRenderTarget===!0;if(t.bindFramebuffer(i.FRAMEBUFFER,T),!(_.depthTexture&&_.depthTexture.isDepthTexture))throw new Error("THREE.WebGLTextures: renderTarget.depthTexture must be an instance of THREE.DepthTexture.");let ee=n.get(_.depthTexture);ee.__renderTarget=_;let he=ie?_.depthTexture.image[0]:_.depthTexture.image;(!ee.__webglTexture||he.width!==_.width||he.height!==_.height)&&(he.width=_.width,he.height=_.height,_.depthTexture.needsUpdate=!0),ie?fe(_.depthTexture,0):re(_.depthTexture,0);let oe=ee.__webglTexture,J=ke(_),Z=ie?i.TEXTURE_CUBE_MAP_POSITIVE_X+B:i.TEXTURE_2D,ae=_.depthTexture.format===Nn?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;if(_.depthTexture.format===Cn)ue(_)?o.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,ae,Z,oe,0,J):i.framebufferTexture2D(i.FRAMEBUFFER,ae,Z,oe,0);else if(_.depthTexture.format===Nn)ue(_)?o.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,ae,Z,oe,0,J):i.framebufferTexture2D(i.FRAMEBUFFER,ae,Z,oe,0);else throw new Error("THREE.WebGLTextures: Unknown depthTexture format.")}function Rt(T){let _=n.get(T),B=T.isWebGLCubeRenderTarget===!0;if(_.__boundDepthTexture!==T.depthTexture){let ie=T.depthTexture;if(_.__depthDisposeCallback&&_.__depthDisposeCallback(),ie){let ee=()=>{delete _.__boundDepthTexture,delete _.__depthDisposeCallback,ie.removeEventListener("dispose",ee)};ie.addEventListener("dispose",ee),_.__depthDisposeCallback=ee}_.__boundDepthTexture=ie}if(T.depthTexture&&!_.__autoAllocateDepthBuffer)if(B)for(let ie=0;ie<6;ie++)ft(_.__webglFramebuffer[ie],T,ie);else T.texture.mipmaps.length>0?ft(_.__webglFramebuffer[0],T,0):ft(_.__webglFramebuffer,T,0);else if(B){_.__webglDepthbuffer=[];for(let ie=0;ie<6;ie++)if(t.bindFramebuffer(i.FRAMEBUFFER,_.__webglFramebuffer[ie]),_.__webglDepthbuffer[ie]===void 0)_.__webglDepthbuffer[ie]=i.createRenderbuffer(),Et(_.__webglDepthbuffer[ie],T,!1);else{let ee=T.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,he=_.__webglDepthbuffer[ie];i.bindRenderbuffer(i.RENDERBUFFER,he),i.framebufferRenderbuffer(i.FRAMEBUFFER,ee,i.RENDERBUFFER,he)}}else if(T.texture.mipmaps.length>0?t.bindFramebuffer(i.FRAMEBUFFER,_.__webglFramebuffer[0]):t.bindFramebuffer(i.FRAMEBUFFER,_.__webglFramebuffer),_.__webglDepthbuffer===void 0)_.__webglDepthbuffer=i.createRenderbuffer(),Et(_.__webglDepthbuffer,T,!1);else{let ee=T.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,he=_.__webglDepthbuffer;i.bindRenderbuffer(i.RENDERBUFFER,he),i.framebufferRenderbuffer(i.FRAMEBUFFER,ee,i.RENDERBUFFER,he)}t.bindFramebuffer(i.FRAMEBUFFER,null)}function Ot(T,_,B){let ie=n.get(T);_!==void 0&&Je(ie.__webglFramebuffer,T,T.texture,i.COLOR_ATTACHMENT0,i.TEXTURE_2D,0),B!==void 0&&Rt(T)}function gt(T){let _=T.texture,B=n.get(T),ie=n.get(_);T.addEventListener("dispose",O),L(T);let ee=T.textures,he=T.isWebGLCubeRenderTarget===!0,oe=ee.length>1;if(oe||(ie.__webglTexture===void 0&&(ie.__webglTexture=i.createTexture()),ie.__version=_.version,a.memory.textures++),he){B.__webglFramebuffer=[];for(let J=0;J<6;J++)if(_.mipmaps.length>0){B.__webglFramebuffer[J]=[];for(let Z=0;Z<_.mipmaps.length;Z++)B.__webglFramebuffer[J][Z]=i.createFramebuffer()}else B.__webglFramebuffer[J]=i.createFramebuffer()}else{if(_.mipmaps.length>0){B.__webglFramebuffer=[];for(let J=0;J<_.mipmaps.length;J++)B.__webglFramebuffer[J]=i.createFramebuffer()}else B.__webglFramebuffer=i.createFramebuffer();if(oe)for(let J=0,Z=ee.length;J<Z;J++){let ae=n.get(ee[J]);ae.__webglTexture===void 0&&(ae.__webglTexture=i.createTexture(),a.memory.textures++)}if(T.samples>0&&ue(T)===!1){B.__webglMultisampledFramebuffer=i.createFramebuffer(),B.__webglColorRenderbuffer=[],t.bindFramebuffer(i.FRAMEBUFFER,B.__webglMultisampledFramebuffer);for(let J=0;J<ee.length;J++){let Z=ee[J];B.__webglColorRenderbuffer[J]=i.createRenderbuffer(),i.bindRenderbuffer(i.RENDERBUFFER,B.__webglColorRenderbuffer[J]);let ae=r.convert(Z.format,Z.colorSpace),be=r.convert(Z.type),C=S(Z.internalFormat,ae,be,Z.normalized,Z.colorSpace,T.isXRRenderTarget===!0),Y=ke(T);i.renderbufferStorageMultisample(i.RENDERBUFFER,Y,C,T.width,T.height),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+J,i.RENDERBUFFER,B.__webglColorRenderbuffer[J])}i.bindRenderbuffer(i.RENDERBUFFER,null),T.depthBuffer&&(B.__webglDepthRenderbuffer=i.createRenderbuffer(),Et(B.__webglDepthRenderbuffer,T,!0)),t.bindFramebuffer(i.FRAMEBUFFER,null)}}if(he){t.bindTexture(i.TEXTURE_CUBE_MAP,ie.__webglTexture),Ye(i.TEXTURE_CUBE_MAP,_);for(let J=0;J<6;J++)if(_.mipmaps.length>0)for(let Z=0;Z<_.mipmaps.length;Z++)Je(B.__webglFramebuffer[J][Z],T,_,i.COLOR_ATTACHMENT0,i.TEXTURE_CUBE_MAP_POSITIVE_X+J,Z);else Je(B.__webglFramebuffer[J],T,_,i.COLOR_ATTACHMENT0,i.TEXTURE_CUBE_MAP_POSITIVE_X+J,0);R(_)?w(i.TEXTURE_CUBE_MAP):_.mipmaps.length>0&&i.texParameteri(i.TEXTURE_CUBE_MAP,i.TEXTURE_MAX_LEVEL,_.mipmaps.length-1),t.unbindTexture()}else if(oe){for(let J=0,Z=ee.length;J<Z;J++){let ae=ee[J],be=n.get(ae),C=i.TEXTURE_2D;(T.isWebGL3DRenderTarget||T.isWebGLArrayRenderTarget)&&(C=T.isWebGL3DRenderTarget?i.TEXTURE_3D:i.TEXTURE_2D_ARRAY),t.bindTexture(C,be.__webglTexture),Ye(C,ae),Je(B.__webglFramebuffer,T,ae,i.COLOR_ATTACHMENT0+J,C,0),R(ae)&&w(C)}t.unbindTexture()}else{let J=i.TEXTURE_2D;if((T.isWebGL3DRenderTarget||T.isWebGLArrayRenderTarget)&&(J=T.isWebGL3DRenderTarget?i.TEXTURE_3D:i.TEXTURE_2D_ARRAY),t.bindTexture(J,ie.__webglTexture),Ye(J,_),_.mipmaps.length>0)for(let Z=0;Z<_.mipmaps.length;Z++)Je(B.__webglFramebuffer[Z],T,_,i.COLOR_ATTACHMENT0,J,Z);else Je(B.__webglFramebuffer,T,_,i.COLOR_ATTACHMENT0,J,0);R(_)?w(J):_.mipmaps.length>0&&i.texParameteri(J,i.TEXTURE_MAX_LEVEL,_.mipmaps.length-1),t.unbindTexture()}T.depthBuffer&&Rt(T)}function D(T){let _=T.textures;for(let B=0,ie=_.length;B<ie;B++){let ee=_[B];if(R(ee)&&ee.mipmapsAutoUpdate===!0){let he=E(T),oe=n.get(ee).__webglTexture;t.bindTexture(he,oe),w(he),t.unbindTexture()}}}let Pt=[];function Qe(T){if(T.samples>0){if(ue(T)===!1){let _=T.textures,B=T.width,ie=T.height,ee=i.COLOR_BUFFER_BIT,he=T.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,oe=n.get(T),J=_.length>1;if(J)for(let ae=0;ae<_.length;ae++)t.bindFramebuffer(i.FRAMEBUFFER,oe.__webglMultisampledFramebuffer),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+ae,i.RENDERBUFFER,null),t.bindFramebuffer(i.FRAMEBUFFER,oe.__webglFramebuffer),i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0+ae,i.TEXTURE_2D,null,0);t.bindFramebuffer(i.READ_FRAMEBUFFER,oe.__webglMultisampledFramebuffer),T.texture.mipmaps.length>0?t.bindFramebuffer(i.DRAW_FRAMEBUFFER,oe.__webglFramebuffer[0]):t.bindFramebuffer(i.DRAW_FRAMEBUFFER,oe.__webglFramebuffer);for(let ae=0;ae<_.length;ae++){if(T.resolveDepthBuffer&&(T.depthBuffer&&(ee|=i.DEPTH_BUFFER_BIT),T.stencilBuffer&&T.resolveStencilBuffer&&(ee|=i.STENCIL_BUFFER_BIT)),J){i.framebufferRenderbuffer(i.READ_FRAMEBUFFER,i.COLOR_ATTACHMENT0,i.RENDERBUFFER,oe.__webglColorRenderbuffer[ae]);let be=n.get(_[ae]).__webglTexture;i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0,i.TEXTURE_2D,be,0)}i.blitFramebuffer(0,0,B,ie,0,0,B,ie,ee,i.NEAREST),l===!0&&(Pt.length=0,Pt.push(i.COLOR_ATTACHMENT0+ae),T.depthBuffer&&T.storeMultisampledDepthBuffer===!1&&Pt.push(he),i.invalidateFramebuffer(i.READ_FRAMEBUFFER,Pt))}if(t.bindFramebuffer(i.READ_FRAMEBUFFER,null),t.bindFramebuffer(i.DRAW_FRAMEBUFFER,null),J)for(let ae=0;ae<_.length;ae++){t.bindFramebuffer(i.FRAMEBUFFER,oe.__webglMultisampledFramebuffer),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+ae,i.RENDERBUFFER,oe.__webglColorRenderbuffer[ae]);let be=n.get(_[ae]).__webglTexture;t.bindFramebuffer(i.FRAMEBUFFER,oe.__webglFramebuffer),i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0+ae,i.TEXTURE_2D,be,0)}t.bindFramebuffer(i.DRAW_FRAMEBUFFER,oe.__webglMultisampledFramebuffer)}else if(T.depthBuffer&&T.storeMultisampledDepthBuffer===!1&&l){let _=T.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;i.invalidateFramebuffer(i.DRAW_FRAMEBUFFER,[_])}}}function ke(T){return Math.min(s.maxSamples,T.samples)}function ue(T){let _=n.get(T);return T.samples>0&&e.has("WEBGL_multisampled_render_to_texture")===!0&&_.__useRenderToTexture!==!1}function xt(T){let _=a.render.frame;u.get(T)!==_&&(u.set(T,_),T.update())}function Pe(T,_){let B=T.colorSpace,ie=T.format,ee=T.type;return T.isCompressedTexture===!0||T.isVideoTexture===!0||B!==xs&&B!==Xn&&(qe.getTransfer(B)===et?(ie!==yn||ee!==Qt)&&Ue("WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType."):Ne("WebGLTextures: Unsupported texture color space:",B)),_}function De(T){return typeof HTMLImageElement<"u"&&T instanceof HTMLImageElement?(c.width=T.naturalWidth||T.width,c.height=T.naturalHeight||T.height):typeof VideoFrame<"u"&&T instanceof VideoFrame?(c.width=T.displayWidth,c.height=T.displayHeight):(c.width=T.width,c.height=T.height),c}this.allocateTextureUnit=Be,this.resetTextureUnits=Q,this.getTextureUnits=ce,this.setTextureUnits=xe,this.setTexture2D=re,this.setTexture2DArray=ye,this.setTexture3D=Re,this.setTextureCube=fe,this.rebindTextures=Ot,this.setupRenderTarget=gt,this.updateRenderTargetMipmap=D,this.updateMultisampleRenderTarget=Qe,this.setupDepthRenderbuffer=Rt,this.setupFrameBufferTexture=Je,this.useMultisampledRTT=ue,this.dispose=G}function lg(i,e){function t(n,s=Xn){let r,a=qe.getTransfer(s);if(n===Qt)return i.UNSIGNED_BYTE;if(n===Sa)return i.UNSIGNED_SHORT_4_4_4_4;if(n===Ma)return i.UNSIGNED_SHORT_5_5_5_1;if(n===vl)return i.UNSIGNED_INT_5_9_9_9_REV;if(n===yl)return i.UNSIGNED_INT_10F_11F_11F_REV;if(n===xl)return i.BYTE;if(n===_l)return i.SHORT;if(n===ss)return i.UNSIGNED_SHORT;if(n===ba)return i.INT;if(n===en)return i.UNSIGNED_INT;if(n===Wt)return i.FLOAT;if(n===vn)return i.HALF_FLOAT;if(n===bl)return i.ALPHA;if(n===Sl)return i.RGB;if(n===yn)return i.RGBA;if(n===Cn)return i.DEPTH_COMPONENT;if(n===Nn)return i.DEPTH_STENCIL;if(n===rs)return i.RED;if(n===wa)return i.RED_INTEGER;if(n===oi)return i.RG;if(n===Ta)return i.RG_INTEGER;if(n===Ea)return i.RGBA_INTEGER;if(n===qs||n===js||n===Ys||n===Zs)if(a===et)if(r=e.get("WEBGL_compressed_texture_s3tc_srgb"),r!==null){if(n===qs)return r.COMPRESSED_SRGB_S3TC_DXT1_EXT;if(n===js)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;if(n===Ys)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;if(n===Zs)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT}else return null;else if(r=e.get("WEBGL_compressed_texture_s3tc"),r!==null){if(n===qs)return r.COMPRESSED_RGB_S3TC_DXT1_EXT;if(n===js)return r.COMPRESSED_RGBA_S3TC_DXT1_EXT;if(n===Ys)return r.COMPRESSED_RGBA_S3TC_DXT3_EXT;if(n===Zs)return r.COMPRESSED_RGBA_S3TC_DXT5_EXT}else return null;if(n===Aa||n===Ra||n===Ca||n===Ia)if(r=e.get("WEBGL_compressed_texture_pvrtc"),r!==null){if(n===Aa)return r.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;if(n===Ra)return r.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;if(n===Ca)return r.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;if(n===Ia)return r.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG}else return null;if(n===Pa||n===Da||n===La||n===Na||n===Ua||n===Ks||n===za)if(r=e.get("WEBGL_compressed_texture_etc"),r!==null){if(n===Pa||n===Da)return a===et?r.COMPRESSED_SRGB8_ETC2:r.COMPRESSED_RGB8_ETC2;if(n===La)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:r.COMPRESSED_RGBA8_ETC2_EAC;if(n===Na)return r.COMPRESSED_R11_EAC;if(n===Ua)return r.COMPRESSED_SIGNED_R11_EAC;if(n===Ks)return r.COMPRESSED_RG11_EAC;if(n===za)return r.COMPRESSED_SIGNED_RG11_EAC}else return null;if(n===Fa||n===Oa||n===Ba||n===ka||n===Va||n===Ga||n===Ha||n===Wa||n===Xa||n===qa||n===ja||n===Ya||n===Za||n===Ka)if(r=e.get("WEBGL_compressed_texture_astc"),r!==null){if(n===Fa)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:r.COMPRESSED_RGBA_ASTC_4x4_KHR;if(n===Oa)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR:r.COMPRESSED_RGBA_ASTC_5x4_KHR;if(n===Ba)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR:r.COMPRESSED_RGBA_ASTC_5x5_KHR;if(n===ka)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR:r.COMPRESSED_RGBA_ASTC_6x5_KHR;if(n===Va)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR:r.COMPRESSED_RGBA_ASTC_6x6_KHR;if(n===Ga)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR:r.COMPRESSED_RGBA_ASTC_8x5_KHR;if(n===Ha)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR:r.COMPRESSED_RGBA_ASTC_8x6_KHR;if(n===Wa)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR:r.COMPRESSED_RGBA_ASTC_8x8_KHR;if(n===Xa)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR:r.COMPRESSED_RGBA_ASTC_10x5_KHR;if(n===qa)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR:r.COMPRESSED_RGBA_ASTC_10x6_KHR;if(n===ja)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR:r.COMPRESSED_RGBA_ASTC_10x8_KHR;if(n===Ya)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR:r.COMPRESSED_RGBA_ASTC_10x10_KHR;if(n===Za)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR:r.COMPRESSED_RGBA_ASTC_12x10_KHR;if(n===Ka)return a===et?r.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR:r.COMPRESSED_RGBA_ASTC_12x12_KHR}else return null;if(n===Ja||n===$a||n===Qa)if(r=e.get("EXT_texture_compression_bptc"),r!==null){if(n===Ja)return a===et?r.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:r.COMPRESSED_RGBA_BPTC_UNORM_EXT;if(n===$a)return r.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;if(n===Qa)return r.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT}else return null;if(n===eo||n===to||n===Js||n===no)if(r=e.get("EXT_texture_compression_rgtc"),r!==null){if(n===eo)return r.COMPRESSED_RED_RGTC1_EXT;if(n===to)return r.COMPRESSED_SIGNED_RED_RGTC1_EXT;if(n===Js)return r.COMPRESSED_RED_GREEN_RGTC2_EXT;if(n===no)return r.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT}else return null;return n===Ai?i.UNSIGNED_INT_24_8:i[n]!==void 0?i[n]:null}return{convert:t}}var cg=`
void main() {

	gl_Position = vec4( position, 1.0 );

}`,ug=`
uniform sampler2DArray depthColor;
uniform float depthWidth;
uniform float depthHeight;

void main() {

	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );

	if ( coord.x >= 1.0 ) {

		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;

	} else {

		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;

	}

}`,Wl=class{constructor(){this.texture=null,this.mesh=null,this.depthNear=0,this.depthFar=0}init(e,t){if(this.texture===null){let n=new Ps(e.texture);(e.depthNear!==t.depthNear||e.depthFar!==t.depthFar)&&(this.depthNear=e.depthNear,this.depthFar=e.depthFar),this.texture=n}}getMesh(e){if(this.texture!==null&&this.mesh===null){let t=e.cameras[0].viewport,n=new lt({vertexShader:cg,fragmentShader:ug,uniforms:{depthColor:{value:this.texture},depthWidth:{value:t.z},depthHeight:{value:t.w}}});this.mesh=new vt(new xn(20,20),n)}return this.mesh}reset(){this.texture=null,this.mesh=null}getDepthTexture(){return this.texture}},Xl=class extends In{constructor(e,t){super();let n=this,s=null,r=1,a=null,o="local-floor",l=1,c=null,u=null,d=null,h=null,f=null,x=null,y=typeof XRWebGLBinding<"u",p=new Wl,m={},M=t.getContextAttributes(),R=null,w=null,E=[],S=[],g=new we,b=null,L=null,A=new Gt;A.viewport=new nt;let U=new Gt;U.viewport=new nt;let O=[A,U],N=new va,F=null,G=null;this.cameraAutoUpdate=!0,this.enabled=!1,this.isPresenting=!1,this.getController=function(q){let re=E[q];return re===void 0&&(re=new Ji,E[q]=re),re.getTargetRaySpace()},this.getControllerGrip=function(q){let re=E[q];return re===void 0&&(re=new Ji,E[q]=re),re.getGripSpace()},this.getHand=function(q){let re=E[q];return re===void 0&&(re=new Ji,E[q]=re),re.getHandSpace()};function X(q){let re=S.indexOf(q.inputSource);if(re===-1)return;let ye=E[re];ye!==void 0&&(ye.update(q.inputSource,q.frame,c||a),ye.dispatchEvent({type:q.type,data:q.inputSource}))}function z(){s.removeEventListener("select",X),s.removeEventListener("selectstart",X),s.removeEventListener("selectend",X),s.removeEventListener("squeeze",X),s.removeEventListener("squeezestart",X),s.removeEventListener("squeezeend",X),s.removeEventListener("end",z),s.removeEventListener("inputsourceschange",K);for(let q=0;q<E.length;q++){let re=S[q];re!==null&&(S[q]=null,E[q].disconnect(re))}F=null,G=null,p.reset();for(let q in m)delete m[q];if(e.setRenderTarget(R),f=null,h=null,d=null,s=null,w=null,Be.stop(),n.isPresenting=!1,e.setPixelRatio(b),e.setSize(g.width,g.height,!1),L!==null){let q=L.camera;q.fov=L.fov,q.zoom=L.zoom,q.updateProjectionMatrix(),L=null}n.dispatchEvent({type:"sessionend"})}this.setFramebufferScaleFactor=function(q){r=q,n.isPresenting===!0&&Ue("WebXRManager: Cannot change framebuffer scale while presenting.")},this.setReferenceSpaceType=function(q){o=q,n.isPresenting===!0&&Ue("WebXRManager: Cannot change reference space type while presenting.")},this.getReferenceSpace=function(){return c||a},this.setReferenceSpace=function(q){c=q},this.getBaseLayer=function(){return h!==null?h:f},this.getBinding=function(){return d===null&&y&&(d=new XRWebGLBinding(s,t)),d},this.getFrame=function(){return x},this.getSession=function(){return s},this.setSession=async function(q){if(s=q,s!==null){if(R=e.getRenderTarget(),s.addEventListener("select",X),s.addEventListener("selectstart",X),s.addEventListener("selectend",X),s.addEventListener("squeeze",X),s.addEventListener("squeezestart",X),s.addEventListener("squeezeend",X),s.addEventListener("end",z),s.addEventListener("inputsourceschange",K),M.xrCompatible!==!0&&await t.makeXRCompatible(),b=e.getPixelRatio(),e.getSize(g),y&&"createProjectionLayer"in XRWebGLBinding.prototype){let ye=null,Re=null,fe=null;M.depth&&(fe=M.stencil?t.DEPTH24_STENCIL8:t.DEPTH_COMPONENT24,ye=M.stencil?Nn:Cn,Re=M.stencil?Ai:en);let ze={colorFormat:t.RGBA8,depthFormat:fe,scaleFactor:r};d=this.getBinding(),h=d.createProjectionLayer(ze),s.updateRenderState({layers:[h]}),e.setPixelRatio(1),e.setSize(h.textureWidth,h.textureHeight,!1),w=new St(h.textureWidth,h.textureHeight,{format:yn,type:Qt,depthTexture:new mn(h.textureWidth,h.textureHeight,Re,void 0,void 0,void 0,void 0,void 0,void 0,ye),stencilBuffer:M.stencil,colorSpace:e.outputColorSpace,samples:M.antialias?4:0,resolveDepthBuffer:h.ignoreDepthValues===!1,resolveStencilBuffer:h.ignoreDepthValues===!1,storeMultisampledDepthBuffer:h.ignoreDepthValues===!1,storeMultisampledStencilBuffer:h.ignoreDepthValues===!1})}else{let ye={antialias:M.antialias,alpha:!0,depth:M.depth,stencil:M.stencil,framebufferScaleFactor:r};f=new XRWebGLLayer(s,t,ye),s.updateRenderState({baseLayer:f}),e.setPixelRatio(1),e.setSize(f.framebufferWidth,f.framebufferHeight,!1),w=new St(f.framebufferWidth,f.framebufferHeight,{format:yn,type:Qt,colorSpace:e.outputColorSpace,stencilBuffer:M.stencil,resolveDepthBuffer:f.ignoreDepthValues===!1,resolveStencilBuffer:f.ignoreDepthValues===!1,storeMultisampledDepthBuffer:f.ignoreDepthValues===!1,storeMultisampledStencilBuffer:f.ignoreDepthValues===!1})}w.isXRRenderTarget=!0,this.setFoveation(l),c=null,a=await s.requestReferenceSpace(o),Be.setContext(s),Be.start(),n.isPresenting=!0,n.dispatchEvent({type:"sessionstart"})}},this.getEnvironmentBlendMode=function(){if(s!==null)return s.environmentBlendMode},this.getDepthTexture=function(){return p.getDepthTexture()};function K(q){for(let re=0;re<q.removed.length;re++){let ye=q.removed[re],Re=S.indexOf(ye);Re>=0&&(S[Re]=null,E[Re].disconnect(ye))}for(let re=0;re<q.added.length;re++){let ye=q.added[re],Re=S.indexOf(ye);if(Re===-1){for(let ze=0;ze<E.length;ze++)if(ze>=S.length){S.push(ye),Re=ze;break}else if(S[ze]===null){S[ze]=ye,Re=ze;break}if(Re===-1)break}let fe=E[Re];fe&&fe.connect(ye)}}function H(q,re){re===null?q.matrixWorld.copy(q.matrix):q.matrixWorld.multiplyMatrices(re.matrixWorld,q.matrix),q.matrixWorldInverse.copy(q.matrixWorld).invert()}this.updateCamera=function(q){if(s===null)return;let re=q.near,ye=q.far;p.texture!==null&&(p.depthNear>0&&(re=p.depthNear),p.depthFar>0&&(ye=p.depthFar)),N.near=U.near=A.near=re,N.far=U.far=A.far=ye,(F!==N.near||G!==N.far)&&(s.updateRenderState({depthNear:N.near,depthFar:N.far}),F=N.near,G=N.far),N.layers.mask=q.layers.mask|6,A.layers.mask=N.layers.mask&-5,U.layers.mask=N.layers.mask&-3;let Re=q.parent,fe=N.cameras;H(N,Re);for(let ze=0;ze<fe.length;ze++)H(fe[ze],Re);N.projectionMatrix.copy(A.projectionMatrix),N.projectionMatrixInverse.copy(A.projectionMatrixInverse),L===null&&q.isPerspectiveCamera&&(L={camera:q,fov:q.fov,zoom:q.zoom}),Q(q,N,Re)};function Q(q,re,ye){ye===null?q.matrix.copy(re.matrixWorld):(q.matrix.copy(ye.matrixWorld),q.matrix.invert(),q.matrix.multiply(re.matrixWorld)),q.matrix.decompose(q.position,q.quaternion,q.scale),q.updateMatrixWorld(!0),q.projectionMatrix.copy(re.projectionMatrix),q.projectionMatrixInverse.copy(re.projectionMatrixInverse),q.isPerspectiveCamera&&(q.fov=qr*2*Math.atan(1/q.projectionMatrix.elements[5]),q.zoom=1)}this.getCamera=function(){return N},this.getFoveation=function(){if(!(h===null&&f===null))return l},this.setFoveation=function(q){l=q,h!==null&&(h.fixedFoveation=q),f!==null&&f.fixedFoveation!==void 0&&(f.fixedFoveation=q)},this.hasDepthSensing=function(){return p.texture!==null},this.getDepthSensingMesh=function(){return p.getMesh(N)},this.getCameraTexture=function(q){return m[q]};let ce=null;function xe(q,re){if(u=re.getViewerPose(c||a),x=re,u!==null){let ye=u.views;f!==null&&(e.setRenderTargetFramebuffer(w,f.framebuffer),e.setRenderTarget(w));let Re=!1;ye.length!==N.cameras.length&&(N.cameras.length=0,Re=!0);for(let Ie=0;Ie<ye.length;Ie++){let Ye=ye[Ie],tt=null;if(f!==null)tt=f.getViewport(Ye);else{let mt=d.getViewSubImage(h,Ye);tt=mt.viewport,Ie===0&&(e.setRenderTargetTextures(w,mt.colorTexture,mt.depthStencilTexture),e.setRenderTarget(w))}let Ge=O[Ie];Ge===void 0&&(Ge=new Gt,Ge.layers.enable(Ie),Ge.viewport=new nt,O[Ie]=Ge),Ge.matrix.fromArray(Ye.transform.matrix),Ge.matrix.decompose(Ge.position,Ge.quaternion,Ge.scale),Ge.projectionMatrix.fromArray(Ye.projectionMatrix),Ge.projectionMatrixInverse.copy(Ge.projectionMatrix).invert(),Ge.viewport.set(tt.x,tt.y,tt.width,tt.height),Ie===0&&(N.matrix.copy(Ge.matrix),N.matrix.decompose(N.position,N.quaternion,N.scale)),Re===!0&&N.cameras.push(Ge)}let fe=s.enabledFeatures;if(fe&&fe.includes("depth-sensing")&&s.depthUsage=="gpu-optimized"&&y){d=n.getBinding();let Ie=d.getDepthInformation(ye[0]);Ie&&Ie.isValid&&Ie.texture&&p.init(Ie,s.renderState)}if(fe&&fe.includes("camera-access")&&y){e.state.unbindTexture(),d=n.getBinding();for(let Ie=0;Ie<ye.length;Ie++){let Ye=ye[Ie].camera;if(Ye){let tt=m[Ye];tt||(tt=new Ps,m[Ye]=tt);let Ge=d.getCameraImage(Ye);tt.sourceTexture=Ge}}}}for(let ye=0;ye<E.length;ye++){let Re=S[ye],fe=E[ye];Re!==null&&fe!==void 0&&fe.update(Re,re,c||a)}ce&&ce(q,re),re.detectedPlanes&&n.dispatchEvent({type:"planesdetected",data:re}),x=null}let Be=new Ku;Be.setAnimationLoop(xe),this.setAnimationLoop=function(q){ce=q},this.dispose=function(){}}},hg=new ot,ah=new Oe;ah.set(-1,0,0,0,1,0,0,0,1);function dg(i,e){function t(p,m){p.matrixAutoUpdate===!0&&p.updateMatrix(),m.value.copy(p.matrix)}function n(p,m){m.color.getRGB(p.fogColor.value,Pl(i)),m.isFog?(p.fogNear.value=m.near,p.fogFar.value=m.far):m.isFogExp2&&(p.fogDensity.value=m.density)}function s(p,m,M,R,w){m.isNodeMaterial?m.uniformsNeedUpdate=!1:m.isMeshBasicMaterial?r(p,m):m.isMeshLambertMaterial?(r(p,m),m.envMap&&(p.envMapIntensity.value=m.envMapIntensity)):m.isMeshToonMaterial?(r(p,m),d(p,m)):m.isMeshPhongMaterial?(r(p,m),u(p,m),m.envMap&&(p.envMapIntensity.value=m.envMapIntensity)):m.isMeshStandardMaterial?(r(p,m),h(p,m),m.isMeshPhysicalMaterial&&f(p,m,w)):m.isMeshMatcapMaterial?(r(p,m),x(p,m)):m.isMeshDepthMaterial?r(p,m):m.isMeshDistanceMaterial?(r(p,m),y(p,m)):m.isMeshNormalMaterial?r(p,m):m.isLineBasicMaterial?(a(p,m),m.isLineDashedMaterial&&o(p,m)):m.isPointsMaterial?l(p,m,M,R):m.isSpriteMaterial?c(p,m):m.isShadowMaterial?(p.color.value.copy(m.color),p.opacity.value=m.opacity):m.isShaderMaterial&&(m.uniformsNeedUpdate=!1)}function r(p,m){p.opacity.value=m.opacity,m.color&&p.diffuse.value.copy(m.color),m.emissive&&p.emissive.value.copy(m.emissive).multiplyScalar(m.emissiveIntensity),m.map&&(p.map.value=m.map,t(m.map,p.mapTransform)),m.alphaMap&&(p.alphaMap.value=m.alphaMap,t(m.alphaMap,p.alphaMapTransform)),m.bumpMap&&(p.bumpMap.value=m.bumpMap,t(m.bumpMap,p.bumpMapTransform),p.bumpScale.value=m.bumpScale,m.side===Ht&&(p.bumpScale.value*=-1)),m.normalMap&&(p.normalMap.value=m.normalMap,t(m.normalMap,p.normalMapTransform),p.normalScale.value.copy(m.normalScale),m.side===Ht&&p.normalScale.value.negate()),m.displacementMap&&(p.displacementMap.value=m.displacementMap,t(m.displacementMap,p.displacementMapTransform),p.displacementScale.value=m.displacementScale,p.displacementBias.value=m.displacementBias),m.emissiveMap&&(p.emissiveMap.value=m.emissiveMap,t(m.emissiveMap,p.emissiveMapTransform)),m.specularMap&&(p.specularMap.value=m.specularMap,t(m.specularMap,p.specularMapTransform)),m.alphaTest>0&&(p.alphaTest.value=m.alphaTest);let M=e.get(m),R=M.envMap,w=M.envMapRotation;R&&(p.envMap.value=R,p.envMapRotation.value.setFromMatrix4(hg.makeRotationFromEuler(w)).transpose(),R.isCubeTexture&&R.isRenderTargetTexture===!1&&p.envMapRotation.value.premultiply(ah),p.reflectivity.value=m.reflectivity,p.ior.value=m.ior,p.refractionRatio.value=m.refractionRatio),m.lightMap&&(p.lightMap.value=m.lightMap,p.lightMapIntensity.value=m.lightMapIntensity,t(m.lightMap,p.lightMapTransform)),m.aoMap&&(p.aoMap.value=m.aoMap,p.aoMapIntensity.value=m.aoMapIntensity,t(m.aoMap,p.aoMapTransform))}function a(p,m){p.diffuse.value.copy(m.color),p.opacity.value=m.opacity,m.map&&(p.map.value=m.map,t(m.map,p.mapTransform))}function o(p,m){p.dashSize.value=m.dashSize,p.totalSize.value=m.dashSize+m.gapSize,p.scale.value=m.scale}function l(p,m,M,R){p.diffuse.value.copy(m.color),p.opacity.value=m.opacity,p.size.value=m.size*M,p.scale.value=R*.5,m.map&&(p.map.value=m.map,t(m.map,p.uvTransform)),m.alphaMap&&(p.alphaMap.value=m.alphaMap,t(m.alphaMap,p.alphaMapTransform)),m.alphaTest>0&&(p.alphaTest.value=m.alphaTest)}function c(p,m){p.diffuse.value.copy(m.color),p.opacity.value=m.opacity,p.rotation.value=m.rotation,m.map&&(p.map.value=m.map,t(m.map,p.mapTransform)),m.alphaMap&&(p.alphaMap.value=m.alphaMap,t(m.alphaMap,p.alphaMapTransform)),m.alphaTest>0&&(p.alphaTest.value=m.alphaTest)}function u(p,m){p.specular.value.copy(m.specular),p.shininess.value=Math.max(m.shininess,1e-4)}function d(p,m){m.gradientMap&&(p.gradientMap.value=m.gradientMap)}function h(p,m){p.metalness.value=m.metalness,m.metalnessMap&&(p.metalnessMap.value=m.metalnessMap,t(m.metalnessMap,p.metalnessMapTransform)),p.roughness.value=m.roughness,m.roughnessMap&&(p.roughnessMap.value=m.roughnessMap,t(m.roughnessMap,p.roughnessMapTransform)),m.envMap&&(p.envMapIntensity.value=m.envMapIntensity)}function f(p,m,M){p.ior.value=m.ior,m.diffuseRoughness>0&&(p.diffuseRoughness.value=m.diffuseRoughness,m.diffuseRoughnessMap&&(p.diffuseRoughnessMap.value=m.diffuseRoughnessMap,t(m.diffuseRoughnessMap,p.diffuseRoughnessMapTransform))),m.sheen>0&&(p.sheenColor.value.copy(m.sheenColor).multiplyScalar(m.sheen),p.sheenRoughness.value=m.sheenRoughness,m.sheenColorMap&&(p.sheenColorMap.value=m.sheenColorMap,t(m.sheenColorMap,p.sheenColorMapTransform)),m.sheenRoughnessMap&&(p.sheenRoughnessMap.value=m.sheenRoughnessMap,t(m.sheenRoughnessMap,p.sheenRoughnessMapTransform))),m.clearcoat>0&&(p.clearcoat.value=m.clearcoat,p.clearcoatRoughness.value=m.clearcoatRoughness,m.clearcoatMap&&(p.clearcoatMap.value=m.clearcoatMap,t(m.clearcoatMap,p.clearcoatMapTransform)),m.clearcoatRoughnessMap&&(p.clearcoatRoughnessMap.value=m.clearcoatRoughnessMap,t(m.clearcoatRoughnessMap,p.clearcoatRoughnessMapTransform)),m.clearcoatNormalMap&&(p.clearcoatNormalMap.value=m.clearcoatNormalMap,t(m.clearcoatNormalMap,p.clearcoatNormalMapTransform),p.clearcoatNormalScale.value.copy(m.clearcoatNormalScale),m.side===Ht&&p.clearcoatNormalScale.value.negate())),m.dispersion>0&&(p.dispersion.value=m.dispersion),m.retroreflectivity>0&&(p.retroreflectivity.value=m.retroreflectivity),m.iridescence>0&&(p.iridescence.value=m.iridescence,p.iridescenceIOR.value=m.iridescenceIOR,p.iridescenceThicknessMinimum.value=m.iridescenceThicknessMinimum,p.iridescenceThicknessMaximum.value=m.iridescenceThicknessMaximum,m.iridescenceMap&&(p.iridescenceMap.value=m.iridescenceMap,t(m.iridescenceMap,p.iridescenceMapTransform)),m.iridescenceThicknessMap&&(p.iridescenceThicknessMap.value=m.iridescenceThicknessMap,t(m.iridescenceThicknessMap,p.iridescenceThicknessMapTransform))),m.transmission>0&&(p.transmission.value=m.transmission,p.transmissionSamplerMap.value=M.texture,p.transmissionSamplerSize.value.set(M.width,M.height),m.transmissionMap&&(p.transmissionMap.value=m.transmissionMap,t(m.transmissionMap,p.transmissionMapTransform)),p.thickness.value=m.thickness,m.thicknessMap&&(p.thicknessMap.value=m.thicknessMap,t(m.thicknessMap,p.thicknessMapTransform)),p.attenuationDistance.value=m.attenuationDistance,p.attenuationColor.value.copy(m.attenuationColor)),m.anisotropy>0&&(p.anisotropyVector.value.set(m.anisotropy*Math.cos(m.anisotropyRotation),m.anisotropy*Math.sin(m.anisotropyRotation)),m.anisotropyMap&&(p.anisotropyMap.value=m.anisotropyMap,t(m.anisotropyMap,p.anisotropyMapTransform))),p.specularIntensity.value=m.specularIntensity,p.specularColor.value.copy(m.specularColor),m.specularColorMap&&(p.specularColorMap.value=m.specularColorMap,t(m.specularColorMap,p.specularColorMapTransform)),m.specularIntensityMap&&(p.specularIntensityMap.value=m.specularIntensityMap,t(m.specularIntensityMap,p.specularIntensityMapTransform))}function x(p,m){m.matcap&&(p.matcap.value=m.matcap)}function y(p,m){let M=e.get(m).light;p.referencePosition.value.setFromMatrixPosition(M.matrixWorld),p.nearDistance.value=M.shadow.camera.near,p.farDistance.value=M.shadow.camera.far}return{refreshFogUniforms:n,refreshMaterialUniforms:s}}function fg(i,e,t,n){let s={},r={};function a(M,R){let w=R.program;n.uniformBlockBinding(M,w,s[M.id])}function o(M,R){let w=s[M.id];w===void 0&&(x(M),w=l(M),s[M.id]=w,M.addEventListener("dispose",p));let E=R.program;n.updateUBOMapping(M,E);let S=e.render.frame;r[M.id]!==S&&(c(M),r[M.id]=S)}function l(M){let R=i.createBuffer(),w=M.__size,E=M.usage;return i.bindBuffer(i.UNIFORM_BUFFER,R),i.bufferData(i.UNIFORM_BUFFER,w,E),i.bindBuffer(i.UNIFORM_BUFFER,null),R}function c(M){let R=s[M.id],w=M.uniforms,E=M.__cache;i.bindBuffer(i.UNIFORM_BUFFER,R);for(let S=0,g=w.length;S<g;S++){let b=w[S];if(Array.isArray(b))for(let L=0,A=b.length;L<A;L++)u(b[L],S,L,E);else u(b,S,0,E)}i.bindBuffer(i.UNIFORM_BUFFER,null)}function u(M,R,w,E){if(h(M,R,w,E)===!0){let S=M.__offset,g=M.value;if(Array.isArray(g)){let b=0;for(let L=0;L<g.length;L++){let A=g[L],U=y(A,!0);d(A,M.__data,b),b+=U.storage/Float32Array.BYTES_PER_ELEMENT}}else d(g,M.__data,0);i.bufferSubData(i.UNIFORM_BUFFER,S,M.__data)}}function d(M,R,w){typeof M=="number"||typeof M=="boolean"?R[w]=M:M.isMatrix3?(R[w]=M.elements[0],R[w+1]=M.elements[1],R[w+2]=M.elements[2],R[w+3]=0,R[w+4]=M.elements[3],R[w+5]=M.elements[4],R[w+6]=M.elements[5],R[w+7]=0,R[w+8]=M.elements[6],R[w+9]=M.elements[7],R[w+10]=M.elements[8],R[w+11]=0):ArrayBuffer.isView(M)?R.set(M.subarray(0,R.length-w),w):M.toArray(R,w)}function h(M,R,w,E){let S=M.value,g=R+"_"+w;if(Array.isArray(S)){E[g]===void 0&&(E[g]=[]);let b=E[g],L=!1;for(let A=0;A<S.length;A++)f(S[A],b,A)===!0&&(L=!0);return L}return f(S,E,g)}function f(M,R,w){if(R[w]===void 0)return typeof M=="number"||typeof M=="boolean"?R[w]=M:ArrayBuffer.isView(M)?R[w]=M.slice():R[w]=M.clone(),!0;{let E=R[w];if(typeof M=="number"||typeof M=="boolean"){if(E!==M)return R[w]=M,!0}else{if(ArrayBuffer.isView(M))return!0;if(E.equals(M)===!1)return E.copy(M),!0}}return!1}function x(M){let R=M.uniforms,w=0,E=16;for(let g=0,b=R.length;g<b;g++){let L=Array.isArray(R[g])?R[g]:[R[g]];for(let A=0,U=L.length;A<U;A++){let O=L[A],N=Array.isArray(O.value)?O.value:[O.value],F=Array.isArray(R[g])||Array.isArray(O.value),G=w;for(let z=0,K=N.length;z<K;z++){let H=N[z],Q=y(H,F),ce=w%E,xe=ce%Q.boundary,Be=ce+xe;w+=xe,Be!==0&&E-Be<Q.storage&&(w+=E-Be),z===0&&(G=w),w+=Q.storage}let X=O.type==="int"?Int32Array:O.type==="uint"?Uint32Array:Float32Array;O.__data=new X((w-G)/Float32Array.BYTES_PER_ELEMENT),O.__offset=G}}let S=w%E;return S>0&&(w+=E-S),M.__size=w,M.__cache={},this}function y(M,R){let w={boundary:0,storage:0};return typeof M=="number"||typeof M=="boolean"?(w.boundary=4,w.storage=4):M.isVector2?(w.boundary=8,w.storage=8):M.isVector3||M.isColor?(w.boundary=16,w.storage=12):M.isVector4?(w.boundary=16,w.storage=16):M.isMatrix3?(w.boundary=16,w.storage=48):M.isMatrix4?(w.boundary=16,w.storage=64):M.isTexture?Ue("WebGLRenderer: Texture samplers can not be part of an uniforms group."):ArrayBuffer.isView(M)?(w.boundary=16,w.storage=M.byteLength):Ue("WebGLRenderer: Unsupported uniform value type.",M),R===!0&&(w.boundary=16,w.storage=Math.ceil(w.storage/16)*16),w}function p(M){let R=M.target;R.removeEventListener("dispose",p),i.deleteBuffer(s[R.id]),delete s[R.id],delete r[R.id]}function m(){for(let M in s)i.deleteBuffer(s[M]);s={},r={}}return{bind:a,update:o,dispose:m}}var pg=new Uint16Array([12469,15057,12620,14925,13266,14620,13807,14376,14323,13990,14545,13625,14713,13328,14840,12882,14931,12528,14996,12233,15039,11829,15066,11525,15080,11295,15085,10976,15082,10705,15073,10495,13880,14564,13898,14542,13977,14430,14158,14124,14393,13732,14556,13410,14702,12996,14814,12596,14891,12291,14937,11834,14957,11489,14958,11194,14943,10803,14921,10506,14893,10278,14858,9960,14484,14039,14487,14025,14499,13941,14524,13740,14574,13468,14654,13106,14743,12678,14818,12344,14867,11893,14889,11509,14893,11180,14881,10751,14852,10428,14812,10128,14765,9754,14712,9466,14764,13480,14764,13475,14766,13440,14766,13347,14769,13070,14786,12713,14816,12387,14844,11957,14860,11549,14868,11215,14855,10751,14825,10403,14782,10044,14729,9651,14666,9352,14599,9029,14967,12835,14966,12831,14963,12804,14954,12723,14936,12564,14917,12347,14900,11958,14886,11569,14878,11247,14859,10765,14828,10401,14784,10011,14727,9600,14660,9289,14586,8893,14508,8533,15111,12234,15110,12234,15104,12216,15092,12156,15067,12010,15028,11776,14981,11500,14942,11205,14902,10752,14861,10393,14812,9991,14752,9570,14682,9252,14603,8808,14519,8445,14431,8145,15209,11449,15208,11451,15202,11451,15190,11438,15163,11384,15117,11274,15055,10979,14994,10648,14932,10343,14871,9936,14803,9532,14729,9218,14645,8742,14556,8381,14461,8020,14365,7603,15273,10603,15272,10607,15267,10619,15256,10631,15231,10614,15182,10535,15118,10389,15042,10167,14963,9787,14883,9447,14800,9115,14710,8665,14615,8318,14514,7911,14411,7507,14279,7198,15314,9675,15313,9683,15309,9712,15298,9759,15277,9797,15229,9773,15166,9668,15084,9487,14995,9274,14898,8910,14800,8539,14697,8234,14590,7790,14479,7409,14367,7067,14178,6621,15337,8619,15337,8631,15333,8677,15325,8769,15305,8871,15264,8940,15202,8909,15119,8775,15022,8565,14916,8328,14804,8009,14688,7614,14569,7287,14448,6888,14321,6483,14088,6171,15350,7402,15350,7419,15347,7480,15340,7613,15322,7804,15287,7973,15229,8057,15148,8012,15046,7846,14933,7611,14810,7357,14682,7069,14552,6656,14421,6316,14251,5948,14007,5528,15356,5942,15356,5977,15353,6119,15348,6294,15332,6551,15302,6824,15249,7044,15171,7122,15070,7050,14949,6861,14818,6611,14679,6349,14538,6067,14398,5651,14189,5311,13935,4958,15359,4123,15359,4153,15356,4296,15353,4646,15338,5160,15311,5508,15263,5829,15188,6042,15088,6094,14966,6001,14826,5796,14678,5543,14527,5287,14377,4985,14133,4586,13869,4257,15360,1563,15360,1642,15358,2076,15354,2636,15341,3350,15317,4019,15273,4429,15203,4732,15105,4911,14981,4932,14836,4818,14679,4621,14517,4386,14359,4156,14083,3795,13808,3437,15360,122,15360,137,15358,285,15355,636,15344,1274,15322,2177,15281,2765,15215,3223,15120,3451,14995,3569,14846,3567,14681,3466,14511,3305,14344,3121,14037,2800,13753,2467,15360,0,15360,1,15359,21,15355,89,15346,253,15325,479,15287,796,15225,1148,15133,1492,15008,1749,14856,1882,14685,1886,14506,1783,14324,1608,13996,1398,13702,1183]),Un=null;function mg(){return Un===null&&(Un=new yi(pg,16,16,oi,vn),Un.name="DFG_LUT",Un.minFilter=_t,Un.magFilter=_t,Un.wrapS=An,Un.wrapT=An,Un.generateMipmaps=!1,Un.needsUpdate=!0),Un}var uo=class{constructor(e={}){let{canvas:t=vu(),context:n=null,depth:s=!0,stencil:r=!1,alpha:a=!1,antialias:o=!1,premultipliedAlpha:l=!0,preserveDrawingBuffer:c=!1,powerPreference:u="default",failIfMajorPerformanceCaveat:d=!1,reversedDepthBuffer:h=!1,outputBufferType:f=Qt}=e;this.isWebGLRenderer=!0;let x;if(n!==null){if(typeof WebGLRenderingContext<"u"&&n instanceof WebGLRenderingContext)throw new Error("THREE.WebGLRenderer: WebGL 1 is not supported since r163.");x=n.getContextAttributes().alpha}else x=a;let y=f,p=new Set([Ea,Ta,wa]),m=new Set([Qt,en,ss,Ai,Sa,Ma]),M=new Uint32Array(4),R=new Int32Array(4),w={textures:[],min:[],max:[],resolution:[],intensity:[]},E=null,S=null,g=[],b=[],L=null;this.domElement=t,this.debug={checkShaderErrors:!0,diagnostics:{keywords:!1},onShaderError:null},this.autoClear=!0,this.autoClearColor=!0,this.autoClearDepth=!0,this.autoClearStencil=!0,this.sortObjects=!0,this.clippingPlanes=[],this.localClippingEnabled=!1,this.toneMapping=Ln,this.toneMappingExposure=1,this.transmissionResolutionScale=1;let A=this,U=!1,O=null,N=null,F=null,G=null;this._outputColorSpace=Vt;let X=0,z=0,K=null,H=-1,Q=null,ce=new nt,xe=new nt,Be=null,q=new Ze(0),re=0,ye=t.width,Re=t.height,fe=1,ze=null,ut=null,Ie=new nt(0,0,ye,Re),Ye=new nt(0,0,ye,Re),tt=!1,Ge=new bi,mt=new Jr,it=!1,It=!1,Je=new ot,Et=new I,ft=new nt,Rt={background:null,fog:null,environment:null,overrideMaterial:null,isScene:!0},Ot=!1;function gt(){return K===null?fe:1}let D=n;function Pt(v,P){return t.getContext(v,P)}let Qe,ke,ue,xt,Pe,De,T,_,B,ie,ee,he,oe,J,Z,ae,be,C,Y,ne,le,de,ge;try{let v={alpha:!0,depth:s,stencil:r,antialias:o,premultipliedAlpha:l,preserveDrawingBuffer:c,powerPreference:u,failIfMajorPerformanceCaveat:d};if("setAttribute"in t&&t.setAttribute("data-engine",`three.js r${"188"}`),t.addEventListener("webglcontextlost",j,!1),t.addEventListener("webglcontextrestored",$,!1),t.addEventListener("webglcontextcreationerror",te,!1),D===null){let P="webgl2";if(D=Pt(P,v),D===null)throw Pt(P)?new Error("THREE.WebGLRenderer: Error creating WebGL context with your selected attributes."):new Error("THREE.WebGLRenderer: Error creating WebGL context.")}Le()}catch(v){throw t.removeEventListener("webglcontextlost",j,!1),t.removeEventListener("webglcontextrestored",$,!1),t.removeEventListener("webglcontextcreationerror",te,!1),Ne("WebGLRenderer: "+v.message),v}function Le(){Qe=new Em(D),Qe.init(),le=new lg(D,Qe),ke=new mm(D,Qe,e,le),ue=new ag(D,Qe),ke.reversedDepthBuffer&&h&&ue.buffers.depth.setReversed(!0),N=D.createFramebuffer(),F=D.createFramebuffer(),G=D.createFramebuffer(),xt=new Cm(D),Pe=new q0,De=new og(D,Qe,ue,Pe,ke,le,xt),T=new Tm(A),_=new Ad(D),de=new fm(D,_),B=new Am(D,_,xt,de),ie=new Pm(D,B,_,de,xt),C=new Im(D,ke,De),Z=new gm(Pe),ee=new X0(A,T,Qe,ke,de,Z),he=new dg(A,Pe),oe=new Y0,J=new eg(Qe),be=new dm(A,T,ue,ie,x,l),ae=new rg(A,ie,ke),ge=new fg(D,xt,ke,ue),Y=new pm(D,Qe,xt),ne=new Rm(D,Qe,xt),xt.programs=ee.programs,A.capabilities=ke,A.extensions=Qe,A.properties=Pe,A.renderLists=oe,A.shadowMap=ae,A.state=ue,A.info=xt}y!==Qt&&(L=new Lm(y,t.width,t.height,o,s,r));let se=new Xl(A,D);this.xr=se,this.getContext=function(){return D},this.getContextAttributes=function(){return D.getContextAttributes()},this.forceContextLoss=function(){let v=Qe.get("WEBGL_lose_context");v&&v.loseContext()},this.forceContextRestore=function(){let v=Qe.get("WEBGL_lose_context");v&&v.restoreContext()},this.getPixelRatio=function(){return fe},this.setPixelRatio=function(v){v===void 0||v===fe||(fe=v,this.setSize(ye,Re,!1))},this.getSize=function(v){return v.set(ye,Re)},this.setSize=function(v,P,W=!0){if(se.isPresenting){Ue("WebGLRenderer: Can't change size while VR device is presenting.");return}ye=v,Re=P,t.width=Math.floor(v*fe),t.height=Math.floor(P*fe),W===!0&&(t.style.width=v+"px",t.style.height=P+"px"),L!==null&&L.setSize(t.width,t.height),this.setViewport(0,0,v,P)},this.getDrawingBufferSize=function(v){return v.set(ye*fe,Re*fe).floor()},this.setDrawingBufferSize=function(v,P,W){ye=v,Re=P,fe=W,t.width=Math.floor(v*W),t.height=Math.floor(P*W),L!==null&&L.setSize(t.width,t.height),this.setViewport(0,0,v,P)},this.setEffects=function(v){if(y===Qt){Ne("WebGLRenderer: setEffects() requires outputBufferType set to HalfFloatType or FloatType.");return}if(v){for(let P=0;P<v.length;P++)if(v[P].isOutputPass===!0){Ue("WebGLRenderer: OutputPass is not needed in setEffects(). Tone mapping and color space conversion are applied automatically.");break}}L.setEffects(v||[])},this.getCurrentViewport=function(v){return v.copy(ce)},this.getViewport=function(v){return v.copy(Ie)},this.setViewport=function(v,P,W,k){v.isVector4?Ie.set(v.x,v.y,v.z,v.w):Ie.set(v,P,W,k),ue.viewport(ce.copy(Ie).multiplyScalar(gt()).round())},this.getScissor=function(v){return v.copy(Ye)},this.setScissor=function(v,P,W,k){v.isVector4?Ye.set(v.x,v.y,v.z,v.w):Ye.set(v,P,W,k),ue.scissor(xe.copy(Ye).multiplyScalar(gt()).round())},this.getScissorTest=function(){return tt},this.setScissorTest=function(v){ue.setScissorTest(tt=v)},this.setOpaqueSort=function(v){ze=v},this.setTransparentSort=function(v){ut=v},this.getClearColor=function(v){return v.copy(be.getClearColor())},this.setClearColor=function(){be.setClearColor(...arguments)},this.getClearAlpha=function(){return be.getClearAlpha()},this.setClearAlpha=function(){be.setClearAlpha(...arguments)},this.clear=function(v=!0,P=!0,W=!0){let k=0;if(v){let V=!1;if(K!==null){let pe=K.texture.format;V=p.has(pe)}if(V){let pe=K.texture.type,Te=m.has(pe),me=be.getClearColor(),ve=be.getClearAlpha(),Ce=me.r,Fe=me.g,Xe=me.b;Te?(M[0]=Ce,M[1]=Fe,M[2]=Xe,M[3]=ve,D.clearBufferuiv(D.COLOR,0,M)):(R[0]=Ce,R[1]=Fe,R[2]=Xe,R[3]=ve,D.clearBufferiv(D.COLOR,0,R))}else k|=D.COLOR_BUFFER_BIT}P&&(k|=D.DEPTH_BUFFER_BIT,this.state.buffers.depth.setMask(!0)),W&&(k|=D.STENCIL_BUFFER_BIT,this.state.buffers.stencil.setMask(4294967295)),k!==0&&D.clear(k)},this.clearColor=function(){this.clear(!0,!1,!1)},this.clearDepth=function(){this.clear(!1,!0,!1)},this.clearStencil=function(){this.clear(!1,!1,!0)},this.setNodesHandler=function(v){v.setRenderer(this),O=v},this.dispose=function(){t.removeEventListener("webglcontextlost",j,!1),t.removeEventListener("webglcontextrestored",$,!1),t.removeEventListener("webglcontextcreationerror",te,!1),L!==null&&L.dispose(),be.dispose(),oe.dispose(),J.dispose(),De.dispose(),Pe.dispose(),T.dispose(),ie.dispose(),B.dispose(),de.dispose(),ge.dispose(),ee.dispose(),se.dispose(),se.removeEventListener("sessionstart",sr),se.removeEventListener("sessionend",ec),ci.stop()};function j(v){v.preventDefault(),ys("WebGLRenderer: Context Lost."),U=!0}function $(){ys("WebGLRenderer: Context Restored."),U=!1;let v=xt.autoReset,P=ae.enabled,W=ae.autoUpdate,k=ae.needsUpdate,V=ae.type;Le(),xt.autoReset=v,ae.enabled=P,ae.autoUpdate=W,ae.needsUpdate=k,ae.type=V}function te(v){Ne("WebGLRenderer: A WebGL context could not be created. Reason: ",v.statusMessage)}function Me(v){let P=v.target;P.removeEventListener("dispose",Me),je(P)}function je(v){rt(v),Pe.remove(v)}function rt(v){let P=Pe.get(v).programs;P!==void 0&&(P.forEach(function(W){ee.releaseProgram(W)}),(v.isShaderMaterial||v.isNodeMaterial)&&ee.releaseShaderCache(v))}this.renderBufferDirect=function(v,P,W,k,V,pe){P===null&&(P=Rt);let Te=V.isMesh&&V.matrixWorld.determinantAffine()<0,me=Ch(v,P,W,k,V);ue.setMaterial(k,Te);let ve=W.index,Ce=1;if(k.wireframe===!0){if(ve=B.getWireframeAttribute(W),ve===void 0)return;Ce=2}let Fe=W.drawRange,Xe=W.attributes.position,Ae=Fe.start*Ce,He=(Fe.start+Fe.count)*Ce;pe!==null&&(Ae=Math.max(Ae,pe.start*Ce),He=Math.min(He,(pe.start+pe.count)*Ce)),ve!==null?(Ae=Math.max(Ae,0),He=Math.min(He,ve.count)):Xe!=null&&(Ae=Math.max(Ae,0),He=Math.min(He,Xe.count));let yt=He-Ae;if(yt<0||yt===1/0)return;de.setup(V,k,me,W,ve);let ct,at=Y;if(ve!==null&&(ct=_.get(ve),at=ne,at.setIndex(ct)),V.isMesh)k.wireframe===!0?(ue.setLineWidth(k.wireframeLinewidth*gt()),at.setMode(D.LINES)):at.setMode(D.TRIANGLES);else if(V.isLine){let Dt=k.linewidth;Dt===void 0&&(Dt=1),ue.setLineWidth(Dt*gt()),V.isLineSegments?at.setMode(D.LINES):V.isLineLoop?at.setMode(D.LINE_LOOP):at.setMode(D.LINE_STRIP)}else V.isPoints?at.setMode(D.POINTS):V.isSprite&&at.setMode(D.TRIANGLES);if(V.isBatchedMesh)if(Qe.get("WEBGL_multi_draw"))at.renderMultiDraw(V._multiDrawStarts,V._multiDrawCounts,V._multiDrawCount);else{let Dt=V._multiDrawStarts,Ee=V._multiDrawCounts,Bt=V._multiDrawCount,$e=ve?_.get(ve).bytesPerElement:1,ui=Pe.get(k).currentProgram.getUniforms();for(let Lt=0;Lt<Bt;Lt++)ui.setValue(D,"_gl_DrawID",Lt),at.render(Dt[Lt]/$e,Ee[Lt])}else if(V.isInstancedMesh)at.renderInstances(Ae,yt,V.count);else if(W.isInstancedBufferGeometry){let Dt=W._maxInstanceCount!==void 0?W._maxInstanceCount:1/0,Ee=Math.min(W.instanceCount,Dt);at.renderInstances(Ae,yt,Ee)}else at.render(Ae,yt)};function Sn(v,P,W,k){O!==null&&v.isNodeMaterial&&O.setObject(k,v),it===!0&&Z.setState(v,W,!1),v.transparent===!0&&v.side===qt&&v.forceSinglePass===!1?(v.side=Ht,v.needsUpdate=!0,cs(v,P,k),v.side=ri,v.needsUpdate=!0,cs(v,P,k),v.side=qt):cs(v,P,k)}this.compile=function(v,P,W=null){W===null&&(W=v),O!==null&&O.renderStart(v,P,W),S=J.get(W),S.init(P),b.push(S),W.traverseVisible(function(V){V.isLight&&V.layers.test(P.layers)&&(S.pushLight(V),V.castShadow&&S.pushShadow(V))}),v!==W&&v.traverseVisible(function(V){V.isLight&&V.layers.test(P.layers)&&(S.pushLight(V),V.castShadow&&S.pushShadow(V))}),S.setupLights(),O!==null&&O.updateLights(S.state.lightsArray),It=this.localClippingEnabled,it=Z.init(this.clippingPlanes,It),it===!0&&Z.setGlobalState(this.clippingPlanes,P),O!==null&&ae.render(S.state.shadowsArray,W,P);let k=new Set;return v.traverse(function(V){if(!(V.isMesh||V.isPoints||V.isLine||V.isSprite))return;let pe=V.material;if(pe)if(Array.isArray(pe))for(let Te=0;Te<pe.length;Te++){let me=pe[Te];Sn(me,W,P,V),k.add(me)}else Sn(pe,W,P,V),k.add(pe)}),S=b.pop(),O!==null&&O.renderEnd(),k},this.compileAsync=function(v,P,W=null){let k=this.compile(v,P,W);return new Promise(V=>{function pe(){if(k.forEach(function(Te){let ve=Pe.get(Te).currentProgram;(ve===void 0||ve.isReady())&&k.delete(Te)}),k.size===0){V(v);return}setTimeout(pe,10)}Qe.get("KHR_parallel_shader_compile")!==null?pe():setTimeout(pe,10)})};let li=null;function Mn(v){li&&li(v)}function sr(){ci.stop()}function ec(){ci.start()}let ci=new Ku;ci.setAnimationLoop(Mn),typeof self<"u"&&ci.setContext(self),this.setAnimationLoop=function(v){li=v,se.setAnimationLoop(v),v===null?ci.stop():ci.start()},se.addEventListener("sessionstart",sr),se.addEventListener("sessionend",ec),this.render=function(v,P){if(P!==void 0&&P.isCamera!==!0){Ne("WebGLRenderer.render: camera is not an instance of THREE.Camera.");return}if(U===!0)return;O!==null&&O.renderStart(v,P);let W=se.enabled===!0&&se.isPresenting===!0,k=L!==null&&(K===null||W)&&L.begin(A,K);if(v.matrixWorldAutoUpdate===!0&&v.updateMatrixWorld(),P.parent===null&&P.matrixWorldAutoUpdate===!0&&P.updateMatrixWorld(),se.enabled===!0&&se.isPresenting===!0&&(L===null||L.isCompositing()===!1)&&(se.cameraAutoUpdate===!0&&se.updateCamera(P),P=se.getCamera()),v.isScene===!0&&v.onBeforeRender(A,v,P,K),S=J.get(v,b.length),S.init(P),S.state.textureUnits=De.getTextureUnits(),b.push(S),Je.multiplyMatrices(P.projectionMatrix,P.matrixWorldInverse),P.isArrayCamera?mt.setFromArrayCamera(P):Ge.setFromProjectionMatrix(Je,nn,P.reversedDepth),It=this.localClippingEnabled,it=Z.init(this.clippingPlanes,It),E=oe.get(v,g.length),E.init(),g.push(E),this.info.render.frame++,se.enabled===!0&&se.isPresenting===!0){let Te=A.xr.getDepthSensingMesh();Te!==null&&yo(Te,P,-1/0,A.sortObjects)}yo(v,P,0,A.sortObjects),E.finish(),O!==null&&O.updateLights(S.state.lightsArray),A.sortObjects===!0&&E.sort(ze,ut),Ot=se.enabled===!1||se.isPresenting===!1||se.hasDepthSensing()===!1,Ot&&be.addToRenderList(E,v),this.info.autoReset===!0&&this.info.reset(),it===!0&&Z.beginShadows();let V=S.state.shadowsArray;if(ae.render(V,v,P),it===!0&&Z.endShadows(),(k&&L.hasRenderPass())===!1){let Te=E.opaque,me=E.transmissive;if(S.setupLights(),P.isArrayCamera){let ve=P.cameras;if(me.length>0)for(let Ce=0,Fe=ve.length;Ce<Fe;Ce++){let Xe=ve[Ce];nc(Te,me,v,Xe)}Ot&&be.render(v);for(let Ce=0,Fe=ve.length;Ce<Fe;Ce++){let Xe=ve[Ce];tc(E,v,Xe,Xe.viewport)}}else me.length>0&&nc(Te,me,v,P),Ot&&be.render(v),tc(E,v,P)}K!==null&&z===0&&(De.updateMultisampleRenderTarget(K),De.updateRenderTargetMipmap(K)),k&&L.end(A),v.isScene===!0&&v.onAfterRender(A,v,P),de.resetDefaultState(),H=-1,Q=null,b.pop(),b.length>0?(S=b[b.length-1],De.setTextureUnits(S.state.textureUnits),it===!0&&Z.setGlobalState(A.clippingPlanes,S.state.camera)):S=null,g.pop(),g.length>0?E=g[g.length-1]:E=null,O!==null&&O.renderEnd()};function yo(v,P,W,k){if(v.visible===!1)return;if(v.layers.test(P.layers)){if(v.isGroup)W=v.renderOrder;else if(v.isLOD)v.autoUpdate===!0&&v.update(P);else if(v.isLight)S.pushLight(v),v.castShadow&&S.pushShadow(v);else if(v.isSprite){let Te=P.isArrayCamera?mt:Ge;if(!v.frustumCulled||v.intersectsFrustum(Te)){k&&ft.setFromMatrixPosition(v.matrixWorld).applyMatrix4(Je);let me=ie.update(v),ve=v.material;ve.visible&&E.push(v,me,ve,W,ft.z,null,P)}}else if(v.isMesh||v.isLine||v.isPoints){let Te=P.isArrayCamera?mt:Ge;if(!v.frustumCulled||v.intersectsFrustum(Te)){let me=ie.update(v),ve=v.material;if(k&&(v.boundingSphere!==void 0?(v.boundingSphere===null&&v.computeBoundingSphere(),ft.copy(v.boundingSphere.center)):(me.boundingSphere===null&&me.computeBoundingSphere(),ft.copy(me.boundingSphere.center)),ft.applyMatrix4(v.matrixWorld).applyMatrix4(Je)),Array.isArray(ve)){let Ce=me.groups;for(let Fe=0,Xe=Ce.length;Fe<Xe;Fe++){let Ae=Ce[Fe],He=ve[Ae.materialIndex];He&&He.visible&&E.push(v,me,He,W,ft.z,Ae,P)}}else ve.visible&&E.push(v,me,ve,W,ft.z,null,P)}}}let pe=v.children;for(let Te=0,me=pe.length;Te<me;Te++)yo(pe[Te],P,W,k)}function tc(v,P,W,k){let{opaque:V,transmissive:pe,transparent:Te}=v;S.setupLightsView(W),it===!0&&Z.setGlobalState(A.clippingPlanes,W),k&&ue.viewport(ce.copy(k)),V.length>0&&rr(V,P,W),pe.length>0&&rr(pe,P,W),Te.length>0&&rr(Te,P,W),ue.buffers.depth.setTest(!0),ue.buffers.depth.setMask(!0),ue.buffers.color.setMask(!0),ue.setPolygonOffset(!1)}function nc(v,P,W,k){if((W.isScene===!0?W.overrideMaterial:null)!==null)return;if(S.state.transmissionRenderTarget[k.id]===void 0){let Ae=Qe.has("EXT_color_buffer_half_float")||Qe.has("EXT_color_buffer_float");S.state.transmissionRenderTarget[k.id]=new St(1,1,{generateMipmaps:!0,type:Ae?vn:Qt,minFilter:Ei,samples:Math.max(4,ke.samples),stencilBuffer:r,resolveDepthBuffer:!1,resolveStencilBuffer:!1,storeMultisampledDepthBuffer:!1,storeMultisampledStencilBuffer:!1,colorSpace:qe.workingColorSpace})}let pe=S.state.transmissionRenderTarget[k.id],Te=k.viewport||ce;pe.setSize(Te.z*A.transmissionResolutionScale,Te.w*A.transmissionResolutionScale);let me=A.getRenderTarget(),ve=A.getActiveCubeFace(),Ce=A.getActiveMipmapLevel();A.setRenderTarget(pe),A.getClearColor(q),re=A.getClearAlpha(),re<1&&A.setClearColor(16777215,.5),A.clear(),Ot&&be.render(W);let Fe=A.toneMapping;A.toneMapping=Ln;let Xe=k.viewport;if(k.viewport!==void 0&&(k.viewport=void 0),S.setupLightsView(k),it===!0&&Z.setGlobalState(A.clippingPlanes,k),rr(v,W,k),De.updateMultisampleRenderTarget(pe),De.updateRenderTargetMipmap(pe),Qe.has("WEBGL_multisampled_render_to_texture")===!1){let Ae=!1;for(let He=0,yt=P.length;He<yt;He++){let ct=P[He],{object:at,geometry:Dt,material:Ee,group:Bt}=ct;if(Ee.side===qt&&at.layers.test(k.layers)){let $e=Ee.side;Ee.side=Ht,Ee.needsUpdate=!0,ic(at,W,k,Dt,Ee,Bt),Ee.side=$e,Ee.needsUpdate=!0,Ae=!0}}Ae===!0&&(De.updateMultisampleRenderTarget(pe),De.updateRenderTargetMipmap(pe))}A.setRenderTarget(me,ve,Ce),A.setClearColor(q,re),Xe!==void 0&&(k.viewport=Xe),A.toneMapping=Fe}function rr(v,P,W){let k=P.isScene===!0?P.overrideMaterial:null;for(let V=0,pe=v.length;V<pe;V++){let Te=v[V],{object:me,geometry:ve,group:Ce}=Te,Fe=Te.material;Fe.allowOverride===!0&&k!==null&&(Fe=k),me.layers.test(W.layers)&&ic(me,P,W,ve,Fe,Ce)}}function ic(v,P,W,k,V,pe){O!==null&&V.isNodeMaterial&&O.setObject(v,V),v.onBeforeRender(A,P,W,k,V,pe),v.modelViewMatrix.multiplyMatrices(W.matrixWorldInverse,v.matrixWorld),v.normalMatrix.getNormalMatrix(v.modelViewMatrix),V.onBeforeRender(A,P,W,k,v,pe),V.transparent===!0&&V.side===qt&&V.forceSinglePass===!1?(V.side=Ht,V.needsUpdate=!0,A.renderBufferDirect(W,P,k,V,v,pe),V.side=ri,V.needsUpdate=!0,A.renderBufferDirect(W,P,k,V,v,pe),V.side=qt):A.renderBufferDirect(W,P,k,V,v,pe),v.onAfterRender(A,P,W,k,V,pe)}function sc(v){let P=0;for(let W of v)W.texture!==null&&P++;return P}function cs(v,P,W){P.isScene!==!0&&(P=Rt);let k=Pe.get(v),V=S.state.lights,pe=S.state.shadowsArray,Te=V.state.version,me=ee.getParameters(v,V.state,pe,P,W,S.state.lightProbeGridArray),ve=ee.getProgramCacheKey(me),Ce=k.programs;k.environment=v.isMeshStandardMaterial||v.isMeshLambertMaterial||v.isMeshPhongMaterial?P.environment:null,k.fog=P.fog;let Fe=v.isMeshStandardMaterial||v.isMeshLambertMaterial&&!v.envMap||v.isMeshPhongMaterial&&!v.envMap;k.envMap=T.get(v.envMap||k.environment,Fe),k.envMapRotation=k.environment!==null&&v.envMap===null?P.environmentRotation:v.envMapRotation,Ce===void 0&&(v.addEventListener("dispose",Me),Ce=new Map,k.programs=Ce,k.programVariants=new Map);let Xe=Ce.get(ve);if(Xe!==void 0){if(k.currentProgram===Xe&&k.lightsStateVersion===Te)return ac(v,me),Xe}else me.uniforms=ee.getUniforms(v),O!==null&&v.isNodeMaterial&&O.build(v,W,me),v.onBeforeCompile(me,A),Xe=ee.acquireProgram(me,ve),Ce.set(ve,Xe),k.uniforms=me.uniforms;let Ae=k.uniforms;return(!v.isShaderMaterial&&!v.isRawShaderMaterial||v.clipping===!0)&&(Ae.clippingPlanes=Z.uniform),ac(v,me),k.needsLights=Ph(v),k.lightsStateVersion=Te,k.needsLights&&(Ae.ambientLightColor.value=V.state.ambient,Ae.sunLights.value=V.state.sun,Ae.sunLightShadows.value=V.state.sunShadow,Ae.directionalLights.value=V.state.directional,Ae.directionalLightShadows.value=V.state.directionalShadow,Ae.spotLights.value=V.state.spot,Ae.spotLightShadows.value=V.state.spotShadow,Ae.rectAreaLights.value=V.state.rectArea,Ae.ltc_1.value=V.state.rectAreaLTC1,Ae.ltc_2.value=V.state.rectAreaLTC2,Ae.pointLights.value=V.state.point,Ae.pointLightShadows.value=V.state.pointShadow,Ae.hemisphereLights.value=V.state.hemi,Ae.sunShadowMatrix.value=V.state.sunShadowMatrix,Ae.sunShadowCascade.value=V.state.sunShadowCascade,Ae.directionalShadowMatrix.value=V.state.directionalShadowMatrix,Ae.spotLightMatrix.value=V.state.spotLightMatrix,Ae.spotLightMap.value=V.state.spotLightMap,Ae.pointShadowMatrix.value=V.state.pointShadowMatrix),k.numLightProbeGrids=sc(S.state.lightProbeGridArray),k.currentProgram=Xe,k.uniformsList=null,Xe}function Rh(v,P,W,k,V){let pe=Pe.get(v),Te=pe.currentProgram.id+","+k+","+V,me=pe.programVariants.get(Te);return me===void 0?(me=cs(v,P,W),pe.programVariants.set(Te,me)):(pe.currentProgram=me,pe.uniformsList=null,pe.outputColorSpace=k,pe.toneMapping=V),me}function rc(v){if(v.uniformsList===null){let P=v.currentProgram.getUniforms();v.uniformsList=as.seqWithValue(P.seq,v.uniforms)}return v.uniformsList}function ac(v,P){let W=Pe.get(v);W.outputColorSpace=P.outputColorSpace,W.batching=P.batching,W.batchingColor=P.batchingColor,W.instancing=P.instancing,W.instancingColor=P.instancingColor,W.instancingMorph=P.instancingMorph,W.skinning=P.skinning,W.morphTargets=P.morphTargets,W.morphNormals=P.morphNormals,W.morphColors=P.morphColors,W.morphTargetsCount=P.morphTargetsCount,W.numClippingPlanes=P.numClippingPlanes,W.numIntersection=P.numClipIntersection,W.vertexAlphas=P.vertexAlphas,W.vertexTangents=P.vertexTangents,W.toneMapping=P.toneMapping}function Ch(v,P,W,k,V){P.isScene!==!0&&(P=Rt),De.resetTextureUnits();let pe=P.fog,Te=k.isMeshStandardMaterial||k.isMeshLambertMaterial||k.isMeshPhongMaterial?P.environment:null,me=K===null?A.outputColorSpace:K.isXRRenderTarget===!0?K.texture.colorSpace:qe.workingColorSpace,ve=k.isMeshStandardMaterial||k.isMeshLambertMaterial&&!k.envMap||k.isMeshPhongMaterial&&!k.envMap,Ce=T.get(k.envMap||Te,ve),Fe=k.vertexColors===!0&&!!W.attributes.color&&W.attributes.color.itemSize===4,Xe=!!W.attributes.tangent&&(!!k.normalMap||k.anisotropy>0),Ae=!!W.morphAttributes.position,He=!!W.morphAttributes.normal,yt=!!W.morphAttributes.color,ct=Ln;k.toneMapped&&(K===null||K.isXRRenderTarget===!0)&&(ct=A.toneMapping);let at=W.morphAttributes.position||W.morphAttributes.normal||W.morphAttributes.color,Dt=at!==void 0?at.length:0,Ee=Pe.get(k),Bt=S.state.lights;if(it===!0&&(It===!0||v!==Q)){let ht=v===Q&&k.id===H;Z.setState(k,v,ht)}let $e=!1,ui=!1;k.version===Ee.__version?Ee.needsLights&&Ee.lightsStateVersion!==Bt.state.version||V.isBatchedMesh&&Ee.batching===!1||!V.isBatchedMesh&&Ee.batching===!0||V.isBatchedMesh&&Ee.batchingColor===!0&&V._colorsTexture===null||V.isBatchedMesh&&Ee.batchingColor===!1&&V._colorsTexture!==null||V.isInstancedMesh&&Ee.instancing===!1||!V.isInstancedMesh&&Ee.instancing===!0||V.isSkinnedMesh&&Ee.skinning===!1||!V.isSkinnedMesh&&Ee.skinning===!0||V.isInstancedMesh&&Ee.instancingColor===!0&&V.instanceColor===null||V.isInstancedMesh&&Ee.instancingColor===!1&&V.instanceColor!==null||V.isInstancedMesh&&Ee.instancingMorph===!0&&V.morphTexture===null||V.isInstancedMesh&&Ee.instancingMorph===!1&&V.morphTexture!==null||Ee.envMap!==Ce||k.fog===!0&&Ee.fog!==pe||Ee.numClippingPlanes!==void 0&&(Ee.numClippingPlanes!==Z.numPlanes||Ee.numIntersection!==Z.numIntersection)||Ee.vertexAlphas!==Fe||Ee.vertexTangents!==Xe||Ee.morphTargets!==Ae||Ee.morphNormals!==He||Ee.morphColors!==yt||Ee.morphTargetsCount!==Dt||Ee.numLightProbeGrids!==sc(S.state.lightProbeGridArray)?$e=!0:(Ee.outputColorSpace!==me||Ee.toneMapping!==ct)&&(ui=!0):($e=!0,Ee.__version=k.version);let Lt=Ee.currentProgram;($e===!0||ui===!0)&&(Lt=ui===!0?Rh(k,P,V,me,ct):cs(k,P,V),O&&k.isNodeMaterial&&O.onUpdateProgram(k,Lt,Ee));let ar=!1,jn=!1,hi=!1,Ke=Lt.getUniforms(),At=Ee.uniforms;if(ue.useProgram(Lt.program)&&(ar=!0,jn=!0,hi=!0),k.id!==H&&(H=k.id,jn=!0),ar||Q!==v){ue.buffers.depth.getReversed()&&v.reversedDepth!==!0&&(v._reversedDepth=!0,v.updateProjectionMatrix()),Ke.setValue(D,"projectionMatrix",v.projectionMatrix),Ke.setValue(D,"viewMatrix",v.matrixWorldInverse);let Mt=Ke.map.cameraPosition;Mt!==void 0&&Mt.setValue(D,Et.setFromMatrixPosition(v.matrixWorld)),ke.logarithmicDepthBuffer&&Ke.setValue(D,"logDepthBufFC",2/(Math.log(v.far+1)/Math.LN2)),(k.isMeshPhongMaterial||k.isMeshToonMaterial||k.isMeshLambertMaterial||k.isMeshBasicMaterial||k.isMeshStandardMaterial||k.isShaderMaterial)&&Ke.setValue(D,"isOrthographic",v.isOrthographicCamera===!0),Q!==v&&(Q=v,jn=!0,hi=!0)}if(Ee.needsLights&&(Bt.state.sunShadowMap.length>0&&Ke.setValue(D,"sunShadowMap",Bt.state.sunShadowMap,De),Bt.state.directionalShadowMap.length>0&&Ke.setValue(D,"directionalShadowMap",Bt.state.directionalShadowMap,De),Bt.state.spotShadowMap.length>0&&Ke.setValue(D,"spotShadowMap",Bt.state.spotShadowMap,De),Bt.state.pointShadowMap.length>0&&Ke.setValue(D,"pointShadowMap",Bt.state.pointShadowMap,De)),V.isSkinnedMesh){Ke.setOptional(D,V,"bindMatrix"),Ke.setOptional(D,V,"bindMatrixInverse");let ht=V.skeleton;ht&&(ht.boneTexture===null&&ht.computeBoneTexture(),Ke.setValue(D,"boneTexture",ht.boneTexture,De))}V.isBatchedMesh&&(Ke.setOptional(D,V,"batchingTexture"),Ke.setValue(D,"batchingTexture",V._matricesTexture,De),Ke.setOptional(D,V,"batchingIdTexture"),Ke.setValue(D,"batchingIdTexture",V._indirectTexture,De),Ke.setOptional(D,V,"batchingColorTexture"),V._colorsTexture!==null&&Ke.setValue(D,"batchingColorTexture",V._colorsTexture,De));let on=W.morphAttributes;if((on.position!==void 0||on.normal!==void 0||on.color!==void 0)&&C.update(V,W,Lt),(jn||Ee.receiveShadow!==V.receiveShadow)&&(Ee.receiveShadow=V.receiveShadow,Ke.setValue(D,"receiveShadow",V.receiveShadow)),(k.isMeshStandardMaterial||k.isMeshLambertMaterial||k.isMeshPhongMaterial)&&k.envMap===null&&P.environment!==null&&(At.envMapIntensity.value=P.environmentIntensity),At.dfgLUT!==void 0&&(At.dfgLUT.value=mg()),jn){if(Ke.setValue(D,"toneMappingExposure",A.toneMappingExposure),Ee.needsLights&&Ih(At,hi),pe&&k.fog===!0&&he.refreshFogUniforms(At,pe),he.refreshMaterialUniforms(At,k,fe,Re,S.state.transmissionRenderTarget[v.id]),Ee.needsLights&&Ee.numLightProbeGrids>0){let ht=w,Mt=0;for(let wn of S.state.lightProbeGridArray)wn.texture!==null&&(ht.textures[Mt]=wn.texture,ht.min[Mt]=wn.boundingBox.min,ht.max[Mt]=wn.boundingBox.max,ht.resolution[Mt]=wn.resolution,ht.intensity[Mt]=wn.intensity,Mt++);for(let wn in ht)ht[wn].length=Mt;At.probesSH.value=ht.textures,At.probesMin.value=ht.min,At.probesMax.value=ht.max,At.probesResolution.value=ht.resolution,At.probesIntensity.value=ht.intensity}as.upload(D,rc(Ee),At,De)}if(k.isShaderMaterial&&k.uniformsNeedUpdate===!0&&(as.upload(D,rc(Ee),At,De),k.uniformsNeedUpdate=!1),k.isSpriteMaterial&&Ke.setValue(D,"center",V.center),Ke.setValue(D,"modelViewMatrix",V.modelViewMatrix),Ke.setValue(D,"normalMatrix",V.normalMatrix),Ke.setValue(D,"modelMatrix",V.matrixWorld),k.uniformsGroups!==void 0){let ht=k.uniformsGroups;for(let Mt=0,wn=ht.length;Mt<wn;Mt++){let lc=ht[Mt];ge.update(lc,Lt),ge.bind(lc,Lt)}}return Lt}function Ih(v,P){v.ambientLightColor.needsUpdate=P,v.sunLights.needsUpdate=P,v.sunLightShadows.needsUpdate=P,v.directionalLights.needsUpdate=P,v.directionalLightShadows.needsUpdate=P,v.pointLights.needsUpdate=P,v.pointLightShadows.needsUpdate=P,v.spotLights.needsUpdate=P,v.spotLightShadows.needsUpdate=P,v.rectAreaLights.needsUpdate=P,v.hemisphereLights.needsUpdate=P}function Ph(v){return v.isMeshLambertMaterial||v.isMeshToonMaterial||v.isMeshPhongMaterial||v.isMeshStandardMaterial||v.isShadowMaterial||v.isShaderMaterial&&v.lights===!0}this.getActiveCubeFace=function(){return X},this.getActiveMipmapLevel=function(){return z},this.getRenderTarget=function(){return K},this.setRenderTargetTextures=function(v,P,W){let k=Pe.get(v);k.__autoAllocateDepthBuffer=v.resolveDepthBuffer===!1,k.__autoAllocateDepthBuffer===!1&&(k.__useRenderToTexture=!1),Pe.get(v.texture).__webglTexture=P,Pe.get(v.depthTexture).__webglTexture=k.__autoAllocateDepthBuffer?void 0:W,k.__hasExternalTextures=!0},this.setRenderTargetFramebuffer=function(v,P){let W=Pe.get(v);W.__webglFramebuffer=P,W.__useDefaultFramebuffer=P===void 0},this.setRenderTarget=function(v,P=0,W=0){K=v,X=P,z=W;let k=null,V=!1,pe=!1;if(v){let me=Pe.get(v);if(me.__useDefaultFramebuffer!==void 0){ue.bindFramebuffer(D.FRAMEBUFFER,me.__webglFramebuffer),ce.copy(v.viewport),xe.copy(v.scissor),Be=v.scissorTest,ue.viewport(ce),ue.scissor(xe),ue.setScissorTest(Be),H=-1;return}else if(me.__webglFramebuffer===void 0)De.setupRenderTarget(v);else if(me.__hasExternalTextures)De.rebindTextures(v,Pe.get(v.texture).__webglTexture,Pe.get(v.depthTexture).__webglTexture);else if(v.depthBuffer){let Fe=v.depthTexture;if(me.__boundDepthTexture!==Fe){if(Fe!==null&&Pe.has(Fe)&&(v.width!==Fe.image.width||v.height!==Fe.image.height))throw new Error("THREE.WebGLRenderer: Attached DepthTexture is initialized to the incorrect size.");De.setupDepthRenderbuffer(v)}}let ve=v.texture;(ve.isData3DTexture||ve.isDataArrayTexture||ve.isCompressedArrayTexture)&&(pe=!0);let Ce=Pe.get(v).__webglFramebuffer;v.isWebGLCubeRenderTarget?(Array.isArray(Ce[P])?k=Ce[P][W]:k=Ce[P],V=!0):v.samples>0&&De.useMultisampledRTT(v)===!1?k=Pe.get(v).__webglMultisampledFramebuffer:Array.isArray(Ce)?k=Ce[W]:k=Ce,ce.copy(v.viewport),xe.copy(v.scissor),Be=v.scissorTest}else ce.copy(Ie).multiplyScalar(fe).round(),xe.copy(Ye).multiplyScalar(fe).round(),Be=tt;if(W!==0&&(k=N),ue.bindFramebuffer(D.FRAMEBUFFER,k)&&ue.drawBuffers(v,k),ue.viewport(ce),ue.scissor(xe),ue.setScissorTest(Be),V){let me=Pe.get(v.texture);D.framebufferTexture2D(D.FRAMEBUFFER,D.COLOR_ATTACHMENT0,D.TEXTURE_CUBE_MAP_POSITIVE_X+P,me.__webglTexture,W)}else if(pe){let me=P;for(let ve=0;ve<v.textures.length;ve++){let Ce=Pe.get(v.textures[ve]);D.framebufferTextureLayer(D.FRAMEBUFFER,D.COLOR_ATTACHMENT0+ve,Ce.__webglTexture,W,me)}}else if(v!==null&&W!==0){let me=Pe.get(v.texture);D.framebufferTexture2D(D.FRAMEBUFFER,D.COLOR_ATTACHMENT0,D.TEXTURE_2D,me.__webglTexture,W)}H=-1};function oc(v){let P=Pe.get(v);return(P.__readFormat!==v.format||P.__readType!==v.type)&&(P.__readFormat=v.format,P.__readType=v.type,P.__formatReadable=ke.textureFormatReadable(v.format),P.__typeReadable=ke.textureTypeReadable(v.type)),P}this.readRenderTargetPixels=function(v,P,W,k,V,pe,Te,me=0){if(!(v&&v.isWebGLRenderTarget)){Ne("WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");return}let ve=Pe.get(v).__webglFramebuffer;if(v.isWebGLCubeRenderTarget&&Te!==void 0&&(ve=ve[Te]),Array.isArray(ve)&&(ve=ve[0]),ve){let Ce=ue.getBoundFramebuffer(D.READ_FRAMEBUFFER);ue.bindFramebuffer(D.READ_FRAMEBUFFER,ve);try{let Fe=v.textures[me],Xe=Fe.format,Ae=Fe.type;v.textures.length>1&&D.readBuffer(D.COLOR_ATTACHMENT0+me);let He=oc(Fe);if(He.__formatReadable===!1){Ne("WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.");return}if(He.__typeReadable===!1){Ne("WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.");return}P>=0&&P<=v.width-k&&W>=0&&W<=v.height-V&&D.readPixels(P,W,k,V,le.convert(Xe),le.convert(Ae),pe)}finally{ue.bindFramebuffer(D.READ_FRAMEBUFFER,Ce)}}},this.readRenderTargetPixelsAsync=async function(v,P,W,k,V,pe,Te,me=0){if(!(v&&v.isWebGLRenderTarget))throw new Error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");let ve=Pe.get(v).__webglFramebuffer;if(v.isWebGLCubeRenderTarget&&Te!==void 0&&(ve=ve[Te]),Array.isArray(ve)&&(ve=ve[0]),ve)if(P>=0&&P<=v.width-k&&W>=0&&W<=v.height-V){let Ce=ue.getBoundFramebuffer(D.READ_FRAMEBUFFER);ue.bindFramebuffer(D.READ_FRAMEBUFFER,ve);let Fe=v.textures[me],Xe=Fe.format,Ae=Fe.type;v.textures.length>1&&D.readBuffer(D.COLOR_ATTACHMENT0+me);let He=oc(Fe);if(He.__formatReadable===!1)throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.");if(He.__typeReadable===!1)throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.");let yt=D.createBuffer();D.bindBuffer(D.PIXEL_PACK_BUFFER,yt),D.bufferData(D.PIXEL_PACK_BUFFER,pe.byteLength,D.STREAM_READ),D.readPixels(P,W,k,V,le.convert(Xe),le.convert(Ae),0),D.bindBuffer(D.PIXEL_PACK_BUFFER,null),ue.bindFramebuffer(D.READ_FRAMEBUFFER,Ce);let ct=D.fenceSync(D.SYNC_GPU_COMMANDS_COMPLETE,0);return D.flush(),await bu(D,ct,4),D.bindBuffer(D.PIXEL_PACK_BUFFER,yt),D.getBufferSubData(D.PIXEL_PACK_BUFFER,0,pe),D.bindBuffer(D.PIXEL_PACK_BUFFER,null),D.deleteBuffer(yt),D.deleteSync(ct),pe}else throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.")},this.copyFramebufferToTexture=function(v,P=null,W=0){let k=Math.pow(2,-W),V=Math.floor(v.image.width*k),pe=Math.floor(v.image.height*k),Te=P!==null?P.x:0,me=P!==null?P.y:0;De.setTexture2D(v,0),ue.activeTexture(D.TEXTURE0),D.copyTexSubImage2D(D.TEXTURE_2D,W,0,0,Te,me,V,pe),ue.unbindTexture()},this.copyTextureToTexture=function(v,P,W=null,k=null,V=0,pe=0){let Te,me,ve,Ce,Fe,Xe,Ae,He,yt,ct=v.isCompressedTexture?v.mipmaps[pe]:v.image;if(W!==null)Te=W.max.x-W.min.x,me=W.max.y-W.min.y,ve=W.isBox3?W.max.z-W.min.z:1,Ce=W.min.x,Fe=W.min.y,Xe=W.isBox3?W.min.z:0;else{let Ke=Math.pow(2,-V);Te=Math.floor(v.width*Ke),me=Math.floor(v.height*Ke),v.isDataArrayTexture?ve=ct.depth:v.isData3DTexture?ve=Math.floor(ct.depth*Ke):ve=1,Ce=0,Fe=0,Xe=0}k!==null?(Ae=k.x,He=k.y,yt=k.z):(Ae=0,He=0,yt=0);let at=le.convert(P.format),Dt=le.convert(P.type),Ee;P.isData3DTexture?(De.setTexture3D(P,0),Ee=D.TEXTURE_3D):P.isDataArrayTexture||P.isCompressedArrayTexture?(De.setTexture2DArray(P,0),Ee=D.TEXTURE_2D_ARRAY):(De.setTexture2D(P,0),Ee=D.TEXTURE_2D),ue.activeTexture(D.TEXTURE0),ue.pixelStorei(D.UNPACK_FLIP_Y_WEBGL,P.flipY),ue.pixelStorei(D.UNPACK_PREMULTIPLY_ALPHA_WEBGL,P.premultiplyAlpha),ue.pixelStorei(D.UNPACK_ALIGNMENT,P.unpackAlignment);let Bt=ue.getParameter(D.UNPACK_ROW_LENGTH),$e=ue.getParameter(D.UNPACK_IMAGE_HEIGHT),ui=ue.getParameter(D.UNPACK_SKIP_PIXELS),Lt=ue.getParameter(D.UNPACK_SKIP_ROWS),ar=ue.getParameter(D.UNPACK_SKIP_IMAGES);ue.pixelStorei(D.UNPACK_ROW_LENGTH,ct.width),ue.pixelStorei(D.UNPACK_IMAGE_HEIGHT,ct.height),ue.pixelStorei(D.UNPACK_SKIP_PIXELS,Ce),ue.pixelStorei(D.UNPACK_SKIP_ROWS,Fe),ue.pixelStorei(D.UNPACK_SKIP_IMAGES,Xe);let jn=v.isDataArrayTexture||v.isData3DTexture,hi=P.isDataArrayTexture||P.isData3DTexture;if(v.isDepthTexture){let Ke=Pe.get(v),At=Pe.get(P),on=Pe.get(Ke.__renderTarget),ht=Pe.get(At.__renderTarget);ue.bindFramebuffer(D.READ_FRAMEBUFFER,on.__webglFramebuffer),ue.bindFramebuffer(D.DRAW_FRAMEBUFFER,ht.__webglFramebuffer);for(let Mt=0;Mt<ve;Mt++)jn&&(D.framebufferTextureLayer(D.READ_FRAMEBUFFER,D.COLOR_ATTACHMENT0,Pe.get(v).__webglTexture,V,Xe+Mt),D.framebufferTextureLayer(D.DRAW_FRAMEBUFFER,D.COLOR_ATTACHMENT0,Pe.get(P).__webglTexture,pe,yt+Mt)),D.blitFramebuffer(Ce,Fe,Ce+Te,Fe+me,Ae,He,Ae+Te,He+me,D.DEPTH_BUFFER_BIT,D.NEAREST);ue.bindFramebuffer(D.READ_FRAMEBUFFER,null),ue.bindFramebuffer(D.DRAW_FRAMEBUFFER,null)}else if(V!==0||v.isRenderTargetTexture||Pe.has(v)){let Ke=Pe.get(v),At=Pe.get(P);ue.bindFramebuffer(D.READ_FRAMEBUFFER,F),ue.bindFramebuffer(D.DRAW_FRAMEBUFFER,G);for(let on=0;on<ve;on++)jn?D.framebufferTextureLayer(D.READ_FRAMEBUFFER,D.COLOR_ATTACHMENT0,Ke.__webglTexture,V,Xe+on):D.framebufferTexture2D(D.READ_FRAMEBUFFER,D.COLOR_ATTACHMENT0,D.TEXTURE_2D,Ke.__webglTexture,V),hi?D.framebufferTextureLayer(D.DRAW_FRAMEBUFFER,D.COLOR_ATTACHMENT0,At.__webglTexture,pe,yt+on):D.framebufferTexture2D(D.DRAW_FRAMEBUFFER,D.COLOR_ATTACHMENT0,D.TEXTURE_2D,At.__webglTexture,pe),V!==0?D.blitFramebuffer(Ce,Fe,Ce+Te,Fe+me,Ae,He,Ae+Te,He+me,D.COLOR_BUFFER_BIT,D.NEAREST):hi?D.copyTexSubImage3D(Ee,pe,Ae,He,yt+on,Ce,Fe,Te,me):D.copyTexSubImage2D(Ee,pe,Ae,He,Ce,Fe,Te,me);ue.bindFramebuffer(D.READ_FRAMEBUFFER,null),ue.bindFramebuffer(D.DRAW_FRAMEBUFFER,null)}else hi?v.isDataTexture||v.isData3DTexture?D.texSubImage3D(Ee,pe,Ae,He,yt,Te,me,ve,at,Dt,ct.data):P.isCompressedArrayTexture?D.compressedTexSubImage3D(Ee,pe,Ae,He,yt,ct.width,ct.height,ve,at,ct.data):D.texSubImage3D(Ee,pe,Ae,He,yt,Te,me,ve,at,Dt,ct):v.isDataTexture?D.texSubImage2D(D.TEXTURE_2D,pe,Ae,He,Te,me,at,Dt,ct.data):v.isCompressedTexture?D.compressedTexSubImage2D(D.TEXTURE_2D,pe,Ae,He,ct.width,ct.height,at,ct.data):D.texSubImage2D(D.TEXTURE_2D,pe,Ae,He,Te,me,at,Dt,ct);ue.pixelStorei(D.UNPACK_ROW_LENGTH,Bt),ue.pixelStorei(D.UNPACK_IMAGE_HEIGHT,$e),ue.pixelStorei(D.UNPACK_SKIP_PIXELS,ui),ue.pixelStorei(D.UNPACK_SKIP_ROWS,Lt),ue.pixelStorei(D.UNPACK_SKIP_IMAGES,ar),pe===0&&P.generateMipmaps===!0&&P.mipmapsAutoUpdate===!0&&D.generateMipmap(Ee),ue.unbindTexture()},this.initRenderTarget=function(v){Pe.get(v).__webglFramebuffer===void 0&&De.setupRenderTarget(v)},this.initTexture=function(v){v.isCubeTexture?De.setTextureCube(v,0):v.isData3DTexture?De.setTexture3D(v,0):v.isDataArrayTexture||v.isCompressedArrayTexture?De.setTexture2DArray(v,0):De.setTexture2D(v,0),ue.unbindTexture()},this.resetState=function(){X=0,z=0,K=null,ue.reset(),de.reset()},typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}get coordinateSystem(){return nn}get outputColorSpace(){return this._outputColorSpace}set outputColorSpace(e){this._outputColorSpace=e;let t=this.getContext();t.drawingBufferColorSpace=qe._getDrawingBufferColorSpace(e),t.unpackColorSpace=qe._getUnpackColorSpace()}};var Se=i=>document.getElementById(i),bn=(i,e,t)=>Math.min(t,Math.max(e,i));function mo(i){return()=>(i=Math.imul(1664525,i)+1013904223>>>0,i/4294967296)}var gg={snow:'<path d="m2 19 7-14 4 8 3-6 6 12ZM6 11l3 2 2-1.5"/>',pulse:'<path d="M1 12h5l4-9 4 18 4-9h5"/>',waves:'<path d="M2 6q2.5 3 5 0t5 0 5 0 5 0M2 12q2.5 3 5 0t5 0 5 0 5 0M2 18q2.5 3 5 0t5 0 5 0 5 0"/>',left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',arrow:'<path d="M3 12h17m-7-7 7 7-7 7"/>',sound:'<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6"/>',expand:'<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',collapse:'<path d="M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6"/>',keys:'<rect x="1.5" y="5" width="21" height="14" rx="2.5"/><path d="M5 9h.1m3.3 0h.1m3.4 0h.1m3.4 0h.1m3.3 0h.1M5 12h.1m3.3 0h.1m3.4 0h.1m3.4 0h.1m3.3 0h.1M8 15h8"/>',enter:'<path d="M20 5v10H4m5 5-5-5 5-5"/>',flag:'<path d="M5 22V3m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0"/>',camera:'<rect x="2" y="6" width="20" height="15" rx="3"/><path d="m7 6 2-3h6l2 3"/><circle cx="12" cy="13" r="4"/>',zoomIn:'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6M10 7v6"/>',zoomOut:'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6"/>',pause:'<path stroke-width="4" d="M8 5v14m8-14v14"/>',play:'<path d="M6 4v16l14-8z" fill="currentColor" stroke="none"/>',close:'<path d="m5 5 14 14m0-14L5 19"/>',reset:'<path d="M3 12a9 9 0 1 1 3 6.7M3 6v6h6"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',drop:'<path d="M12 2C8 8 5 11 5 15a7 7 0 0 0 14 0c0-4-3-7-7-13Z"/>',pour:'<path d="M4 3h7v4H4zM7 7v4c0 3 2 6 6 6m-2-9c0 3 1 5 4 5m-6 7h12M16 17l3-2m-13 2-3-2"/>',rain:'<path d="M5 14a4 4 0 0 1 1-8 6 6 0 0 1 12 1 4 4 0 0 1 1 7M8 14l-2 5m7-5-2 7m7-7-2 5"/>',ball:'<circle cx="12" cy="12" r="9.5"/><path d="M3 10c6 4 12 4 18 0M15 21c-6-6-6-12 0-18"/>',sliders:'<path d="M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-6 3v4"/>',copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',check:'<path d="m4 12 5 5L20 6"/>',stop:'<rect x="5" y="5" width="14" height="14" fill="currentColor" rx="1"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',down:'<path d="M6 9l6 6 6-6"/>',share:'<path d="M12 15V3m-5 5 5-5 5 5M5 11H3v10h18V11h-2"/>',code:'<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>'};function ql(i){return'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+gg[i]+"</svg>"}function qn(i,e,t){i.innerHTML=ql(e),i.title=t,i.setAttribute("aria-label",t)}var po=globalThis.document?.documentElement.hasAttribute("data-pages")??!1;function go(i){if(window.embedded?.[i])return window.embedded[i];if(!po)return i;let e=i.startsWith("/assets/")?i.replace(/\.png$/,".webp"):i;return new URL(e.replace(/^\//,""),document.baseURI).href}function oh(i){_g(i),po&&xg();let e=[["game","/","snow","\u0421\u043D\u043E\u0443\u0431\u043E\u0440\u0434"],["lab","/lab","pulse","HTTP"],["pool","/pool","waves","\u0411\u0430\u0441\u0441\u0435\u0439\u043D"]],t=location.protocol==="file:";Se("nav").innerHTML=e.filter(([n])=>!t||n!=="lab").map(([n,s,r,a])=>'<a href="'+(t?n+".html":po?go(s==="/"?"/":s+"/"):s)+'" '+(n===i?'aria-current="page"':"")+">"+ql(r)+a+"</a>").join(""),Se("brand").innerHTML='<svg viewBox="0 0 32 36" aria-hidden="true"><path fill="currentColor" d="M16 1C13 8 3 16 3 23a13 13 0 0 0 26 0C29 16 19 8 16 1Z"/><path d="M9 22q0 7 7 7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg><b>Blood</b><span>Playground</span>',document.querySelectorAll("[data-icon]").forEach(n=>n.innerHTML=ql(n.dataset.icon));for(let n of document.querySelectorAll("[data-fullscreen]")){if(!document.fullscreenEnabled){n.hidden=!0;continue}let s=()=>qn(n,document.fullscreenElement?"collapse":"expand",document.fullscreenElement?"\u0421\u0432\u0435\u0440\u043D\u0443\u0442\u044C":"\u041D\u0430 \u0432\u0435\u0441\u044C \u044D\u043A\u0440\u0430\u043D");n.onclick=()=>(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{}),document.addEventListener("fullscreenchange",s),s()}}function xg(){let i=document.createElement("button");i.className="ico share-page";let e="\u041F\u043E\u0434\u0435\u043B\u0438\u0442\u044C\u0441\u044F \u0441\u0441\u044B\u043B\u043A\u043E\u0439";qn(i,"share",e),document.querySelector(".mast .tools").prepend(i),i.onclick=async()=>{let t=location.origin+location.pathname;if(navigator.share&&matchMedia("(pointer:coarse)").matches)try{await navigator.share({title:document.title,url:t});return}catch(n){if(n.name==="AbortError")return}try{await navigator.clipboard.writeText(t),qn(i,"check","\u0421\u0441\u044B\u043B\u043A\u0430 \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D\u0430"),i.classList.add("copied"),setTimeout(()=>{i.classList.remove("copied"),qn(i,"share",e)},1900)}catch{window.prompt("\u0421\u0441\u044B\u043B\u043A\u0430 \u043D\u0430 \u0434\u0435\u043C\u043E",t)}}}function lh(i){console.error(i),Se("failure").textContent="\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0441\u0446\u0435\u043D\u0443. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u043A\u0443 WebGL 2 \u0438 WebAssembly \u0438 \u043F\u0435\u0440\u0435\u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u0435 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0443. "+i.message,Se("failure").hidden=!1}async function ch(i){let e=go(i),t=await fetch(e);if(!t.ok)throw new Error(i+" HTTP "+t.status);let{instance:n}=await WebAssembly.instantiate(await t.arrayBuffer()),s=n.exports;return s.__wasm_call_ctors?.(),s}function Ii(i,e){let t=i.blood_alloc(e,16)>>>0;if(!t)throw new Error("\u041E\u0448\u0438\u0431\u043A\u0430 \u0432\u044B\u0434\u0435\u043B\u0435\u043D\u0438\u044F \u043F\u0430\u043C\u044F\u0442\u0438 Blood");return t}function jl(i,e,t,n,s){if(t.BYTES_PER_ELEMENT*n.length!==s)throw new Error("ABI Blood \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u0435\u0440\u0435\u0441\u043E\u0431\u0435\u0440\u0438\u0442\u0435 \u043C\u043E\u0434\u0443\u043B\u0438.");let r=new t(i.memory.buffer,e,n.length),a={};for(let[o,l]of n.entries())Object.defineProperty(a,l,{get:()=>r[o]});return a}function uh(i,e){try{return JSON.parse(localStorage.getItem("blood."+i))??e}catch{return e}}function Yl(i,e){try{localStorage.setItem("blood."+i,JSON.stringify(e))}catch{}}function _g(i){let e=Zt,t={game:"\u041A\u043E\u043C\u043F\u0438\u043B\u044F\u0442\u043E\u0440 Blood \u0441\u043E\u0431\u0440\u0430\u043B \u0444\u0438\u0437\u0438\u043A\u0443 \u0432 ride.wasm. \u041D\u0430 \u043A\u0430\u0436\u0434\u043E\u043C \u0448\u0430\u0433\u0435 firn_step \u043C\u0435\u043D\u044F\u0435\u0442 \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u0440\u0430\u0439\u0434\u0435\u0440\u0430. \u0422\u0435 \u0436\u0435 \u0444\u0443\u043D\u043A\u0446\u0438\u0438 \u0440\u0435\u043B\u044C\u0435\u0444\u0430 \u0441\u0442\u0440\u043E\u044F\u0442 \u0442\u0440\u0430\u0441\u0441\u0443 \u0432 WebGL.",lab:"\u041D\u0430\u0442\u0438\u0432\u043D\u044B\u0439 \u0441\u0435\u0440\u0432\u0435\u0440 Blood \u0441\u043B\u0443\u0448\u0430\u0435\u0442 \u043F\u043E\u0440\u0442 8787. \u041F\u0430\u043A\u0435\u0442 http \u0440\u0430\u0437\u0431\u0438\u0440\u0430\u0435\u0442 \u0437\u0430\u043F\u0440\u043E\u0441 \u0438 \u043D\u0430\u0445\u043E\u0434\u0438\u0442 \u043C\u0430\u0440\u0448\u0440\u0443\u0442, \u043F\u043E\u0441\u043B\u0435 \u0447\u0435\u0433\u043E Site.handle \u0444\u043E\u0440\u043C\u0438\u0440\u0443\u0435\u0442 \u043E\u0442\u0432\u0435\u0442.",pool:"Blood \u0440\u0430\u0441\u0441\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442 \u0434\u0432\u0438\u0436\u0435\u043D\u0438\u0435 \u0438 \u0441\u0442\u043E\u043B\u043A\u043D\u043E\u0432\u0435\u043D\u0438\u044F \u0447\u0430\u0441\u0442\u0438\u0446, \u0432\u043E\u043B\u043D\u044B, \u043F\u0435\u043D\u0443 \u0438 \u0441\u0442\u043E\u043A \u043F\u043E \u0434\u043E\u0441\u043A\u0430\u043C. WebGL \u0447\u0438\u0442\u0430\u0435\u0442 \u044D\u0442\u0438 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438\u0437 \u043F\u0430\u043C\u044F\u0442\u0438 pool.wasm, \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u0430\u0432\u043B\u0438\u0432\u0430\u0435\u0442 \u043F\u043E\u0432\u0435\u0440\u0445\u043D\u043E\u0441\u0442\u044C \u0441\u0442\u0440\u0443\u0438 \u0438 \u0440\u0430\u0441\u0441\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442 \u0441\u0432\u0435\u0442."},n=document.createElement("button");n.className="ico view-code",qn(n,"code","\u0418\u0441\u0445\u043E\u0434\u043D\u044B\u0439 \u043A\u043E\u0434 Blood"),document.querySelector(".mast .tools").prepend(n);let r=document.createElement("dialog");if(r.className="sources",r.setAttribute("aria-label","\u0418\u0441\u0445\u043E\u0434\u043D\u044B\u0439 \u043A\u043E\u0434 Blood"),r.innerHTML='<div class="source-heading"><div class="eyebrow"><i></i>BLOOD 0.0.26</div><button class="ico"></button></div><p></p><label><select aria-label="\u0424\u0430\u0439\u043B Blood"></select></label><pre tabindex="0"></pre>',po){let u=document.createElement("a");u.href="https://github.com/troyan-dy/blood-playground",u.target="_blank",u.rel="noopener noreferrer",u.textContent="GitHub \u2197",r.querySelector(".source-heading").insertBefore(u,r.querySelector("button"))}let a=r.querySelector("button");qn(a,"close","\u0417\u0430\u043A\u0440\u044B\u0442\u044C \u043A\u043E\u0434"),a.onclick=()=>r.close(),r.querySelector("p").textContent=t[i];let o=r.querySelector("select"),l=r.querySelector("pre");for(let u of Object.keys(e))o.add(new Option(u,u));function c(){let u=document.createDocumentFragment(),d=/\b(pub|priv|fn|let|mut|needs|fails|if|else|while|for|in|return|match|struct|namespace|layer|test|const|provide|assert|true|false|defer|move)\b/,h=/\/\/.*|"(?:[^"\\]|\\.)*"|@\w+|[A-Za-z_]\w*|\d[\d_.]*/g;for(let f of e[o.value].trimEnd().split(/\r?\n/)){let x=document.createElement("span"),y=0;for(let p of f.matchAll(h)){let m=p[0];x.append(f.slice(y,p.index));let M=m.startsWith("//")?"note":m.startsWith('"')?"str":d.test(m)?"key":/^([A-Z@]|[ufi]\d+)/.test(m)?"type":/^\d/.test(m)?"num":"";if(M){let R=document.createElement("span");R.className=M,R.textContent=m,x.append(R)}else x.append(m);y=p.index+m.length}x.append(f.slice(y)+`
`),u.append(x)}l.replaceChildren(u),l.scrollTop=0,l.scrollLeft=0}o.onchange=c,n.onclick=()=>{c(),r.showModal()},r.addEventListener("click",u=>{if(u.target!==r)return;let d=r.getBoundingClientRect();(u.clientX<d.left||u.clientX>d.right||u.clientY<d.top||u.clientY>d.bottom)&&r.close()}),document.body.append(r)}function hh(i,e=jt,t=Yt){let n=i.pool_size(),s=i.pool_cells(),r=i.pool_width(),a=i.pool_deck_size(),o=i.pool_deck_cells(),l=i.pool_deck_width(),c=i.pool_capacity(),u=i.pool_parcel_size()/4,d=i.pool_scratch(),h=Ii(i,4*n),f=Ii(i,i.pool_ball_size()),x=Ii(i,i.pool_jet_size()),y=Ii(i,4*a),p=Ii(i,4*c*u),m=Ii(i,4*d),M=i.memory.buffer,R=jl(i,f,Float32Array,e,i.pool_ball_size()),w=jl(i,x,Float32Array,t,i.pool_jet_size()),E=new Float32Array(M,h,n),S=new Float32Array(M,y,a),g=new Float32Array(M,p,c*u),b=E.subarray(0,s),L=E.subarray(i.pool_aeration(),i.pool_aeration()+s),A=i.pool_ripple_scale(),U=E.subarray(i.pool_ripple(),i.pool_ripple()+A*A*s),O=S.subarray(0,o),N=S.subarray(o,o*2),F=i.pool_deck_tile(),G=i.pool_deck_active(),X=S.subarray(G,G+o/(F*F)),z=0,K=!1,H=0,Q=0;function ce(){E.fill(0),S.fill(0),new Float32Array(M,f,i.pool_ball_size()/4).fill(0),new Float32Array(M,x,i.pool_jet_size()/4).fill(0),z=0,K=!1,H++,Q=0}function xe(re,ye,Re,fe){i.pool_splash(h,n,x,p,c,re,ye,Re,fe)}function Be(re){i.pool_rain(x,p,c,re)}function q(re,ye,Re,fe,ze){z++,i.pool_pour(h,n,f,x,p,c,m,d,y,a,re,ye,Re),w.landed_on_deck&&(K=!0),K&&z%2===0&&(Q=i.pool_drain(y,a,h,n,x),K=Q>0,H++),i.pool_step(h,n,f,fe,ze)}return ce(),{memory:E,heights:b,aeration:L,ripple:U,film:O,wetness:N,parcels:g,stride:u,grid:h,size:n,bp:f,width:r,cells:s,scale:A,boards:l,ball:R,jet:w,tile:F,tiles:X,splash:xe,rain:Be,step:q,reset:ce,get revision(){return H},get retained(){return Q},seepage:()=>i.pool_seepage(y,a)}}var Zl=`
  float sampleField(sampler2D heights,vec2 uv){
    #ifdef MANUAL_BILINEAR
      vec2 resolution=vec2(textureSize(heights,0));
      vec2 cell=uv*resolution-.5;
      vec2 base=floor(cell)+.5;
      vec2 f=fract(cell);
      float a=textureLod(heights,base/resolution,0.).r;
      float b=textureLod(heights,(base+vec2(1.,0.))/resolution,0.).r;
      float c=textureLod(heights,(base+vec2(0.,1.))/resolution,0.).r;
      float d=textureLod(heights,(base+1.)/resolution,0.).r;
      return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
    #else
      return textureLod(heights,uv,0.).r;
    #endif
  }
`,xo=Zl+`
  uniform sampler2D field;
  uniform sampler2D ripple;
  uniform sampler2D aeration;
  uniform float depth;
  uniform float elapsed;
  uniform float breeze;
  uniform vec3 light;
  uniform vec4 sphere;
  const vec2 size=vec2(8.,5.);
  const vec2 atlas=vec2(12.5,9.5);
  const float eta=1./1.333;
  const vec3 extinction=vec3(.513,.175,.094);
  vec2 coords(vec2 p){return p/size+.5;}
  float heightAt(vec2 uv){
    return clamp(sampleField(field,uv)+sampleField(ripple,uv),-.32,.196);
  }
  vec2 slope(sampler2D heights,vec2 uv,float radius){
    vec2 h=radius/vec2(textureSize(heights,0));
    vec2 dx=vec2(h.x,0.),dz=vec2(0.,h.y);
    return vec2(sampleField(heights,uv+dx)-sampleField(heights,uv-dx),
                sampleField(heights,uv+dz)-sampleField(heights,uv-dz))/(2.*h*size);
  }
  // Fine, wind-driven waves below the bulk solver's useful bandwidth.
  // Each component follows the dispersion relation w^2=g|k|+sigma|k|^3/rho.
  vec2 windSlope(vec2 p) {
    if(breeze==0.)return vec2(0.);
    float t=elapsed;
    vec2 g=p+vec2(.073*sin(2.6*p.y+.52*t)+.042*sin(5.1*p.y-1.1*t),.063*cos(2.3*p.x-.36*t)+.027*sin(6.7*p.x+.47*t));
    vec4 a=cos(g.x*vec4(5.1,-3.3,12.3,10.7)+g.y*vec4(1.9,8.4,4.2,-11.6)-t*vec4(7.31,9.41,11.31,12.46));
    vec4 b=cos(g.x*vec4(21.3,-13.1,18.1,2.2)+g.y*vec4(-7.3,17.7,18.9,13.2)-t*vec4(14.89,14.73,16.06,11.47));
    vec4 c=cos(g.x*vec4(31.3,-7.2,42.7,27.5)+g.y*vec4(12.2,35.6,-13.5,-30.8)-t*vec4(18.23,18.97,21.12,20.23));
    vec2 gradient=vec2(
      dot(a,vec4(.023,-.010,.018,.012))+dot(b,vec4(.012,-.008,.009,.002))+dot(c,vec4(.007,-.001,.005,.004)),
      dot(a,vec4(.009,.021,.006,-.013))+dot(b,vec4(-.004,.012,.009,.014))+dot(c,vec4(.003,.007,-.002,-.005)));
    return gradient*min(1.64,1.96*sqrt(breeze));
  }
  vec3 surfaceNormal(vec2 uv,vec3 p){
    vec2 grad=slope(field,uv,1.25)+slope(ripple,uv,.85)+windSlope(p.xz);
    // Thin menisci turn the light at solid contacts, even in a still pool.
    vec2 gap=max(.5*size-abs(p.xz),vec2(0.));
    grad+=.30*sign(p.xz)*exp(-185.*gap);
    if(sphere.w>0.){
      vec3 delta=p-sphere.xyz;
      float line=exp(-185.*abs(length(delta)-sphere.w));
      grad-=.31*delta.xz*line/sphere.w;
    }
    return normalize(vec3(-grad.x,1.,-grad.y));
  }
  // Exact unpolarized dielectric reflectance at the air/water boundary.
  float fresnel(float c){
    float t=sqrt(1.-eta*eta*(1.-c*c));
    vec2 r=vec2(eta*c-t,c-eta*t)/vec2(eta*c+t,c+eta*t);
    return dot(r,r)*.5;
  }
  float poolHit(vec3 origin,vec3 ray,out vec3 normal){
    vec2 walls=(.5*size-sign(ray.xz)*origin.xz)/max(abs(ray.xz),vec2(.00001));
    float bed=(depth+origin.y)/max(.00001,-ray.y);
    normal=vec3(0.,1.,0.);
    if(min(walls.x,walls.y)>=bed)return bed;
    if(walls.x<walls.y){
      normal=vec3(-sign(ray.x),0.,0.);
      return walls.x;
    }
    normal=vec3(0.,0.,-sign(ray.z));
    return walls.y;
  }
  // Unfold each wall outwards onto the matching edge of the tiled floor.
  vec2 tileUV(vec3 hit,vec3 normal){
    return .5+(hit.xz-normal.xz*(hit.y+depth))/atlas;
  }
`,Kl=`
  uniform sampler2D sunField;
  uniform vec2 shadowOrigin;
  float directLight(vec2 intersection){
    vec2 uv=(intersection-shadowOrigin)/vec2(12.,8.);
    float edge=max(abs(uv.x),abs(uv.y));
    if(edge>=.5)return 1.;
    vec2 beam=textureLod(sunField,uv+.5,0.).rg;
    return 1.+(beam.g-beam.r)*(1.-smoothstep(.475,.5,edge));
  }
`,dh=Kl+`
  uniform sampler2D canopy;
  float sunMask(vec3 p){
    vec2 axis=light.xz/light.y;
    vec2 uv=(p.xz-(p.y-.2)*axis)/vec2(14.,10.)+.5;
    return texture2D(canopy,uv).r*directLight(p.xz-p.y*axis);
  }
  float ballVisibility(vec3 p,vec3 direction,float limit){
    if(sphere.w<=0.)return 1.;
    vec3 d=sphere.xyz-p;
    vec3 nearest=d-direction*clamp(dot(d,direction),0.,limit);
    return smoothstep(sphere.w-.014,sphere.w+.014,length(nearest));
  }
  // The ladder posts continue through the interface and intercept the
  // same reflected, refracted and incident rays as the rest of the pool.
  float ladderHit(vec3 origin,vec3 ray,float limit,out vec3 normal){
    normal=vec3(0.,1.,0.);
    float a=dot(ray.xz,ray.xz);
    if(a>.00001){
      for(int i=0;i<2;i++){
        vec2 delta=origin.xz-vec2(3.78,.44+.78*float(i));
        float b=dot(delta,ray.xz);
        float disc=b*b-a*(dot(delta,delta)-.036*.036);
        if(disc>=0.){
          float t=(-b-sqrt(disc))/a;
          float y=origin.y+t*ray.y;
          if(t>0. && t<limit && y>-.84 && y<.55){
            limit=t;
            vec2 n=normalize(delta+ray.xz*t);
            normal=vec3(n.x,0.,n.y);
          }
        }
      }
    }
    if(ray.y<-.00001){
      for(int i=0;i<3;i++){
        float t=(-.15-.295*float(i)-origin.y)/ray.y;
        vec2 diff=origin.xz+ray.xz*t-vec2(3.78,.83);
        if(t>0. && t<limit && abs(diff.x)<.053 && abs(diff.y)<.39){
          limit=t;normal=vec3(0.,1.,0.);
        }
      }
    }
    return limit;
  }
  float sunAtWater(vec3 p){
    vec3 n;
    if(p.x>3.74 && ladderHit(p,light,2.,n)<2.)return 0.;
    vec2 gap=.5*size-abs(p.xz+(.212-p.y)*light.xz/light.y);
    return sunMask(p)*smoothstep(-.012,.012,min(gap.x,gap.y))*ballVisibility(p,light,4.);
  }
  float intersectSphere(vec3 origin,vec3 ray) {
    vec3 rel=origin-sphere.xyz;
    float b=dot(ray,rel);
    float d=b*b-dot(rel,rel)+sphere.w*sphere.w;
    return d<0. ? -1. : -b-sqrt(d);
  }
  // Store the sunward face of the ball in an unused corner of the atlas.
  vec3 waterLight(){return -refract(-light,vec3(0.,1.,0.),eta);}
  vec2 ballUV(vec3 p){
    vec3 L=waterLight();
    vec3 x=normalize(vec3(L.z,0.,-L.x));
    vec3 y=cross(L,x);
    vec3 rel=p-sphere.xyz;
    return .5+(vec2(5.,3.5)+vec2(dot(rel,x),dot(rel,y)))/atlas;
  }
`;function Jl(i){return i.field.value.magFilter===_t?{}:{MANUAL_BILINEAR:1}}function fh(i){let e=new Pn,t=new es(-1,1,1,-1,.1,3),n=128,s=new St(12.5*n,9.5*n,{depthBuffer:!1}),r=new lt({uniforms:{...i,photonsPerMetre:{value:n}},defines:Jl(i),depthTest:!1,depthWrite:!1,transparent:!0,blending:Ti,blendSrc:Dn,blendDst:Dn,blendEquation:rn,vertexShader:xo+dh+`
      uniform float photonsPerMetre;
      varying vec3 energy;
      void main(){
        int width=int(size.x*photonsPerMetre);
        vec2 cell=vec2(gl_VertexID%width,gl_VertexID/width);
        vec2 uv=(cell+.5)/(size*photonsPerMetre);
        vec2 xz=(uv-.5)*size;
        vec3 p=vec3(xz.x,heightAt(uv),xz.y);
        vec3 n=surfaceNormal(uv,p);
        float c=clamp(dot(n,light),0.,1.);
        vec3 ray=refract(-light,n,eta);
        vec3 normal;
        float t=poolHit(p,ray,normal);
        float ball=intersectSphere(p,ray);
        bool onBall=sphere.w>0. && ball>=0. && ball<t;
        if(onBall)t=ball;
        vec3 hit=p+t*ray;
        float flux=sunAtWater(p);
        vec3 post;
        if(max(p.x,hit.x)>3.74 && ladderHit(p,ray,t,post)<t)flux=0.;
        flux*=c/(light.y*n.y)*(1.-fresnel(c));
        flux*=1.-.81*sampleField(aeration,uv);
        // A finite solar disc and unresolved ripples soften distant foci.
        float radius=1.94+t*.00465*photonsPerMetre;
        energy=exp(-extinction*t)*flux*(3./(6.*3.14159265*radius*radius));
        vec2 destination=onBall?ballUV(hit):tileUV(hit,normal);
        gl_Position=vec4(destination*2.-1.,0.,1.);
        gl_PointSize=2.*radius;
      }`,fragmentShader:`
      varying vec3 energy;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float weight=max(0.,1.-dot(p,p));
        gl_FragColor=vec4(energy*weight*weight,0.);
      }`}),a=new zt;a.setDrawRange(0,40*n*n);let o=new Es(a,r);return o.frustumCulled=!1,e.add(o),i.caustics={value:s.texture},l=>{let c=l.getRenderTarget();l.setRenderTarget(s),l.setClearColor(0,0),l.render(e,t),l.setRenderTarget(c)}}var ph=`
  const vec2 mirrorExtent=vec2(14.,10.);
  uniform vec2 mirrorOrigin;
  const float slab=.65;
  vec2 mirrorUV(vec2 p,float k){
    return .5*(p/mirrorExtent+.5+vec2(mod(k,2.),floor(.5*k)));
  }
`;function mh(i,e,t){let n=new Pn,s=new St(2016,1440,{depthBuffer:!1}),r=new lt({uniforms:{...e,skyMap:t.skyMap,canopy:t.canopy},transparent:!0,depthTest:!1,depthWrite:!1,blending:Ti,blendSrc:Dn,blendDst:Dn,blendEquation:rn,vertexShader:ph+`
      attribute vec4 centre;
      attribute vec4 previous;
      uniform float fraction;
      varying vec3 eye;
      varying vec3 tangent;
      varying vec2 offset;
      varying float weight;
      varying vec3 p;
      void main(){
        p=mix(previous.xyz,centre.xyz,fraction);
        float distanceY=max(.001,cameraPosition.y+p.y);
        float scale=cameraPosition.y/distanceY;
        vec2 q=mix(cameraPosition.xz,p.xz,scale)-mirrorOrigin;
        vec2 axis=(cameraPosition.xz-p.xz)/distanceY;
        float aspect=sqrt(1.+dot(axis,axis));
        float radius=centre.w*scale;
        float support=max(.017,radius*2.45);
        eye=vec3(axis.x,-1.,axis.y)/aspect;
        vec2 along=normalize(axis+vec2(.000001,0.));
        tangent=vec3(along.x,length(axis),along.y)/aspect;
        offset=position.xy;
        weight=.59*radius*radius/(support*support);
        vec2 d=(along*offset.x*aspect+vec2(-along.y,along.x)*offset.y)*support;
        float k=clamp(floor((p.y+.14)/slab),0.,3.);
        gl_Position=vec4(mirrorUV(q+d,k)*2.-1.,0.,1.);
        if(previous.w==6.||any(greaterThan(abs(q),.5*mirrorExtent-support*aspect)))gl_Position=vec4(2.,2.,0.,1.);
      }`,fragmentShader:`
      uniform sampler2D skyMap,canopy;
      uniform vec3 light;
      varying vec3 eye;
      varying vec3 tangent;
      varying vec2 offset;
      varying float weight;
      varying vec3 p;
      void main(){
        float z=1.-dot(offset,offset);
        if(z<=0.)discard;
        vec3 n=eye*sqrt(z)+tangent*offset.x+cross(eye,tangent)*offset.y;
        vec3 inside=refract(-eye,n,1./1.333);
        vec3 exitNormal=reflect(n,inside);
        vec3 ray=refract(inside,-exitNormal,1.333);
        vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
        vec3 sky=textureLod(skyMap,clamp(q,vec2(.001),vec2(.999)),2.).rgb;
        vec3 color=mix(vec3(.045,.15,.19),sky*2.6,smoothstep(.0,.25,ray.y));
        float sun=textureLod(canopy,.5+(p.xz-(p.y-.2)*light.xz/light.y)/vec2(14.,10.),1.).r;
        color+=sun*vec3(1.,.98,.93)*5.*pow(max(0.,dot(ray,light)),63.);
        gl_FragColor=vec4(color*.25,1.)*weight*z;
      }`}),a=new vt(i,r);return a.frustumCulled=!1,n.add(a),t.reflectedDrops={value:s.texture},t.hasDrops={value:!1},(o,l,c)=>{t.hasDrops.value=c>0,c&&(o.setRenderTarget(s),o.render(n,l))}}var $l=ph+`
  uniform sampler2D reflectedDrops;
  uniform bool hasDrops;
  vec3 reflectedSpray(vec3 base,vec3 p,vec3 ray,float limit){
    if(!hasDrops || ray.y<.03)return base;
    vec2 slope=ray.xz/ray.y;
    vec2 origin=p.xz-slope*p.y;
    vec2 shift=cameraPosition.xz-origin+cameraPosition.y*slope;
    vec4 lightSum=vec4(0.);
    for(int i=0;i<4;i++){
      float k=float(i);
      float h=slab*(k+.5)-.14;
      vec2 q=origin+shift*(h/(cameraPosition.y+h))-mirrorOrigin;
      if(h<p.y+limit*ray.y && all(lessThan(abs(q),.5*mirrorExtent))){
        lightSum+=textureLod(reflectedDrops,mirrorUV(q,k),0.);
      }
    }
    vec3 color=lightSum.rgb*4./max(lightSum.a,.012);
    return mix(base,color,1.-exp(-lightSum.a*8.));
  }
`,gh=dh+`
  uniform mat3 ballRotation;
  uniform sampler2D skyMap;
  uniform sampler2D stone;
  uniform sampler2D caustics;

  vec3 irradiance(vec2 uv){
    // The filter weights sum to six, undoing the encoding in the light pass.
    vec2 d=1.1/vec2(textureSize(caustics,0));
    vec3 c=texture2D(caustics,uv).rgb*2.;
    c+=texture2D(caustics,uv+d).rgb+texture2D(caustics,uv-d).rgb;
    c+=texture2D(caustics,uv+vec2(d.x,-d.y)).rgb+texture2D(caustics,uv+vec2(-d.x,d.y)).rgb;
    return c;
  }

  vec3 environment(vec3 ray,vec3 p){
    // Project the hemispherical reflection onto the photographed sky.
    // Nearby palms shift a little across the pool, distant clouds much less.
    vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
    vec3 sky=texture2D(skyMap,clamp(q,vec2(.001),vec2(.999)),1.28).rgb;
    float horizon=smoothstep(-.28,.08,ray.y);
    return mix(vec3(.028,.147,.175),sky*vec3(1.52,1.62,1.76),horizon);
  }
  float hash(vec2 p){
    vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  vec3 rubber(vec3 p,vec3 ray){
    vec3 N=normalize(p-sphere.xyz);
    vec3 local=ballRotation*N;
    float phi=atan(local.x,local.z)+.41*local.y;
    float band=fract(phi*.95492966);
    float index=mod(floor(phi*.95492966),6.);
    vec3 color=vec3(.908,.892,.755);
    if(index==0.)color=vec3(.79,.037,.008);
    if(index==2.)color=vec3(.93,.355,.013);
    if(index==4.)color=vec3(.022,.14,.53);
    if(abs(local.y)>.941)color=vec3(.812,.111,.023);
    float seam=min(band,1.-band);
    float seamSlope=cos(band*6.28318)*min(1.,abs(local.y));
    color*=.67+.33*smoothstep(0.,.042,seam);
    vec3 tangent=normalize(cross(transpose(ballRotation)*vec3(0.,1.,0.),N)+vec3(.00001));
    N=normalize(N+tangent*(.068*sin(band*6.28318)+.035*seamSlope));
    float exposure=smoothstep(-.015,.008,p.y-heightAt(coords(p.xz)));
    vec3 direct=max(0.,dot(N,light))*sunMask(p)*vec3(1.05,.97,.84);
    vec3 filtered=max(0.,dot(N,waterLight()))*irradiance(ballUV(p))*vec3(.91,.853,.797);
    vec3 viewSpec=reflect(ray,N);
    float spec=pow(max(0.,dot(viewSpec,light)),240.)*sunMask(p);
    float rim=pow(1.-clamp(dot(N,-ray),0.,1.),4.);
    vec3 ambient=mix(vec3(.033,.179,.221),vec3(.345,.406,.475),smoothstep(-.9,.56,N.y));
    vec3 radiance=color*(ambient*mix(vec3(.44,.67,.78),vec3(1.),exposure)+mix(filtered,direct,exposure));
    radiance+=exposure*(vec3(.81)*spec+environment(viewSpec,p)*(.042+.28*rim));
    return radiance;
  }
`;function xh(i){return new lt({uniforms:i,defines:Jl(i),vertexShader:`
      varying vec3 p;
      void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}
    `,fragmentShader:xo+gh+`
      varying vec3 p;
      void main(){
        if(p.y<heightAt(coords(p.xz)))discard;
        gl_FragColor=vec4(rubber(p,normalize(p-cameraPosition)),1.);
        #include <colorspace_fragment>
      }`})}var vg=`
  vec3 tiles(vec3 hit,vec3 normal){
    bool floorTile=normal.y>.5;
    vec2 st=floorTile?hit.xz:vec2(abs(normal.x)>.5?hit.z:hit.x,hit.y);
    // Large-format limestone under the water, with narrow sanded joints.
    vec2 q=st*vec2(1.6,2.4);
    vec2 dist=abs(fract(q)-.5);
    float variation=hash(floor(q))-.5;
    float border=max(dist.x,dist.y);
    float aa=clamp(.65*fwidth(border),.002,.08);
    float grout=smoothstep(.494-aa,.502+aa,border);
    vec3 marble=textureGrad(stone,st/1.53+variation*.12,dFdx(st)/1.53,dFdy(st)/1.53).rgb;
    vec3 glaze=marble*vec3(.736,.868,1.)*(.95+variation*.112);
    glaze*=1.-grout*.155;
    if(!floorTile){
      glaze*=vec3(.79,.88,.94);
      if(hit.y>-.205&&hit.y<-.137)glaze*=vec3(.28,.44,.55);
    }
    vec2 edge=.5*size-abs(hit.xz);
    float shade=floorTile ? .42+.58*smoothstep(.0,.67,min(edge.x,edge.y)) : .56+.44*smoothstep(0.,.47,hit.y+depth);
    if(sphere.w>0.)shade*=.45+.55*smoothstep(.0,.165,distance(hit,sphere.xyz)-sphere.w);
    vec3 sun=irradiance(tileUV(hit,normal));
    vec3 ambient=vec3(.12,.249,.307)*(.82+.18*shade);
    vec3 solar=sun*vec3(.916,.86,.784);
    return glaze*(ambient+solar)*shade;
  }

  vec3 refracted(vec3 origin,vec3 ray){
    vec3 normal;
    float t=poolHit(origin,ray,normal);
    vec3 p=origin+t*ray;
    vec3 color=tiles(p,normal);
    float ball=intersectSphere(origin,ray);
    if(sphere.w>0. && ball>=0. && ball<t){
      t=ball;p=origin+t*ray;
      color=rubber(p,ray);
    }
    if(max(origin.x,p.x)>3.71){
      vec3 N;
      float ladder=ladderHit(origin,ray,t,N);
      if(ladder<t){
        t=ladder;
        vec3 rail=origin+t*ray;
        vec3 r=reflect(ray,N);
        float highlight=pow(max(0.,dot(r,light)),68.);
        color=mix(vec3(.029,.086,.117),vec3(.57,.74,.79),smoothstep(-.44,.32,r.y))+.6*highlight;
        if(N.y>.9){
          float grip=1.-smoothstep(.028,.038,abs(rail.x-3.78));
          color*=1.-grip*(.68+.11*cos((rail.x-3.78)*290.));
        }
        color*=.58+.42*sunMask(rail);
      }
    }
    vec3 transmission=exp(-extinction*t);
    vec3 scatter=vec3(.012,.158,.205);
    return mix(scatter,color,transmission);
  }
  vec3 reflected(vec3 p,vec3 ray){
    vec2 walls=(.5*size-sign(ray.xz)*p.xz)/max(abs(ray.xz),vec2(.00001));
    float t=min(walls.x,walls.y);
    vec3 sky=environment(ray,p)*2.65;
    vec3 rim=p+ray*t;
    float edge=clamp(.65*fwidth(rim.y),.004,.085);
    if(rim.y<.212+edge){
      vec2 st=vec2(walls.x<walls.y?rim.z:rim.x,rim.y);
      vec3 stoneSide=textureLod(stone,st/1.53,2.).rgb*vec3(.28,.43,.49);
      vec3 wall=mix(vec3(.03,.16,.18),stoneSide,smoothstep(-.14,.04,rim.y));
      sky=mix(wall,sky,smoothstep(.212-edge,.212+edge,rim.y));
    }
    if(rim.y>.212)t=100.;
    if(rim.x>3.74 || p.x>3.74){
      vec3 N;
      float rail=ladderHit(p,ray,t,N);
      if(rail<t){
        t=rail;
        sky=environment(reflect(ray,N),p+ray*t);
      }
    }
    float ball=intersectSphere(p,ray);
    if(ball>0. && ball<t && sphere.w>0.){
      t=ball;sky=rubber(p+ray*ball,ray);
    }
    return reflectedSpray(sky,p,ray,t);
  }
`,yg=`
  float valueNoise(vec2 p){
    vec2 i=floor(p),a=fract(p);
    a*=a*(3.-2.*a);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),a.x),
               mix(hash(i+vec2(0.,1.)),hash(i+1.),a.x),a.y);
  }
  // Only actual entrained air scatters here. The Blood field carries both
  // the wake and the decaying remnants of earlier impacts across the pool.
  vec3 whitewater(vec3 color,vec3 p,vec3 normal,vec3 ray,float sun){
    vec2 uv=coords(p.xz);
    float air=sampleField(aeration,uv);
    // Sample along the refracted sightline to separate the hazy submerged
    // plume from the bright patches bursting on the surface.
    float beneath=sampleField(aeration,coords(p.xz+ray.xz*.115));
    if(air+beneath<.001)return color;
    float deeper=sampleField(aeration,coords(p.xz+ray.xz*.235));
    float haze=1.-exp(-1.16*beneath-.71*deeper);
    sun=min(sun,1.06);
    color=mix(color,vec3(.139,.452,.515)*(.7+.30*sun),haze);
    vec2 flow=p.xz+normal.xz*.057;
    float body=valueNoise(flow*8.+elapsed*vec2(.76,-.85));
    float curl=valueNoise(flow*13.+elapsed*vec2(.43,1.1));
    flow+=.115*(vec2(body,curl)-.5);
    air=mix(air,sampleField(aeration,coords(flow)),.8);
    float lace=valueNoise(flow*34.+vec2(body*1.1+elapsed*.99,-curl));
    float bead=valueNoise(flow*97.+normal.xz+vec2(.92,1.7)*elapsed);
    float clump=body*.25+curl*.20+lace*.31+bead*.24;
    float density=air*(.58+.59*clump)+(clump-.54)*1.78;
    float coverage=smoothstep(.07,.67,density)*smoothstep(.0,.14,air);
    // At active impacts the surface is punctured. In these depressions
    // we see more of the suspended plume between the rafts of bubbles.
    float cavity=smoothstep(.00035,.0021,-sampleField(ripple,uv));
    coverage*=1.-.72*cavity;
    vec3 froth=vec3(.82,.958,1.)*(vec3(.21,.30,.34)+vec3(.55,.48,.42)*sun);
    froth*=.55+.53*bead+.25*lace;
    return mix(color,froth,.83*coverage);
  }
`;function _h(i){return new lt({uniforms:i,defines:Jl(i),side:qt,vertexShader:xo+`
      varying vec3 p;
      void main(){
        vec2 coord=vec2(uv.x,1.-uv.y);
        vec2 xz=(coord-.5)*size;
        p=vec3(xz.x,heightAt(coord),xz.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,fragmentShader:xo+gh+$l+vg+yg+`
      varying vec3 p;
      void main(){
        vec2 uv=coords(p.xz);
        vec3 n=surfaceNormal(uv,p);
        vec3 eye=normalize(cameraPosition-p);
        vec3 ray=refract(-eye,n,eta);
        vec3 bounce=reflect(-eye,n);
        float cosEye=clamp(dot(n,eye),0.,1.);
        vec3 color=mix(refracted(p,ray),reflected(p,bounce),fresnel(cosEye));
        if(sphere.w>0.){
          float gap=abs(length(p-sphere.xyz)-sphere.w);
          color*=.67+.33*smoothstep(.0,.107,gap);
        }
        float sunlight=sunAtWater(p);
        float sun=clamp(dot(bounce,light),0.,1.);
        color+=sunlight*vec3(1.,.978,.92)*(.043*pow(sun,60.)+.212*pow(sun,860.)+1.92*pow(sun,13500.));
        color=whitewater(color,p,n,ray,sunlight);
        // Soft highlight rolloff keeps detail in the brightest sun glitter.
        vec3 hot=max(color-.76,vec3(0.));
        color=min(color,.76)+.24*(1.-exp(-hot/.24));
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`})}var vh=`
  attribute vec4 centre;
  attribute vec4 previous;
  attribute vec4 velocity;
  attribute float neighbours;
  uniform float fraction;
  uniform vec3 light;
  vec3 interpolate(){return mix(previous.xyz,centre.xyz,fraction);}
`,bg=vh+`
  uniform vec2 pixels;
  varying vec2 uvDrop;
  varying vec4 shape;
  varying vec3 motion;
  void main(){
    vec4 eye=viewMatrix*vec4(interpolate(),1.);
    vec3 speed=mat3(viewMatrix)*velocity.xyz;
    vec2 axis=speed.xy+vec2(.0001);
    float projected=length(axis);
    axis/=projected;
    float density=smoothstep(.0,.56,neighbours);
    // An anisotropic reconstruction kernel elongates along the flow. Isolated
    // drops receive only a very short exposure and a subpixel coverage floor.
    float pixelSize=2.*max(.01,-eye.z)/(pixels.y*projectionMatrix[1][1]);
    float physical=centre.w*mix(1.05,1.56,density);
    float radius=max(physical,pixelSize*.80);
    float exposure=previous.w==5. ? .0038 : mix(.001,.00185,density);
    float stretch=1.+min(5.,projected*exposure/radius);
    vec2 across=vec2(-axis.y,axis.x);
    vec2 offset=(axis*position.x*stretch+across*position.y)*radius;
    uvDrop=position.xy;
    shape=vec4(radius,physical/radius,stretch,density);
    motion=vec3(axis,eye.z);
    eye.xy+=offset;
    gl_Position=projectionMatrix*eye;
    if(previous.w==6.)gl_Position=vec4(2.,2.,0.,1.);
  }
`,Sg=`
  varying vec2 uvDrop;
  varying vec4 shape;
  varying vec3 motion;
  uniform mat4 projectionMatrix;
  void main(){
    float rr=dot(uvDrop,uvDrop);
    if(rr>=1.)discard;
    float z=sqrt(1.-rr);
    float coverage=min(1.,shape.y*shape.y*1.6);
    #ifdef THICKNESS
      // Integrate an ellipsoid chord, normalised for the filter footprint
      // and its projected stretch. Optical depth is in units of 16 cm.
      float mass=coverage/(shape.z*pow(mix(1.05,1.56,shape.w),3.));
      gl_FragColor=vec4(2.*shape.x*z*mass/.16,coverage*z*z*z*.58,shape.w*coverage*z*.36,0.);
    #else
      vec2 n=motion.xy*(uvDrop.x/shape.z)+vec2(-motion.y,motion.x)*uvDrop.y;
      vec3 normal=normalize(vec3(n,z));
      float eyeZ=motion.z+shape.x*z;
      float clipZ=eyeZ*projectionMatrix[2][2]+projectionMatrix[3][2];
      gl_FragDepth=.5-.5*clipZ/eyeZ;
      gl_FragColor=vec4(normal.xy*.5+.5,shape.x*40.,coverage);
    #endif
  }
`,Mg=vh+`
  uniform vec2 shadowOrigin;
  varying vec2 offset;
  varying float weight;
  void main(){
    vec3 p=interpolate();
    vec2 xz=p.xz-p.y*light.xz/light.y-shadowOrigin;
    float blur=.005+max(0.,p.y)*.005;
    float r=centre.w;
    float support=r*2.7+blur*1.7;
    vec2 uv=xz/vec2(12.,8.)+.5;
    offset=position.xy;
    weight=r*r/(support*support);
    gl_Position=vec4((uv+position.xy*support/vec2(12.,8.))*2.-1.,0.,1.);
    if(previous.w==6.||any(greaterThan(abs(xz),vec2(5.92,3.92))))gl_Position=vec4(2.,2.,0.,1.);
  }`,wg=`
  varying vec2 offset;
  varying float weight;
  void main(){
    float r2=dot(offset,offset);
    if(r2>1.)discard;
    // Refraction diverts direct light from the core to a wider penumbra.
    float focus=exp(-19.*abs(r2-.52))*(1.-r2);
    gl_FragColor=vec4(1.24*exp(-5.*r2),2.84*focus,0.,0.)*weight;
  }`,Tg=`
  uniform vec3 light,axis;
  uniform vec4 tap;
  uniform vec2 shadowOrigin;
  varying vec2 uvMetric;
  varying vec2 segment;
  void main(){
    vec2 shift=light.xz/light.y;
    vec2 origin=tap.xz-tap.y*shift-shadowOrigin;
    segment=13.29*(axis.xz-axis.y*shift);
    uvMetric=segment*.5+position.xy*(abs(segment)*.5+.2);
    gl_Position=vec4((origin+uvMetric)*2./vec2(12.,8.),0.,1.);
    if(tap.w==0.)gl_Position=vec4(2.,2.,0.,1.);
  }`,Eg=`
  uniform vec4 tap;
  uniform vec3 axis;
  varying vec2 uvMetric,segment;
  void main(){
    float t=clamp(dot(uvMetric,segment)/max(.0001,dot(segment,segment)),0.,1.);
    float r=t<.022 ? .058 : .037;
    float w=.004+.00465*(tap.y+t*axis.y*13.29);
    float d=length(uvMetric-t*segment);
    float shade=(1.-smoothstep(r-w,r+w,d))*min(1.,r/w);
    gl_FragColor=vec4(shade,0.,0.,0.);
  }`,Ag=`
  varying vec2 screenUV;
  uniform sampler2D background,front,depthMap,volume,skyMap,canopy;
  uniform vec2 pixels;
  uniform vec3 light;
  uniform bool oversample;
  uniform mat4 projectionMatrix;
  vec3 sceneAt(vec2 st){
    return sRGBTransferEOTF(textureLod(background,clamp(st,vec2(.001),vec2(.999)),0.)).rgb;
  }
  float viewDistance(float d){
    return projectionMatrix[3][2]/(d*2.-1.+projectionMatrix[2][2]);
  }
  vec2 project(vec3 v){
    return .5-.5*v.xy*vec2(projectionMatrix[0][0],projectionMatrix[1][1])/min(-.01,v.z);
  }
  // Estimate the tangent plane from neighbours near the front surface.
  // Distance rejection protects gaps and occluding contours. The slope of
  // integrated thickness contributes curvature where the silhouette turns.
  vec3 surface(vec2 st,vec3 sphere,float distance,float pixel,float r,vec3 integral){
    float occupancy=smoothstep(.04,.40,integral.b);
    if(occupancy<=0.)return sphere;
    float stride=clamp(.52*r/pixel,1.,4.);
    vec2 slope=vec2(0.),moments=vec2(.001),edge=vec2(0.);
    float weights=.001;
    for(int y=-2;y<=2;y++){
      for(int x=-2;x<=2;x++){
        vec2 o=vec2(float(x),float(y));
        vec2 coord=st+o*stride/pixels;
        float z=viewDistance(textureLod(depthMap,coord,0.).r);
        float dz=(z-distance)/max(.0001,r);
        float w=exp(-.30*dot(o,o));
        float a=w*exp(-.37*dz*dz);
        slope+=o*dz*a;
        moments+=o*o*a;
        edge-=o*textureLod(volume,coord,0.).g*w;
        weights+=w;
      }
    }
    vec2 gradient=slope/moments*(r/(pixel*stride))+edge/weights*2.8;
    vec3 normal=normalize(vec3(gradient,1.));
    return normalize(mix(sphere,normal,occupancy*.90));
  }
  vec3 environment(vec3 ray,vec3 p){
    vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
    vec3 sky=textureLod(skyMap,clamp(q,vec2(.001),vec2(.999)),2.8).rgb;
    float leaves=textureLod(canopy,(p.xz+ray.xz*1.5)/vec2(14.,10.)+.5,1.6).r;
    vec3 land=mix(vec3(.051,.28,.315),vec3(.29,.173,.077),smoothstep(.18,.67,length(p.xz/vec2(8.,5.))));
    vec3 horizon=mix(land,vec3(.019,.046,.048),smoothstep(-.4,.03,ray.y));
    return mix(horizon,sky*mix(.68,2.4,leaves),smoothstep(-.04,.24,ray.y));
  }
  vec4 trace(vec2 st,inout float nearest){
    vec4 particle=textureLod(front,st,0.);
    if(particle.a==0.)return vec4(0.);
    float d=textureLod(depthMap,st,0.).r;
    nearest=min(nearest,d);
    float dist=viewDistance(d);
    vec3 p=vec3((st*2.-1.)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]),-1.)*dist;
    vec3 incident=normalize(p);
    vec3 world=cameraPosition+p*mat3(viewMatrix);
    float pixel=dist*2./(pixels.y*projectionMatrix[1][1]);
    float r=particle.b/40.;
    vec2 xy=particle.rg*2.-1.;
    vec3 ball=normalize(vec3(xy,sqrt(max(.001,1.-dot(xy,xy)))));
    vec3 integral=textureLod(volume,st,0.).rgb;
    vec3 n=surface(st,ball,dist,pixel,r,integral);
    n=normalize(n-incident*max(.0,dot(n,incident)+.03));
    float ndv=clamp(dot(n,-incident),0.,1.);
    float thickness=integral.r*.16;
    vec3 reflected=reflect(incident,n)*mat3(viewMatrix);
    vec3 transmitted=refract(incident,n,1./1.333);
    // Second interface of a curved water layer. A small isolated droplet
    // acts as a spherical lens; connected water is less strongly curved.
    vec3 exitNormal=normalize(n-2.*dot(n,transmitted)*transmitted);
    exitNormal=normalize(mix(exitNormal,transmitted,.41*smoothstep(.009,.051,thickness)));
    vec3 outgoing=refract(transmitted,-exitNormal,1.333);
    vec3 outgoingWorld=outgoing*mat3(viewMatrix);
    float path=clamp((world.y-.05)/max(.13,-outgoingWorld.y),.04,3.8);
    vec2 q=project(p+transmitted*thickness+outgoing*path);
    float onScreen=1.-smoothstep(.42,.497,max(abs(q.x-.5),abs(q.y-.5)));
    vec3 through=mix(environment(outgoingWorld,world),sceneAt(q),onScreen*smoothstep(.0,.23,-outgoing.z));
    float fresnel=.02037+.97963*pow(1.-ndv,5.);
    fresnel=1.-(1.-fresnel)*(1.-fresnel);
    if(dot(outgoing,outgoing)<.01)fresnel=1.;
    vec3 sky=environment(reflected,world);
    vec3 color=mix(through*exp(-vec3(.6,.21,.08)*thickness),sky,fresnel);
    // Sun glitter depends on the reflected and refracted directions,
    // the actual light occluders and the angular footprint of this drop.
    float sun=textureLod(canopy,(world.xz-(world.y-.2)*light.xz/light.y)/vec2(14.,10.)+.5,1.4).r;
    float radiusPixels=r/pixel;
    float exponent=clamp(35.*radiusPixels*radiusPixels,42.,4600.);
    float glint=pow(max(0.,dot(reflected,light)),exponent);
    float focus=pow(max(0.,dot(outgoingWorld,light)),.28*exponent);
    float sparkle=pow(max(0.,dot(reflected,light)),26.);
    color+=sun*vec3(1.,.98,.93)*(.43*sparkle+glint*min(10.,.026*exponent)+2.1*focus);
    float mist=(1.-smoothstep(.35,2.7,radiusPixels))*(1.-smoothstep(.016,.052,thickness));
    color+=sun*mist*vec3(.19,.205,.211)*(.4+.6*ndv);
    vec3 hot=max(color-.80,vec3(0.));
    color=min(color,.80)+.2*(1.-exp(-hot*5.));
    float alpha=max(particle.a,smoothstep(.03,.33,integral.g));
    return vec4(color*alpha,alpha);
  }
  void main(){
    // Supersample the thin refracting layer without rendering the pool
    // or its caustics four times. Average radiance before sRGB conversion.
    float nearest=1.;
    vec4 layer;
    if(oversample){
      vec2 h=.25/pixels;
      layer=trace(screenUV-h,nearest);
      layer+=trace(screenUV+h,nearest);
      layer+=trace(screenUV+vec2(h.x,-h.y),nearest);
      layer+=trace(screenUV+vec2(-h.x,h.y),nearest);
      layer*=.25;
    }else{
      layer=trace(screenUV,nearest);
    }
    if(layer.a<=.001)discard;
    gl_FragDepth=nearest;
    gl_FragColor=vec4(layer.rgb/layer.a,layer.a);
    #include <colorspace_fragment>
  }`;function _o(i,e){let t=new Pn,n=new vt(i,e);return n.frustumCulled=!1,t.add(n),t}function yh(i,e,t){let{parcels:n,stride:s,jet:r}=e;if(s!==16)throw new Error("\u041D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u044E\u0442 \u0440\u0430\u0437\u043C\u0435\u0440\u044B \u0447\u0430\u0441\u0442\u0438\u0446 Blood \u0438 WebGL");let a=new Vs(n,s).setUsage(Rl),o=new xn(2,2),l=new ks;l.index=o.index,l.setAttribute("position",o.attributes.position);for(let[X,z,K]of[["centre",4,0],["previous",4,4],["velocity",4,8],["neighbours",1,13]])l.setAttribute(X,new Ts(a,z,K));let c=new we,u={value:0},d=new St(1,1,{magFilter:st,minFilter:st,depthTexture:new mn(1,1,en)}),h=new St(1,1,{depthBuffer:!1}),f=new St(1536,1024,{depthBuffer:!1});t.sunField={value:f.texture};let x=t.shadowOrigin={value:new we},y=t.mirrorOrigin={value:new we},p={fraction:u,pixels:{value:c},light:t.light,shadowOrigin:x,mirrorOrigin:y},m={transparent:!0,depthTest:!1,depthWrite:!1,blending:Ti,blendSrc:Dn,blendDst:Dn,blendEquation:rn},M={uniforms:p,vertexShader:bg,fragmentShader:Sg},R=_o(l,new lt(M)),w=_o(l,new lt({...M,...m,defines:{THICKNESS:1}})),E=_o(l,new lt({uniforms:p,...m,vertexShader:Mg,fragmentShader:wg})),S={value:new nt},g={value:new I},b=new vt(o,new lt({uniforms:{...p,tap:S,axis:g},...m,vertexShader:Tg,fragmentShader:Eg}));b.frustumCulled=!1,E.add(b);let L=mh(l,p,t),A={value:null},U={value:!1},O=_o(o,new lt({uniforms:{...p,background:A,oversample:U,canopy:t.canopy,skyMap:t.skyMap,front:{value:d.texture},depthMap:{value:d.depthTexture},volume:{value:h.texture}},vertexShader:"varying vec2 screenUV;void main(){screenUV=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}",fragmentShader:Ag,transparent:!0,depthWrite:!1})),N=!0;function F(X,z,K,H){if(!r.active&&!N)return;let Q=i.autoClear;if(i.autoClear=!0,i.setClearColor(0,0),l.instanceCount=r.active,u.value=z,b.visible=K.visible,S.value.set(K.position.x,K.position.y,K.position.z,r.aperture),g.value.copy(H),r.active){let ce=0,xe=0,Be=Math.max(1,Math.floor(r.active/192)),q=Math.ceil(r.active/Be);for(let re=0;re<r.active;re+=Be)ce+=n[re*s],xe+=n[re*s+2];ce/=q,xe/=q,x.value.set(Math.round(ce*128)/128,Math.round(xe*128)/128),y.value.set(Math.round(ce*864/14)*14/864,Math.round(xe*576/10)*10/576),a.clearUpdateRanges(),a.addUpdateRange(0,r.active*s),a.needsUpdate=!0}if(i.setRenderTarget(f),r.active?i.render(E,X):i.clear(),L(i,X,r.active),N=r.active>0,r.active){i.getDrawingBufferSize(c);let ce=A.value;if(!ce||ce.image.width!==c.x||ce.image.height!==c.y){ce?.dispose(),A.value=new As(c.x,c.y),A.value.magFilter=A.value.minFilter=_t,U.value=c.x*c.y<=215e4&&2*Math.max(c.x,c.y)<=i.capabilities.maxTextureSize;let xe=U.value?2:1;d.setSize(c.x*xe,c.y*xe),h.setSize(c.x*xe,c.y*xe)}i.setRenderTarget(d),i.render(R,X),i.setRenderTarget(h),i.render(w,X)}i.setRenderTarget(null),i.autoClear=Q}function G(X){if(!r.active)return;i.copyFramebufferToTexture(A.value);let z=i.autoClear;i.autoClear=!1,i.render(O,X),i.autoClear=z}return{prepare:F,finish:G}}function Ql(i,e,t){let n=new yi(e,t,e.length/t,rs,Wt);return i.extensions.has("OES_texture_float_linear")&&(n.magFilter=n.minFilter=_t),n.needsUpdate=!0,n}function Rg(i,e,t){let{film:n,wetness:s,boards:r,tile:a,tiles:o}=e,l=r/a,c=[[n,"film"],[s,"wetness"]].map(([x,y])=>{let p=Ql(i,x,r);return t[y]={value:p},{src:new yi(x,r,x.length/r,rs,Wt),dst:p}}),u=-1,d=new Mi,h=new Mi,f=new Mi;return()=>{if(u!==e.revision){u=e.revision,h.makeEmpty();for(let x=0;x<o.length;x++){if(!o[x])continue;let y=x%l*a,p=Math.floor(x/l)*a;h.min.x=Math.min(h.min.x,y),h.max.x=Math.max(h.max.x,y+a),h.min.y=Math.min(h.min.y,p),h.max.y=Math.max(h.max.y,p+a)}if(f.copy(h).union(d),d.copy(h),!f.isEmpty())for(let{src:x,dst:y}of c)i.copyTextureToTexture(x,y,f,f.min)}}}function bh(i,e,t,n){let{jet:s}=t,r=Rg(e,t,n),a=yh(e,t,n),o=Cg(n),l=new vt(new Ns(.158,.174,48),new vi({color:15138815,transparent:!0,opacity:.93,depthWrite:!1,side:qt}));l.rotation.x=-Math.PI*.5,l.visible=!1,i.add(o,l);let c=new I,u=new I,d=new I(0,1,0),h=new I,f=new I,x=null,y=!1,p=0;function m(){y=!1,x=null,p=0,t.reset()}function M(b){x=b}function R(b){x=b,y=!0,p=14}function w(){y=!1}function E(){y=!1,p===0&&(x=null)}function S(b,L,A){let U=x&&(y||p>0);p>0&&p--;let O=s.aperture>0;c.set(s.outlet_x,s.outlet_y,s.outlet_z),f.set(-s.axis_x,-s.axis_y,-s.axis_z),t.step(x?.x??0,x?.z??0,U?b:0,L,A),O||(c.set(s.outlet_x,s.outlet_y,s.outlet_z),f.set(-s.axis_x,-s.axis_y,-s.axis_z))}function g(b,L,A){if(r(),o.visible=s.aperture>0,o.visible&&(u.set(s.outlet_x,s.outlet_y,s.outlet_z),o.position.lerpVectors(c,u,b),h.set(-s.axis_x,-s.axis_y,-s.axis_z).lerp(f,1-b).normalize(),o.quaternion.setFromUnitVectors(d,h)),l.visible=!!(L&&x&&!y&&!p),l.visible){let{x:U,z:O,inside:N}=x,F=Math.abs(U)<4.375&&Math.abs(O)<2.875,G=Math.min(.11,s.basin_l/4e4);l.position.set(U,N?G+.043:F?.229:.163,O)}a.prepare(A,b,o,h)}return{jet:s,reset:m,step:S,draw:g,finish:a.finish,aim:M,begin:R,end:w,hide:E}}function Cg(i){let e=new Gn,t=new lt({uniforms:{skyMap:i.skyMap,light:i.light},vertexShader:`
      varying vec3 n,p;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        n=normalize(normalMatrix*normal)*mat3(viewMatrix);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,fragmentShader:`
      uniform sampler2D skyMap;
      uniform vec3 light;
      varying vec3 n,p;
      void main(){
        vec3 r=reflect(normalize(p-cameraPosition),normalize(n));
        vec3 sky=texture2D(skyMap,clamp(.5+.47*r.xz,vec2(.01),vec2(.99)),1.).rgb;
        vec3 metal=mix(vec3(.021,.071,.085),vec3(.69,.76,.73),smoothstep(-.55,-.16,r.y));
        metal=mix(metal,vec3(.009,.022,.035),smoothstep(-.22,.04,r.y));
        metal=mix(metal,sky*1.35+.12,smoothstep(.04,.31,r.y));
        metal+=vec3(1.,.92,.86)*2.*pow(max(0.,dot(r,light)),86.);
        gl_FragColor=vec4(metal,1.);
        #include <colorspace_fragment>
      }`}),n=new lt({uniforms:{skyMap:i.skyMap,light:i.light,canopy:i.canopy},vertexShader:`
      varying vec3 n,p;
      varying vec2 weave;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        n=normalize(normalMatrix*normal)*mat3(viewMatrix);
        weave=vec2(uv.x*31.,position.y*72.);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,fragmentShader:`
      uniform sampler2D skyMap,canopy;
      uniform vec3 light;
      varying vec3 n,p;
      varying vec2 weave;
      void main(){
        vec3 N=normalize(n),eye=normalize(cameraPosition-p);
        vec3 r=reflect(-eye,N);
        float visibility=texture2D(canopy,(p.xz-(p.y-.2)*light.xz/light.y)/vec2(14.,10.)+.5).r;
        vec3 sky=textureLod(skyMap,clamp(.5+.47*r.xz,vec2(.01),vec2(.99)),4.).rgb;
        vec3 environment=mix(vec3(.026,.078,.099),sky,smoothstep(.03,.38,r.y));
        float direct=visibility*max(0.,dot(N,light));
        float fresnel=pow(1.-clamp(dot(N,eye),0.,1.),4.);
        float glint=pow(max(0.,dot(r,light)),63.)*visibility;
        float thread=cos(weave.x*6.283)*cos(weave.y*6.283);
        float grain=thread*(1.-smoothstep(.15,.55,length(fwidth(weave))));
        vec3 c=vec3(.014,.025,.031)*(.55+direct*1.6)*(1.+grain*.18)
          +environment*(.031+.36*fresnel)+.3*glint;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`}),s=new vi({color:5235665});function r(a,o,l,c,u){let d=new vt(new Si(a,o,l,48),u);d.position.y=c,e.add(d)}return r(.051,.057,.127,.063,t),r(.052,.052,.004,-.001,n),r(.059,.059,.018,.012,t),r(.055,.055,.013,.087,n),r(.061,.056,.086,.16,n),r(.062,.062,.015,.187,s),r(.041,.06,.09,.246,t),r(.035,.038,13,6.79,n),e.visible=!1,e}var vo=class{tick=0;fraction=0;previous=null;bucket=null;frames=0;fps=null;sampleTick=0;speed=null;stepMs=0;advance(e,t){let n=this.previous===null?0:Math.min(100,Math.max(0,e-this.previous));this.previous=e;let s=Math.max(1,Math.floor(18/Math.max(.05,this.stepMs)));this.fraction+=Math.min(s,n*180*t/1e3);let r=Math.floor(this.fraction+1e-10);return this.fraction=Math.max(0,this.fraction-r),this.tick+=r,r}measured(e,t){if(!e)return;let n=t/e,s=n>this.stepMs?.32:.12;this.stepMs+=s*(n-this.stepMs)}rendered(e){if(this.bucket===null){this.bucket=e,this.sampleTick=this.tick;return}this.frames++;let t=e-this.bucket;t>=600&&(this.fps=Math.round(1e3*this.frames/t),this.speed=(this.tick-this.sampleTick)*1e3/(180*t),this.sampleTick=this.tick,this.bucket=e,this.frames=0)}suspend(){this.previous=null,this.bucket=null,this.frames=0,this.fps=0,this.speed=null,this.stepMs=0}};function Sh(i,e,t=0){if(i.direction.y>=-1e-6)return null;let n=l=>i.at((l-i.origin.y)/i.direction.y,e),s=()=>Math.abs(e.x)<4&&Math.abs(e.z)<2.5,r=()=>Math.abs(e.x)>=4.375||Math.abs(e.z)>=2.875,a=l=>({x:e.x,z:e.z,inside:l});if(n(.212),!s()&&!r()||(n(.147),r()))return a(!1);if(n(t),s())return a(!0);let o=Math.max(Math.abs(e.x)/4,Math.abs(e.z)/2.5);return e.set(e.x/o*1.001,.212,e.z/o*1.001),a(!1)}var nr=new I;function an(i,e,t,n,s,r){let a=2*Math.PI*s/4,o=Math.max(r-2*s,0),l=Math.PI/4;nr.copy(e),nr[n]=0,nr.normalize();let c=.5*a/(a+o),u=1-nr.angleTo(i)/l;return Math.sign(nr[t])===1?u*c:o/(a+o)+c+c*(1-u)}var ir=class i extends gn{constructor(e=1,t=1,n=1,s=2,r=.1){let a=s*2+1;if(r=Math.min(e/2,t/2,n/2,r),super(1,1,1,a,a,a),this.type="RoundedBoxGeometry",this.parameters={width:e,height:t,depth:n,segments:s,radius:r},a===1)return;let o=this.toNonIndexed();this.index=null,this.attributes.position=o.attributes.position,this.attributes.normal=o.attributes.normal,this.attributes.uv=o.attributes.uv;let l=new I,c=new I,u=new I(e,t,n).divideScalar(2).subScalar(r),d=this.attributes.position.array,h=this.attributes.normal.array,f=this.attributes.uv.array,x=d.length/6,y=new I,p=.5/a;for(let m=0,M=0;m<d.length;m+=3,M+=2)switch(l.fromArray(d,m),c.copy(l),c.x-=Math.sign(c.x)*p,c.y-=Math.sign(c.y)*p,c.z-=Math.sign(c.z)*p,c.normalize(),d[m+0]=u.x*Math.sign(l.x)+c.x*r,d[m+1]=u.y*Math.sign(l.y)+c.y*r,d[m+2]=u.z*Math.sign(l.z)+c.z*r,h[m+0]=c.x,h[m+1]=c.y,h[m+2]=c.z,Math.floor(m/x)){case 0:y.set(1,0,0),f[M+0]=an(y,c,"z","y",r,n),f[M+1]=1-an(y,c,"y","z",r,t);break;case 1:y.set(-1,0,0),f[M+0]=1-an(y,c,"z","y",r,n),f[M+1]=1-an(y,c,"y","z",r,t);break;case 2:y.set(0,1,0),f[M+0]=1-an(y,c,"x","z",r,e),f[M+1]=an(y,c,"z","x",r,n);break;case 3:y.set(0,-1,0),f[M+0]=1-an(y,c,"x","z",r,e),f[M+1]=1-an(y,c,"z","x",r,n);break;case 4:y.set(0,0,1),f[M+0]=1-an(y,c,"x","y",r,e),f[M+1]=1-an(y,c,"y","x",r,t);break;case 5:y.set(0,0,-1),f[M+0]=an(y,c,"x","y",r,e),f[M+1]=1-an(y,c,"y","x",r,t);break}}static fromJSON(e){return new i(e.width,e.height,e.depth,e.segments,e.radius)}};function wh(){let i=document.createElement("canvas");i.width=2048,i.height=1464;let e=i.getContext("2d");e.fillStyle="white",e.fillRect(0,0,i.width,i.height);let t=mo(731);function n(o,l,c,u){e.save(),e.translate(o,l),e.rotate(c),e.scale(u,u),e.strokeStyle="#141414",e.fillStyle="#151515",e.lineWidth=.009,e.beginPath(),e.moveTo(0,0),e.quadraticCurveTo(.47,-.063,1,.177),e.stroke();for(let d=0;d<50;d++){let h=.09+(d+t())*.0167,f=.208*Math.pow(Math.sin(Math.PI*h),.7),x=.303*h*h-.126*h;for(let y of[-1,1]){let p=(.67+t()*.45)*f*y,m=.009+t()*.008;e.beginPath(),e.moveTo(h,x),e.quadraticCurveTo(h+.071,x+p*.47,h+.111+t()*.102,x+p+h*.14),e.quadraticCurveTo(h+.091+m,x+p*.5,h+m,x+.002),e.fill()}}e.restore()}for(let[o,l,c,u]of[[85,1400,-.4,760],[1874,163,2.5,815],[-77,258,.5,710],[1920,1210,3.54,381]])for(let d=0;d<7;d++)n(o,l,c+(d-3)*.51+t()*.18,u*(.65+.54*t()));let s=document.createElement("canvas");s.width=i.width,s.height=i.height;let r=s.getContext("2d");r.filter="blur(3px)",r.drawImage(i,0,0);let a=new Cs(s);return a.anisotropy=4,a}var Th=Zl+`
  uniform sampler2D film;
  uniform float kind;
  const vec2 extent=vec2(50.,40.);
  vec2 materialUV(vec2 world,vec2 offset){
    vec2 halfCell=.5*extent/vec2(textureSize(film,0));
    vec2 outer=vec2(4.375,2.875);
    vec2 lip=kind==0.?outer:vec2(4.,2.5);
    vec2 a=abs(world+offset);
    if(kind==1.)a=min(a,outer-halfCell);
    a=max(a,(lip+halfCell)*step(lip,abs(world)));
    return .5+sign(world+offset)*a/extent;
  }
`,Ig=Th+$l+Kl+`
  varying vec3 p;
  varying vec3 n;
  uniform sampler2D canopy;
  uniform sampler2D skyMap;
  uniform sampler2D teak;
  uniform sampler2D stone;
  uniform sampler2D wetness;
  uniform float elapsed;
  uniform vec3 light;
  const float eta=1./1.333;
  float hash(vec2 p){return fract(sin(dot(mod(p,163.),vec2(13.71,37.13)))*46357.85);}
  float noise(vec2 p){
    vec2 i=floor(p),a=fract(p);a*=a*(3.-2.*a);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),a.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),a.x),a.y);
  }
  float sunlight(){
    vec2 axis=light.xz/light.y;
    float shade=texture2D(canopy,(p.xz-(p.y-.2)*axis)/vec2(14.,10.)+.5).r;
    return shade*directLight(p.xz-p.y*axis);
  }
  vec3 reflectedSky(vec3 ray){
    vec2 q=.5+.485*ray.xz/(.78+max(ray.y,0.)*.29)+p.xz*.014;
    vec3 sky=texture2D(skyMap,clamp(q,vec2(.001),vec2(.999)),.8).rgb;
    vec2 leaf=(p.xz+ray.xz*(2.1/max(.25,ray.y)))/vec2(14.,10.)+.5;
    float opening=texture2D(canopy,leaf,1.4).r;
    vec3 dome=mix(vec3(.026,.066,.059),sky*vec3(3.2,3.8,4.35),opening);
    return mix(vec3(.04,.087,.11),dome,smoothstep(-.15,.22,ray.y));
  }
  float fresnel(float c){
    float t=sqrt(1.-eta*eta*(1.-c*c));
    vec2 r=vec2(eta*c-t,c-eta*t)/vec2(eta*c+t,c+eta*t);
    return dot(r,r)*.5;
  }
  // Slope from the transported sheet, plus short capillary ripples where
  // its curvature changes rapidly. There is no cursor or nozzle coordinate.
  vec3 sheetNormal(vec2 uv,float h,float rim){
    vec2 d=1./vec2(textureSize(film,0));
    vec2 dx=vec2(d.x,0.),dz=vec2(0.,d.y);
    vec4 around=vec4(sampleField(film,uv+dx),sampleField(film,uv-dx),
                     sampleField(film,uv+dz),sampleField(film,uv-dz));
    vec2 slope=(around.xz-around.yw)/(2.*d*extent);
    float bend=abs(4.*h-dot(around,vec4(1.)));
    float broken=smoothstep(.00043,.0052,bend);
    vec2 warp=vec2(noise(p.xz*8.14+elapsed*.31),noise(p.xz*10.1-elapsed*.29));
    vec2 q=p.xz+.093*(warp-.5);
    vec4 phase=cos(q.x*vec4(87.,-50.,117.,167.)+q.y*vec4(37.,109.,-130.,70.)
      -elapsed*vec4(19.2,22.7,32.4,34.8));
    vec2 glints=vec2(dot(phase,vec4(.84,-.36,.41,.38)),dot(phase,vec4(.36,.78,-.46,.16)));
    slope+=glints*(.012+.073*broken)*smoothstep(.00012,.003,h);
    // Surface tension curves the thin leading edge into a meniscus.
    slope+=rim*.24*slope/max(.0008,length(slope));
    return normalize(vec3(-slope.x,1.,-slope.y));
  }
  vec3 albedo(vec2 uv,vec2 edge){
    float rim=max(edge.x,edge.y);
    vec3 paint;
    if(kind==0.){
      // Change the offset row by row to break up repeated wood grain.
      vec2 tex=vec2(uv.x/3.8,uv.y/2.42);
      float row=floor(tex.y*16.);
      vec2 offset=vec2(hash(vec2(row,3.737))*2.,0.);
      vec3 wood=textureGrad(teak,tex+offset,dFdx(tex),dFdy(tex)).rgb;
      float sunBleach=noise(uv*.57)*.25+.045;
      paint=mix(wood,vec3(dot(wood,vec3(.31,.53,.16))),sunBleach);
      paint*=1.08+noise(uv*1.52)*.1;
      paint*=.48+.52*smoothstep(.374,.483,rim);
    }else{
      vec2 q=uv*1.6;
      float coord=edge.x>edge.y?q.y:q.x;
      float joint=abs(fract(coord+.5)-.5);
      float aa=max(.004,.56*fwidth(coord));
      paint=textureGrad(stone,uv/1.53+hash(vec2(floor(coord+.5),9.2))*.25,dFdx(uv)/1.53,dFdy(uv)/1.53).rgb;
      paint*=1.-.53*smoothstep(.491-aa,.503+aa,joint);
      paint*=.65+.35*smoothstep(.0,.09,p.y+.01);
      if(kind==2. || n.y<.55){
        vec2 st=vec2(edge.x>edge.y?p.z:p.x,p.y);
        paint=texture2D(stone,st/1.53).rgb;
        paint*=kind==2.?vec3(.5,.79,.87):vec3(.92);
      }
    }
    return paint;
  }
  void main(){
    vec2 edge=abs(p.xz)-vec2(4.,2.5);
    vec3 eye=normalize(cameraPosition-p);
    float shade=sunlight();
    bool top=kind!=2. && n.y>.55;
    vec2 filmUV=top?materialUV(p.xz,vec2(0.)):p.xz/extent+.5;
    float h=sampleField(film,filmUV);
    float stain=sampleField(wetness,filmUV);
    if(top && h<.001 && stain>0.){
      // Only the contact line follows sub-cell channels in the wood grain.
      vec2 grain=vec2(noise(p.xz*vec2(8.,56.)),noise(p.xz*vec2(14.,42.)))-.5;
      filmUV=materialUV(p.xz,grain*vec2(.036,.015)*(1.-smoothstep(.00024,.001,h)));
      h=sampleField(film,filmUV);
      stain=sampleField(wetness,filmUV);
    }
    float coverage=0.,lip=0.;
    vec3 normal=normalize(n);
    vec2 sampleAt=p.xz;
    if(top && h>.00001){
      // Resolve an uneven contact line below the 4.17 cm simulation grid.
      float grain=noise(p.xz*vec2(21.,79.))*.47+noise(p.xz*vec2(9.,32.))*.53;
      float threshold=(.000032+.00026*grain)*(kind==0.?1.:.56);
      coverage=smoothstep(.36,1.23,h/threshold);
      lip=coverage*(1.-smoothstep(1.,2.8,h/threshold));
      normal=sheetNormal(filmUV,h,lip);
      vec3 through=refract(-eye,normal,eta);
      sampleAt+=through.xz*h/max(.28,-through.y);
    }
    vec3 paint=albedo(sampleAt,edge);
    vec3 c=paint*(vec3(.174,.236,.319)+1.08*max(0.,dot(n,light))*shade*vec3(1.,.936,.82));
    vec2 lamp=vec2(.17,.61);
    for(int i=0;i<2;i++){
      vec2 end=vec2(4.327,.44+float(i)*.78);
      float d=distance(end,p.xz);
      c*=.64+.36*smoothstep(.069,.145,d);
      float projection=clamp(dot(p.xz-end,lamp)/dot(lamp,lamp),0.,1.);
      c*=.68+.32*smoothstep(.018,.056,length(p.xz-end-projection*lamp));
    }
    if(top){
      // Damp fibres remain dark after the free surface has flowed away.
      vec3 absorption=kind==0.?vec3(.37,.32,.28):vec3(.62,.67,.72);
      c*=mix(vec3(1.),absorption,max(coverage,smoothstep(.17,.95,stain)));
      if(coverage>0.){
        vec3 reflection=reflect(-eye,normal);
        float f=fresnel(clamp(dot(normal,eye),0.,1.));
        vec3 sky=reflectedSpray(reflectedSky(reflection),p,reflection,100.);
        vec3 water=mix(c,sky,f);
        float alignment=max(0.,dot(reflection,light));
        float glitter=.12*pow(alignment,99.)+.84*pow(alignment,1310.)+2.6*pow(alignment,6400.);
        water+=vec3(1.,.96,.89)*glitter*shade;
        c=mix(c,water,coverage);
      }
    }else if(kind!=0. && max(edge.x,edge.y)<.05){
      // Spilling over the inner lip, the same film continues down the wall.
      vec2 axis=edge.x>edge.y?vec2(sign(p.x),0.):vec2(0.,sign(p.z));
      float side=edge.x>edge.y?p.z:p.x;
      float runoff=sampleField(film,filmUV+axis*.021/extent);
      float flow=smoothstep(.00012,.0019,runoff);
      if(flow>0.){
        vec2 r=vec2(side*82.,(p.y+elapsed*1.47)*14.);
        float streak=noise(r);
        vec3 curtain=normalize(n+vec3(.12,.22,.07)*(streak-.5));
        vec3 ray=reflect(-eye,curtain);
        vec3 wet=mix(c*.56,reflectedSky(ray),.04+.19*streak);
        c=mix(c,wet,flow*smoothstep(.09,.6,streak));
      }
    }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }
`,Mh=Th+`
  varying vec3 p;
  varying vec3 n;
  void main(){
    p=(modelMatrix*vec4(position,1.)).xyz;
    n=normalize(mat3(modelMatrix)*normal);
    #ifdef WOOD
      // The centre of the terrace is tessellated at the solver's spacing.
      vec2 limit=vec2(8.,6.5)-abs(p.xz);
      float taper=smoothstep(.0,.12,min(limit.x,limit.y));
      p.y+=min(.061,sampleField(film,materialUV(p.xz,vec2(0.))))*taper;
    #endif
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;function Eh(i,e){let t=e.film.value.magFilter===_t?{}:{MANUAL_BILINEAR:1},n=[0,1,2].map(u=>new lt({uniforms:{...e,kind:{value:u}},defines:u===0?{...t,WOOD:1}:t,vertexShader:Mh,fragmentShader:Ig}));function s(u,d,h,f,x){let y=new vt(u,d);y.position.set(h,f,x),i.add(y)}function r(u,d,h,f,x=0){let y=new xn(h,f,x*h||1,x*f||1);s(y.rotateX(-Math.PI/2),n[0],u,.147,d)}for(let u of[-1,1])r(0,u*13.25,50,13.5),r(u*16.5,0,17,13),r(0,u*4.6875,16,3.625,24),r(u*6.1875,0,3.625,5.75,24),s(new ir(8.76,.109,.385,2,.014),n[1],0,.157,u*2.687),s(new ir(.385,.109,5,2,.014),n[1],u*4.187,.157,0),s(new gn(8,.59,.12),n[2],0,-.15,u*2.56),s(new gn(.12,.59,5.25),n[2],u*4.06,-.15,0);let a=new lt({uniforms:{skyMap:e.skyMap},vertexShader:Mh,fragmentShader:`varying vec3 p;varying vec3 n;uniform sampler2D skyMap;
      void main(){
        vec3 r=reflect(normalize(p-cameraPosition),normalize(n));
        float a=smoothstep(-.25,.04,r.y);
        vec3 reflected=mix(vec3(.08,.27,.31),vec3(.81,.7,.52),a);
        reflected=mix(reflected,vec3(.008,.022,.04),smoothstep(.0,.08,r.y));
        vec3 sky=texture2D(skyMap,clamp(.5+.49*r.xz,vec2(.002),vec2(.998))).rgb;
        reflected=mix(reflected,sky*1.2+.034,smoothstep(.12,.29,r.y));
        float spec=pow(max(0.,dot(r,normalize(vec3(-.25,1.,-.6)))),30.);
        gl_FragColor=vec4(reflected*.91+spec,1.);
        #include <colorspace_fragment>
      }`}),o=(u,d)=>new I(u,d,0),l=new $i([o(3.78,-.34),o(3.78,.53),o(3.81,.73),o(3.99,.89),o(4.17,.89),o(4.31,.76),o(4.33,.2)]),c=new zs(l,48,.036,16,!1);for(let u of[.44,1.22])s(c,a,0,0,u),s(new Si(.076,.097,.04,36),a,4.329,.229,u)}oh("pool");async function Pg(){let i=new Os,e=["sky","teak","limestone"].map(async j=>{let $=await i.loadAsync(go("/assets/"+j+".png"));return $.colorSpace=Vt,j!=="sky"&&($.wrapS=$.wrapT=ji),$.anisotropy=4,$}),t=document.documentElement.dataset.aquaVersion,n=t?"/pool.wasm?v="+encodeURIComponent(t):"/pool.wasm",[s,r,a,o]=await Promise.all([ch(n),...e]),l=hh(s),{grid:c,size:u,bp:d,ball:h,width:f,cells:x,heights:y,aeration:p,ripple:m,scale:M}=l,R=x/f,w=mo(245761),E=Se("scene"),S=new uo({canvas:E,antialias:!0,powerPreference:"high-performance"}),g=new Pn,b=new Gt(42,1,.05,110),L=[[y,f],[m,f*M],[p,f]].map(([j,$])=>{let te=new Float32Array(j.length),Me=new Float32Array(j.length);return{data:j,previous:te,display:Me,map:Ql(S,Me,$)}}),A={field:{value:L[0].map},ripple:{value:L[1].map},aeration:{value:L[2].map},light:{value:new I(-.44,1,-.6).normalize()},depth:{value:1.4},sphere:{value:new nt},ballRotation:{value:new Oe},canopy:{value:wh()},skyMap:{value:r},teak:{value:a},stone:{value:o},breeze:{value:0},elapsed:{value:0}},U=bh(g,S,l,A),O=fh(A),N=new vt(new xn(8,5,f*M,R*M),_h(A));N.frustumCulled=!1,g.add(N);let F=new vt(new Us(1,48,32),xh(A));g.add(F),Eh(g,A);let G=!1,X=!1,z=null,K=0,H=!0,Q=!1,ce=18,xe=Se("instruction").textContent;function Be(j){Q=j,Se("pour").setAttribute("aria-pressed",String(j)),Se("instruction").textContent=j?"\u041D\u0430\u0436\u043C\u0438\u0442\u0435 \u0438 \u0432\u0435\u0434\u0438\u0442\u0435 \u043F\u043E \u0432\u043E\u0434\u0435 \u0438\u043B\u0438 \u0434\u043E\u0441\u043A\u0430\u043C. \u041B\u0443\u043F\u0430 \u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442 \u043C\u0435\u0441\u0442\u043E \u0443\u0434\u0430\u0440\u0430":xe,Se("instruction").style.opacity=1,Se("poured").hidden=!j,j||U.hide(),H=!0}let q=new vo,re=Se("timeScale"),ye=Se("fps"),Re=document.querySelector(".sources"),fe=new I,ze=new I,ut=new Xt,Ie=new Xt,Ye=new I,tt=new Xt,Ge=new ot,mt=0,it,It,Je,Et,ft,Rt=uh("pool.rate",Number(re.defaultValue));typeof Rt=="number"&&Number.isFinite(Rt)&&(re.value=String(bn(Rt,.1,2)));function Ot(){ft=Number(re.value);let j=ft.toLocaleString("ru-RU",{maximumFractionDigits:2})+"\xD7";Se("rateVal").textContent=j,re.setAttribute("aria-valuetext",j)}re.oninput=Ot,re.onchange=()=>Yl("pool.rate",ft);let gt=new I,D=new I,Pt=new I,Qe=new I(.08,.27,2.38),ke=1;Se("fineGrid").textContent=f*M+" \xD7 "+R*M;function ue(j){j&&Qe.set(bn(j.x,-12,12),j.inside?.21:.35,bn(j.z,-9,9))}function xt(j){ke=j,ke===1&&D.set(0,0,0);let $=ke>1,te=Se("detail");String($)!==te.getAttribute("aria-pressed")&&(te.setAttribute("aria-pressed",String($)),qn(te,$?"zoomOut":"zoomIn",$?"\u041E\u0431\u0449\u0438\u0439 \u043F\u043B\u0430\u043D (Z)":"\u041F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u044C \u043C\u0435\u0441\u0442\u043E \u0443\u0434\u0430\u0440\u0430 (Z)")),De()}function Pe(){D.copy(Qe),xt(ke===1?4.7:1),z||U.hide()}function De(){let j=innerWidth/innerHeight<.96,$=Math.max(1,(j?.55:1.47)/b.aspect);j?(K===0&&gt.set(8.62,9.12,.93),K===1&&gt.set(.002,11.4,.001),K===2&&gt.set(5.5,3.8,1.31),b.up.set(-1,0,0)):(K===0&&gt.set(2.62,8.43,6.84),K===1&&gt.set(0,9.71,.001),K===2&&gt.set(2.36,3.21,5.08),b.up.set(0,1,0)),K===0&&ke>1&&(j?Pt.set(9.71,7.02,2.05):Pt.set(5.15,5.63,7.18),gt.lerp(Pt,Math.min(1,(ke-1)/2.8))),K===2&&gt.multiplyScalar(1+.59*Math.min(1,(ke-1)/2.8)),gt.multiplyScalar($/ke),b.position.copy(gt).add(D),b.lookAt(D),b.updateMatrixWorld(),H=!0}function T(){b.aspect=innerWidth/innerHeight,b.updateProjectionMatrix(),De(),S.setPixelRatio(Math.min(window.devicePixelRatio,1.8,Math.sqrt(334e4/(innerWidth*innerHeight)))),S.setSize(innerWidth,innerHeight,!1)}function _(){it=Number(Se("depth").value),It=Number(Se("damping").value),Je=Number(Se("breeze").value)/100,Et=Number(Se("density").value)/1e3,A.depth.value=it,A.breeze.value=Je,ce=Number(Se("flow").value),Se("flowVal").textContent=ce+" \u043B/\u0441",Se("depthVal").textContent=it.toFixed(2)+" \u043C",Se("dampingVal").textContent=It.toFixed(2)+" \u0441\u207B\xB9",Se("breezeVal").textContent=Math.round(100*Je)+" %",Se("densityVal").textContent=Math.round(Et*1e3)+" \u043A\u0433/\u043C\xB3",Ot(),H=!0}function B(){for(let j of L)j.previous.set(j.data);fe.set(h.x,h.y,h.z),Ie.copy(ut)}function ie(j){let $=ke>1?bn(D.x,-3.65,3.65):w()*3.3-1.6,te=ke>1?bn(D.z,-2.15,2.15):w()*1.7-.85;j&&(ue({x:$,z:te,inside:!0}),ke>1&&(D.copy(Qe),De())),s.pool_drop(c,u,d,$,te,j),B(),H=!0,Se("removeBall").textContent=j?"\u0423\u0431\u0440\u0430\u0442\u044C \u043C\u044F\u0447":"\u0412\u0435\u0440\u043D\u0443\u0442\u044C \u043C\u044F\u0447",oe(!1)}function ee(j,$,te,Me){s.pool_poke(c,u,j,$,te,Me)}function he(){if(mt++,G&&l.rain(Je),Je>0&&mt%15===0){let $=.32+.27*w();s.pool_gust(c,u,7.96*w()-3.98,4.96*w()-2.48,$,Je*(.043+w()*.064))}z&&!z.stream&&(z.ball?s.pool_pull(d,z.x,z.z):mt%12===0&&ee(z.x,z.z,.295,.073)),U.step(ce,it,It),Ye.set(h.spin_x,0,h.spin_z);let j=Ye.length();j>1e-6&&(tt.setFromAxisAngle(Ye.divideScalar(j),j/180),ut.premultiply(tt).normalize())}function oe(j){X=j,X&&(q.suspend(),ye.textContent="0"),qn(Se("freeze"),X?"play":"pause",X?"\u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C":"\u041F\u0430\u0443\u0437\u0430"),Se("pauseNote").hidden=!X}function J(j=!1){q.suspend(),q.fraction=0,q.tick=0,j||(re.value=re.defaultValue,Yl("pool.rate",Number(re.value)),Qe.set(.08,.27,2.38),xt(1)),ut.setFromAxisAngle(Ye.set(0,1,0),2.1);for(let $ of document.querySelectorAll("#settings input"))$.value=$.defaultValue;_(),G=!1,mt=0,z=null,U.reset(),Be(!1),Se("poolLitres").textContent=Se("deckLitres").textContent="0 \u043B",Se("instruction").style.opacity=1,Se("rain").setAttribute("aria-pressed","false"),Se("removeBall").textContent="\u0423\u0431\u0440\u0430\u0442\u044C \u043C\u044F\u0447",oe(!1);for(let $=0;$<370;$++)he();s.pool_drop(c,u,d,1.27,-.49,Et);for(let $=0;$<151;$++)he();ee(-1.28,.44,.405,.105),B()}let Z=new Gs,ae=new I,be=new we,C=new ti,Y=new I;function ne(j){be.set(2*j.clientX/innerWidth-1,1-2*j.clientY/innerHeight),Z.setFromCamera(be,b);let $=U.jet,te=($.basin_l-$.overflow_l-$.spill_l-$.loft_l)/4e4;return Sh(Z.ray,ae,te)}function le(j){let $=ne(j);if(!$)return null;let{inside:te}=$,Me=Z.ray.direction;Y.set(Me.x*.7502,0,Me.z*.7502),Y.y=-Math.sqrt(1-Y.lengthSq()),C.set(ae,Y);let je=te&&h.y<ae.y?C:Z.ray,rt=h.radius>0&&je.distanceToPoint(F.position)<h.radius*1.35;if(rt||z?.ball){let Sn=(h.y-ae.y)/je.direction.y;return{x:ae.x+Sn*je.direction.x,z:ae.z+Sn*je.direction.z,ball:rt,inside:te}}return{x:ae.x,z:ae.z,ball:!1,inside:te}}E.addEventListener("wheel",j=>{if(j.ctrlKey||!j.deltaY||!ne(j))return;j.preventDefault();let te=j.deltaMode===0?.0015:.045,Me=bn(ke*Math.exp(-j.deltaY*te),1,7.5);if(Me<1.025&&(Me=1),xt(Me),Me>1){Z.setFromCamera(be,b);let je=(ae.y-b.position.y)/Z.ray.direction.y;D.x=bn(D.x+ae.x-b.position.x-je*Z.ray.direction.x,-12,12),D.z=bn(D.z+ae.z-b.position.z-je*Z.ray.direction.z,-9,9),De()}!z&&(Q||j.shiftKey)&&U.aim(ne(j))},{passive:!1}),E.onpointerdown=j=>{if(z||j.button!==0)return;if(Q||j.shiftKey){let te=ne(j);if(!te)return;E.setPointerCapture(j.pointerId),z={id:j.pointerId,stream:!0},ue(te),U.begin(te),Se("instruction").style.opacity=0,oe(!1);return}let $=le(j);!$||!$.inside&&!$.ball||z||(E.setPointerCapture(j.pointerId),z={...$,id:j.pointerId},ue($),z.ball||l.splash($.x,$.z,.345,.175),Se("instruction").style.opacity=0,oe(!1))},E.onpointermove=j=>{if(z&&z.id!==j.pointerId)return;if(z?.stream||!z&&(Q||j.shiftKey)){E.style.cursor="crosshair";let te=ne(j);z?.stream&&ue(te),U.aim(te),H=!0;return}let $=le(j);E.style.cursor=$?.ball?"grab":$?.inside?"crosshair":"default",!(!$||z?.id!==j.pointerId)&&(z.x=$.x,z.z=$.z,ue($),z.ball&&(E.style.cursor="grabbing"))};function de(){z?.stream&&U.end(),z=null}E.onlostpointercapture=E.onpointercancel=E.onpointerup=j=>{z?.id===j.pointerId&&de()},E.onpointerleave=()=>{z||(U.hide(),H=!0)},window.addEventListener("blur",de),Se("pour").onclick=()=>Be(!Q),Se("freeze").onclick=()=>oe(!X),Se("clear").onclick=()=>J(),Se("swell").onclick=()=>{s.pool_swell(c,u,.088),oe(!1)},Se("rain").onclick=()=>{G=!G,Se("rain").setAttribute("aria-pressed",String(G)),oe(!1)},Se("drop").onclick=()=>ie(Et),Se("removeBall").onclick=()=>ie(h.radius?0:Et),Se("splash").onclick=()=>{let j=ke>1?bn(D.x,-3.7,3.7):w()*5-2.5,$=ke>1?bn(D.z,-2.2,2.2):w()*3-1.5;ue({x:j,z:$,inside:!0}),ke>1&&(D.copy(Qe),De()),l.splash(j,$,.42,.225),oe(!1)},Se("detail").onclick=Pe,Se("perspective").onclick=()=>{K=(K+1)%3,De()},Se("options").onclick=()=>{Se("settings").hidden=!Se("settings").hidden,Se("options").setAttribute("aria-expanded",String(!Se("settings").hidden))};for(let j of document.querySelectorAll("#settings input"))j.oninput=()=>{_(),j.id==="density"&&s.pool_density(d,Et)},j.onchange=()=>oe(!1);window.addEventListener("keydown",j=>{if(!document.querySelector(".sources[open]")){if(j.code==="Escape"&&(Se("settings").hidden?(de(),Be(!1)):Se("options").click()),j.code==="KeyZ"&&!j.repeat){Pe();return}j.target.matches("button,input")||(j.code==="Space"&&(j.preventDefault(),oe(!X)),j.code==="KeyC"&&Se("perspective").click())}}),window.addEventListener("resize",T);let ge=-1/0;function Le(j){if(j-ge<125)return;ge=j;let $=q.speed,te=Se("actualRate");if(te.hidden=$===null||$>=ft*.92,te.hidden||(te.textContent=" \xB7 "+$.toLocaleString("ru-RU",{maximumFractionDigits:2})+"\xD7"),Q){let{basin_l:rt,runoff_l:Sn,rain_pool_l:li,deck_l:Mn,rain_deck_l:sr}=U.jet;Se("poolLitres").textContent=Math.max(0,rt-Sn-li).toFixed(1)+" \u043B",Se("deckLitres").textContent=Math.max(0,Mn-sr).toFixed(1)+" \u043B"}if(Se("settings").hidden)return;let Me=0;for(let rt=0;rt<x;rt++)Me=Math.max(Me,y[rt]);Se("crest").textContent=(Me*100).toFixed(1)+" \u0441\u043C";let je=X||Re.open?0:$??ft;Se("waveSpeed").textContent=(je*Math.sqrt(9.81*it)).toFixed(2)+" \u043C/\u0441",Se("ballSpeed").textContent=h.radius?(je*Math.hypot(h.vx,h.vy,h.vz)).toFixed(2)+" \u043C/\u0441":"\u2014",Se("volume").textContent=(h.displaced*1e3).toFixed(1)+" \u043B",Se("particles").textContent=(U.jet.active-U.jet.rising).toLocaleString("ru-RU"),Se("flying").textContent=(U.jet.flight_l+U.jet.loft_l).toFixed(2)+" \u043B",Se("retained").textContent=(l.retained*1e3).toFixed(2)+" \u043B",Se("runoff").textContent=U.jet.runoff_l.toFixed(2)+" \u043B"}function se(j){let $=!X&&!Re.open&&!document.hidden;if($){let Me=q.advance(j,ft),je=performance.now();for(let rt=0;rt<Me;rt++)rt===Me-1&&B(),he();q.measured(Me,performance.now()-je)}else q.previous!==null&&q.suspend();if(Le(j),$||H){let Me=q.fraction;for(let{data:je,previous:rt,display:Sn,map:li}of L){for(let Mn=0;Mn<Sn.length;Mn++)Sn[Mn]=rt[Mn]+Me*(je[Mn]-rt[Mn]);li.needsUpdate=!0}F.visible=h.radius>0,ze.set(h.x,h.y,h.z),F.position.lerpVectors(fe,ze,Me),F.scale.setScalar(h.radius),A.sphere.value.set(F.position.x,F.position.y,F.position.z,h.radius),tt.slerpQuaternions(Ie,ut,Me).invert(),A.ballRotation.value.setFromMatrix4(Ge.makeRotationFromQuaternion(tt)),A.elapsed.value=(mt+Me)/180,U.draw(Me,Q,b),O(S),S.render(g,b),U.finish(b),$&&q.rendered(j),H=!1}let te=$?q.fps||"\u2014":"0";ye.textContent!==String(te)&&(ye.textContent=te),requestAnimationFrame(se)}document.addEventListener("visibilitychange",()=>{q.suspend(),de()}),T(),J(!0),Se("experiment").hidden=!1,requestAnimationFrame(se)}Pg().catch(lh);})();
