# Smart Traffic Light Simulator
### An Application of Discrete Mathematics

An interactive, browser-based simulator of a four-way road intersection. It shows how a
traffic signal controller can be designed with **finite state machines, graph theory, set
theory, relations, Boolean algebra and functions**, and proves inside the page that the
controller never lets conflicting movements run together.

> Educational simulator for a college project — **not** a certified traffic-control system for real roads.

**Live demo:** https://krishavshaurya0303.github.io/smart-traffic-light-simulator/
(If that link shows 404, GitHub Pages is not switched on yet — see below. Instant preview without Pages:
https://raw.githack.com/krishavshaurya0303/smart-traffic-light-simulator/main/index.html, then click *Open the page*.)

**Download the code:** on the GitHub page click **Code → Download ZIP**, unzip, and double-click `index.html`.

**Switch on the live demo (once, by the repository owner):** repository **Settings → Pages → Build and deployment →
Source: Deploy from a branch → Branch: `main`, folder `/ (root)` → Save**. The link above works 1–2 minutes later.

---

## 1. Objectives

1. Model a traffic signal as a **finite state machine** with 8 states and 11 permitted transitions.
2. Express the safety rule as a **Boolean expression** and enforce it before every transition.
3. Represent conflicting movements with a **relation** and a **conflict graph**.
4. Use **sets** to describe active movements and vehicle queues with live values.
5. Use a **transition function δ** that always returns exactly one next state.
6. Simulate real traffic (queues, departures, pedestrians) so the mathematics can be watched working.

## 2. Technologies used

| Part | Technology |
|---|---|
| Structure | HTML5 |
| Styling, layout, animation, responsiveness | CSS3 (grid, flexbox, keyframes, custom properties) |
| Simulation logic, timers, diagrams | Plain JavaScript (ES2017+), inline SVG, one `<canvas>` (timing diagram) |
| Fonts | Archivo (variable weight + width), JetBrains Mono, DSEG7 Classic — bundled in `fonts/` (SIL Open Font License, see `fonts/LICENSES.md`) |
| Backend / database / API keys / libraries / CDNs | **None** |

### Design

The interface is styled like a traffic-signal controller cabinet at night: matte asphalt panels, road-paint
white lettering, and **the only colours come from the signals themselves** — green, amber, red, pedestrian
"walk" white and "don't walk" orange. Type is Archivo, a variable font used wide and heavy (900, expanded) for
titles and narrow (condensed) for road-sign style labels; maths is set in JetBrains Mono, and the phase countdown
uses a seven-segment LED face (DSEG7) like a real pedestrian countdown timer.

**Sky and glass.** A living sky sits behind the whole page (canvas): sun, drifting clouds, stars, moon and a city
skyline cycle through day → sunset → night → dawn in about 2½ minutes, or stay on Day/Night with the switch in
the header. Every panel is frosted glass, so the sky shows through, blurred. The junction follows the sky: it is
brighter by day; at night the ground darkens, streetlights come on and headlight beams glow.

**Ideas taken from other projects** (re-built by hand in plain JavaScript; no code copied):

* From *hairline* (thin-line figures that answer the pointer): **queue towers** — an isometric figure in
  Statistics whose four towers are the live queues and spring up under the pointer; a **shortest-path relay** —
  point at a state in the FSM diagram and the breadth-first-search path from the current state lights hop by hop;
  a **conflict hub** — point at NS, EW or PED to light its pairs in C; a **history brush** on the waiting chart.
* From 21st.dev components: a **border beam** running round the live intersection in the signal colour, and
  **magnetic buttons**.
* From Apple's interface guidelines: instant press feedback, critically damped springs (bounce only after a
  flick), smooth momentum scrolling, a **draggable road car** (1:1 tracking, momentum projection, rubber-band
  edges), glass that materialises as panels appear, and support for *reduce motion*, *reduce transparency* and
  *increase contrast* settings.

**Milestones** — a pinned section whose vertical scroll moves a road of seven build milestones sideways
(maths → working signal). A car drives along, each milestone's light turns red → amber → green, and a bar shows
progress, ← → buttons and dots. Technique: a tall section, a `position: sticky` 100vh scene, scroll progress
mapped to `translateX`, and per-frame easing (`x += (target − x) × 0.12`) for smoothness.

