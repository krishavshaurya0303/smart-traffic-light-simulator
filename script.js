'use strict';
/* =====================================================================
 * Smart Traffic Light Simulator — An Application of Discrete Mathematics
 * script.js : simulation logic + UI rendering (plain JavaScript, no libraries)
 *
 * File layout
 *   1. Mathematical model   sets M and Q, relation C, output function λ, edge set E
 *   2. Safety logic         Boolean formula SAFE, relation helpers, transition guard
 *   3. Finite state machine transition function δ
 *   4. Configuration        timings, geometry, initial simulation state
 *   5. Engine               one animation loop, phase changes, user controls
 *   6. Vehicles             arrivals, queues, car-following, release at the stop line
 *   7. Pedestrians          walkers on the zebra crossings
 *   8. Statistics & log
 *   9. UI rendering         reads the state, never changes it
 *  10. Static builders      FSM diagram, conflict graph, tables, truth table
 *  11. Self-verification    proves the code matches the mathematics
 *  12. Event binding & start-up
 *
 * Rule followed everywhere: simulation logic (sections 1–8) never touches the
 * DOM, and rendering (section 9) never changes the simulation.
 * ===================================================================== */

/* =====================================================================
 * 1. MATHEMATICAL MODEL
 * ===================================================================== */

/** M — the set of traffic movements. */
const MOVEMENTS = Object.freeze(['NS', 'EW', 'PED']);

const MOVEMENT_LABEL = Object.freeze({
  NS: 'North–South vehicles',
  EW: 'East–West vehicles',
  PED: 'Pedestrians',
});

/** C ⊆ M × M — the conflict relation: (a, b) ∈ C means a must not run while b runs. */
const CONFLICT_RELATION = Object.freeze([
  ['NS', 'EW'], ['EW', 'NS'],
  ['NS', 'PED'], ['PED', 'NS'],
  ['EW', 'PED'], ['PED', 'EW'],
]);

/**
 * Q — the finite set of states. Each state carries:
 *   signals : the output function λ(q) = (NS light, EW light, pedestrian light)
 *   timing  : which configured duration the state lasts
 *   kind    : 'service' (somebody may move) or 'clearance' (protected interval
 *             that can never be shortened, in either mode)
 */
const STATES = Object.freeze({
  NS_GREEN:         { name: 'North–South GREEN',             signals: { NS: 'GREEN',  EW: 'RED',    PED: 'STOP' },      timing: 'green',    kind: 'service',   tone: 'green' },
  NS_YELLOW:        { name: 'North–South YELLOW',            signals: { NS: 'YELLOW', EW: 'RED',    PED: 'STOP' },      timing: 'yellow',   kind: 'clearance', tone: 'yellow' },
  ALL_RED_AFTER_NS: { name: 'All-Red Clearance (after N–S)', signals: { NS: 'RED',    EW: 'RED',    PED: 'STOP' },      timing: 'allRed',   kind: 'clearance', tone: 'red' },
  EW_GREEN:         { name: 'East–West GREEN',               signals: { NS: 'RED',    EW: 'GREEN',  PED: 'STOP' },      timing: 'green',    kind: 'service',   tone: 'green' },
  EW_YELLOW:        { name: 'East–West YELLOW',              signals: { NS: 'RED',    EW: 'YELLOW', PED: 'STOP' },      timing: 'yellow',   kind: 'clearance', tone: 'yellow' },
  ALL_RED_AFTER_EW: { name: 'All-Red Clearance (after E–W)', signals: { NS: 'RED',    EW: 'RED',    PED: 'STOP' },      timing: 'allRed',   kind: 'clearance', tone: 'red' },
  PED_WALK:         { name: 'Pedestrian WALK',               signals: { NS: 'RED',    EW: 'RED',    PED: 'WALK' },      timing: 'pedWalk',  kind: 'service',   tone: 'ped' },
  PED_CLEARANCE:    { name: 'Pedestrian Clearance',          signals: { NS: 'RED',    EW: 'RED',    PED: 'CLEARANCE' }, timing: 'pedClear', kind: 'clearance', tone: 'pedclear' },
});

const STATE_IDS = Object.freeze(Object.keys(STATES));

/** Everyday-language name of each state, shown first in the Simple view. */
const PLAIN_NAME = Object.freeze({
  NS_GREEN: 'North–South cars go',
  NS_YELLOW: 'North–South: finish crossing',
  ALL_RED_AFTER_NS: 'Everyone stops (safety gap)',
  EW_GREEN: 'East–West cars go',
  EW_YELLOW: 'East–West: finish crossing',
  ALL_RED_AFTER_EW: 'Everyone stops (safety gap)',
  PED_WALK: 'People cross the road',
  PED_CLEARANCE: 'People finish crossing',
});
const INITIAL_STATE = 'NS_GREEN'; // q₀

/**
 * E — the permitted transitions (edges of the directed state graph).
 * The input symbol is T = "current phase finished" (timer expired in automatic
 * mode, Next pressed in manual mode). Guards read two memory bits:
 *   P — a pedestrian request is pending (0/1)
 *   R — which vehicle direction resumes after a pedestrian phase (NS/EW)
 * δ is computed FROM this table and the FSM diagram is drawn FROM this table,
 * so the picture and the logic cannot disagree.
 */
const TRANSITIONS = Object.freeze([
  { id: 't1',  from: 'NS_GREEN',         to: 'NS_YELLOW',        label: 'T',      cond: 'green time over',                          guard: () => true },
  { id: 't2',  from: 'NS_YELLOW',        to: 'ALL_RED_AFTER_NS', label: 'T',      cond: 'yellow time over',                         guard: () => true },
  { id: 't3',  from: 'ALL_RED_AFTER_NS', to: 'EW_GREEN',         label: 'T ∧ ¬P', cond: 'all-red over, no pedestrian waiting',     guard: c => !c.P },
  { id: 't4',  from: 'ALL_RED_AFTER_NS', to: 'PED_WALK',         label: 'T ∧ P',  cond: 'all-red over, pedestrian waiting',        guard: c => c.P,
    effect: 'P := 0, R := EW', short: 'R:=EW', apply: s => { s.P = false; s.R = 'EW'; } },
  { id: 't5',  from: 'EW_GREEN',         to: 'EW_YELLOW',        label: 'T',      cond: 'green time over',                          guard: () => true },
  { id: 't6',  from: 'EW_YELLOW',        to: 'ALL_RED_AFTER_EW', label: 'T',      cond: 'yellow time over',                         guard: () => true },
  { id: 't7',  from: 'ALL_RED_AFTER_EW', to: 'NS_GREEN',         label: 'T ∧ ¬P', cond: 'all-red over, no pedestrian waiting',     guard: c => !c.P },
  { id: 't8',  from: 'ALL_RED_AFTER_EW', to: 'PED_WALK',         label: 'T ∧ P',  cond: 'all-red over, pedestrian waiting',        guard: c => c.P,
    effect: 'P := 0, R := NS', short: 'R:=NS', apply: s => { s.P = false; s.R = 'NS'; } },
  { id: 't9',  from: 'PED_WALK',         to: 'PED_CLEARANCE',    label: 'T',      cond: 'walk time over',                           guard: () => true },
  { id: 't10', from: 'PED_CLEARANCE',    to: 'EW_GREEN',         label: 'T ∧ R=EW', cond: 'clearance over, resume East–West',       guard: c => c.R === 'EW',
    effect: 'R := none', apply: s => { s.R = null; } },
  { id: 't11', from: 'PED_CLEARANCE',    to: 'NS_GREEN',         label: 'T ∧ R=NS', cond: 'clearance over, resume North–South',     guard: c => c.R === 'NS',
    effect: 'R := none', apply: s => { s.R = null; } },
]);

/* =====================================================================
 * 2. SAFETY LOGIC — Boolean algebra + relations
 * ===================================================================== */

/**
 * Converts the three lights into Boolean variables.
 * A movement is 1 while it holds the right of way: vehicle light GREEN or
 * YELLOW (yellow = vehicles already inside may finish), pedestrian light WALK.
 */
function movementPermissions(signals) {
  return {
    NS: signals.NS === 'GREEN' || signals.NS === 'YELLOW' ? 1 : 0,
    EW: signals.EW === 'GREEN' || signals.EW === 'YELLOW' ? 1 : 0,
    PED: signals.PED === 'WALK' ? 1 : 0,
  };
}

/** β ∘ λ : the Boolean vector of a state. */
function bitsOf(state) {
  return movementPermissions(STATES[state].signals);
}

/**
 * SAFE = ¬(NS ∧ EW) ∧ ¬(NS ∧ PED) ∧ ¬(EW ∧ PED)
 * This exact expression is evaluated before every transition.
 */
function evaluateSafety(NS, EW, PED) {
  return !(NS && EW) && !(NS && PED) && !(EW && PED);
}

/** α : the active movement set A = { m ∈ M : m = 1 }. */
function activeSetOf(bits) {
  return MOVEMENTS.filter(m => bits[m] === 1);
}

/** Is (a, b) ∈ C ? */
function inConflict(a, b) {
  return CONFLICT_RELATION.some(([x, y]) => x === a && y === b);
}

/** Conflicting pairs inside one set (each unordered pair reported once). */
function conflictingPairsWithin(set) {
  const pairs = [];
  for (let i = 0; i < set.length; i++) {
    for (let j = i + 1; j < set.length; j++) {
      if (inConflict(set[i], set[j])) pairs.push([set[i], set[j]]);
    }
  }
  return pairs;
}

/** Conflicting pairs (a, b) with a in setA and b in setB. */
function conflictingPairsBetween(setA, setB) {
  const pairs = [];
  for (const a of setA) for (const b of setB) if (inConflict(a, b)) pairs.push([a, b]);
  return pairs;
}

/** Relation properties (used by the Relations panel and the self-test). */
function isSymmetric(rel) {
  return rel.every(([a, b]) => rel.some(([x, y]) => x === b && y === a));
}
function isIrreflexive(rel, domain) {
  return domain.every(a => !rel.some(([x, y]) => x === a && y === a));
}
function findTransitivityCounterexample(rel) {
  for (const [a, b] of rel) {
    for (const [c, d] of rel) {
      if (b === c && !rel.some(([x, y]) => x === a && y === d)) return [a, b, d];
    }
  }
  return null;
}

/**
 * The transition guard. A change from → to is allowed only if
 *   1. (from, to) is an edge of the state graph,
 *   2. SAFE(λ(to)) = 1,
 *   3. no conflicting movement takes over directly (a clearance state with
 *      A = ∅ must sit between two conflicting movements).
 * Automatic mode, manual mode and the safety tests all call this function.
 */
function checkTransitionSafety(from, to) {
  const checks = [];
  const edge = TRANSITIONS.find(t => t.from === from && t.to === to);
  checks.push({
    name: `(${from}, ${to}) ∈ E — the edge exists in the state graph`,
    pass: Boolean(edge),
    detail: `There is no edge ${from} → ${to} in the state graph.`,
  });
  const bTo = bitsOf(to);
  const safe = evaluateSafety(bTo.NS, bTo.EW, bTo.PED);
  checks.push({
    name: `SAFE(${bTo.NS}, ${bTo.EW}, ${bTo.PED}) = ${safe ? 1 : 0} for the target state`,
    pass: safe,
    detail: `The target state would make SAFE = 0.`,
  });
  const aFrom = activeSetOf(bitsOf(from));
  const aTo = activeSetOf(bTo);
  const direct = conflictingPairsBetween(aFrom, aTo);
  checks.push({
    name: `No direct hand-over between conflicting movements: ${fmtSet(aFrom)} → ${fmtSet(aTo)}`,
    pass: direct.length === 0,
    detail: `${fmtSet(aFrom)} → ${fmtSet(aTo)} skips the yellow / all-red clearance: ${direct.map(fmtPair).join(', ')} ∈ C.`,
  });
  return { ok: checks.every(c => c.pass), checks };
}

/* =====================================================================
 * 3. FINITE STATE MACHINE — the transition function δ
 * ===================================================================== */

/** The memory bits the guards read. */
function currentInputs() {
  return { P: sim.P, R: sim.R };
}

/**
 * δ(state, T) with memory (P, R): returns the unique enabled edge, or null.
 * A pure function — it reads the edge table and changes nothing.
 */
function delta(state, inputs) {
  const enabled = TRANSITIONS.filter(t => t.from === state && t.guard(inputs));
  return enabled.length === 1 ? enabled[0] : null;
}

/* =====================================================================
 * 4. CONFIGURATION & SIMULATION STATE
 * ===================================================================== */

const DEFAULT_TIMINGS = Object.freeze({ green: 12, yellow: 3, allRed: 2, pedWalk: 8, pedClear: 3 });

const TIMING_FIELDS = Object.freeze([
  { key: 'green',    inputId: 'tGreen',    label: 'Green',                min: 5, max: 60 },
  { key: 'yellow',   inputId: 'tYellow',   label: 'Yellow',               min: 2, max: 10 },
  { key: 'allRed',   inputId: 'tAllRed',   label: 'All-Red',              min: 1, max: 10 },
  { key: 'pedWalk',  inputId: 'tPedWalk',  label: 'Pedestrian Walk',      min: 4, max: 60 },
  { key: 'pedClear', inputId: 'tPedClear', label: 'Pedestrian Clearance', min: 2, max: 20 },
]);

/** User settings survive a Reset; everything in `sim` does not. */
const settings = {
  timings: { ...DEFAULT_TIMINGS },
  mode: 'auto',      // 'auto' | 'manual'
  speed: 1,          // 1 | 2 | 4
  volume: 'normal',  // 'light' | 'normal' | 'heavy'
  autoPed: false,
};

/* Road geometry, in the 720 × 720 drawing of the intersection.
 * Every approach measures distance d along its own lane from an off-screen
 * spawn point; the stop line is at d = 248 on every approach. */
const ROAD = Object.freeze({ size: 720, stopDist: 248, zoneLength: 240, exitDist: 800 });

const VEHICLE = Object.freeze({
  width: 20, carLength: 36, busLength: 54,
  gap: 9,            // bumper-to-bumper gap in a queue (px)
  accel: 190,        // px / s²
  headway: 1.1,      // seconds between two departures from one approach
  releaseWindow: 45, // a vehicle this close to the stop line may be released on GREEN
  maxQueue: 24,      // road capacity per approach
});

const ARRIVAL_MEAN_GAP = Object.freeze({ light: 6.5, normal: 3.6, heavy: 2.1 });

/* Approaches: vehicles keep left and go straight on. rotate turns the
 * up-pointing car drawing to its direction of travel. */
const APPROACHES = Object.freeze({
  N: { name: 'North', movement: 'NS', axis: 'y', sign: 1,  lane: 395, spawn: -10, rotate: 180 },
  S: { name: 'South', movement: 'NS', axis: 'y', sign: -1, lane: 325, spawn: 730, rotate: 0 },
  E: { name: 'East',  movement: 'EW', axis: 'x', sign: -1, lane: 395, spawn: 730, rotate: -90 },
  W: { name: 'West',  movement: 'EW', axis: 'x', sign: 1,  lane: 325, spawn: -10, rotate: 90 },
});
const APPROACH_KEYS = Object.freeze(['N', 'S', 'E', 'W']);

/* Real-world car paints: whites, silvers, greys, deep reds, blues, teal, sand. */
const VEHICLE_COLORS = ['#e8e6e1', '#d0d3d6', '#b8bcc2', '#8a9099', '#4b5059', '#2a2d33', '#b3262e', '#7a1f2b', '#2f5d9e', '#1f3f6e', '#2f8f8a', '#c9b38a'];
const BUS_COLOR = '#e0a526';

/* Zebra crossings: pedestrians walk from one kerb corner to the other. */
const CROSSWALKS = Object.freeze([
  { id: 'N', axis: 'x', fixed: 266, from: 274, to: 446 },
  { id: 'S', axis: 'x', fixed: 454, from: 274, to: 446 },
  { id: 'W', axis: 'y', fixed: 266, from: 274, to: 446 },
  { id: 'E', axis: 'y', fixed: 454, from: 274, to: 446 },
]);
const PED_COLORS = ['#fde68a', '#fca5a5', '#93c5fd', '#f0abfc', '#86efac', '#fdba74'];

const TONE_COLORS = Object.freeze({ green: '#22e38c', yellow: '#ffb21a', red: '#ff3b30', ped: '#e8f1ff', pedclear: '#ff6a2b' });

function createApproachStates() {
  const result = {};
  for (const key of APPROACH_KEYS) result[key] = { vehicles: [], nextArrival: 0, nextRelease: 0 };
  return result;
}

/** Everything that Reset restores. */
function createInitialSimState() {
  return {
    started: false,
    running: false,
    time: 0,                       // simulated seconds since Start
    state: INITIAL_STATE,          // current q ∈ Q
    phaseElapsed: 0,
    phaseDuration: settings.timings[STATES[INITIAL_STATE].timing],
    P: false,                      // pending pedestrian request
    R: null,                       // direction to resume after a walk
    lastTransition: null,
    transitionHistory: [],
    visited: [INITIAL_STATE],
    lastGuard: null,
    lastBlocked: null,
    blockSeq: 0,
    approaches: createApproachStates(),
    pedestrians: [],
    nextVehicleId: 1,
    nextSampleTime: 1,
    history: [],
    timeline: [],                  // [{state, t}] — phase history for the timing diagram
    stats: {
      generated: 0, passed: 0, maxQueue: 0, maxQueueWhere: '',
      cycles: 0, pedRequests: 0, pedServed: 0,
      releasedCount: 0, totalStoppedTime: 0, blocked: 0, transitions: 0,
    },
  };
}

let sim = createInitialSimState();

/* =====================================================================
 * 5. ENGINE — single animation loop, phase changes, user controls
 * ===================================================================== */

let rafId = null;          // id of the ONE running animation frame (null = stopped)
let lastFrameTime = 0;
let lastPanelRender = 0;

/** Starts the loop unless it is already running (prevents duplicate timers). */
function startLoop() {
  if (rafId !== null) return;
  lastFrameTime = performance.now();
  rafId = requestAnimationFrame(frame);
}

