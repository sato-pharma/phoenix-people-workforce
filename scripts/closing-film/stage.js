/* global FILM, gsap */
// Moves what `stage.ts` wrote. Every frame is a function of the timeline's time, so any frame can be drawn alone.
(() => {
  const { times: T } = FILM;
  const tl = gsap.timeline({ paused: true });
  const covered = FILM.coveredIsLeft ? "#seam-l" : "#seam-r";
  const short = FILM.coveredIsLeft ? "#seam-r" : "#seam-l";
  /** The two halves are 100 px squares stretched into place, so a slow move never snaps to whole pixels. */
  const box = (x, y, width, height) => ({ scaleX: width / 100, scaleY: height / 100, x, y });
  const TRACK = { height: 28, left: 120, top: 700, width: 1680 };

  const show = (what, at, over = 0.5, gap = 0) =>
    tl.fromTo(what, { autoAlpha: 0, filter: "blur(10px)" }, { autoAlpha: 1, duration: over, ease: "power2.out", filter: "blur(0px)", stagger: gap }, at);
  const hide = (what, at, over = 0.25) => tl.to(what, { autoAlpha: 0, duration: over, ease: "power2.in" }, at);

  // Off until called.
  gsap.set("#head .tag, #result, #months, #places, #close, #closing, #products", { autoAlpha: 0 });
  gsap.set("#sheet", { y: 1080 });

  // The field is never quite still.
  tl.fromTo("#texture", { scale: 1 }, { duration: T.end, ease: "none", scale: 1.07 }, 0);

  // 1. The month. The seam opens from the centre under its name.
  tl.fromTo("#seam-l", box(800, 688, 160, 12), { duration: 1.1, ease: "expo.out", ...box(0, 688, 960, 12) }, 0);
  tl.fromTo("#seam-r", box(960, 688, 160, 12), { duration: 1.1, ease: "expo.out", ...box(960, 688, 960, 12) }, 0);
  tl.fromTo("#title .month", { clipPath: "inset(100% 0% 0% 0%)", y: 70 }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.9, ease: "expo.out", y: 0 }, 0.3);
  tl.fromTo("#title .line", { clipPath: "inset(0% 0% 100% 0%)", y: -50 }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.8, ease: "expo.out", y: 0 }, 0.6);

  // 2. The seam becomes the target, and the sales run along it.
  tl.to("#title", { autoAlpha: 0, duration: 0.3, ease: "power2.in" }, T.result - 0.3);
  show("#head .tag", T.result + 0.1, 0.5);
  tl.to(short, { duration: 0.7, ease: "power3.inOut", ...box(TRACK.left, TRACK.top, TRACK.width, TRACK.height) }, T.result - 0.1);
  tl.to(covered, { duration: 0.6, ease: "power3.inOut", ...box(FILM.coveredIsLeft ? TRACK.left : TRACK.left + TRACK.width, TRACK.top, 0, TRACK.height) }, T.result - 0.1);
  tl.set(covered, { x: TRACK.left, zIndex: 2 }, T.result + 0.62);
  tl.set("#result", { autoAlpha: 1 }, T.result + 0.1);
  show("#result .label", T.result + 0.1, 0.4);
  tl.fromTo("#result .sales", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35 }, T.result + 0.35);
  const strips = gsap.utils.toArray("#result u");
  strips.forEach((strip, index) => {
    const turns = Number(strip.dataset.turns);
    tl.fromTo(strip, { yPercent: 0 }, { duration: 1.5 + index * 0.07, ease: "power3.out", yPercent: (-100 * turns) / (turns + 1) }, T.result + 0.5);
  });
  tl.to(covered, { duration: 1.8, ease: "power3.out", scaleX: (TRACK.width * FILM.reached) / 100 }, T.result + 0.64);
  tl.fromTo("#result .pct", { autoAlpha: 0, x: -60 }, { autoAlpha: 1, duration: 0.7, ease: "expo.out", x: 0 }, T.result + 2.1);
  show("#result .aim", T.result + 2.5, 0.5);

  // 3. What was sold stands up as this month, beside the months before it.
  if (T.months !== null) {
    const at = T.months;
    const now = FILM.columns.at(-1);
    hide("#result", at - 0.25, 0.3);
    tl.set(short, box(TRACK.left + TRACK.width * FILM.reached, TRACK.top, TRACK.width * (1 - FILM.reached), TRACK.height), at - 0.1);
    tl.to(short, { duration: 0.35, ease: "power3.in", scaleX: 0 }, at - 0.1);
    tl.to(covered, { duration: 0.65, ease: "power3.inOut", ...box(now.left, FILM.columnBase - 12, FILM.columnWidth, 12) }, at + 0.1);
    tl.to(covered, { duration: 0.9, ease: "expo.out", ...box(now.left, FILM.columnBase - now.height, FILM.columnWidth, now.height) }, at + 0.75);
    tl.set("#months", { autoAlpha: 1 }, at);
    show("#months .label", at + 0.35, 0.4);
    tl.fromTo("#months .col", { scaleY: 0 }, { duration: 0.8, ease: "expo.out", scaleY: 1, stagger: 0.09 }, at + 0.35);
    show("#months .col-name", at + 0.4, 0.4, 0.09);
    show("#months .col-value", at + 0.75, 0.4, 0.09);
    tl.fromTo("#months .change", { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.8, ease: "power4.out" }, at + 1.5);
    show("#months .versus", at + 1.9, 0.4);
  }

  // 4. The white sheet comes up over it with the seam as its edge, and the packs stand on it.
  tl.to("#sheet", { duration: 0.85, ease: "power3.inOut", y: 0 }, T.products);
  tl.set("#products", { autoAlpha: 1 }, T.products);
  tl.set(`#result, #months, ${covered}, ${short}, #head`, { autoAlpha: 0 }, T.products + 0.85);
  tl.fromTo("#products .pack", { autoAlpha: 0, y: 90 }, { autoAlpha: 1, duration: 0.8, ease: "expo.out", stagger: 0.1, y: 0 }, T.products + 0.45);
  show("#ledger .top", T.products + 0.6, 0.4);
  tl.fromTo("#ledger .row:not(.top)", { autoAlpha: 0, x: -40 }, { autoAlpha: 1, duration: 0.6, ease: "expo.out", stagger: 0.12, x: 0 }, T.products + 0.7);
  tl.fromTo("#ledger .bar > i", { scaleX: 0 }, { duration: 1, ease: "power3.out", scaleX: 1, stagger: 0.12 }, T.products + 0.95);

  // 5. The sheet drops away and Egypt is under it. Each region lights its own areas as it is read.
  tl.to("#head", { autoAlpha: 1, duration: 0.01 }, T.places);
  tl.to("#places", { autoAlpha: 1, duration: 0.01 }, T.places);
  tl.to("#sheet", { duration: 0.8, ease: "power3.inOut", y: 1068 }, T.places);
  tl.set("#products", { autoAlpha: 0 }, T.places + 0.8);
  show("#places .label, #credit", T.places + 0.5, 0.4);
  const regionAt = (index) => T.places + 1.1 + index * T.perRegion;
  gsap.utils.toArray(".region").forEach((row, index) => {
    tl.fromTo(row, { autoAlpha: 0, x: -50 }, { autoAlpha: 1, duration: 0.6, ease: "expo.out", x: 0 }, regionAt(index));
    tl.fromTo(row.querySelector(".track, .rule"), { scaleX: 0 }, { duration: 0.6, ease: "power3.out", scaleX: 1 }, regionAt(index));
    const reached = row.querySelector(".track > i");
    if (reached) tl.fromTo(reached, { scaleX: 0 }, { duration: 0.8, ease: "power3.out", scaleX: 1 }, regionAt(index) + 0.2);
  });

  const draw = mapDrawer();
  const view = { at: T.places };
  tl.fromTo(view, { at: T.places }, { at: T.close + 1, duration: T.close + 1 - T.places, ease: "none", onUpdate: () => draw(view.at) }, T.places);

  // 6. The sheet comes back to the identity's card: the field above, the facts on white.
  tl.to("#sheet", { duration: 0.85, ease: "power3.inOut", y: 620 }, T.close);
  hide("#places", T.close + 0.1, 0.45);
  tl.set("#close, #closing", { autoAlpha: 1 }, T.close);
  tl.to("#head .tag", { autoAlpha: 0, duration: 0.3 }, T.close + 0.1);
  show("#close .what", T.close + 0.5, 0.4);
  tl.fromTo("#close .month", { clipPath: "inset(100% 0% 0% 0%)", y: 60 }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.8, ease: "expo.out", y: 0 }, T.close + 0.65);
  tl.fromTo("#closing .say, #closing .of, #closing .source", { autoAlpha: 0, x: -40 }, { autoAlpha: 1, duration: 0.7, ease: "expo.out", stagger: 0.12, x: 0 }, T.close + 0.5);
  tl.fromTo("#closing .arabic", { clipPath: "inset(0% 0% 0% 100%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 1.1, ease: "power3.inOut" }, T.close + 0.5);
  tl.set({}, {}, T.end);

  window.__timelines = window.__timelines || {};
  window.__timelines.film = tl;

  /** Egypt seen from the south, tilted, turning a few degrees while the regions are read. */
  function mapDrawer() {
    const canvas = document.getElementById("map");
    const pen = canvas.getContext("2d");
    const { dress } = FILM;
    const SQUEEZE = Math.cos((27.3 * Math.PI) / 180);
    const TILT = (60 * Math.PI) / 180;
    const flat = ([lng, lat]) => [(lng - 31.0) * SQUEEZE, lat - 27.6];
    const land = FILM.egypt.map((ring) => ring.map(flat));
    const tallest = Math.max(...FILM.regions.flat().map((place) => place[2]));
    const areas = FILM.regions.flatMap((places, region) => places.map((place) => ({ at: flat(place), region, size: place[2] / tallest })));
    const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 4;

    return (time) => {
      const through = (time - T.places) / (T.close + 1 - T.places);
      const yaw = ((-9 + 16 * through) * Math.PI) / 180;
      const scale = 85 + 5 * through;
      const project = ([x, y]) => {
        const east = x * Math.cos(yaw) - y * Math.sin(yaw);
        const north = x * Math.sin(yaw) + y * Math.cos(yaw);
        const depth = 24 / (24 + north * Math.cos(TILT));
        return [1436 + east * scale * depth, 640 - north * Math.sin(TILT) * scale * depth, depth];
      };
      pen.clearRect(0, 0, 1920, 1080);
      pen.lineJoin = "round";
      const outline = new Path2D();
      for (const ring of land) {
        ring.forEach((point, index) => {
          const [x, y] = project(point);
          if (index === 0) outline.moveTo(x, y);
          else outline.lineTo(x, y);
        });
        outline.closePath();
      }
      pen.fillStyle = pen.strokeStyle = dress.landSide;
      pen.lineWidth = 5;
      for (let down = 22; down > 0; down -= 2) {
        pen.save();
        pen.translate(0, down);
        pen.fill(outline);
        pen.stroke(outline);
        pen.restore();
      }
      pen.strokeStyle = dress.landEdge;
      pen.lineWidth = 5;
      pen.stroke(outline);
      pen.fillStyle = pen.strokeStyle = dress.land;
      pen.lineWidth = 1.6;
      pen.fill(outline);
      pen.stroke(outline);

      // Far to near, and the region being read last of all: the capital stands in front of everything around it.
      const reading = Math.floor((time - T.places - 1.1) / T.perRegion);
      const standing = areas.map((area) => ({ ...area, foot: project(area.at) }))
        .sort((left, right) => Number(left.region === reading) - Number(right.region === reading) || left.foot[1] - right.foot[1]);
      for (const area of standing) {
        const since = time - (T.places + 1.1 + area.region * T.perRegion);
        const height = 190 * area.size * ease(since / 0.7) * area.foot[2];
        if (height < 0.5) continue;
        const called = area.region === reading;
        const half = 5.5 * area.foot[2];
        const [x, y] = area.foot;
        pen.fillStyle = called ? "#ffffff" : dress.eyebrow;
        pen.fillRect(x - half, y - height, half, height);
        pen.fillStyle = called ? "#d5dde2" : shade(dress.eyebrow, 0.72);
        pen.fillRect(x, y - height, half, height);
      }
    };
  }

  function shade(colour, by) {
    return `rgb(${[1, 3, 5].map((at) => Math.round(parseInt(colour.slice(at, at + 2), 16) * by)).join(",")})`;
  }
})();