**Simple / Detailed view.** The page opens in *Simple* view: the junction, a one-line sentence saying what is
happening right now ("North–South cars are moving… turns yellow in 9 seconds"), plain names for each phase, the
basic controls, timings, the scroll story and milestones. *Detailed* (switch in the header) adds manual mode, the
event log, the safety monitor, statistics and all the maths panels. The choice is remembered in the browser.

Two sections are written for people who have not studied the maths:

* **Signal timings** — five cards (Go time, Finish crossing, Safety gap, Walk, Finish on foot) with a slider,
  an exact-number box and a one-line explanation each, plus a bar showing one full cycle to scale with plain
  facts ("each road gets 12 s of green in every 34 s", "the other road waits 19 s at red").
* **How a traffic light thinks** — a scroll story: a small junction stays on screen while six steps scroll past,
  and its lights, cars and pedestrians follow each step using the real output function λ and your timings.

Motion (all disabled automatically when the operating system asks for reduced motion):
a car on a road down the right edge that drives as you scroll (turns round when you scroll up, brakes when you
stop; each section has a small signal that turns green once passed) · the header signal cycling on its own until
Start, then mirroring the North–South light · section titles rising word by word · lane markings and header
moving with the scroll · a live marker running along the cycle bar · lamp test when the simulation starts · light from each signal spilling onto the road · headlight beams and brake
lights · walking pedestrians · animated flow arrows on green · a light pulse around the map on every phase change ·
a token that travels along the FSM diagram edge just taken · pulsing ring on the current state · flipping Boolean
digits · counting statistics · new log lines sliding in · conflict-graph edges flashing when an unsafe test is
refused · sliding toggle and navigation indicators · panels that fade up as you scroll.

## 3. How to run

1. Keep the files together exactly as delivered: `index.html`, `style.css`, `script.js`, `README.md` and the `fonts/` folder.
2. Double-click **`index.html`** (opens in Chrome, Edge, Firefox or Safari). No internet is needed.
3. Press **Start Simulation**.

**Single-file copy:** `dist/smart-traffic-light-simulator.html` is the same app with the CSS, JavaScript and fonts
packed into one file — handy for emailing or opening on another computer. It is generated from the four source
files; if you edit those, regenerate it (or just use `index.html`).

Optional, if your browser blocks local files: run `python3 -m http.server` in the folder and open `http://localhost:8000`.

Keyboard shortcuts: **Space** = start / pause / resume, **N** = manual next phase, **P** = pedestrian request.

## 4. Project architecture

```
 ┌──────────────────────────── script.js ─────────────────────────────┐
 │                                                                     │
 │  1. MODEL (data)          2. SAFETY             3. FSM              │
 │  ┌───────────────┐       ┌──────────────┐      ┌───────────────┐    │
 │  │ M, C          │──────▶│ evaluateSafety│◀─────│ delta()       │    │
 │  │ STATES (Q, λ) │       │ checkTransition│     │ reads         │    │
 │  │ TRANSITIONS(E)│──────▶│ Safety()      │      │ TRANSITIONS   │    │
 │  └───────────────┘       └──────────────┘      └───────────────┘    │
 │          │                       ▲                     ▲            │
 │          ▼                       │                     │            │
 │  5. ENGINE: one requestAnimationFrame loop ── advancePhase() ───────│
 │     stepSimulation(dt): timer → vehicles → pedestrians → statistics │
 │          │                                                          │
 │          ▼  (reads only)                                            │
 │  9. UI RENDERING: renderPanels(), renderMovingObjects()             │
 │ 10. BUILDERS: FSM diagram, conflict graph, tables (from the model)  │
 │ 11. SELF-VERIFICATION: 10 computed checks shown on the page          │
 └─────────────────────────────────────────────────────────────────────┘
        index.html = structure            style.css = look & animation
```

Design rules:

* **One source of truth.** The FSM diagram, the transition table, δ and the self-tests are all generated from the same `TRANSITIONS` array, so the picture can never disagree with the code.
* **Logic is separate from UI.** Sections 1–8 never touch the page; sections 9–10 never change the simulation.
* **One timer.** A single `requestAnimationFrame` loop drives everything. `startLoop()` refuses to start a second loop; `stopLoop()` cancels it on Pause and Reset. Time is simulated in fixed steps of at most 0.05 s, and a frame can never jump more than 0.1 s, so 1×, 2× and 4× behave identically.