/** Stops the loop and forgets its id (used by Pause and Reset). */
function stopLoop() {
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = null;
}

/**
 * One animation frame. Real elapsed time is clamped (a hidden tab cannot
 * cause a huge jump), multiplied by the speed, and simulated in fixed small
 * steps of at most 0.05 s so 4× speed behaves exactly like 1×.
 */
function frame(now) {
  rafId = null;
  if (!sim.running) return;
  const realDt = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.1);
  lastFrameTime = now;
  let simDt = realDt * settings.speed;
  while (simDt > 1e-9 && sim.running) {
    const h = Math.min(simDt, 0.05);
    stepSimulation(h);
    simDt -= h;
  }
  renderMovingObjects();
  drawTimingDiagram();
  if (now - lastPanelRender >= 100) {
    renderPanels();
    lastPanelRender = now;
  }
  if (sim.running) rafId = requestAnimationFrame(frame);
}

/** Advances the whole world by dt simulated seconds. */
function stepSimulation(dt) {
  sim.time += dt;
  sim.phaseElapsed += dt;

  // Automatic mode: the timer produces the input symbol T.
  if (settings.mode === 'auto' && sim.phaseElapsed >= sim.phaseDuration) {
    const moved = advancePhase('timerExpired');
    if (!moved) failSafe();
  }

  updateArrivals();
  for (const key of APPROACH_KEYS) updateApproach(key, dt);
  updatePedestrians(dt);
  maybeRandomPedestrian(dt);
  sampleStatistics();
}

/**
 * Requests the next phase. Used by the timer (automatic) and by the Next
 * button (manual) — the same rules apply to both.
 */
function advancePhase(input) {
  const from = sim.state;
  const info = STATES[from];

  // Rule 1: yellow, all-red and pedestrian clearance can never be cut short.
  if (info.kind === 'clearance' && sim.phaseElapsed + 1e-6 < sim.phaseDuration) {
    const left = (sim.phaseDuration - sim.phaseElapsed).toFixed(1);
    blockTransition({
      from, to: null, input, kind: 'warn',
      title: `${info.name} is a protected clearance interval`,
      reasons: [`It must run for its full ${sim.phaseDuration} s (${left} s left). Skipping it would let conflicting traffic meet inside the junction.`],
    });
    return false;
  }

  // Rule 2: δ chooses exactly one next state.
  const edge = delta(from, currentInputs());
  if (!edge) {
    blockTransition({ from, to: null, input, kind: 'error', title: 'δ is undefined for this state and input', reasons: ['No unique enabled edge.'] });
    return false;
  }

  // Rule 3: the guard checks the edge, SAFE and the clearance condition.
  const guard = checkTransitionSafety(from, edge.to);
  sim.lastGuard = { from, to: edge.to, time: sim.time, ok: guard.ok, checks: guard.checks };
  if (!guard.ok) {
    blockTransition({
      from, to: edge.to, input, kind: 'error',
      title: 'Transition refused by the safety guard',
      reasons: guard.checks.filter(c => !c.pass).map(c => c.detail),
    });
    return false;
  }

  takeTransition(edge, input);
  return true;
}

/** Performs a checked transition and its side effects. */
function takeTransition(edge, input) {
  const from = sim.state;
  const before = { P: sim.P, R: sim.R };
  if (edge.apply) edge.apply(sim);              // memory update, e.g. P := 0, R := EW
  sim.state = edge.to;
  sim.phaseElapsed = 0;
  sim.phaseDuration = settings.timings[STATES[edge.to].timing];

  const record = { id: edge.id, from, to: edge.to, input, P: before.P, R: before.R, time: sim.time };
  sim.lastTransition = record;
  sim.transitionHistory.unshift(record);
  if (sim.transitionHistory.length > 8) sim.transitionHistory.pop();
  sim.visited.push(edge.to);
  if (sim.visited.length > 10) sim.visited.shift();
  sim.timeline.push({ state: edge.to, t: sim.time });
  while (sim.timeline.length > 2 && sim.timeline[1].t < sim.time - 70) sim.timeline.shift();
  sim.stats.transitions++;

  if (edge.to === 'NS_GREEN') {
    sim.stats.cycles++;
    logEvent(`Signal cycle ${sim.stats.cycles} completed`, 'system');
  }
  announceState(from, edge.to);
  if (edge.to === 'PED_WALK') {
    sim.stats.pedServed++;
    spawnPedestrians();
  }
  renderPanels();
}

/** Writes the event-log line for a newly entered state. */
function announceState(from, to) {
  if (from === 'PED_CLEARANCE') logEvent('Pedestrian clearance completed — crossings are empty', 'ped');
  const messages = {
    NS_GREEN: ['North–South signal changed to GREEN', 'green'],
    NS_YELLOW: ['North–South signal changed to YELLOW', 'yellow'],
    ALL_RED_AFTER_NS: ['All-Red clearance activated (after North–South)', 'red'],
    EW_GREEN: ['East–West signal changed to GREEN', 'green'],
    EW_YELLOW: ['East–West signal changed to YELLOW', 'yellow'],
    ALL_RED_AFTER_EW: ['All-Red clearance activated (after East–West)', 'red'],
    PED_WALK: [`Pedestrian crossing activated — WALK; ${sim.R === 'EW' ? 'East–West' : 'North–South'} resumes afterwards (R = ${sim.R})`, 'ped'],
    PED_CLEARANCE: ['Pedestrian clearance started — no new pedestrians may enter', 'ped'],
  };
  const [message, type] = messages[to];
  logEvent(message, type);
}

/** Records a refused request so the monitor and the log can show it. */
function blockTransition(info) {
  sim.stats.blocked++;
  sim.blockSeq++;
  sim.lastBlocked = { ...info, time: sim.time, seq: sim.blockSeq };
  const arrow = info.to ? ` (${info.from} → ${info.to})` : '';
  logEvent(`BLOCKED: ${info.title}${arrow}`, info.kind === 'warn' ? 'warn' : 'error');
  renderPanels();
}

/** An automatic transition can only fail through a programming error: hold the lights and stop. */
function failSafe() {
  sim.running = false;
  stopLoop();
  logEvent('FAIL-SAFE: automatic transition refused — signals held and simulation paused', 'error');
  renderPanels();
}

/* ---------- User controls ---------- */

function startSimulation() {
  if (sim.started) return;
  const b = bitsOf(sim.state);
  if (!evaluateSafety(b.NS, b.EW, b.PED)) {
    blockTransition({ from: sim.state, to: null, input: 'start', kind: 'error', title: 'Initial state is not SAFE', reasons: ['q₀ must satisfy SAFE = 1.'] });
    return;
  }
  sim.started = true;
  sim.running = true;
  sim.phaseElapsed = 0;
  sim.phaseDuration = settings.timings[STATES[sim.state].timing];
  sim.timeline = [{ state: sim.state, t: 0 }];
  seedInitialTraffic();
  for (const key of APPROACH_KEYS) scheduleNextArrival(sim.approaches[key], true);
  logEvent('Simulation started — initial state q₀ = NS_GREEN', 'system');
  logEvent('North–South signal changed to GREEN', 'green');
  startLoop();
  renderPanels();
}

function pauseSimulation() {
  if (!sim.running) return;
  sim.running = false;
  stopLoop();
  logEvent('Simulation paused', 'system');
  renderPanels();
}

function resumeSimulation() {
  if (!sim.started || sim.running) return;
  sim.running = true;
  startLoop();
  logEvent('Simulation resumed', 'system');
  renderPanels();
}

function resetSimulation() {
  stopLoop();
  clearMovingObjects();
  sim = createInitialSimState();
  logEvent('Simulation reset — initial state, timers, vehicle queues and statistics restored', 'system');
  renderMovingObjects();
  renderPanels();
}

/** Manual Next Phase (button or N key). */
function manualNext() {
  if (!sim.started) { logEvent('Start the simulation before changing phases', 'warn'); renderPanels(); return; }
  if (!sim.running) { logEvent('Resume the simulation before changing phases', 'warn'); renderPanels(); return; }
  advancePhase('manualNext');
}

/** Stores a pedestrian request; it is served at the next all-red state. */
function requestPedestrianCrossing(source) {
  if (sim.started && sim.state === 'PED_WALK') {
    logEvent('Pedestrian phase is already active — request not needed', 'ped');
    renderPanels();
    return;
  }
  if (sim.P) {
    logEvent('Pedestrian request already pending (P = 1)', 'ped');
    renderPanels();
    return;
  }
  sim.P = true;
  sim.stats.pedRequests++;
  const who = source === 'auto' ? 'A pedestrian pressed the crossing button' : 'Pedestrian crossing requested';
  logEvent(`${who} — stored as P = 1, served at the next all-red`, 'ped');
  renderPanels();
}

function setMode(mode) {
  if (settings.mode === mode) return;
  settings.mode = mode;
  logEvent(mode === 'manual'
    ? 'Mode changed to MANUAL — phases advance only with Manual Next Phase'
    : 'Mode changed to AUTOMATIC — timers drive the transitions', 'system');
  renderPanels();
}

function setSpeed(speed) {
  if (settings.speed === speed) return;
  settings.speed = speed;
  document.documentElement.style.setProperty('--flow-dur', (0.9 / speed) + 's');
  logEvent(`Simulation speed set to ${speed}×`, 'system');
  renderPanels();
}

function setVolume(volume) {
  settings.volume = volume;
  logEvent(`Traffic volume set to ${volume}`, 'system');
  renderPanels();
}

/**
 * Validates one timing value. Returns { ok, value } or { ok: false, msg }.
 */
function validateTiming(raw, field) {
  const text = String(raw).trim();
  if (text === '') return { ok: false, msg: 'Required — enter a number.' };
  if (!/^-?\d+(\.\d+)?$/.test(text)) return { ok: false, msg: 'Enter a plain number, e.g. 12.' };
  const value = Number(text);
  if (value < 0) return { ok: false, msg: 'Negative values are not allowed.' };
  if (value < field.min || value > field.max) return { ok: false, msg: `Must be ${field.min}–${field.max} s.` };
  return { ok: true, value: Math.round(value * 10) / 10 };
}

/**
 * Applies all timings at once, or none if any is invalid. The running phase
 * keeps its duration; new values are used from the next phase, so a change
 * can never shorten a clearance interval that is already in progress.
 */
function applyTimings() {
  const next = {};
  let allOk = true;
  for (const field of TIMING_FIELDS) {
    const input = el(field.inputId);
    const result = validateTiming(input.value, field);
    input.classList.toggle('invalid', !result.ok);
    el('err-' + field.key).textContent = result.ok ? '' : result.msg;
    if (result.ok) next[field.key] = result.value; else allOk = false;
  }
  const status = el('timingStatus');
  if (!allOk) {
    status.textContent = 'Not applied: fix the highlighted values. The current timings are still in use.';
    status.className = 'hint bad';
    return false;
  }
  const changed = TIMING_FIELDS.filter(f => next[f.key] !== settings.timings[f.key]);
  if (changed.length === 0) {
    status.textContent = 'No changes — these timings are already in use.';
    status.className = 'hint';
    afterTimingsChange();
    return true;
  }
  settings.timings = next;
  if (!sim.started) sim.phaseDuration = settings.timings[STATES[sim.state].timing];
  const summary = changed.map(f => `${f.label} ${next[f.key]} s`).join(', ');
  logEvent(`Timings updated: ${summary}${sim.started ? ' (from the next phase)' : ''}`, 'system');
  status.textContent = sim.started
    ? `Applied: ${summary}. They take effect from the next phase.`
    : `Applied: ${summary}.`;
  status.className = 'hint ok';
  afterTimingsChange();
  renderPanels();
  return true;
}

/** Safety test: try to jump straight to any state. */
function attemptForcedJump(target) {
  if (!sim.started) { logEvent('Safety test: start the simulation first', 'warn'); renderPanels(); return; }
  const from = sim.state;
  const guard = checkTransitionSafety(from, target);
  const expected = delta(from, currentInputs());
  guard.checks.push({
    name: `Target equals δ(${from}, T) for the current P and R`,
    pass: Boolean(expected) && expected.to === target,
    detail: expected ? `δ(${from}, T) = ${expected.to}, not ${target}.` : 'δ is undefined here.',
  });
  guard.ok = guard.checks.every(c => c.pass);
  sim.lastGuard = { from, to: target, time: sim.time, ok: guard.ok, checks: guard.checks, test: true };
  if (!guard.ok) {
    blockTransition({
      from, to: target, input: 'forcedJump', kind: 'error',
      title: 'Safety test: forced jump refused',
      reasons: guard.checks.filter(c => !c.pass).map(c => c.detail),
    });
    return;
  }
  logEvent(`Safety test: ${from} → ${target} is the permitted next state, performed as a normal Next`, 'system');
  advancePhase('manualNext');
}

/** Safety test: try to switch on a combination of movements together. */
function attemptConflictVector(bits) {
  const safe = evaluateSafety(bits.NS, bits.EW, bits.PED);
  const A = activeSetOf(bits);
  const pairs = conflictingPairsWithin(A);
  const vector = `(${bits.NS}, ${bits.EW}, ${bits.PED})`;
  sim.lastGuard = {
    from: sim.state, to: `NS, EW, PED = ${vector}`, time: sim.time, ok: safe, test: true,
    checks: [
      { name: `SAFE${vector} = ${safe ? 1 : 0}`, pass: safe },
      { name: `A = ${fmtSet(A)} is an independent set of the conflict graph`, pass: pairs.length === 0 },
    ],
  };
  if (safe) {
    logEvent(`Safety test: ${vector} is SAFE, but movements are only switched on through δ`, 'system');
    renderPanels();
    return;
  }
  blockTransition({
    from: sim.state, to: null, input: 'vector', kind: 'error', pairs,
    title: `Safety test: switching on ${A.join(' + ')} together is UNSAFE`,
    reasons: [
      `SAFE = ¬(${bits.NS}∧${bits.EW}) ∧ ¬(${bits.NS}∧${bits.PED}) ∧ ¬(${bits.EW}∧${bits.PED}) = 0`,
      `Conflicting pairs in A: ${pairs.map(fmtPair).join(', ')} ∈ C`,
      'The signals were not changed.',
    ],
  });
}

/* =====================================================================
 * 6. VEHICLES
 * ===================================================================== */

/** Places a few vehicles in each queue at Start so the junction is busy at once. */
function seedInitialTraffic() {
  for (const key of APPROACH_KEYS) {
    const count = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) spawnVehicle(key, ROAD.stopDist - 2, true);
  }
}

/** Random inter-arrival time: mean gap × a factor between 0.45 and 1.55. */
function scheduleNextArrival(ap, first) {
  const mean = ARRIVAL_MEAN_GAP[settings.volume];
  ap.nextArrival = sim.time + (first ? Math.random() * mean : mean * (0.45 + Math.random() * 1.1));
}

function updateArrivals() {
  for (const key of APPROACH_KEYS) {
    const ap = sim.approaches[key];
    if (sim.time >= ap.nextArrival) {
      spawnVehicle(key, 0, false);
      scheduleNextArrival(ap, false);
    }
  }
}

/** Adds a vehicle at the back of an approach (if the road is not full). */
function spawnVehicle(key, distance, stopped) {
  const ap = sim.approaches[key];
  if (countWaiting(key) >= VEHICLE.maxQueue) return null;
  const isBus = Math.random() < 0.1;
  const len = isBus ? VEHICLE.busLength : VEHICLE.carLength;
  const last = ap.vehicles[ap.vehicles.length - 1];
  let d = distance;
  if (last) d = Math.min(d, last.d - last.len - VEHICLE.gap);
  const vmax = 105 + Math.random() * 35;
  const vehicle = {
    id: sim.nextVehicleId++, key, d, len, isBus, vmax,
    vel: stopped ? 0 : vmax * 0.85,
    released: false, passed: false, stoppedTime: 0,
    color: isBus ? BUS_COLOR : VEHICLE_COLORS[Math.floor(Math.random() * VEHICLE_COLORS.length)],
    el: null,
  };
  ap.vehicles.push(vehicle);
  sim.stats.generated++;
  return vehicle;
}

function countWaiting(key) {
  let n = 0;
  for (const v of sim.approaches[key].vehicles) if (!v.released) n++;
  return n;
}

/**
 * Physical interlock: a vehicle may enter only if no vehicle of the
 * conflicting axis is still in the junction and no pedestrian is crossing.
 */
function isConflictZoneClear(movement) {
  for (const key of APPROACH_KEYS) {
    if (APPROACHES[key].movement === movement) continue;
    for (const v of sim.approaches[key].vehicles) {
      if (v.released && v.d - v.len < ROAD.stopDist + ROAD.zoneLength) return false;
    }
  }
  return !sim.pedestrians.some(p => p.onCrossing);
}

/** Release decision + car-following movement for one approach. */
function updateApproach(key, dt) {
  const ap = sim.approaches[key];
  const cfg = APPROACHES[key];
  const light = STATES[sim.state].signals[cfg.movement];

  // 1. Release: only on GREEN, one vehicle per headway, junction clear.
  const head = ap.vehicles.find(v => !v.released);
  if (head && light === 'GREEN'
      && head.d >= ROAD.stopDist - VEHICLE.releaseWindow
      && sim.time >= ap.nextRelease
      && isConflictZoneClear(cfg.movement)) {
    head.released = true;
    ap.nextRelease = sim.time + VEHICLE.headway;
    sim.stats.releasedCount++;
    sim.stats.totalStoppedTime += head.stoppedTime;
  }

  // 2. Movement: unreleased vehicles may not pass the stop line, and nobody
  //    may come closer than `gap` to the vehicle in front.
  for (let i = 0; i < ap.vehicles.length; i++) {
    const v = ap.vehicles[i];
    const leader = ap.vehicles[i - 1];
    let limit = v.released ? Infinity : ROAD.stopDist;
    if (leader) limit = Math.min(limit, leader.d - leader.len - VEHICLE.gap);
    const room = limit - v.d;
    const desired = room === Infinity ? v.vmax : Math.max(0, Math.min(v.vmax, room * 3.2));
    v.vel = desired > v.vel ? Math.min(desired, v.vel + VEHICLE.accel * dt) : desired;
    v.d = Math.min(v.d + v.vel * dt, Math.max(v.d, limit));
    if (!v.released && v.vel < 5) v.stoppedTime += dt;
    if (!v.passed && v.d > ROAD.stopDist) {
      v.passed = true;
      sim.stats.passed++;
    }
  }

  // 3. Remove vehicles that have left the picture.
  if (ap.vehicles.length && ap.vehicles[0].d > ROAD.exitDist) {
    ap.vehicles = ap.vehicles.filter(v => {
      if (v.d > ROAD.exitDist) { if (v.el) v.el.remove(); return false; }
      return true;
    });
  }
}

/* =====================================================================
 * 7. PEDESTRIANS
 * ===================================================================== */

/** Creates walkers on all four crossings when PED_WALK starts. */
function spawnPedestrians() {
  const walk = settings.timings.pedWalk;
  const clear = settings.timings.pedClear;
  // Everyone who starts during WALK reaches the far kerb before clearance ends.
  const crossTime = Math.min(4.5, (walk + clear) * 0.55);
  const stagger = Math.min(1.5, walk * 0.25);
  for (const cw of CROSSWALKS) {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const dir = Math.random() < 0.5 ? 1 : -1;
      sim.pedestrians.push({
        cw, dir,
        offset: (dir === 1 ? -6 : 6) + (Math.random() * 4 - 2),
        progress: 0,
        delay: Math.random() * stagger,
        rate: (1 / crossTime) * (0.9 + Math.random() * 0.25),
        onCrossing: false, done: false,
        color: PED_COLORS[Math.floor(Math.random() * PED_COLORS.length)],
        el: null,
      });
    }
  }
}

function updatePedestrians(dt) {
  if (!sim.pedestrians.length) return;
  for (const p of sim.pedestrians) {
    if (p.delay > 0) { p.delay -= dt; continue; }
    p.onCrossing = true;
    p.progress += p.rate * dt;
    if (p.progress >= 1) { p.done = true; p.onCrossing = false; }
  }
  sim.pedestrians = sim.pedestrians.filter(p => {
    if (p.done) { if (p.el) p.el.remove(); return false; }
    return true;
  });
}

/** Optional: random pedestrians press the button (about once every 20 s). */
function maybeRandomPedestrian(dt) {
  if (!settings.autoPed || sim.P || sim.state === 'PED_WALK') return;
  if (Math.random() < dt / 20) requestPedestrianCrossing('auto');
}

/* =====================================================================
 * 8. STATISTICS & EVENT LOG
 * ===================================================================== */

function sampleStatistics() {
  let waiting = 0;
  for (const key of APPROACH_KEYS) {
    const q = countWaiting(key);
    waiting += q;
    if (q > sim.stats.maxQueue) {
      sim.stats.maxQueue = q;
      sim.stats.maxQueueWhere = APPROACHES[key].name;
    }
  }
  while (sim.time >= sim.nextSampleTime) {
    sim.history.push(waiting);
    if (sim.history.length > 60) sim.history.shift();
    sim.nextSampleTime += 1;
  }
}

function totalWaiting() {
  return APPROACH_KEYS.reduce((sum, key) => sum + countWaiting(key), 0);
}

function densityLevel(total) {
  if (total <= 6) return 'Low';
  if (total <= 16) return 'Moderate';
  if (total <= 32) return 'High';
  return 'Congested';
}

/* The log lives outside `sim` so that "Simulation reset" stays visible. */
const eventLog = [];
let logVersion = 0;
let renderedLogVersion = -1;
let logSeq = 0;

function logEvent(message, type) {
  eventLog.unshift({ id: ++logSeq, t: sim.time, message, type: type || 'info' });
  if (eventLog.length > 200) eventLog.length = 200;
  logVersion++;
}

function clearLog() {
  eventLog.length = 0;
  logVersion++;
  renderLog();
}

/* =====================================================================
 * 9. UI RENDERING — reads the state, never changes it
 * ===================================================================== */

const domCache = {};
function el(id) {
  return domCache[id] || (domCache[id] = document.getElementById(id));
}
function setText(id, text) {
  const node = el(id);
  if (node && node.textContent !== text) node.textContent = text;
}
function setHTML(id, html) {
  const node = el(id);
  if (node && node._html !== html) { node.innerHTML = html; node._html = html; }
}
function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtSet(arr) {
  return arr.length ? `{${arr.join(', ')}}` : '∅';
}
function fmtPair(pair) {
  return `(${pair[0]}, ${pair[1]})`;
}
function fmtClock(t) {
  const tenths = Math.floor(t * 10 + 1e-6);
  const m = Math.floor(tenths / 600);
  const s = (tenths % 600) / 10;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}
function inputName(input) {
  return input === 'timerExpired' ? 'timerExpired' : 'manualNext';
}
/** Shows P or R next to δ only where the guard reads them. */
function memoryNote(state, P, R) {
  if (state === 'ALL_RED_AFTER_NS' || state === 'ALL_RED_AFTER_EW') return ` | P=${P ? 1 : 0}`;
  if (state === 'PED_CLEARANCE') return ` | R=${R || '—'}`;
  return '';
}

let pedSignalNodes = [];
let phaseStripItems = [];
let fsmNodeEls = [];
let fsmEdgeEls = [];
let transitionRowEls = [];
let degreeRowEls = [];
let truthRowEls = [];
let historyBars = [];
let renderedBlockSeq = 0;
/* UI-only memory (what the screen last showed), used to trigger one-shot animations. */
const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const ui = { state: null, started: false, mode: null, speed: null, logReady: false, logTopId: 0, tokenFor: null };
let readoutEl = null;
const evaluatorBits = { NS: 0, EW: 0, PED: 0 };

function renderPanels() {
  drawTimingDiagram();
  renderCyclePlayhead();
  renderHeader();
  renderIntersectionState();
  renderInfo();
  renderControls();
  renderMonitor();
  renderStats();
  renderLog();
  renderMath();
}

function renderHeader() {
  const status = !sim.started ? 'READY' : sim.running ? 'RUNNING' : 'PAUSED';
  setText('statusText', status);
  const pill = el('statusPill');
  pill.classList.toggle('running', status === 'RUNNING');
  pill.classList.toggle('paused', status === 'PAUSED');
  const b = bitsOf(sim.state);
  const safe = evaluateSafety(b.NS, b.EW, b.PED);
  setText('safetyText', safe ? 'SAFE' : 'UNSAFE');
  el('safetyPill').classList.toggle('safe', safe);
  el('safetyPill').classList.toggle('unsafe', !safe);
  setText('headerState', sim.state);
  setText('simClock', fmtClock(sim.time));
  setText('navState', `q = ${sim.state}`);
  setText('navSafety', safe ? 'SAFE' : 'UNSAFE');
  el('navSafety').className = 'nav-safe ' + (safe ? 'safe' : 'unsafe');
}

function renderIntersectionState() {
  const signals = STATES[sim.state].signals;
  const tone = STATES[sim.state].tone;
  for (const key of APPROACH_KEYS) {
    const light = signals[APPROACHES[key].movement];
    const head = el('sig-' + key);
    if (head.dataset.state !== light) head.dataset.state = light;
    const pool = el('pool-' + key);
    if (pool.dataset.state !== light) pool.dataset.state = light;
    el('flow-' + key).classList.toggle('on', sim.started && light === 'GREEN');
    const waiting = sim.approaches[key].vehicles.filter(v => !v.released);
    const offScreen = waiting.filter(v => v.d < 22).length;
    setText('bq-' + key, String(waiting.length));
    setText('bh-' + key, offScreen > 0 ? ` +${offScreen} more` : '');
  }
  for (const node of pedSignalNodes) if (node.dataset.state !== signals.PED) node.dataset.state = signals.PED;
  el('waitPeds').classList.toggle('show', sim.P);
  const isx = el('intersection');
  isx.classList.toggle('paused', !sim.running);
  if (isx.dataset.ped !== signals.PED) isx.dataset.ped = signals.PED;
  const wrap = el('intersectionWrap');
  if (wrap.dataset.tone !== tone) wrap.dataset.tone = tone;
  const ipanel = wrap.parentElement;
  if (ipanel.dataset.tone !== tone) ipanel.dataset.tone = tone;
  for (const head of [el('logoHead'), el('navHead')]) {
    if (head.dataset.state !== signals.NS) head.dataset.state = signals.NS;
    head.classList.toggle('idle', !sim.started);
  }
  const tag = el('phaseTag');
  if (tag.dataset.tone !== tone) tag.dataset.tone = tone;
  setText('phaseTag', PLAIN_NAME[sim.state]);
  const progress = Math.min(1, sim.phaseElapsed / sim.phaseDuration).toFixed(3);
  for (const li of phaseStripItems) {
    const current = li.dataset.state === sim.state;
    li.classList.toggle('current', current);
    if (current) li.style.setProperty('--p', progress);
  }

  // One-shot effects: a light pulse on every phase change, a lamp test on Start.
  if (ui.state !== null && ui.state !== sim.state) {
    restartAnimation(wrap, 'pulse');
    restartAnimation(tag, 'flash');
    restartAnimation(el('infoPhase'), 'swap');
  }
  if (sim.started && !ui.started) lampTest();
  ui.state = sim.state;
  ui.started = sim.started;
}

function renderInfo() {
  const info = STATES[sim.state];
  const panel = document.querySelector('.info-panel');
  if (panel.dataset.tone !== info.tone) panel.dataset.tone = info.tone;
  setText('infoPhase', PLAIN_NAME[sim.state]);
  setText('infoStateCode', sim.state);
  const remaining = Math.max(0, sim.phaseDuration - sim.phaseElapsed);
  setText('infoRemaining', remaining.toFixed(1));
  readoutEl = readoutEl || document.querySelector('.readout');
  readoutEl.classList.toggle('ending', sim.running && settings.mode === 'auto' && info.kind === 'service' && remaining > 0 && remaining <= 3);
  el('phaseProgress').style.width = Math.min(100, (sim.phaseElapsed / sim.phaseDuration) * 100).toFixed(1) + '%';

  let note;
  let warn = false;
  if (!sim.started) note = settings.mode === 'auto' ? 'Press Start to run the automatic cycle.' : 'Press Start, then use Manual Next Phase to step through δ.';
  else if (!sim.running) note = 'Paused — all timers are frozen.';
  else if (settings.mode === 'auto') note = info.kind === 'clearance' ? 'Safety gap — it always runs its full time.' : 'The light changes by itself when the timer reaches 0.';
  else if (info.kind === 'clearance') {
    note = remaining > 0 ? `Protected clearance — Next unlocks in ${remaining.toFixed(1)} s.` : 'Clearance complete — press Manual Next Phase.';
    warn = remaining > 0;
  } else note = remaining > 0 ? 'Manual — press Next to end this phase (planned time shown).' : 'Manual hold — press Manual Next Phase when ready.';
  setText('infoRemainingNote', note);
  el('infoRemainingNote').classList.toggle('warn', warn);

  const A = activeSetOf(bitsOf(sim.state));
  setText('infoActive', A.length ? A.map(m => MOVEMENT_LABEL[m]).join(', ') : 'Nobody — the junction is emptying');
  const edge = delta(sim.state, currentInputs());
  let nextText = edge ? PLAIN_NAME[edge.to] : '—';
  if (edge && edge.to === 'PED_WALK') nextText += ' (someone pressed the button)';
  setText('infoNext', nextText);

  const signals = info.signals;
  renderSignalWord('infoNS', signals.NS, signals.NS);
  renderSignalWord('infoEW', signals.EW, signals.EW);
  const pedText = signals.PED === 'WALK' ? 'WALK'
    : signals.PED === 'CLEARANCE' ? 'FINISH CROSSING'
    : sim.P ? 'WAIT — button pressed' : 'WAIT';
  renderSignalWord('infoPed', signals.PED, pedText);
  setText('infoResume', sim.R ? (sim.R === 'NS' ? 'North–South cars' : 'East–West cars') : '—');
  renderLiveSentence(remaining);
}

function renderSignalWord(id, value, text) {
  const node = el(id);
  if (node.dataset.v !== value) node.dataset.v = value;
  setText(id, text);
}

function renderControls() {
  el('btnStart').disabled = sim.started;
  el('btnPause').disabled = !sim.running;
  el('btnResume').disabled = !(sim.started && !sim.running);
  el('btnNext').disabled = !sim.running;
  el('btnNext').classList.toggle('emph', settings.mode === 'manual' && sim.running);
  el('btnPed').classList.toggle('pending', sim.P);
  setText('btnPedLabel', sim.P ? 'Request pending · P = 1' : 'Pedestrian Request');
  el('modeAuto').checked = settings.mode === 'auto';
  el('modeManual').checked = settings.mode === 'manual';
  el('speed' + settings.speed).checked = true;
  if (ui.mode !== settings.mode || ui.speed !== settings.speed) {
    ui.mode = settings.mode;
    ui.speed = settings.speed;
    positionSegThumbs();
  }
}

function renderMonitor() {
  const b = bitsOf(sim.state);
  for (const m of MOVEMENTS) {
    const box = el('mon' + m);
    box.classList.toggle('on', b[m] === 1);
    const value = String(b[m]);
    const bEl = box.querySelector('b');
    if (bEl.textContent !== value) {
      bEl.textContent = value;
      restartAnimation(bEl, 'flip');
    }
  }
  const safe = evaluateSafety(b.NS, b.EW, b.PED);
  setText('monResult', safe ? 'SAFE' : 'UNSAFE');
  el('monResult').className = 'safe-result ' + (safe ? 'safe' : 'unsafe');
  const t1 = +!(b.NS && b.EW), t2 = +!(b.NS && b.PED), t3 = +!(b.EW && b.PED);
  setText('monExpr', `SAFE = ¬(${b.NS}∧${b.EW}) ∧ ¬(${b.NS}∧${b.PED}) ∧ ¬(${b.EW}∧${b.PED}) = ${t1} ∧ ${t2} ∧ ${t3} = ${safe ? 1 : 0}`);
  const A = activeSetOf(b);
  setText('monSet', `A = ${fmtSet(A)}`);
  setText('monState', sim.state);
  const edge = delta(sim.state, currentInputs());
  setText('monNext', edge ? `${edge.to}  (${edge.label})` : '—');
  const pairs = conflictingPairsWithin(A);
  setText('monConflict', pairs.length ? `YES — ${pairs.map(fmtPair).join(', ')} ∈ C` : 'No — A contains no pair of C');
  el('monConflict').style.color = pairs.length ? 'var(--red)' : 'var(--green)';

  const g = sim.lastGuard;
  if (g) {
    setText('monGuardWhen', `${g.test ? 'safety test · ' : ''}${g.from} → ${g.to} at T+${fmtClock(g.time)}`);
    setHTML('monGuard', g.checks.map(c => `<li class="${c.pass ? 'pass' : 'fail'}"><span>${esc(c.name)}</span></li>`).join(''));
  } else {
    setText('monGuardWhen', '');
    setHTML('monGuard', '<li class="muted">No transition checked yet.</li>');
  }

  const box = el('monBlocked');
  const blk = sim.lastBlocked;
  if (!blk) {
    box.className = 'blocked-box';
    setHTML('monBlocked', 'No unsafe or premature transition attempted.');
  } else {
    const head = blk.kind === 'warn' ? 'REFUSED — clearance protected' : 'UNSAFE — transition prevented';
    const html = `<b>${head}</b> · T+${fmtClock(blk.time)}<br>${esc(blk.title)}${blk.to ? ` <span class="mono">(${esc(blk.from)} → ${esc(blk.to)})</span>` : ''}`
      + `<ul style="margin:6px 0 0;padding-left:18px">${blk.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`;
    setHTML('monBlocked', html);
    if (!box.classList.contains('error')) box.classList.add('error');
    if (blk.seq !== renderedBlockSeq) {
      renderedBlockSeq = blk.seq;
      restartAnimation(box, 'flash');
      if (blk.pairs) {
        const keys = blk.pairs.map(p => p.slice().sort().join('-'));
        document.querySelectorAll('#conflictGraph line').forEach(line => {
          if (keys.includes(line.dataset.pair)) restartAnimation(line, 'alarm');
        });
      }
    }
  }
}

function renderStats() {
  const s = sim.stats;
  const waitingTotal = totalWaiting();
  setNumber('stGenerated', s.generated);
  setNumber('stPassed', s.passed);
  setNumber('stWaiting', waitingTotal);
  setNumber('stMaxQueue', s.maxQueue);
  setText('stMaxQueueWhere', s.maxQueueWhere ? `${s.maxQueueWhere} approach` : '');
  setNumber('stCycles', s.cycles);
  setNumber('stPedServed', s.pedServed);
  setText('stPedRequested', `${s.pedRequests} requested`);
  setNumber('stAvgWait', s.releasedCount ? s.totalStoppedTime / s.releasedCount : 0, 1, ' s');
  setNumber('stThroughput', sim.time > 5 ? s.passed / (sim.time / 60) : 0, 1);
  setText('stBlocked', String(s.blocked));
  setText('stTransitions', String(s.transitions));

  const level = densityLevel(waitingTotal);
  const tag = el('densityLabel');
  if (tag.dataset.level !== level) tag.dataset.level = level;
  setText('densityLabel', `Density: ${level}`);

  updateQueueFigure();
  for (const key of APPROACH_KEYS) {
    const q = countWaiting(key);
    const ratio = q / VEHICLE.maxQueue;
    const fill = el('qbar-' + key);
    fill.style.width = (Math.min(1, ratio) * 100).toFixed(1) + '%';
    fill.style.background = ratio < 0.3 ? 'var(--green)' : ratio < 0.6 ? 'var(--amber)' : ratio < 0.85 ? 'var(--dontwalk)' : 'var(--red)';
    setText('qcount-' + key, String(q));
  }

  const values = sim.history;
  const peak = values.length ? Math.max(...values) : 0;
  const scale = Math.max(10, peak);
  const offset = historyBars.length - values.length;
  historyBars.forEach((bar, i) => {
    const v = i >= offset ? values[i - offset] : 0;
    const h = (v / scale) * 100;
    const css = (v > 0 ? Math.max(3, h) : 0).toFixed(1) + '%';
    if (bar.style.height !== css) bar.style.height = css;
    bar.title = i >= offset ? `${v} waiting` : '';
  });
  setText('historyMax', values.length ? `(peak ${peak})` : '');
}