## 5. How the traffic signal works

### 5.1 States (the set Q) and their outputs λ(q)

| State | North–South | East–West | Pedestrian | Kind |
|---|---|---|---|---|
| NS_GREEN | Green | Red | Stop | service |
| NS_YELLOW | Yellow | Red | Stop | clearance |
| ALL_RED_AFTER_NS | Red | Red | Stop | clearance |
| EW_GREEN | Red | Green | Stop | service |
| EW_YELLOW | Red | Yellow | Stop | clearance |
| ALL_RED_AFTER_EW | Red | Red | Stop | clearance |
| PED_WALK | Red | Red | Walk | service |
| PED_CLEARANCE | Red | Red | Stop (flashing) | clearance |

Normal cycle: NS_GREEN → NS_YELLOW → ALL_RED_AFTER_NS → EW_GREEN → EW_YELLOW → ALL_RED_AFTER_EW → repeat.

### 5.2 Pedestrian phase

* **Pedestrian Request** sets the memory bit **P = 1** (the request is stored).
* It is served at the **next all-red state**: instead of the next green, the machine goes to PED_WALK, then PED_CLEARANCE.
* On entering PED_WALK the controller stores **R**, the direction that should get the next green (R = EW after an N–S green, R = NS after an E–W green), so neither direction is skipped.
* A request made during PED_CLEARANCE is kept and served at the next all-red.

### 5.3 Default timings (editable)

Green 12 s · Yellow 3 s · All-Red 2 s · Pedestrian Walk 8 s · Pedestrian Clearance 3 s.

Inputs are validated (no empty, non-numeric, negative or out-of-range values; Green 5–60, Yellow 2–10, All-Red 1–10, Walk 4–60, Clearance 2–20). Either all values are applied or none. New values take effect **from the next phase**, so a running clearance interval can never be shortened.

### 5.4 Automatic and manual mode

* **Automatic:** when the phase timer reaches 0, the input symbol **T** is produced.
* **Manual:** only **Manual Next Phase** produces T. A green or walk phase can be ended at any time, but **yellow, all-red and pedestrian clearance are protected** — Next is refused until their full time has passed. Both modes call the same `advancePhase()` function, so the same rules apply.

### 5.5 Vehicles

* Four queues (N, S, E, W). Arrivals are random: mean gap × a factor between 0.45 and 1.55 (Light 6.5 s, Normal 3.6 s, Heavy 2.1 s per approach).
* Vehicles keep left and go straight on. They stop behind the stop line unless **released**.
* A vehicle is released only when (a) its light is **GREEN**, (b) at least 1.1 s has passed since the previous departure from that approach (gradual discharge), and (c) the junction holds no vehicle of the conflicting direction and no pedestrian (physical interlock).
* No vehicle starts crossing on yellow, all-red or during a pedestrian phase.

## 6. Flowchart of the control algorithm

```mermaid
flowchart TD
    A(["Start: q = NS_GREEN, P = 0"]) --> B["Each frame: advance simulated time by dt × speed"]
    B --> C{"Mode?"}
    C -- Automatic --> D{"Phase timer expired?"}
    C -- Manual --> E{"Next pressed?"}
    D -- No --> V
    E -- No --> V
    D -- Yes --> F
    E -- Yes --> G{"Clearance phase still running?"}
    G -- Yes --> H["Refuse and log BLOCKED"] --> V
    G -- No --> F["next = δ(q, T, P, R)"]
    F --> I{"Guard: edge in E, SAFE = 1, no direct conflict?"}
    I -- No --> J["Refuse, show UNSAFE in monitor"] --> V
    I -- Yes --> K["q := next, update P and R, restart timer, log event"]
    K --> V["Move vehicles: release only on GREEN and clear junction"]
    V --> W["Move pedestrians, update statistics, redraw the page"]
    W --> B
```

Same algorithm in plain text:

```
loop every frame:
    time += dt
    if (automatic and timer finished) or (manual and Next pressed):
        if current state is a clearance state and its time is not over: REFUSE
        next  = δ(state, T, P, R)                 # exactly one edge is enabled
        if (state,next) ∉ E or SAFE(λ(next)) = 0 or conflicting hand-over: REFUSE
        else: state = next; apply P/R update; restart timer; log
    release vehicles (GREEN + headway + empty junction), move vehicles & pedestrians
    update statistics, redraw
```

## 7. Finite state machine transition diagram

```mermaid
stateDiagram-v2
    [*] --> NS_GREEN
    NS_GREEN --> NS_YELLOW : T
    NS_YELLOW --> ALL_RED_AFTER_NS : T
    ALL_RED_AFTER_NS --> EW_GREEN : T and not P
    ALL_RED_AFTER_NS --> PED_WALK : T and P, set R = EW
    EW_GREEN --> EW_YELLOW : T
    EW_YELLOW --> ALL_RED_AFTER_EW : T
    ALL_RED_AFTER_EW --> NS_GREEN : T and not P
    ALL_RED_AFTER_EW --> PED_WALK : T and P, set R = NS
    PED_WALK --> PED_CLEARANCE : T
    PED_CLEARANCE --> EW_GREEN : T and R = EW
    PED_CLEARANCE --> NS_GREEN : T and R = NS
```

```
Main cycle (no pedestrian waiting, P = 0)

  q0
  │
  ▼           T               T                    T ∧ ¬P
[NS_GREEN] ─────▶ [NS_YELLOW] ─────▶ [ALL_RED_AFTER_NS] ─────────▶ [EW_GREEN]
    ▲                                                                  │ T
    │ T ∧ ¬P                                                           ▼
[ALL_RED_AFTER_EW] ◀─────────────────── T ──────────────────────── [EW_YELLOW]


Pedestrian detour (request pending, P = 1)

[ALL_RED_AFTER_NS] ── T ∧ P, set R = EW ──┐
                                          ▼          T
                                     [PED_WALK] ────────▶ [PED_CLEARANCE] ── T ∧ R=EW ──▶ [EW_GREEN]
                                          ▲                               └─ T ∧ R=NS ──▶ [NS_GREEN]
[ALL_RED_AFTER_EW] ── T ∧ P, set R = NS ──┘
```