function renderLog() {
  if (renderedLogVersion === logVersion) return;
  renderedLogVersion = logVersion;
  const list = el('eventLog');
  list.textContent = '';
  if (!eventLog.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'The log is empty.';
    list.appendChild(li);
  } else {
    const frag = document.createDocumentFragment();
    for (const entry of eventLog.slice(0, 120)) {
      const li = document.createElement('li');
      li.className = 't-' + entry.type + (ui.logReady && entry.id > ui.logTopId ? ' fresh' : '');
      const time = document.createElement('time');
      time.textContent = 'T+' + fmtClock(entry.t);
      const msg = document.createElement('span');
      msg.textContent = entry.message;
      li.append(time, msg);
      frag.appendChild(li);
    }
    list.appendChild(frag);
  }
  if (eventLog.length) ui.logTopId = Math.max(ui.logTopId, eventLog[0].id);
  ui.logReady = true;
  setText('logCount', `${eventLog.length} event${eventLog.length === 1 ? '' : 's'}`);
}

function renderMath() {
  const edge = delta(sim.state, currentInputs());
  const nextId = edge ? edge.id : null;
  const takenId = sim.lastTransition ? sim.lastTransition.id : null;

  // A. FSM
  setText('fsmCurrent', sim.state);
  setText('fsmNext', edge ? `${edge.to} via ${edge.label}` : '—');
  for (const g of fsmNodeEls) g.classList.toggle('current', g.dataset.state === sim.state);
  for (const g of fsmEdgeEls) {
    const id = g.dataset.edge;
    const isNext = id === nextId;
    const isTaken = id === takenId && !isNext;
    g.classList.toggle('next', isNext);
    g.classList.toggle('taken', isTaken);
    const marker = isNext ? 'url(#arrow-next)' : isTaken ? 'url(#arrow-taken)' : 'url(#arrow)';
    const path = g.firstChild;
    if (path.getAttribute('marker-end') !== marker) path.setAttribute('marker-end', marker);
  }
  for (const row of transitionRowEls) {
    row.classList.toggle('is-next', row.dataset.edge === nextId);
    row.classList.toggle('is-taken', row.dataset.edge === takenId && row.dataset.edge !== nextId);
  }

  if (fsmHover && fsmHoverFrom !== sim.state) showRelay(fsmHover);

  // B. Graph theory
  for (const row of degreeRowEls) row.classList.toggle('is-current', row.dataset.state === sim.state);
  setText('walkPath', sim.visited.join(' → ') + (sim.visited.length >= 10 ? ' …' : ''));
  const b = bitsOf(sim.state);
  const A = activeSetOf(b);
  document.querySelectorAll('#conflictGraph .cg-node').forEach(g => g.classList.toggle('active', A.includes(g.dataset.m)));

  // C. Set theory
  const complement = MOVEMENTS.filter(m => !A.includes(m));
  const parts = [];
  parts.push(`<div>M = {NS, EW, PED} <em>all movements, |M| = 3</em></div>`);
  parts.push(`<div>Q = {${STATE_IDS.join(', ')}} <em>|Q| = ${STATE_IDS.length}</em></div>`);
  parts.push(`<div class="hl">A = ${fmtSet(A)} <em>active now — ${A.length ? A.map(m => MOVEMENT_LABEL[m]).join(', ') : 'nobody holds the right of way'}</em></div>`);
  parts.push(`<div>M \\ A = ${fmtSet(complement)} <em>must stop</em></div>`);
  const counts = [];
  const nonEmpty = [];
  for (const key of APPROACH_KEYS) {
    const ids = sim.approaches[key].vehicles.filter(v => !v.released).map(v => 'v' + v.id);
    counts.push(ids.length);
    if (ids.length) nonEmpty.push(key);
    const shown = ids.length > 5 ? ids.slice(0, 5).join(', ') + ', …' : ids.join(', ');
    parts.push(`<div>V<sub>${key}</sub> = ${ids.length ? '{' + shown + '}' : '∅'} <em>|V<sub>${key}</sub>| = ${ids.length}</em></div>`);
  }
  const total = counts.reduce((x, y) => x + y, 0);
  parts.push(`<div>W = ${fmtSet(nonEmpty)} <em>approaches that have a queue</em></div>`);
  parts.push(`<div class="hl">|V<sub>N</sub> ∪ V<sub>S</sub> ∪ V<sub>E</sub> ∪ V<sub>W</sub>| = ${counts.join(' + ')} = ${total} <em>disjoint sets, so sizes add</em></div>`);
  parts.push(`<div>A ⊆ M ✓ · |A| = ${A.length} ${A.length <= 1 ? '≤ 1 ✓' : '> 1 ✗'}</div>`);
  setHTML('setsLive', parts.join(''));

  // D. Relations
  const inside = conflictingPairsWithin(A);
  setText('relLive', inside.length ? `A × A ∩ C = {${inside.map(fmtPair).join(', ')}} ✗ conflict` : `A = ${fmtSet(A)} → A × A ∩ C = ∅ ✓ no conflict`);

  // E. Boolean algebra
  const liveIndex = b.NS * 4 + b.EW * 2 + b.PED;
  truthRowEls.forEach((row, i) => row.classList.toggle('live', i === liveIndex));

  // F. Functions
  const lt = sim.lastTransition;
  if (lt && ui.tokenFor !== lt) {
    ui.tokenFor = lt;
    animateToken(lt.id);
  }
  setText('funcLast', lt ? `δ(${lt.from}, ${inputName(lt.input)}${memoryNote(lt.from, lt.P, lt.R)}) = ${lt.to}` : '— (no transition yet)');
  setText('funcNext', edge ? `δ(${sim.state}, T${memoryNote(sim.state, sim.P, sim.R)}) = ${edge.to}` : '—');
  const sig = STATES[sim.state].signals;
  setText('funcLambda', `λ(${sim.state}) = (${sig.NS}, ${sig.EW}, ${sig.PED})`);
  setText('funcAlpha', `α(${sim.state}) = ${fmtSet(A)}`);
  setText('funcCompose', `SAFE(β(λ(q))) = SAFE(${b.NS}, ${b.EW}, ${b.PED}) = ${evaluateSafety(b.NS, b.EW, b.PED) ? 1 : 0}`);
  setHTML('funcHistory', sim.transitionHistory.length
    ? sim.transitionHistory.slice(0, 6).map(r => `<li>T+${fmtClock(r.time)} δ(${r.from}, ${inputName(r.input)}${memoryNote(r.from, r.P, r.R)}) = ${r.to}</li>`).join('')
    : '<li class="muted">No transitions yet.</li>');
}

/* ---------- moving objects (every frame) ---------- */

function renderMovingObjects() {
  const layer = el('vehicleLayer');
  for (const key of APPROACH_KEYS) {
    const cfg = APPROACHES[key];
    for (const v of sim.approaches[key].vehicles) {
      if (!v.el) {
        const node = document.createElement('div');
        node.className = 'vehicle' + (v.isBus ? ' bus' : '');
        node.style.setProperty('--vc', v.color);
        node.style.height = v.len + 'px';
        node.innerHTML = '<i class="beam"></i><i class="lights front"></i><i class="lights rear"></i>';
        layer.appendChild(node);
        v.el = node;
      }
      const front = cfg.spawn + cfg.sign * v.d;
      const center = front - cfg.sign * v.len / 2;
      const cx = cfg.axis === 'y' ? cfg.lane : center;
      const cy = cfg.axis === 'y' ? center : cfg.lane;
      v.el.style.transform = `translate(${(cx - VEHICLE.width / 2).toFixed(1)}px, ${(cy - v.len / 2).toFixed(1)}px) rotate(${cfg.rotate}deg)`;
      v.el.classList.toggle('braking', !v.released && v.vel < 15);
    }
  }
  const pedLayer = el('pedLayer');
  for (const p of sim.pedestrians) {
    if (!p.el) {
      const node = document.createElement('div');
      node.className = 'walker';
      node.style.setProperty('--pc', p.color);
      node.innerHTML = '<i></i>';
      node.firstChild.style.animationDelay = (-Math.random() * 0.4).toFixed(2) + 's';
      pedLayer.appendChild(node);
      p.el = node;
    }
    const cw = p.cw;
    const along = p.dir === 1 ? cw.from + (cw.to - cw.from) * p.progress : cw.to - (cw.to - cw.from) * p.progress;
    const x = cw.axis === 'x' ? along : cw.fixed + p.offset;
    const y = cw.axis === 'x' ? cw.fixed + p.offset : along;
    p.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
}

function clearMovingObjects() {
  el('vehicleLayer').textContent = '';
  el('pedLayer').textContent = '';
}

/** Scales the fixed 720 × 720 drawing to the available width. */
function fitIntersection() {
  const width = el('intersectionWrap').clientWidth;
  if (width > 0) el('intersection').style.transform = `scale(${width / ROAD.size})`;
}


/* ---------- signal timing diagram (canvas) ---------- */

const TIMING_COLORS = Object.freeze({
  GREEN: '#22e38c', YELLOW: '#ffb21a', RED: '#4a1814',
  WALK: '#e8f1ff', CLEARANCE: '#ff6a2b', STOP: '#2b1b14',
});

/** Draws one row per movement (NS, EW, PED) for the last 60 s of the timeline. */
function drawTimingDiagram() {
  const canvas = el('timingCanvas');
  if (!canvas) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const wide = w >= 560;
  const rowNames = wide ? ['North–South', 'East–West', 'Walk'] : ['N–S', 'E–W', 'Walk'];
  const labelW = wide ? 84 : 42;
  const axisH = 16;
  const gap = 5;
  const rowH = (h - axisH - gap * 2) / 3;
  const span = 60;
  const now = sim.time;
  const t0 = now - span;
  const x = t => labelW + ((t - t0) / span) * (w - labelW - 2);
  const rowY = i => i * (rowH + gap);

  ctx.textBaseline = 'middle';
  ctx.font = '700 13.5px "Archivo", sans-serif';
  if ('fontStretch' in ctx) ctx.fontStretch = 'condensed';
  MOVEMENTS.forEach((m, i) => {
    ctx.fillStyle = '#9a968c';
    ctx.fillText(rowNames[i].toUpperCase(), 0, rowY(i) + rowH / 2 + 1);
    ctx.fillStyle = '#0e0f12';
    ctx.fillRect(labelW, rowY(i), w - labelW, rowH);
  });

  const tl = sim.timeline;
  for (let k = 0; k < tl.length; k++) {
    const segEnd = k + 1 < tl.length ? tl[k + 1].t : now;
    if (segEnd <= t0) continue;
    const segStart = Math.max(tl[k].t, t0);
    const signals = STATES[tl[k].state].signals;
    MOVEMENTS.forEach((m, i) => {
      const value = signals[m];
      const x1 = x(segStart);
      const width = Math.max(0, x(segEnd) - x1 - 1);
      ctx.fillStyle = TIMING_COLORS[value];
      if (value === 'GREEN' || value === 'WALK') { ctx.shadowColor = TIMING_COLORS[value]; ctx.shadowBlur = 8; }
      ctx.fillRect(x1, rowY(i), width, rowH);
      ctx.shadowBlur = 0;
    });
  }

  // time axis every 10 s, and the "now" cursor on the right
  ctx.textBaseline = 'top';
  ctx.font = '500 11px "JetBrains Mono", monospace';
  const axisY = rowY(3) - gap;
  for (let s = Math.max(0, Math.ceil(t0 / 10) * 10); s <= now + 0.001; s += 10) {
    const xx = x(s);
    ctx.fillStyle = '#3a3b40';
    ctx.fillRect(xx, 0, 1, axisY);
    ctx.fillStyle = '#66635c';
    ctx.fillText(`${Math.round(s)}s`, xx + 3, axisY + 4);
  }
  ctx.fillStyle = '#f2efe6';
  ctx.fillRect(w - 2, 0, 2, axisY);
  if (!sim.started) {
    ctx.fillStyle = '#9a968c';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    if ('fontStretch' in ctx) ctx.fontStretch = 'normal';
    ctx.font = '500 14px "Archivo", sans-serif';
    ctx.fillText('Press Start — the diagram scrolls as the signals change', labelW + (w - labelW) / 2, axisY / 2);
    ctx.textAlign = 'start';
  }
}

/* ---------- signal timings, in plain words ---------- */

const CYCLE_ORDER = Object.freeze(['NS_GREEN', 'NS_YELLOW', 'ALL_RED_AFTER_NS', 'EW_GREEN', 'EW_YELLOW', 'ALL_RED_AFTER_EW']);
const rangeIdOf = field => 'r' + field.inputId.slice(1);   // tGreen -> rGreen
const fmtSec = v => (Math.round(v * 10) / 10).toString();

/** The values typed or dragged so far (falls back to the applied value if a box is invalid). */
function previewTimings() {
  const values = {};
  for (const f of TIMING_FIELDS) {
    const r = validateTiming(el(f.inputId).value, f);
    values[f.key] = r.ok ? r.value : settings.timings[f.key];
  }
  return values;
}

/** Updates the big numbers and slider fills on the timing cards. */
function syncTimingCards(values, syncRanges) {
  for (const f of TIMING_FIELDS) {
    const range = el(rangeIdOf(f));
    if (syncRanges) {
      range.value = String(Math.round(values[f.key]));
      el(f.inputId).value = String(values[f.key]);
    }
    const pct = ((Number(range.value) - f.min) / (f.max - f.min)) * 100;
    range.style.setProperty('--fill', pct.toFixed(1) + '%');
    const out = el('o-' + f.key);
    const text = fmtSec(values[f.key]);
    if (out.firstChild.nodeValue !== text) {
      out.firstChild.nodeValue = text;
      restartAnimation(out, 'bump');
    }
  }
}

let cycleKey = '';
/** Draws the one-cycle bar and the plain-language facts underneath it. */
function renderTimingInsights(values) {
  const key = JSON.stringify(values);
  if (key === cycleKey) return;
  cycleKey = key;
  const g = values.green, y = values.yellow, ar = values.allRed, walk = values.pedWalk, clear = values.pedClear;
  const cycle = 2 * (g + y + ar);
  const segs = [['green', g, 'N–S go'], ['yellow', y, ''], ['red', ar, ''], ['green', g, 'E–W go'], ['yellow', y, ''], ['red', ar, '']];
  const bar = el('cycleBar');
  if (!bar.children.length) {
    bar.innerHTML = segs.map(([c]) => `<div class="seg" data-c="${c}"><span></span></div>`).join('') + '<i class="playhead"></i>';
    el('cycleBarPed').innerHTML = '<div class="seg" data-c="walk"><span></span></div><div class="seg" data-c="dontwalk"><span></span></div><i class="playhead off"></i>';
  }
  Array.from(bar.querySelectorAll('.seg')).forEach((seg, i) => {
    const [, secs, label] = segs[i];
    seg.style.flexGrow = String(secs);
    seg.firstChild.textContent = label ? `${label} ${fmtSec(secs)} s` : `${fmtSec(secs)} s`;
    seg.classList.toggle('tiny', secs / cycle < 0.035);
    seg.title = `${label || (segs[i][0] === 'yellow' ? 'Yellow' : 'All-red')}: ${fmtSec(secs)} s`;
  });
  bar.style.setProperty('--cycle', cycle + 's');
  const ped = el('cycleBarPed');
  ped.style.width = Math.min(100, ((walk + clear) / cycle) * 100).toFixed(1) + '%';
  const [walkSeg, clearSeg] = ped.querySelectorAll('.seg');
  walkSeg.style.flexGrow = String(walk);
  clearSeg.style.flexGrow = String(clear);
  walkSeg.firstChild.textContent = `Walk ${fmtSec(walk)} s`;
  clearSeg.firstChild.textContent = `${fmtSec(clear)} s`;
  setText('cycleTotal', fmtSec(cycle));
  const red = cycle - g - y;
  setHTML('cycleFacts', [
    `Each road gets <b>${fmtSec(g)} s</b> of green in every <b>${fmtSec(cycle)} s</b> cycle.`,
    `While one road goes, the other waits at red for <b>${fmtSec(red)} s</b>.`,
    `<b>${fmtSec(2 * (y + ar))} s</b> of every cycle are safety gaps (yellow + all-red) — they are what prevents crashes.`,
    `A pedestrian request adds <b>${fmtSec(walk + clear)} s</b>, once, at the next all-red.`,
  ].map(t => `<li>${t}</li>`).join(''));
}

function updateTimingPreview() {
  const values = previewTimings();
  syncTimingCards(values, false);
  renderTimingInsights(values);
}

function afterTimingsChange() {
  syncTimingCards(settings.timings, false);
  renderTimingInsights(previewTimings());
  renderStoryNumbers();
}

/** Moves the white marker on the cycle bar to where the live signal is. */
function renderCyclePlayhead() {
  const bar = el('cycleBar');
  const head = bar.querySelector('.playhead');
  const pedHead = el('cycleBarPed').querySelector('.playhead');
  if (!head || !pedHead) return;
  bar.classList.toggle('idle', !sim.started);
  if (!sim.started) {
    head.classList.remove('off');
    head.style.left = '';
    pedHead.classList.add('off');
    return;
  }
  const t = settings.timings;
  const durs = [t.green, t.yellow, t.allRed, t.green, t.yellow, t.allRed];
  const idx = CYCLE_ORDER.indexOf(sim.state);
  if (idx >= 0) {
    const before = durs.slice(0, idx).reduce((a, b) => a + b, 0);
    const frac = (before + Math.min(sim.phaseElapsed, durs[idx])) / durs.reduce((a, b) => a + b, 0);
    head.style.left = (frac * 100).toFixed(2) + '%';
    head.classList.remove('off');
    pedHead.classList.add('off');
  } else {
    const done = sim.state === 'PED_WALK' ? Math.min(sim.phaseElapsed, t.pedWalk) : t.pedWalk + Math.min(sim.phaseElapsed, t.pedClear);
    pedHead.style.left = ((done / (t.pedWalk + t.pedClear)) * 100).toFixed(2) + '%';
    pedHead.classList.remove('off');
    head.classList.add('off');
  }
}

/* ---------- "How a traffic light thinks": scroll story ---------- */

let storyStep = 0;
let storyCycleTimer = 0;

/** Shows one FSM state in the story junction, using the real output function λ. */
function setStoryState(state) {
  const visual = el('storyVisual');
  const signals = STATES[state].signals;
  visual.dataset.ns = signals.NS;
  visual.dataset.ew = signals.EW;
  visual.dataset.ped = signals.PED;
  const phase = el('storyPhase');
  phase.dataset.tone = STATES[state].tone;
  phase.textContent = PLAIN_NAME[state];
  const A = activeSetOf(bitsOf(state));
  const who = { NS: 'North–South cars', EW: 'East–West cars', PED: 'pedestrians' };
  el('storyWho').textContent = A.length ? `Who may go: ${A.map(m => who[m]).join(', ')}` : 'Who may go: nobody — the junction empties';
}

function setStoryStep(n) {
  if (n === storyStep) return;
  storyStep = n;
  const steps = Array.from(document.querySelectorAll('.story-step'));
  steps.forEach(step => step.classList.toggle('active', Number(step.dataset.step) === n));
  Array.from(el('storyDots').children).forEach((dot, i) => dot.classList.toggle('on', i < n));
  el('storyVisual').dataset.step = String(n);
  clearInterval(storyCycleTimer);
  const state = steps[n - 1].dataset.state;
  if (state === 'CYCLE') {
    let i = 0;
    setStoryState(CYCLE_ORDER[0]);
    storyCycleTimer = setInterval(() => { i = (i + 1) % CYCLE_ORDER.length; setStoryState(CYCLE_ORDER[i]); }, 1300);
  } else {
    setStoryState(state);
  }
}

function renderStoryNumbers() {
  const t = settings.timings;
  const cycle = 2 * (t.green + t.yellow + t.allRed);
  document.querySelectorAll('.story-card [data-t]').forEach(b => {
    b.textContent = fmtSec(b.dataset.t === 'cycle' ? cycle : t[b.dataset.t]);
  });
}

function setupStory() {
  const steps = document.querySelectorAll('.story-step');
  if ('IntersectionObserver' in window) {
    const storyObserver = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) setStoryStep(Number(entry.target.dataset.step));
    }, { rootMargin: window.matchMedia('(max-width: 860px)').matches ? '-66% 0px -26% 0px' : '-45% 0px -45% 0px' });
    steps.forEach(step => storyObserver.observe(step));
  }
  setStoryStep(1);
  renderStoryNumbers();
}

/* ---------- scroll experience: road car, parallax, progress ---------- */

const scrollUi = { lastY: 0, dir: 1, carY: 12, raf: 0, brakeTimer: 0, marks: [], laneRules: [], titles: [], rebuildTimer: 0, dragging: false };
const scrollMax = () => Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
const carTrackY = (p, height) => 12 + p * (height - 12 - 44);

/** One small signal per section on the road; it turns green once the car has passed it. */
function buildRoadMarks() {
  const road = el('scrollRoad');
  const holder = el('srMarks');
  holder.textContent = '';
  scrollUi.marks = [];
  if (!road || !road.offsetWidth) return;
  const height = road.clientHeight;
  const max = scrollMax();
  document.querySelectorAll('#navLinks a').forEach(link => {
    const target = document.querySelector(link.getAttribute('href'));
    if (!target || !link.offsetParent || !target.offsetParent && getComputedStyle(target).position !== 'fixed' && !target.getClientRects().length) return;
    const top = target.getBoundingClientRect().top + window.scrollY - 70;
    const p = Math.min(1, Math.max(0, top / max));
    const mark = document.createElement('button');
    mark.type = 'button';
    mark.className = 'sr-mark';
    mark.tabIndex = -1;
    mark.style.top = (carTrackY(p, height) + 16).toFixed(0) + 'px';
    mark.innerHTML = '<span></span><i></i>';
    mark.firstChild.textContent = link.textContent;
    mark.addEventListener('click', () => target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' }));
    holder.appendChild(mark);
    scrollUi.marks.push({ p, mark });
  });
  requestScrollTick();
}

function requestScrollTick() {
  if (!scrollUi.raf) scrollUi.raf = requestAnimationFrame(tickScrollUi);
}

function onScrollUi() {
  const y = window.scrollY;
  if (y !== scrollUi.lastY) scrollUi.dir = y > scrollUi.lastY ? 1 : -1;
  scrollUi.lastY = y;
  const car = el('srCar');
  car.classList.remove('braking');
  clearTimeout(scrollUi.brakeTimer);
  scrollUi.brakeTimer = setTimeout(() => car.classList.add('braking'), 160);
  requestScrollTick();
}

function tickScrollUi() {
  scrollUi.raf = 0;
  const y = window.scrollY;
  const p = Math.min(1, Math.max(0, y / scrollMax()));

  // Header drifts up and fades as the page scrolls (parallax)
  const brand = document.querySelector('.app-header .brand');
  if (y < 700 && !reduceMotion) {
    brand.style.transform = `translateY(${(y * 0.3).toFixed(1)}px)`;
    brand.style.opacity = Math.max(0, 1 - y / 360).toFixed(3);
  }
  el('sectionNav').classList.toggle('scrolled', y > 160);
  el('navProgress').style.transform = `scaleX(${p.toFixed(4)})`;

  // Lane markings under section titles slide with the scroll
  for (const rule of scrollUi.laneRules) rule.style.backgroundPosition = `${(-y * 0.6).toFixed(0)}px 0`;

  // Big titles drift up into place as their section comes into view
  if (!reduceMotion) {
    for (const h2 of scrollUi.titles) {
      const r = h2.parentElement.getBoundingClientRect();
      if (r.bottom < -100 || r.top > window.innerHeight + 100) continue;
      const off = -36 * Math.min(1, Math.max(0, (r.top - window.innerHeight * 0.55) / (window.innerHeight * 0.45)));
      h2.style.transform = `translateY(${off.toFixed(1)}px)`;
    }
  }

  // Story progress rail
  const steps = el('storySteps');
  if (steps) {
    const r = steps.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (window.innerHeight * 0.5 - r.top) / r.height));
    el('storyRail').style.transform = `scaleY(${frac.toFixed(4)})`;
  }

  // The car on the road (desktop only)
  const road = el('scrollRoad');
  let moving = updateJourney();
  if (road && road.offsetWidth) {
    const target = carTrackY(p, road.clientHeight);
    if (!scrollUi.dragging) {
      scrollUi.carY += (target - scrollUi.carY) * (reduceMotion ? 1 : 0.18);
      if (Math.abs(target - scrollUi.carY) < 0.3) scrollUi.carY = target; else moving = true;
    }
    el('srCarWrap').style.transform = `translateY(${scrollUi.carY.toFixed(1)}px)`;
    el('srCar').style.transform = `rotate(${scrollUi.dir > 0 ? 180 : 0}deg)`;
    el('srLane').style.backgroundPosition = `0 ${(-y * 0.9).toFixed(0)}px`;
    const carP = (scrollUi.carY - 12) / Math.max(1, road.clientHeight - 56);
    for (const m of scrollUi.marks) m.mark.classList.toggle('passed', carP >= m.p - 0.001);
  }
  if (moving) requestScrollTick();
}

function setupScrollExperience() {
  scrollUi.laneRules = Array.from(document.querySelectorAll('.lane-rule'));
  scrollUi.titles = Array.from(document.querySelectorAll('.section-title h2'));
  el('srCar').classList.add('braking');
  window.addEventListener('scroll', onScrollUi, { passive: true });
  const rebuild = () => { clearTimeout(scrollUi.rebuildTimer); scrollUi.rebuildTimer = setTimeout(() => { layoutJourney(); buildRoadMarks(); }, 200); };
  window.addEventListener('resize', rebuild);
  if ('ResizeObserver' in window) {
    const pageObserver = new ResizeObserver(rebuild);
    pageObserver.observe(document.querySelector('main'));
  }
  buildRoadMarks();
  requestScrollTick();
}

/** Wraps each word of the big section titles so they can rise in one by one. */
function splitTitles() {
  document.querySelectorAll('.section-title h2').forEach(h => {
    const text = h.textContent.trim();
    h.setAttribute('aria-label', text);
    h.innerHTML = text.split(/\s+/).map((w, i) => `<span class="w" aria-hidden="true"><span style="--i:${i}">${esc(w)}</span></span>`).join(' ');
  });
}

/* ---------- living sky: day → sunset → night → dawn (canvas behind the glass) ---------- */

const SKY_PERIOD = 150;                          // seconds for one full day in Auto mode
const SKY_TARGET = Object.freeze({ day: 0.2, night: 0.7 });
// [time of day 0..1, zenith colour, horizon colour]
const SKY_STOPS = [
  [0.00, [22, 62, 124], [96, 152, 208]],
  [0.33, [22, 62, 124], [96, 152, 208]],
  [0.40, [36, 56, 110], [230, 142, 88]],
  [0.46, [26, 30, 76], [196, 88, 118]],
  [0.53, [10, 13, 34], [42, 44, 90]],
  [0.60, [4, 6, 15], [12, 17, 38]],
  [0.86, [4, 6, 15], [12, 17, 38]],
  [0.92, [26, 33, 80], [212, 124, 104]],
  [1.00, [22, 62, 124], [96, 152, 208]],
];
const sky = { mode: 'auto', t: 0.3, last: 0, lastDraw: 0, night: -1, label: '', stars: [], clouds: [], skyline: [], w: 0, h: 0, dirty: true };

const lerp = (a, b, k) => a + (b - a) * k;
const mixRgb = (a, b, k) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
const rgbStr = (c, a = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
const smooth01 = x => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

function skyColours(t) {
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    const [t0, z0, h0] = SKY_STOPS[i];
    const [t1, z1, h1] = SKY_STOPS[i + 1];
    if (t >= t0 && t <= t1) {
      const k = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
      return [mixRgb(z0, z1, k), mixRgb(h0, h1, k)];
    }
  }
  return [SKY_STOPS[0][1], SKY_STOPS[0][2]];
}

/** 0 = full day, 1 = full night. */
function nightAt(t) {
  if (t < 0.36) return 0;
  if (t < 0.56) return smooth01((t - 0.36) / 0.2);
  if (t < 0.86) return 1;
  if (t < 0.97) return 1 - smooth01((t - 0.86) / 0.11);
  return 0;
}

function skyLabelAt(t) {
  if (t >= 0.36 && t < 0.52) return 'Sunset';
  if (t >= 0.52 && t < 0.86) return 'Night';
  if (t >= 0.86 && t < 0.97) return 'Dawn';
  return 'Day';
}

/** Random but fixed stars, clouds and a city skyline for the current window size. */
function buildSkyScene() {
  const canvas = el('sky');
  sky.w = canvas.width = Math.max(1, window.innerWidth);
  sky.h = canvas.height = Math.max(1, window.innerHeight);
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  sky.stars = Array.from({ length: 190 }, () => ({ x: rand(), y: Math.pow(rand(), 1.4) * 0.78, r: rand() < 0.12 ? 2 : 1, a: 0.35 + rand() * 0.65, sp: 0.6 + rand() * 2, ph: rand() * 6.3 }));
  sky.clouds = Array.from({ length: 7 }, () => ({ x: rand() * 1.4, y: 0.08 + rand() * 0.4, sx: 160 + rand() * 220, sy: 34 + rand() * 46, v: 0.0035 + rand() * 0.006, a: 0.45 + rand() * 0.4 }));
  sky.skyline = [];
  for (let x = -10; x < sky.w + 10;) {
    const bw = 36 + rand() * 90;
    const bh = 50 + rand() * 150;
    const windows = [];
    for (let wy = 12; wy < bh - 10; wy += 13) for (let wx = 7; wx < bw - 8; wx += 11) if (rand() < 0.32) windows.push([wx, wy]);
    sky.skyline.push({ x, w: bw, h: bh, windows });
    x += bw + 2 + rand() * 6;
  }
  sky.dirty = true;
}

function drawSky(now) {
  const canvas = el('sky');
  const ctx = canvas.getContext('2d');
  const { w, h } = sky;
  const t = sky.t;
  const night = nightAt(t);
  const time = reduceMotion ? 0 : now / 1000;
  const p = Math.min(1, Math.max(0, window.scrollY / scrollMax()));
  const [zenith, horizon] = skyColours(t);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, rgbStr(zenith));
  grad.addColorStop(0.62, rgbStr(mixRgb(zenith, horizon, 0.55)));
  grad.addColorStop(1, rgbStr(horizon));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stars twinkle in at night
  if (night > 0.02) {
    ctx.fillStyle = '#ffffff';
    for (const st of sky.stars) {
      ctx.globalAlpha = night * st.a * (0.55 + 0.45 * Math.sin(time * st.sp + st.ph));
      ctx.fillRect(st.x * w, st.y * h - p * 30, st.r, st.r);
    }
    ctx.globalAlpha = 1;
  }

  // Sun: rises at t = 0.92, sets at t = 0.52
  const sunP = ((t + 0.08) % 1) / 0.6;
  if (sunP >= 0 && sunP <= 1) {
    const sx = w * (0.1 + 0.8 * sunP);
    const sy = h * 0.88 - Math.sin(Math.PI * sunP) * h * 0.66 + p * 40;
    const low = 1 - Math.sin(Math.PI * sunP);
    const sunCol = mixRgb([255, 244, 214], [255, 150, 80], low);
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 220);
    glow.addColorStop(0, rgbStr(sunCol, 0.55));
    glow.addColorStop(0.25, rgbStr(sunCol, 0.18));
    glow.addColorStop(1, rgbStr(sunCol, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 220, sy - 220, 440, 440);
    ctx.fillStyle = rgbStr(mixRgb([255, 252, 236], [255, 190, 120], low));
    ctx.beginPath(); ctx.arc(sx, sy, 26, 0, Math.PI * 2); ctx.fill();
  }

  // Moon: crosses the night sky
  const moonP = (t - 0.47) / 0.5;
  if (moonP >= 0 && moonP <= 1) {
    const mx = w * (0.86 - 0.72 * moonP);
    const my = h * 0.86 - Math.sin(Math.PI * moonP) * h * 0.6 + p * 40;
    const glow = ctx.createRadialGradient(mx, my, 0, mx, my, 150);
    glow.addColorStop(0, `rgba(200, 215, 255, ${0.28 * night})`);
    glow.addColorStop(1, 'rgba(200, 215, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(mx - 150, my - 150, 300, 300);
    ctx.globalAlpha = Math.max(0.15, night);
    ctx.fillStyle = '#e9eefc';
    ctx.beginPath(); ctx.arc(mx, my, 20, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(150, 160, 190, .35)';
    ctx.beginPath(); ctx.arc(mx - 6, my - 4, 5, 0, Math.PI * 2); ctx.arc(mx + 7, my + 6, 3.5, 0, Math.PI * 2); ctx.arc(mx + 3, my - 9, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Soft clouds drifting across, tinted by the time of day
  const dusk = t > 0.33 && t < 0.56 ? Math.sin(((t - 0.33) / 0.23) * Math.PI) : (t > 0.86 && t < 0.99 ? Math.sin(((t - 0.86) / 0.13) * Math.PI) : 0);
  const cloudCol = mixRgb(mixRgb([255, 255, 255], [255, 178, 140], dusk), [60, 66, 92], night);
  for (const cl of sky.clouds) {
    const cx = (((cl.x + time * cl.v) % 1.4) - 0.2) * w;
    const cy = cl.y * h - p * 70;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cl.sx);
    const alpha = cl.a * (0.55 - 0.3 * night);
    g.addColorStop(0, rgbStr(cloudCol, alpha));
    g.addColorStop(0.6, rgbStr(cloudCol, alpha * 0.35));
    g.addColorStop(1, rgbStr(cloudCol, 0));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, cl.sy / cl.sx);
    ctx.translate(-cx, -cy);
    ctx.fillStyle = g;
    ctx.fillRect(cx - cl.sx, cy - cl.sx, cl.sx * 2, cl.sx * 2);
    ctx.restore();
  }

  // City skyline rising slightly as you scroll; windows light up at night
  const base = h + 20 - p * 60;
  ctx.fillStyle = rgbStr(mixRgb([28, 40, 60], [5, 7, 12], Math.max(night, 0.35)));
  for (const b of sky.skyline) ctx.fillRect(b.x, base - b.h, b.w, b.h + 80);
  if (night > 0.08) {
    ctx.fillStyle = `rgba(255, 206, 120, ${0.75 * night})`;
    for (const b of sky.skyline) for (const [wx, wy] of b.windows) ctx.fillRect(b.x + wx, base - b.h + wy, 4, 5);
  }
}

/** Advances the time of day and updates everything that depends on it. */
function skyFrame(now) {
  const dt = sky.last ? Math.min(0.25, (now - sky.last) / 1000) : 0;
  sky.last = now;
  if (sky.mode === 'auto') {
    if (!reduceMotion) sky.t = (sky.t + dt / SKY_PERIOD) % 1;
  } else {
    const target = SKY_TARGET[sky.mode];
    let diff = target - sky.t;
    if (diff > 0.5) diff -= 1;
    if (diff < -0.5) diff += 1;
    sky.t = (sky.t + Math.sign(diff) * Math.min(Math.abs(diff), (reduceMotion ? 1 : 0.35) * dt) + 1) % 1;
  }
  const night = nightAt(sky.t);
  if (Math.abs(night - sky.night) > 0.004) {
    sky.night = night;
    el('intersection').style.setProperty('--night', night.toFixed(3));
  }
  const label = skyLabelAt(sky.t);
  if (label !== sky.label) { sky.label = label; setText('skyLabel', label); }
  if (sky.dirty || now - sky.lastDraw > 80) {   // about 12 frames a second is plenty for a slow sky
    drawSky(now);
    sky.lastDraw = now;
    sky.dirty = false;
  }
  requestAnimationFrame(skyFrame);
}

function setSkyMode(mode) {
  sky.mode = mode;
  document.querySelectorAll('.sky-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sky === mode)));
}

function setupSky() {
  buildSkyScene();
  window.addEventListener('resize', buildSkyScene);
  window.addEventListener('scroll', () => { sky.dirty = true; }, { passive: true });
  document.querySelectorAll('.sky-btn').forEach(b => b.addEventListener('click', () => setSkyMode(b.dataset.sky)));
  requestAnimationFrame(skyFrame);
}

/* ---------- smooth wheel scrolling (momentum, like premium sites) ---------- */

const glide = { target: 0, current: 0, raf: 0, active: false };

/** True if the wheel should scroll an inner box (log, table) instead of the page. */
function canScrollInside(node, dy) {
  for (let n = node; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    if (!(n instanceof Element)) continue;
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) {
      if (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0) return true;
    }
  }
  return false;
}

function glideStep() {
  glide.raf = 0;
  if (!glide.active) return;
  if (Math.abs(window.scrollY - glide.current) > 3) { glide.active = false; return; } // keyboard, scrollbar or a link took over
  glide.current += (glide.target - glide.current) * 0.12;
  if (Math.abs(glide.target - glide.current) < 0.5) { glide.current = glide.target; glide.active = false; }
  window.scrollTo({ top: glide.current, behavior: 'instant' });
  if (glide.active) glide.raf = requestAnimationFrame(glideStep);
}

function setupSmoothWheel() {
  if (reduceMotion) return;
  window.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (canScrollInside(e.target, e.deltaY)) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? window.innerHeight : 1;
    if (!glide.active) { glide.current = window.scrollY; glide.target = window.scrollY; }
    glide.target = Math.max(0, Math.min(scrollMax(), glide.target + e.deltaY * unit));
    glide.active = true;
    if (!glide.raf) glide.raf = requestAnimationFrame(glideStep);
  }, { passive: false });
}