(The page draws this diagram live from the code and highlights the current state, the next permitted edge and the last edge taken. One edge crossing is unavoidable: the underlying undirected graph contains a subdivision of K₃,₃, so by Kuratowski's theorem it cannot be drawn without a crossing.)

## 8. Discrete mathematics concepts used

| Concept | Where it appears | Example in this project |
|---|---|---|
| **Finite State Machine** (Moore) | Signal controller `(Q, Σ, δ, λ, q₀)` | `δ(NS_GREEN, T) = NS_YELLOW` |
| **Graph theory** | Directed state graph G = (V, E), \|V\| = 8, \|E\| = 11; undirected conflict graph K₃ | No edge NS_YELLOW → EW_GREEN; χ(K₃) = 3 ⇒ 3 service phases |
| **Set theory** | M = {NS, EW, PED}, Q, active set A, queues V_N … V_W | During EW_GREEN: A = {EW}, M \ A = {NS, PED} |
| **Relations** | Conflict relation C ⊆ M × M | (NS, EW) ∈ C; C is symmetric, irreflexive, not transitive |
| **Boolean algebra** | SAFE = ¬(NS∧EW) ∧ ¬(NS∧PED) ∧ ¬(EW∧PED); guards like T ∧ ¬P | NS=1, EW=1 ⇒ SAFE = 0 ⇒ refused |
| **Functions** | δ : Q × Σ × P × R → Q, λ : Q → lights, α : Q → 𝒫(M) | α(PED_WALK) = {PED} |

Boolean variables: **NS = 1** while North–South holds the right of way (GREEN or YELLOW), **EW = 1** likewise, **PED = 1** while pedestrians have WALK. SAFE is 1 exactly when NS + EW + PED ≤ 1.

## 9. How the safety conditions are enforced

Four independent layers:

1. **Every state is safe by construction.** λ(q) gives the lights; the self-test evaluates SAFE for all 8 states.
2. **Transition guard** — `checkTransitionSafety(from, to)` runs before *every* change (automatic, manual and test) and refuses it unless:
   * (from, to) is an edge of the state graph,
   * SAFE(λ(to)) = 1,
   * no movement in A(from) conflicts with a movement in A(to) — so a yellow/all-red or pedestrian clearance (A = ∅) must sit between conflicting movements.
3. **Protected clearance intervals** — yellow, all-red and pedestrian clearance can never be shortened, in either mode, and timing changes apply only from the next phase.
4. **Physical interlock** — a vehicle enters only on GREEN, and only if no conflicting vehicle and no pedestrian is inside the junction.

Refused requests are logged as **BLOCKED**, shown in red in the *Live Safety and Logic Monitor*, and counted in the statistics. The **Safety test** box lets you try to break the rules (jump straight to any state, or switch on NS + EW together) and watch the guard refuse.

**Self-verification on page load** (shown on the page, all ✓):
δ is deterministic and total (32 cases) · diagram edges = edges produced by δ · all states SAFE · all 11 edges pass the guard · right of way changes only through A = ∅ · the guard refuses 4 forbidden jumps · truth table matches "at most one active" on 8/8 rows · C symmetric and irreflexive · all 8 states reachable (BFS) · conflict graph is K₃ with 3 service phases.

## 10. Important JavaScript functions

| Function | Purpose |
|---|---|
| `movementPermissions(signals)` / `bitsOf(state)` | Lights → Boolean values NS, EW, PED |
| `evaluateSafety(NS, EW, PED)` | The Boolean safety expression |
| `activeSetOf(bits)` | Active movement set A (function α) |
| `inConflict`, `conflictingPairsWithin`, `conflictingPairsBetween` | Conflict relation C queries |
| `isSymmetric`, `isIrreflexive`, `findTransitivityCounterexample` | Relation properties |
| `checkTransitionSafety(from, to)` | The transition guard (3 checks) |
| `delta(state, {P, R})` | Transition function δ: returns the unique enabled edge |
| `advancePhase(input)` | Applies clearance protection → δ → guard → `takeTransition` |
| `takeTransition(edge, input)` | Changes state, updates P/R, restarts the timer, logs, counts cycles |
| `startLoop` / `stopLoop` / `frame` / `stepSimulation(dt)` | The single timer loop and one simulation step |
| `startSimulation`, `pauseSimulation`, `resumeSimulation`, `resetSimulation`, `manualNext` | Control buttons |
| `requestPedestrianCrossing(source)` | Stores P = 1 |
| `setMode`, `setSpeed`, `setVolume`, `validateTiming`, `applyTimings` | Settings and validated timings |
| `spawnVehicle`, `scheduleNextArrival`, `updateApproach`, `isConflictZoneClear` | Arrivals, queues, release and interlock |
| `spawnPedestrians`, `updatePedestrians` | Walkers on the zebra crossings |
| `sampleStatistics`, `logEvent` | Statistics history and event log |
| `attemptForcedJump`, `attemptConflictVector` | Safety-test buttons |
| `renderPanels`, `renderMovingObjects`, `renderMath` | UI updates (read-only) |
| `buildFsmDiagram`, `buildConflictGraph`, `buildTruthTable` | Diagrams and tables generated from the model |
| `drawTimingDiagram` | Canvas signal timing diagram (NS / EW / PED over the last 60 s) |
| `animateToken`, `lampTest`, `setNumber`, `restartAnimation` | UI motion: FSM token, start-up lamp test, counting numbers, one-shot effects |
| `positionSegThumbs`, `setupNav`, `setupReveal`, `setupSpotlight` | Sliding toggles, navigation underline, scroll reveal, panel highlight |
| `previewTimings`, `syncTimingCards`, `renderTimingInsights`, `renderCyclePlayhead` | Timing sliders, the one-cycle bar, plain-language facts and the live marker |
| `setupStory`, `setStoryStep`, `setStoryState` | The "How a traffic light thinks" scroll story (driven by λ from the model) |
| `setupScrollExperience`, `buildRoadMarks`, `tickScrollUi`, `splitTitles` | Scroll road car, section signals, parallax, progress line, word-by-word titles |
| `setupSky`, `skyFrame`, `drawSky`, `nightAt` | Living sky canvas, day/night timing and the junction's night level |
| `setupSmoothWheel`, `glideStep`, `setupRoadCarDrag`, `projectMomentum` | Momentum scrolling and the draggable road car |
| `buildQueueFigure`, `shortestPath`, `showRelay`, `setupConflictHub`, `setupHistoryBrush` | Pointer-answering figures (queue towers, path relay, conflict hub, chart brush) |
| `runSelfVerification` | Computed proofs listed on the page |

## 11. Demonstration sequence for the faculty (about 10 minutes)

1. **Open `index.html`.** Point at the header (READY, SAFE). Scroll to *Self-verification*: all 10 checks are ✓ and computed by the program.
2. **Start Simulation.** Every lamp flashes once (lamp test). N–S cars move, green chevrons show the active flow, E–W cars wait at the stop line. Show the LED countdown in *Traffic Signal Information*.
3. **Watch one change.** NS_GREEN → NS_YELLOW → ALL_RED_AFTER_NS → EW_GREEN. Show the event log, the highlighted FSM node, the token travelling along the edge, the dashed "next" edge, the highlighted truth-table row and A = {NS} → {NS} → ∅ → {EW}. Point at the **signal timing diagram** under the map: green bars on the NS and EW rows never overlap, and there is always a red gap (all-red) between them.
4. **Pedestrian Request** during a green. Point out P = 1, the waiting pedestrians and "STOP — request pending". At the next all-red the walk starts, all vehicles stay red, R shows which direction resumes; clearance follows; then that direction gets green.
5. **Signal timings.** Drag the Green slider: the big number, the cycle bar and the plain facts update at once; the change starts with the next phase. Then scroll through **How a traffic light thinks** to explain the cycle in everyday words.
6. **Point and drag.** In Statistics, point at a queue tower; in the FSM diagram, point at PED_WALK to light the shortest path; drag the red car on the right-hand road to fly through the page. Use the header switch to show day and night.
7. **Speed 4×** to show queues growing and draining; switch Traffic to **Heavy** and show the queue bars, max queue and density.
8. **Manual mode.** Press *Manual Next Phase* in green → yellow. Press it again at once → **REFUSED — clearance protected**. Wait, press again → all-red → next green.
9. **Safety test.** From NS_GREEN choose *Jump to EW_GREEN* → refused with the failed checks. Choose *NS + EW green together* → **UNSAFE** in red, SAFE = 0 shown, lights unchanged, header still SAFE.
10. **Timings.** Type `-5` for Green → error, nothing applied. Type `20` → applied from the next phase.
11. **Pause / Resume / Reset.** Pause freezes everything; Reset restores the initial state, timers, queues and statistics.
12. **Walk through the maths panels A–F** and the "How Discrete Mathematics Controls a Traffic Signal" section.

## 12. Viva questions and answers

1. **Why is a traffic signal a finite state machine?**
   It is always in exactly one of a finite number of situations (8 states), and it moves between them only on defined inputs (phase finished) following fixed rules.

2. **Name Q, Σ, δ, λ and q₀ in your project. Is it Moore or Mealy?**
   Q = the 8 states, Σ = {T} (phase finished), δ = the transition function computed from `TRANSITIONS`, λ = state → (NS light, EW light, pedestrian light), q₀ = NS_GREEN. It is a **Moore** machine because the lights depend only on the state, not on the input.

3. **Why are yellow and all-red needed? What if you removed them?**
   Vehicles already in the junction need time to clear before the conflicting direction starts. Without them NS_GREEN → EW_GREEN would hand the right of way from {NS} to {EW} directly; the guard's third check finds (NS, EW) ∈ C and refuses it.

4. **What is the conflict relation and what are its properties?**
   C ⊆ M × M with 6 ordered pairs. It is **symmetric** (if NS conflicts with EW, EW conflicts with NS), **irreflexive** (no movement conflicts with itself) and **not transitive** ((NS,EW), (EW,NS) ∈ C but (NS,NS) ∉ C).

5. **Why does irreflexivity matter?**
   North and South vehicles form the same movement NS; since (NS, NS) ∉ C they can share one green phase. (They go straight in opposite lanes and never cross.)

6. **How does the truth table prove safety?**
   With 3 variables there are 2³ = 8 combinations. The table evaluates SAFE for all of them: only 000, 001, 010 and 100 are SAFE. Every state of the machine maps to one of those four rows.

7. **Give an equivalent form of the SAFE expression.**
   By De Morgan's law, SAFE = ¬((NS∧EW) ∨ (NS∧PED) ∨ (EW∧PED)), i.e. "no two are 1 at once", which is the same as NS + EW + PED ≤ 1. The program checks this equivalence on all 8 rows.

8. **What is the conflict graph and what does graph colouring tell you?**
   Vertices are movements, edges join conflicting movements. Here it is the complete graph K₃. Giving each phase a colour so that adjacent vertices get different colours needs χ(K₃) = 3 colours, so at least 3 service phases are required — exactly NS_GREEN, EW_GREEN, PED_WALK.

9. **Is δ really a function? How do you know?**
   For each state and each memory value (P ∈ {0,1}, R ∈ {NS, EW}) exactly one outgoing guard is true. The self-test checks all 8 × 4 = 32 cases, so δ always returns exactly one next state (deterministic and total).

10. **How does the controller remember which direction goes after pedestrians?**
    The memory variable R is set when entering PED_WALK (R = EW after an N–S green, R = NS after an E–W green). The guards on the edges out of PED_CLEARANCE read R. Formally this extends the state to (q, P, R), still a finite set.

11. **What happens when a pedestrian presses the button during a green?**
    P becomes 1 and the green continues normally. At the next all-red, δ chooses PED_WALK instead of the other green, and P is reset to 0.

12. **How do you make sure manual mode is as safe as automatic mode?**
    Both modes call the same `advancePhase()`: clearance intervals cannot be skipped, δ chooses the next state and the same guard checks it. The user can only decide *when* a green or walk phase ends.

13. **Is every state reachable? Can the machine get stuck?**
    A breadth-first search from q₀ reaches all 8 states, and every state has out-degree ≥ 1 with exactly one enabled edge, so there are no dead or unreachable states.

14. **Where are sets used with live values?**
    A = active movements (e.g. {EW}), M \ A = movements that must stop, V_N, V_S, V_E, V_W = sets of waiting vehicle IDs. Total waiting = |V_N ∪ V_S ∪ V_E ∪ V_W| = sum of sizes, because the sets are disjoint.

15. **How many subsets of M exist and how many are safe?**
    |𝒫(M)| = 2³ = 8. Only the independent sets of the conflict graph are safe: ∅, {NS}, {EW}, {PED} — 4 subsets.

16. **How is the timer made reliable?**
    One `requestAnimationFrame` loop with a stored id; `startLoop()` will not start a second loop; Pause and Reset cancel it. Elapsed time is clamped and simulated in fixed steps, so speed changes and slow frames do not skip states.

## 13. Limitations

* Vehicles only go straight; no turning movements, lanes changes or overtaking.
* Fixed-time control: green times do not adapt to queue length (only the pedestrian phase is on demand).
* Simplified vehicle physics (constant cruise speed, simple acceleration, instant braking).
* Random arrivals are illustrative, not calibrated with real traffic data. Each approach holds at most 24 waiting vehicles.
* One isolated intersection; no coordination with neighbouring signals, no emergency-vehicle priority.
* The simulation pauses automatically when the browser tab is hidden (browsers stop animation frames).
* Reset keeps your chosen timings, mode, speed and traffic volume; it restores state, timers, queues and statistics.
* Educational only — not a certified traffic-control system.

## 14. Verification performed

* Opened in Chromium with no JavaScript errors or warnings.
* All 10 self-verification checks pass.
* A 3,000-simulated-second randomized run (heavy traffic, 67 random pedestrian requests, 530 transitions) found **0 violations** of: SAFE in every state, legal edges only, vehicles released only on GREEN, no unreleased vehicle past a stop line, no N–S and E–W vehicles in the junction together, no vehicle in the junction while a pedestrian crosses, pedestrians only during WALK/clearance, and every request served at the next all-red with the correct resume direction.
* Start, Pause, Resume, Reset, Manual Next (including refusal during clearance), Automatic/Manual, 1×/2×/4× (measured 4.00 simulated s per real s), Pedestrian Request, timing validation, safety tests, Clear Log and keyboard shortcuts were exercised in the browser.
* Layout checked at 1440 px, 1100 px and on a 390 px phone screen (no horizontal scrolling, no clipped button labels).
* All four bundled fonts load from `fonts/` (checked with `document.fonts`), so the page looks the same offline.