/* ---------- ideas from hairline: line figures that answer the pointer ---------- */

/* Queue towers: an isometric figure; each tower is one approach's live queue */
const QFIG = Object.freeze({ S: 80, cx: 160, cy: 142, a: 0.13, maxZ: 1.25, lift: 0.32 });
const QUEUE_POS = Object.freeze({ N: [0, -0.6], W: [-0.6, 0], E: [0.6, 0], S: [0, 0.6] });  // back-to-front drawing order
const QUEUE_NAMES = Object.freeze({ N: 'North', S: 'South', E: 'East', W: 'West' });
const qfig = { towers: {}, hover: null, raf: 0, last: 0, ready: false };
const iso = (x, y, z) => [QFIG.cx + (x - y) * 0.866 * QFIG.S, QFIG.cy + (x + y) * 0.5 * QFIG.S - z * QFIG.S];
const ptsStr = pts => pts.map(pt => `${pt[0].toFixed(1)},${pt[1].toFixed(1)}`).join(' ');

function buildQueueFigure() {
  const svg = el('queueFigure');
  if (!svg) return;
  svg.innerHTML = '';
  const t = 0.1;
  const r = 0.2;
  svgEl('polygon', { class: 'plate-side', points: ptsStr([iso(1, -1, 0), iso(1, 1, 0), iso(1, 1, -t), iso(1, -1, -t)]) }, svg);
  svgEl('polygon', { class: 'plate-side', points: ptsStr([iso(-1, 1, 0), iso(1, 1, 0), iso(1, 1, -t), iso(-1, 1, -t)]) }, svg);
  svgEl('polygon', { class: 'plate', points: ptsStr([iso(-1, -1, 0), iso(1, -1, 0), iso(1, 1, 0), iso(-1, 1, 0)]) }, svg);
  svgEl('polygon', { class: 'road', points: ptsStr([iso(-r, -1, 0), iso(r, -1, 0), iso(r, 1, 0), iso(-r, 1, 0)]) }, svg);
  svgEl('polygon', { class: 'road', points: ptsStr([iso(-1, -r, 0), iso(1, -r, 0), iso(1, r, 0), iso(-1, r, 0)]) }, svg);
  for (const seg of [[[0, -1], [0, -r]], [[0, r], [0, 1]], [[-1, 0], [-r, 0]], [[r, 0], [1, 0]]]) {
    svgEl('polyline', { class: 'lane', points: ptsStr(seg.map(([x, y]) => iso(x, y, 0))) }, svg);
  }
  const [nx, ny] = iso(0, -1.14, 0);
  const n = svgEl('text', { class: 'compass-n', x: nx.toFixed(1), y: (ny + 4).toFixed(1) }, svg);
  n.textContent = 'N';
  for (const key of Object.keys(QUEUE_POS)) {
    const g = svgEl('g', { class: 'tower', 'data-key': key }, svg);
    const tw = { key, g, z: 0.06, v: 0, target: 0.06, q: 0,
      right: svgEl('polygon', { class: 'face' }, g), left: svgEl('polygon', { class: 'face' }, g), top: svgEl('polygon', { class: 'face' }, g),
      label: svgEl('text', { class: 'qlabel' }, g) };
    qfig.towers[key] = tw;
  }
  svg.addEventListener('pointermove', e => {
    const m = svg.getScreenCTM();
    if (!m) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    let best = null;
    let bestD = 60;
    for (const tw of Object.values(qfig.towers)) {
      const [px, py] = QUEUE_POS[tw.key];
      const [sx, sy] = iso(px, py, tw.z / 2);
      const d = Math.hypot(pt.x - sx, pt.y - sy);
      if (d < bestD) { bestD = d; best = tw.key; }
    }
    if (best !== qfig.hover) { qfig.hover = best; updateQueueFigure(); }
  });
  svg.addEventListener('pointerleave', () => { qfig.hover = null; updateQueueFigure(); });
  qfig.ready = true;
  updateQueueFigure();
}

const QUEUE_TONES = [[34, 227, 140], [255, 178, 26], [255, 106, 43], [255, 59, 48]];
function drawTower(tw) {
  const [px, py] = QUEUE_POS[tw.key];
  const a = QFIG.a;
  const z = Math.max(0.02, tw.z);
  const ratio = tw.q / VEHICLE.maxQueue;
  const tone = QUEUE_TONES[ratio < 0.3 ? 0 : ratio < 0.6 ? 1 : ratio < 0.85 ? 2 : 3];
  const plate = [14, 15, 19];
  tw.top.setAttribute('points', ptsStr([iso(px - a, py - a, z), iso(px + a, py - a, z), iso(px + a, py + a, z), iso(px - a, py + a, z)]));
  tw.right.setAttribute('points', ptsStr([iso(px + a, py - a, 0), iso(px + a, py + a, 0), iso(px + a, py + a, z), iso(px + a, py - a, z)]));
  tw.left.setAttribute('points', ptsStr([iso(px - a, py + a, 0), iso(px + a, py + a, 0), iso(px + a, py + a, z), iso(px - a, py + a, z)]));
  tw.top.setAttribute('fill', rgbStr(mixRgb(plate, tone, 0.62)));
  tw.right.setAttribute('fill', rgbStr(mixRgb(plate, tone, 0.3)));
  tw.left.setAttribute('fill', rgbStr(mixRgb(plate, tone, 0.18)));
  const [lx, ly] = iso(px, py, z);
  tw.label.setAttribute('x', lx.toFixed(1));
  tw.label.setAttribute('y', (ly - 12).toFixed(1));
  tw.label.textContent = `${tw.key} ${tw.q}`;
  tw.g.classList.toggle('hot', qfig.hover === tw.key);
}

function queueFigureFrame(now) {
  qfig.raf = 0;
  const dt = qfig.last ? Math.min(0.05, (now - qfig.last) / 1000) : 0.016;
  qfig.last = now;
  let moving = false;
  for (const tw of Object.values(qfig.towers)) {
    if (reduceMotion) { tw.z = tw.target; tw.v = 0; }
    else {
      tw.v += (246 * (tw.target - tw.z) - 31.4 * tw.v) * dt;   // critically damped spring: response 0.4 s, no overshoot
      tw.z += tw.v * dt;
      if (Math.abs(tw.target - tw.z) > 0.002 || Math.abs(tw.v) > 0.003) moving = true;
      else { tw.z = tw.target; tw.v = 0; }
    }
    drawTower(tw);
  }
  if (moving) qfig.raf = requestAnimationFrame(queueFigureFrame); else qfig.last = 0;
}

/** Called from the statistics render and on pointer changes. */
function updateQueueFigure() {
  if (!qfig.ready) return;
  const parts = [];
  for (const tw of Object.values(qfig.towers)) {
    tw.q = countWaiting(tw.key);
    tw.target = 0.06 + Math.min(1, tw.q / VEHICLE.maxQueue) * QFIG.maxZ + (qfig.hover === tw.key ? QFIG.lift : 0);
    parts.push(`${QUEUE_NAMES[tw.key]} ${tw.q}`);
  }
  el('queueFigure').setAttribute('aria-label', `Waiting vehicles per approach: ${parts.join(', ')}`);
  setText('queueRead', qfig.hover ? `· ${QUEUE_NAMES[qfig.hover]} approach: ${qfig.towers[qfig.hover].q} waiting` : '· point at a tower');
  if (!qfig.raf) qfig.raf = requestAnimationFrame(queueFigureFrame);
}

/* Shortest path in the state graph, lit hop by hop (breadth-first search) */
let fsmHover = null;
let fsmHoverFrom = null;

function shortestPath(from, to) {
  const prev = new Map([[from, null]]);
  const queue = [from];
  while (queue.length && !prev.has(to)) {
    const q = queue.shift();
    for (const t of TRANSITIONS) {
      if (t.from === q && !prev.has(t.to)) { prev.set(t.to, t); queue.push(t.to); }
    }
  }
  if (!prev.has(to)) return null;
  const edges = [];
  for (let cur = to; prev.get(cur); cur = prev.get(cur).from) edges.unshift(prev.get(cur));
  return { states: [from, ...edges.map(e => e.to)], edges };
}

function clearRelay() {
  fsmHover = null;
  fsmHoverFrom = null;
  for (const g of [...fsmNodeEls, ...fsmEdgeEls]) { g.classList.remove('relay'); g.style.removeProperty('--hop'); }
  setText('fsmPath', 'Point at any state to light the shortest path to it from the current state.');
}

function showRelay(target) {
  for (const g of [...fsmNodeEls, ...fsmEdgeEls]) { g.classList.remove('relay'); g.style.removeProperty('--hop'); }
  fsmHover = target;
  fsmHoverFrom = sim.state;
  const path = shortestPath(sim.state, target);
  if (!path) return;
  const hop = 0.2;
  path.edges.forEach((e, i) => {
    const g = fsmEdgeEls.find(x => x.dataset.edge === e.id);
    g.style.setProperty('--hop', (i * hop + hop).toFixed(2) + 's');
    g.classList.add('relay');
  });
  path.states.forEach((q, i) => {
    const g = fsmNodeEls.find(x => x.dataset.state === q);
    g.style.setProperty('--hop', (i * hop).toFixed(2) + 's');
    g.classList.add('relay');
  });
  const n = path.edges.length;
  const html = n === 0
    ? `<b>${esc(target)}</b> is the current state — distance 0.`
    : `Shortest path from <b>${esc(sim.state)}</b> to <b>${esc(target)}</b>: <b>${n} hop${n === 1 ? '' : 's'}</b> — <span class="mono">${path.states.map(esc).join(' → ')}</span>. Guards on the way: <span class="mono">${path.edges.map(e => esc(e.label)).join(', ')}</span>.`;
  setHTML('fsmPath', html);
}

function setupFsmRelay() {
  for (const g of fsmNodeEls) {
    const show = () => showRelay(g.dataset.state);
    g.addEventListener('pointerenter', show);
    g.addEventListener('focus', show);
    g.addEventListener('pointerleave', clearRelay);
    g.addEventListener('blur', clearRelay);
  }
}

/* Conflict graph: the movement under the pointer lights the pairs of C it belongs to */
function setupConflictHub() {
  const svg = el('conflictGraph');
  const caption = 'Point at a movement to see what it conflicts with.';
  svg.querySelectorAll('.cg-node').forEach(g => {
    const m = g.dataset.m;
    g.setAttribute('tabindex', '0');
    const enter = () => {
      svg.classList.add('hub');
      g.classList.add('hot');
      svg.querySelectorAll('line, .elabel').forEach(n => n.classList.toggle('hot', n.dataset.pair.split('-').includes(m)));
      const others = MOVEMENTS.filter(x => inConflict(m, x));
      setHTML('cgCaption', `<b>${m}</b> conflicts with <b>${others.join('</b> and <b>')}</b> — ${others.map(o => `(${m}, ${o})`).join(', ')} ∈ C, so ${m} can only run on its own.`);
    };
    const leave = () => {
      svg.classList.remove('hub');
      g.classList.remove('hot');
      svg.querySelectorAll('.hot').forEach(n => n.classList.remove('hot'));
      setHTML('cgCaption', caption);
    };
    g.addEventListener('pointerenter', enter);
    g.addEventListener('focus', enter);
    g.addEventListener('pointerleave', leave);
    g.addEventListener('blur', leave);
  });
}

/* History chart: brush across it to read any second */
function setupHistoryBrush() {
  const chart = el('historyChart');
  chart.addEventListener('pointermove', e => {
    const r = chart.getBoundingClientRect();
    const idx = Math.max(0, Math.min(historyBars.length - 1, Math.floor(((e.clientX - r.left) / r.width) * historyBars.length)));
    historyBars.forEach((bar, i) => {
      const k = Math.max(0, 1 - Math.abs(i - idx) / 4);
      bar.classList.toggle('brush', k > 0);
      bar.style.setProperty('--k', k.toFixed(2));
    });
    const vi = idx - (historyBars.length - sim.history.length);
    const ago = historyBars.length - 1 - idx;
    setText('historyRead', vi >= 0 && vi < sim.history.length ? `${ago === 0 ? 'latest' : ago + ' s ago'}: ${sim.history[vi]} waiting` : 'no data yet');
  });
  chart.addEventListener('pointerleave', () => {
    historyBars.forEach(bar => bar.classList.remove('brush'));
    setText('historyRead', '');
  });
}

/* ---------- ideas from 21st.dev: magnetic buttons (the border beam is pure CSS) ---------- */
function setupMagnetic() {
  if (reduceMotion || !window.matchMedia('(hover: hover)').matches) return;
  document.querySelectorAll('.btn.magnetic').forEach(b => {
    b.addEventListener('pointermove', e => {
      const r = b.getBoundingClientRect();
      b.style.setProperty('--tx', (((e.clientX - r.left) / r.width - 0.5) * 10).toFixed(1) + 'px');
      b.style.setProperty('--ty', (((e.clientY - r.top) / r.height - 0.5) * 6).toFixed(1) + 'px');
    });
    b.addEventListener('pointerleave', () => { b.style.setProperty('--tx', '0px'); b.style.setProperty('--ty', '0px'); });
  });
}

/* ---------- drag the road car (Apple-style direct manipulation) ---------- */

/** Apple's momentum projection: where a flick at v px/s comes to rest. */
const projectMomentum = (v, decel = 0.99) => (v / 1000) * decel / (1 - decel);
/** Progressive resistance past an edge, instead of a hard stop. */
const rubberband = (over, dim, c = 0.55) => (over * dim * c) / (dim + c * Math.abs(over));

function setupRoadCarDrag() {
  const wrap = el('srCarWrap');
  const road = el('scrollRoad');
  wrap.title = 'Drag the car to move through the page';
  let drag = null;
  wrap.addEventListener('pointerdown', e => {
    if (!road.offsetWidth) return;
    e.preventDefault();
    wrap.setPointerCapture(e.pointerId);
    glide.active = false;                                  // grabbing interrupts any glide
    drag = { grab: e.clientY - wrap.getBoundingClientRect().top, hist: [{ y: e.clientY, t: performance.now() }] };
    scrollUi.dragging = true;
    wrap.classList.add('dragging');
  });
  wrap.addEventListener('pointermove', e => {
    if (!drag) return;
    const minY = 12;
    const maxY = road.clientHeight - 44;
    let carY = e.clientY - drag.grab - road.getBoundingClientRect().top;  // respect where it was grabbed
    if (carY < minY) carY = minY - rubberband(minY - carY, road.clientHeight);
    else if (carY > maxY) carY = maxY + rubberband(carY - maxY, road.clientHeight);
    scrollUi.carY = carY;
    const p = Math.min(1, Math.max(0, (carY - minY) / (maxY - minY)));
    window.scrollTo({ top: p * scrollMax(), behavior: 'instant' });
    drag.hist.push({ y: e.clientY, t: performance.now() });
    if (drag.hist.length > 6) drag.hist.shift();
    requestScrollTick();
  });
  const end = () => {
    if (!drag) return;
    const first = drag.hist[0];
    const last = drag.hist[drag.hist.length - 1];
    const v = ((last.y - first.y) / Math.max(1, last.t - first.t)) * 1000;   // release velocity, px/s
    drag = null;
    scrollUi.dragging = false;
    wrap.classList.remove('dragging');
    const minY = 12;
    const track = road.clientHeight - 56;
    const rest = Math.min(1, Math.max(0, (scrollUi.carY + projectMomentum(v) - minY) / track));
    glide.current = window.scrollY;                       // hand the flick over to the page glide
    glide.target = rest * scrollMax();
    glide.active = true;
    if (!glide.raf) glide.raf = requestAnimationFrame(glideStep);
    requestScrollTick();
  };
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
}

/* ---------- milestones: vertical scroll drives a sideways journey ----------
 * How it works (the same idea as the reference site):
 *   1. The section is made tall; inside it a 100vh "pin" stays stuck (position: sticky).
 *   2. Scroll progress through the section (0..1) becomes a sideways distance.
 *   3. The track eases toward that distance every frame (a lerp), which is what
 *      makes it feel smooth, and the milestone nearest the car becomes active. */
const journey = { x: 0, target: 0, top: 0, scrollable: 0, centers: [], vw: 0, active: -1, ready: false };

function layoutJourney() {
  const section = el('journey');
  const track = el('journeyTrack');
  if (!section || !track) return;
  const stage = section.querySelector('.journey-stage');
  const vw = stage.clientWidth;
  const cards = Array.from(track.querySelectorAll('.mile'));
  const cardW = cards[0].offsetWidth;
  const gap = Math.max(60, Math.min(170, vw * 0.11));
  const padL = vw / 2 - cardW / 2;
  cards.forEach((c, i) => { c.style.left = (padL + i * (cardW + gap)).toFixed(0) + 'px'; });
  const trackW = padL * 2 + cards.length * cardW + (cards.length - 1) * gap;
  track.style.width = trackW.toFixed(0) + 'px';
  journey.vw = vw;
  journey.scrollable = Math.max(1, trackW - vw);
  journey.centers = cards.map((_, i) => padL + i * (cardW + gap) + cardW / 2);
  section.style.height = (window.innerHeight + journey.scrollable).toFixed(0) + 'px';  // 1 px down = 1 px sideways
  journey.top = section.getBoundingClientRect().top + window.scrollY;
  journey.ready = true;
}

/** Called from the scroll tick; returns true while the track is still easing. */
function updateJourney() {
  if (!journey.ready) return false;
  const p = Math.min(1, Math.max(0, (window.scrollY - journey.top) / journey.scrollable));
  journey.target = p * journey.scrollable;
  journey.x += (journey.target - journey.x) * (reduceMotion ? 1 : 0.12);
  const settled = Math.abs(journey.target - journey.x) < 0.4;
  if (settled) journey.x = journey.target;
  el('journeyTrack').style.transform = `translate3d(${(-journey.x).toFixed(1)}px, 0, 0)`;
  const carX = journey.x + journey.vw / 2;
  el('journeyCurrent').style.width = carX.toFixed(0) + 'px';
  el('journeyCar').classList.toggle('backward', scrollUi.dir < 0);

  let idx = 0;
  journey.centers.forEach((c, i) => { if (Math.abs(c - carX) < Math.abs(journey.centers[idx] - carX)) idx = i; });
  if (idx !== journey.active) {
    journey.active = idx;
    document.querySelectorAll('#journeyTrack .mile').forEach((m, i) => {
      m.classList.toggle('passed', i < idx);
      m.classList.toggle('active', i === idx);
      m.classList.toggle('upcoming', i > idx);
    });
    document.querySelectorAll('#journeyDots .jdot').forEach((d, i) => { d.classList.toggle('on', i === idx); d.classList.toggle('passed', i < idx); });
    setText('journeyStep', `Milestone ${idx + 1}`);
    setText('journeyCount', String(idx + 1).padStart(2, '0'));
    el('journeyPrev').disabled = idx === 0;
    el('journeyNext').disabled = idx === journey.centers.length - 1;
  }
  setText('journeyPct', Math.round((journey.x / journey.scrollable) * 100) + '%');
  return !settled;
}

/** Glides the page so milestone i sits under the car. */
function goToMilestone(i) {
  const k = Math.max(0, Math.min(journey.centers.length - 1, i));
  const y = journey.top + Math.max(0, Math.min(journey.scrollable, journey.centers[k] - journey.vw / 2));
  if (reduceMotion) { window.scrollTo({ top: y, behavior: 'instant' }); return; }
  glide.current = window.scrollY;
  glide.target = y;
  glide.active = true;
  if (!glide.raf) glide.raf = requestAnimationFrame(glideStep);
}

function setupJourney() {
  if (!el('journey')) return;
  layoutJourney();
  el('journeyPrev').addEventListener('click', () => goToMilestone(journey.active - 1));
  el('journeyNext').addEventListener('click', () => goToMilestone(journey.active + 1));
  document.querySelectorAll('#journeyDots .jdot').forEach((d, i) => d.addEventListener('click', () => goToMilestone(i)));
  window.addEventListener('resize', () => { layoutJourney(); requestScrollTick(); });
  updateJourney();
}

/* ---------- the live sentence: what is happening right now, in plain words ---------- */
function renderLiveSentence(remaining) {
  const node = el('liveSentence');
  node.style.setProperty('--tone', TONE_COLORS[STATES[sim.state].tone]);
  if (!sim.started) { setHTML('liveSentence', 'Press <b>Start</b> to begin. North–South cars go first.'); return; }
  const secs = Math.max(1, Math.ceil(remaining));
  const s = secs === 1 ? '1 second' : `${secs} seconds`;
  const after = { NS: 'North–South', EW: 'East–West' };
  const next = delta(sim.state, currentInputs());
  const nextWho = next && next.to === 'PED_WALK' ? 'people cross the road' : next && next.to.startsWith('EW') ? 'East–West cars go' : 'North–South cars go';
  const text = {
    NS_GREEN: `<b>North–South</b> cars are moving. East–West cars wait at red. Turns yellow in <b>${s}</b>.`,
    NS_YELLOW: `<b>Yellow</b>: North–South cars finish crossing. All lights turn red in <b>${s}</b>.`,
    ALL_RED_AFTER_NS: `<b>Every light is red</b> for a moment so the junction empties. Next, ${nextWho}.`,
    EW_GREEN: `<b>East–West</b> cars are moving. North–South cars wait at red. Turns yellow in <b>${s}</b>.`,
    EW_YELLOW: `<b>Yellow</b>: East–West cars finish crossing. All lights turn red in <b>${s}</b>.`,
    ALL_RED_AFTER_EW: `<b>Every light is red</b> for a moment so the junction empties. Next, ${nextWho}.`,
    PED_WALK: `<b>All cars have stopped.</b> People are crossing — <b>${s}</b> left to start.`,
    PED_CLEARANCE: `People <b>finish crossing</b>; nobody new starts. Then ${after[sim.R] || 'the next'} cars go.`,
  }[sim.state];
  let extra = '';
  if (!sim.running) extra = ' <b>Paused</b> — press Resume to continue.';
  else if (sim.P && sim.state !== 'PED_WALK') extra = ' Someone pressed the <b>walk button</b> — people cross at the next red.';
  else if (settings.mode === 'manual') extra = ' Manual mode: press <b>Next phase</b> when ready.';
  setHTML('liveSentence', text + extra);
}

/* ---------- Simple / Detailed view ---------- */
function setView(view) {
  document.body.classList.toggle('simple', view === 'simple');
  document.querySelectorAll('.view-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  try { localStorage.setItem('stls-view', view); } catch (e) { /* storage may be unavailable */ }
  if (view === 'simple' && settings.mode === 'manual') setMode('auto');   // Next phase is hidden in Simple
  layoutJourney();
  buildRoadMarks();
  updateNavInk();
  positionSegThumbs();
  fitIntersection();
  requestScrollTick();
}

function setupView() {
  let saved = 'simple';
  try { saved = localStorage.getItem('stls-view') || 'simple'; } catch (e) { /* ignore */ }
  document.querySelectorAll('.view-btn').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
  setView(saved);
}

/* ---------- motion helpers (UI only; they never touch the simulation) ---------- */

/** Restarts a one-shot CSS animation by removing and re-adding its class. */
function restartAnimation(node, cls) {
  if (!node || reduceMotion) return;
  node.classList.remove(cls);
  void node.getBoundingClientRect(); // forces a reflow so the animation starts again
  node.classList.add(cls);
}

/** Start-up lamp test: every lamp lights briefly, like a real controller booting. */
function lampTest() {
  if (reduceMotion) return;
  const targets = [el('intersection'), el('logoHead')];
  targets.forEach(t => restartAnimation(t, 'lamp-test'));
  setTimeout(() => targets.forEach(t => t.classList.remove('lamp-test')), 1300);
}

/** Slides the white thumb of each segmented control under its checked option. */
function positionSegThumbs() {
  document.querySelectorAll('.seg').forEach(seg => {
    const thumb = seg.querySelector('.seg-thumb');
    const label = seg.querySelector('input:checked + label');
    if (!thumb || !label || !label.offsetWidth) return;
    thumb.style.width = label.offsetWidth + 'px';
    thumb.style.transform = `translateX(${label.offsetLeft}px)`;
    seg.classList.add('ready');
  });
}

/** Shows a number, counting smoothly from the value on screen to the new one. */
const numberTweens = {};
function setNumber(id, value, decimals, suffix) {
  const node = el(id);
  const places = decimals || 0;
  const unit = suffix || '';
  const show = v => { node.textContent = v.toFixed(places) + unit; };
  let t = numberTweens[id];
  if (!t) {
    t = numberTweens[id] = { from: value, to: value, shown: value, start: 0, raf: 0 };
    show(value);
    return;
  }
  if (t.to === value) return;
  t.from = t.shown;
  t.to = value;
  t.start = performance.now();
  if (reduceMotion) { t.shown = value; show(value); return; }
  if (!t.raf) {
    const tick = now => {
      const k = Math.min(1, (now - t.start) / 450);
      const eased = 1 - Math.pow(1 - k, 3);
      t.shown = t.from + (t.to - t.from) * eased;
      show(t.shown);
      if (k < 1) t.raf = requestAnimationFrame(tick);
      else { t.raf = 0; t.shown = t.to; show(t.to); }
    };
    t.raf = requestAnimationFrame(tick);
  }
}

/** Sends a glowing token along the FSM edge that was just taken. */
let tokenRaf = 0;
function animateToken(edgeId) {
  const token = el('fsmToken');
  const edgeGroup = fsmEdgeEls.find(g => g.dataset.edge === edgeId);
  if (!token || !edgeGroup || reduceMotion) return;
  const path = edgeGroup.querySelector('path');
  const length = path.getTotalLength();
  const start = performance.now();
  const duration = Math.max(350, 900 / settings.speed);
  cancelAnimationFrame(tokenRaf);
  token.setAttribute('opacity', '1');
  const step = now => {
    const k = Math.min(1, (now - start) / duration);
    const eased = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const pt = path.getPointAtLength(eased * length);
    token.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
    if (k < 1) tokenRaf = requestAnimationFrame(step);
    else token.setAttribute('opacity', '0');
  };
  tokenRaf = requestAnimationFrame(step);
}

/** Sticky navigation: an underline slides to the section being read. */
let updateNavInk = () => {};
function setupNav() {
  const links = Array.from(document.querySelectorAll('#navLinks a'));
  const targets = links.map(a => document.querySelector(a.getAttribute('href')));
  const ink = el('navInk');
  let lockUntil = 0;
  let activeLink = links[0];
  const moveInk = link => {
    activeLink = link;
    ink.style.width = link.offsetWidth + 'px';
    ink.style.transform = `translateX(${link.offsetLeft}px)`;
    links.forEach(a => a.classList.toggle('active', a === link));
  };
  const pickActive = () => {
    if (performance.now() < lockUntil) return;
    let best = links[0];
    let bestTop = -Infinity;
    targets.forEach((section, i) => {
      if (!section) return;
      const top = section.getBoundingClientRect().top;
      if (top <= 150 && top > bestTop + 1) { best = links[i]; bestTop = top; }
    });
    moveInk(best);
  };
  links.forEach(a => a.addEventListener('click', () => { lockUntil = performance.now() + 900; moveInk(a); }));
  window.addEventListener('scroll', pickActive, { passive: true });
  updateNavInk = () => moveInk(activeLink);
  pickActive();
}

/** Panels fade up the first time they scroll into view. */
function setupReveal() {
  const items = document.querySelectorAll('.reveal');
  if (reduceMotion || !('IntersectionObserver' in window)) {
    items.forEach(item => item.classList.add('in'));
    return;
  }
  const revealObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');
        revealObserver.unobserve(entry.target);
      }
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
  items.forEach(item => revealObserver.observe(item));
}

/** A soft light follows the pointer along each panel's border. */
function setupSpotlight() {
  document.addEventListener('pointermove', e => {
    const panel = e.target instanceof Element ? e.target.closest('.panel') : null;
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    panel.style.setProperty('--mx', (e.clientX - r.left).toFixed(0) + 'px');
    panel.style.setProperty('--my', (e.clientY - r.top).toFixed(0) + 'px');
  }, { passive: true });
}

/* =====================================================================
 * 10. STATIC BUILDERS — diagrams and tables generated from the model
 * ===================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

/* Positions for the FSM drawing. Edge paths are hand-tuned curves; any edge
 * without a layout would be drawn as a straight line (none is missing). */
const FSM_LAYOUT = {
  nodes: {
    NS_GREEN: [130, 62], NS_YELLOW: [460, 62], ALL_RED_AFTER_NS: [790, 62],
    EW_GREEN: [790, 438], EW_YELLOW: [460, 438], ALL_RED_AFTER_EW: [130, 438],
    PED_WALK: [460, 200], PED_CLEARANCE: [460, 312],
  },
  edges: {
    t1:  { d: 'M 220 62 L 370 62',              lx: 295, ly: 52 },
    t2:  { d: 'M 550 62 L 700 62',              lx: 625, ly: 52 },
    t3:  { d: 'M 790 87 L 790 413',             lx: 800, ly: 254, anchor: 'start' },
    t4:  { d: 'M 742 87 Q 735 196 550 200',     lx: 690, ly: 150, anchor: 'end' },
    t5:  { d: 'M 700 438 L 550 438',            lx: 625, ly: 428 },
    t6:  { d: 'M 370 438 L 220 438',            lx: 295, ly: 428 },
    t7:  { d: 'M 130 413 L 130 87',             lx: 120, ly: 254, anchor: 'end' },
    t8:  { d: 'M 178 413 Q 300 380 370 205',    lx: 302, ly: 378, anchor: 'start' },
    t9:  { d: 'M 460 225 L 460 287',            lx: 470, ly: 260, anchor: 'start' },
    t10: { d: 'M 550 312 Q 735 312 745 413',    lx: 660, ly: 298, anchor: 'start' },
    t11: { d: 'M 370 312 Q 175 312 175 87',     lx: 188, ly: 172, anchor: 'start' },
  },
};

function buildFsmDiagram() {
  const svg = el('fsmDiagram');
  const marker = (id, color) =>
    `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="13" markerHeight="13" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${color}"/></marker>`;
  svg.innerHTML = `<defs>${marker('arrow', '#3d3e45')}${marker('arrow-next', '#ffb21a')}${marker('arrow-taken', '#f2efe6')}${marker('arrow-start', '#9a968c')}</defs>`;

  // Start arrow into q₀
  const start = svgEl('g', { class: 'start' }, svg);
  svgEl('path', { d: 'M 2 62 L 38 62', stroke: '#9a968c', 'stroke-width': 2, fill: 'none', 'marker-end': 'url(#arrow-start)' }, start);
  const q0 = svgEl('text', { x: 4, y: 50, fill: '#9a968c', style: 'font:700 12px var(--mono)' }, start);
  q0.textContent = 'q₀';

  // Edges (drawn under the nodes)
  const pos = FSM_LAYOUT.nodes;
  for (const t of TRANSITIONS) {
    const lay = FSM_LAYOUT.edges[t.id] || {
      d: `M ${pos[t.from][0]} ${pos[t.from][1]} L ${pos[t.to][0]} ${pos[t.to][1]}`,
      lx: (pos[t.from][0] + pos[t.to][0]) / 2, ly: (pos[t.from][1] + pos[t.to][1]) / 2,
    };
    const g = svgEl('g', { class: 'edge', 'data-edge': t.id }, svg);
    svgEl('path', { d: lay.d, 'marker-end': 'url(#arrow)' }, g);
    const text = svgEl('text', { x: lay.lx, y: lay.ly, 'text-anchor': lay.anchor || 'middle' }, g);
    text.textContent = t.short ? `${t.label} · ${t.short}` : t.label;
    const title = svgEl('title', {}, g);
    title.textContent = `${t.id}: ${t.from} → ${t.to} when ${t.label} (${t.cond})`;
  }

  // Nodes (vertices)
  const pedShort = { WALK: 'WALK', STOP: 'STOP', CLEARANCE: 'CLR' };
  for (const q of STATE_IDS) {
    const [cx, cy] = pos[q];
    const s = STATES[q];
    const g = svgEl('g', { class: 'node' + (q === INITIAL_STATE ? ' initial' : ''), 'data-state': q, style: `--tone:${TONE_COLORS[s.tone]}`, tabindex: 0, 'aria-label': `${q}: show the shortest path to it from the current state` }, svg);
    svgEl('rect', { class: 'ring', x: cx - 90, y: cy - 25, width: 180, height: 50, rx: 10 }, g);
    svgEl('rect', { class: 'box', x: cx - 90, y: cy - 25, width: 180, height: 50, rx: 10 }, g);
    const name = svgEl('text', { x: cx, y: cy - 2, 'text-anchor': 'middle', class: 'nm' }, g);
    name.textContent = q;
    const out = svgEl('text', { x: cx, y: cy + 15, 'text-anchor': 'middle', class: 'out' }, g);
    out.textContent = `NS ${s.signals.NS[0]} · EW ${s.signals.EW[0]} · PED ${pedShort[s.signals.PED]}`;
    const title = svgEl('title', {}, g);
    title.textContent = `${q}: ${s.name}`;
  }
  // A glowing token that travels along each transition as it happens
  const token = svgEl('g', { class: 'token', id: 'fsmToken', opacity: 0 }, svg);
  svgEl('circle', { class: 'halo', r: 13 }, token);
  svgEl('circle', { class: 'core', r: 5.5 }, token);
  fsmNodeEls = Array.from(svg.querySelectorAll('.node'));
  fsmEdgeEls = Array.from(svg.querySelectorAll('.edge'));
}

function buildTransitionTable() {
  const body = el('transitionRows');
  body.innerHTML = TRANSITIONS.map(t =>
    `<tr data-edge="${t.id}"><td class="mono">${t.id}</td><td class="mono">${t.from}</td><td><span class="mono">${esc(t.label)}</span> — ${esc(t.cond)}</td><td class="mono">${t.to}</td><td class="mono">${esc(t.effect || '—')}</td></tr>`
  ).join('');
  transitionRowEls = Array.from(body.querySelectorAll('tr'));
}

function buildDegreeTable() {
  setText('gV', String(STATE_IDS.length));
  setText('gE', String(TRANSITIONS.length));
  const body = el('degreeRows');
  body.innerHTML = STATE_IDS.map(q => {
    const outs = TRANSITIONS.filter(t => t.from === q).map(t => t.to);
    const indeg = TRANSITIONS.filter(t => t.to === q).length;
    return `<tr data-state="${q}"><td class="mono">${q}</td><td class="mono">${outs.join(', ')}</td><td class="mono">${indeg}</td><td class="mono">${outs.length}</td></tr>`;
  }).join('');
  degreeRowEls = Array.from(body.querySelectorAll('tr'));
}

function buildConflictGraph() {
  const svg = el('conflictGraph');
  svg.innerHTML = '';
  const pos = { NS: [150, 48], EW: [54, 188], PED: [246, 188] };
  // C is symmetric, so each unordered pair {a, b} is drawn as one undirected edge.
  for (const [a, b] of CONFLICT_RELATION) {
    if (MOVEMENTS.indexOf(a) >= MOVEMENTS.indexOf(b)) continue;
    svgEl('line', { x1: pos[a][0], y1: pos[a][1], x2: pos[b][0], y2: pos[b][1], 'data-pair': [a, b].sort().join('-') }, svg);
    const mx = (pos[a][0] + pos[b][0]) / 2;
    const my = (pos[a][1] + pos[b][1]) / 2;
    const label = svgEl('text', { x: mx, y: my + 4, 'text-anchor': 'middle', class: 'elabel', 'data-pair': [a, b].sort().join('-') }, svg);
    label.textContent = 'conflict';
  }
  for (const m of MOVEMENTS) {
    const g = svgEl('g', { class: 'cg-node', 'data-m': m }, svg);
    svgEl('circle', { class: 'ripple', cx: pos[m][0], cy: pos[m][1], r: 32 }, g);
    svgEl('circle', { class: 'n', cx: pos[m][0], cy: pos[m][1], r: 32 }, g);
    const t = svgEl('text', { x: pos[m][0], y: pos[m][1] + 5, 'text-anchor': 'middle', class: 'vlabel' }, g);
    t.textContent = m;
  }
}

function buildRelationsPanel() {
  const meaning = {
    'NS,EW': 'N–S vehicles cannot move while E–W vehicles move',
    'EW,NS': 'E–W vehicles cannot move while N–S vehicles move',
    'NS,PED': 'N–S vehicles cannot move while pedestrians walk',
    'PED,NS': 'Pedestrians cannot walk while N–S vehicles move',
    'EW,PED': 'E–W vehicles cannot move while pedestrians walk',
    'PED,EW': 'Pedestrians cannot walk while E–W vehicles move',
  };
  el('relationRows').innerHTML = CONFLICT_RELATION.map((p, i) =>
    `<tr><td class="mono">${i + 1}</td><td class="mono">${fmtPair(p)}</td><td>${meaning[p.join(',')]}</td></tr>`).join('');

  let html = '<tr><th></th>' + MOVEMENTS.map(m => `<th>${m}</th>`).join('') + '</tr>';
  for (const a of MOVEMENTS) {
    html += `<tr><th>${a}</th>` + MOVEMENTS.map(b => inConflict(a, b) ? '<td class="one">1</td>' : '<td class="zero">0</td>').join('') + '</tr>';
  }
  el('relationMatrix').innerHTML = html;

  const sym = isSymmetric(CONFLICT_RELATION);
  const irr = isIrreflexive(CONFLICT_RELATION, MOVEMENTS);
  const counter = findTransitivityCounterexample(CONFLICT_RELATION);
  el('relProps').innerHTML = [
    `<li class="${sym ? 'pass' : 'fail'}"><span><b>Symmetric</b>: (a,b) ∈ C ⇒ (b,a) ∈ C — checked for all ${CONFLICT_RELATION.length} pairs<small>The matrix equals its transpose.</small></span></li>`,
    `<li class="${irr ? 'pass' : 'fail'}"><span><b>Irreflexive</b>: (a,a) ∉ C for every a ∈ M<small>The diagonal of the matrix is all 0.</small></span></li>`,
    `<li class="info"><span><b>Not transitive</b>${counter ? `: (${counter[0]},${counter[1]}) ∈ C and (${counter[1]},${counter[2]}) ∈ C, but (${counter[0]},${counter[2]}) ∉ C` : ''}<small>Found automatically by the program.</small></span></li>`,
  ].join('');
}

function buildTruthTable() {
  const rows = [];
  for (let i = 0; i < 8; i++) {
    const NS = (i >> 2) & 1, EW = (i >> 1) & 1, PED = i & 1;
    const safe = evaluateSafety(NS, EW, PED);
    const A = activeSetOf({ NS, EW, PED });
    const pairs = conflictingPairsWithin(A);
    const meaning = safe
      ? (A.length ? `Only ${MOVEMENT_LABEL[A[0]]} may move` : 'Nobody moves (all-red / clearance)')
      : `Conflict: ${pairs.map(fmtPair).join(', ')}`;
    rows.push(`<tr data-i="${i}"><td>${NS}</td><td>${EW}</td><td>${PED}</td><td>${NS & EW}</td><td>${NS & PED}</td><td>${EW & PED}</td><td class="${safe ? 's1' : 's0'}">${safe ? '1 SAFE' : '0 UNSAFE'}</td><td>${meaning}</td></tr>`);
  }
  const body = el('truthBody');
  body.innerHTML = rows.join('');
  truthRowEls = Array.from(body.querySelectorAll('tr'));
  truthRowEls.forEach((row, i) => row.addEventListener('click', () => {
    evaluatorBits.NS = (i >> 2) & 1;
    evaluatorBits.EW = (i >> 1) & 1;
    evaluatorBits.PED = i & 1;
    renderEvaluator();
  }));
}

/** "Try it yourself" evaluator under the truth table (uses evaluateSafety too). */
function renderEvaluator() {
  const { NS, EW, PED } = evaluatorBits;
  for (const m of MOVEMENTS) {
    const btn = el('ev' + m);
    btn.setAttribute('aria-pressed', evaluatorBits[m] ? 'true' : 'false');
    btn.textContent = `${m} = ${evaluatorBits[m]}`;
  }
  const safe = evaluateSafety(NS, EW, PED);
  setText('evResult', safe ? 'SAFE' : 'UNSAFE');
  el('evResult').className = 'safe-result ' + (safe ? 'safe' : 'unsafe');
  setText('evExpr', `SAFE = ¬(${NS}∧${EW}) ∧ ¬(${NS}∧${PED}) ∧ ¬(${EW}∧${PED}) = ${+!(NS && EW)} ∧ ${+!(NS && PED)} ∧ ${+!(EW && PED)} = ${safe ? 1 : 0}`);
  const index = NS * 4 + EW * 2 + PED;
  truthRowEls.forEach((row, i) => row.classList.toggle('sel', i === index));
}

function buildPhaseStrip() {
  const short = {
    NS_GREEN: 'NS GREEN', NS_YELLOW: 'NS YELLOW', ALL_RED_AFTER_NS: 'ALL RED',
    EW_GREEN: 'EW GREEN', EW_YELLOW: 'EW YELLOW', ALL_RED_AFTER_EW: 'ALL RED',
    PED_WALK: 'WALK*', PED_CLEARANCE: 'PED CLEAR*',
  };
  const strip = el('phaseStrip');
  strip.innerHTML = STATE_IDS.map(q =>
    `<li data-state="${q}" data-tone="${STATES[q].tone}" class="${q.startsWith('PED') ? 'optional' : ''}" title="${q}">${short[q]}</li>`).join('');
  phaseStripItems = Array.from(strip.querySelectorAll('li'));
}

function buildTestTargets() {
  el('testTarget').innerHTML = STATE_IDS.map(q => `<option value="${q}">Jump to ${q}</option>`).join('');
  el('testTarget').value = 'EW_GREEN';
}

function buildHistoryChart() {
  const chart = el('historyChart');
  chart.innerHTML = '<i></i>'.repeat(60);
  historyBars = Array.from(chart.querySelectorAll('i'));
}

/* =====================================================================
 * 11. SELF-VERIFICATION — computed proofs that the code obeys the maths
 * ===================================================================== */

function runSelfVerification() {
  const results = [];
  const contexts = [];
  for (const P of [false, true]) for (const R of ['NS', 'EW']) contexts.push({ P, R });

  // 1. δ is a total function (deterministic, never stuck)
  const problems = [];
  for (const q of STATE_IDS) {
    for (const c of contexts) {
      const n = TRANSITIONS.filter(t => t.from === q && t.guard(c)).length;
      if (n !== 1) problems.push(`${q} (P=${+c.P}, R=${c.R}): ${n} edges`);
    }
  }
  results.push({ pass: problems.length === 0, text: `δ is a function: exactly one next state for all ${STATE_IDS.length} states × ${contexts.length} memory values (${STATE_IDS.length * contexts.length} cases)`, detail: problems.join('; ') });

  // 2. The diagram's edges are exactly the edges δ can produce
  const produced = new Set();
  for (const q of STATE_IDS) for (const c of contexts) { const e = delta(q, c); if (e) produced.add(e.id); }
  const unused = TRANSITIONS.filter(t => !produced.has(t.id)).map(t => t.id);
  results.push({ pass: unused.length === 0, text: `FSM diagram matches the code: all ${TRANSITIONS.length} drawn edges are produced by δ and δ produces no other edge`, detail: unused.length ? 'Unused: ' + unused.join(', ') : '' });

  // 3. Every state is SAFE
  const unsafe = STATE_IDS.filter(q => { const b = bitsOf(q); return !evaluateSafety(b.NS, b.EW, b.PED); });
  results.push({ pass: unsafe.length === 0, text: `Every state satisfies SAFE = 1 (${STATE_IDS.length - unsafe.length}/${STATE_IDS.length})`, detail: unsafe.join(', ') });

  // 4. Every edge passes the transition guard
  const failing = TRANSITIONS.filter(t => !checkTransitionSafety(t.from, t.to).ok).map(t => t.id);
  results.push({ pass: failing.length === 0, text: `Every edge passes the safety guard (${TRANSITIONS.length - failing.length}/${TRANSITIONS.length})`, detail: failing.join(', ') });

  // 5. Right of way always changes through a clearance state (A = ∅)
  const badSwitch = TRANSITIONS.filter(t => {
    const a = activeSetOf(bitsOf(t.from)).join();
    const b = activeSetOf(bitsOf(t.to)).join();
    return a !== b && a !== '' && b !== '';
  }).map(t => t.id);
  results.push({ pass: badSwitch.length === 0, text: 'Right of way only changes through a clearance state with A = ∅ (yellow → all-red, walk → clearance)', detail: badSwitch.join(', ') });

  // 6. Negative test: the guard must refuse a direct conflicting jump
  const forbidden = [['NS_GREEN', 'EW_GREEN'], ['NS_YELLOW', 'EW_GREEN'], ['EW_YELLOW', 'NS_GREEN'], ['PED_WALK', 'NS_GREEN']];
  const wronglyAllowed = forbidden.filter(([a, b]) => checkTransitionSafety(a, b).ok).map(p => p.join('→'));
  results.push({ pass: wronglyAllowed.length === 0, text: `Negative test: the guard refuses ${forbidden.map(p => p.join(' → ')).join(', ')}`, detail: wronglyAllowed.join(', ') });

  // 7. Truth table: the formula equals "at most one movement active" on all 8 rows
  let agree = 0;
  for (let i = 0; i < 8; i++) {
    const NS = (i >> 2) & 1, EW = (i >> 1) & 1, PED = i & 1;
    if (evaluateSafety(NS, EW, PED) === (NS + EW + PED <= 1)) agree++;
  }
  results.push({ pass: agree === 8, text: `Truth table: SAFE agrees with "at most one active movement" on ${agree}/8 rows (4 SAFE, 4 UNSAFE)` });

  // 8. Relation properties
  results.push({ pass: isSymmetric(CONFLICT_RELATION) && isIrreflexive(CONFLICT_RELATION, MOVEMENTS), text: 'Conflict relation C is symmetric and irreflexive' });

  // 9. Reachability: breadth-first search from q₀
  const seen = new Set([INITIAL_STATE]);
  const queue = [INITIAL_STATE];
  while (queue.length) {
    const q = queue.shift();
    for (const t of TRANSITIONS) if (t.from === q && !seen.has(t.to)) { seen.add(t.to); queue.push(t.to); }
  }
  results.push({ pass: seen.size === STATE_IDS.length, text: `Reachability (BFS from q₀): ${seen.size}/${STATE_IDS.length} states reachable, so no dead states` });

  // 10. Graph colouring: K₃ needs 3 colours = number of service phases
  const serviceStates = STATE_IDS.filter(q => STATES[q].kind === 'service').length;
  const edgesInConflictGraph = CONFLICT_RELATION.length / 2;
  results.push({ pass: edgesInConflictGraph === 3 && serviceStates === 3, text: `Conflict graph is K₃ (${edgesInConflictGraph} edges) → χ = 3; the FSM has exactly ${serviceStates} service phases` });

  return results;
}

function renderSelfVerification(results) {
  el('selfCheckList').innerHTML = results.map(r =>
    `<li class="${r.pass ? 'pass' : 'fail'}"><span>${esc(r.text)}${r.detail ? `<small>${esc(r.detail)}</small>` : ''}</span></li>`).join('');
  const failed = results.filter(r => !r.pass);
  if (failed.length) console.error('Self-verification failed:', failed);
  else console.info(`Self-verification: ${results.length}/${results.length} checks passed.`);
}

/* =====================================================================
 * 12. EVENT BINDING & START-UP
 * ===================================================================== */

function bindEvents() {
  el('btnStart').addEventListener('click', startSimulation);
  el('btnPause').addEventListener('click', pauseSimulation);
  el('btnResume').addEventListener('click', resumeSimulation);
  el('btnReset').addEventListener('click', resetSimulation);
  el('btnNext').addEventListener('click', manualNext);
  el('btnPed').addEventListener('click', () => requestPedestrianCrossing('button'));
  el('btnClearLog').addEventListener('click', clearLog);

  document.querySelectorAll('input[name="mode"]').forEach(r => r.addEventListener('change', () => { if (r.checked) setMode(r.value); }));
  document.querySelectorAll('input[name="speed"]').forEach(r => r.addEventListener('change', () => { if (r.checked) setSpeed(Number(r.value)); }));
  el('volumeSelect').addEventListener('change', e => setVolume(e.target.value));
  el('autoPedToggle').addEventListener('change', e => {
    settings.autoPed = e.target.checked;
    logEvent(`Random pedestrian requests ${settings.autoPed ? 'ON' : 'OFF'}`, 'system');
    renderPanels();
  });

  el('timingForm').addEventListener('submit', e => { e.preventDefault(); applyTimings(); });
  el('btnDefaultTimings').addEventListener('click', () => {
    for (const f of TIMING_FIELDS) el(f.inputId).value = DEFAULT_TIMINGS[f.key];
    applyTimings();
  });
  for (const f of TIMING_FIELDS) {
    const range = el(rangeIdOf(f));
    el(f.inputId).addEventListener('input', () => {
      const r = validateTiming(el(f.inputId).value, f);
      el(f.inputId).classList.toggle('invalid', !r.ok);
      el('err-' + f.key).textContent = r.ok ? '' : r.msg;
      if (r.ok) range.value = String(Math.round(r.value));
      updateTimingPreview();
    });
    range.addEventListener('input', () => {
      el(f.inputId).value = range.value;
      el(f.inputId).classList.remove('invalid');
      el('err-' + f.key).textContent = '';
      updateTimingPreview();
    });
    range.addEventListener('change', () => applyTimings());
  }

  el('btnTestJump').addEventListener('click', () => attemptForcedJump(el('testTarget').value));
  el('btnTestVector').addEventListener('click', () => {
    const [NS, EW, PED] = el('testVector').value.split(',').map(Number);
    attemptConflictVector({ NS, EW, PED });
  });

  for (const m of MOVEMENTS) {
    el('ev' + m).addEventListener('click', () => { evaluatorBits[m] = evaluatorBits[m] ? 0 : 1; renderEvaluator(); });
  }

  // Keyboard shortcuts: Space = start/pause/resume, N = next phase, P = pedestrian
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest('input, select, textarea, button, summary, a')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!sim.started) startSimulation(); else if (sim.running) pauseSimulation(); else resumeSimulation();
    } else if (e.key === 'n' || e.key === 'N') {
      manualNext();
    } else if (e.key === 'p' || e.key === 'P') {
      requestPedestrianCrossing('button');
    }
  });

  if ('ResizeObserver' in window) {
    const intersectionObserver = new ResizeObserver(fitIntersection);
    intersectionObserver.observe(el('intersectionWrap'));
  }
  window.addEventListener('resize', () => {
    fitIntersection();
    drawTimingDiagram();
    positionSegThumbs();
    updateNavInk();
  });
}

function init() {
  pedSignalNodes = Array.from(document.querySelectorAll('.ped-signal'));
  buildPhaseStrip();
  buildFsmDiagram();
  buildTransitionTable();
  buildDegreeTable();
  buildConflictGraph();
  buildRelationsPanel();
  buildTruthTable();
  buildTestTargets();
  buildHistoryChart();
  renderSelfVerification(runSelfVerification());
  bindEvents();
  splitTitles();
  setupNav();
  setupReveal();
  setupSpotlight();
  setupStory();
  updateTimingPreview();
  setupJourney();
  setupScrollExperience();
  setupSky();
  setupSmoothWheel();
  buildQueueFigure();
  setupFsmRelay();
  setupConflictHub();
  setupHistoryBrush();
  setupMagnetic();
  setupRoadCarDrag();
  setupView();
  fitIntersection();
  logEvent('Simulator loaded — press Start Simulation', 'system');
  renderEvaluator();
  renderMovingObjects();
  renderPanels();
  // Widths change once the bundled fonts arrive: re-measure the sliding indicators.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { positionSegThumbs(); updateNavInk(); drawTimingDiagram(); buildRoadMarks(); });
  }
}

init();
