// hud.js — broadcast-style flight instruments and screens for SENJA ARCHIPELAGO:
// compass tape, big ALT/SPD/HDG cluster, mission strip, ring guidance arrow,
// stall and message callouts, plus title, pause, help, result and crash cards.
// Design tokens: ink #0b1d2a, panel rgba(8,26,38,.82), amber #ffb454,
// teal #37d0c4, paper #f4ead8, muted #9fb6c3. One radius language: 14 px cards.

import { compassWord, formatTime } from './missions.js';

const INK = '#0b1d2a', PANEL = 'rgba(8,26,38,0.82)', AMBER = '#ffb454';
const TEAL = '#37d0c4', PAPER = '#f4ead8', MUTED = '#9fb6c3', RED = '#ff5a4e';
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function makeHud(ctx, W, H) {
  let buttons = [];

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function panel(x, y, w, h, alpha = 1) {
    ctx.globalAlpha = alpha;
    roundRect(x, y, w, h, 14);
    ctx.fillStyle = PANEL;
    ctx.fill();
    ctx.strokeStyle = 'rgba(159,182,195,0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function text(str, x, y, size, colour = PAPER, weight = 700, align = 'left', spacing = 0) {
    ctx.fillStyle = colour;
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = spacing + 'px';
    ctx.fillText(str, x, y);
    if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }
  function button(id, x, y, w, h, label, primary = false) {
    buttons.push({ id, x, y, w, h });
    roundRect(x, y, w, h, h / 2);
    ctx.fillStyle = primary ? AMBER : 'rgba(8,26,38,0.85)';
    ctx.fill();
    ctx.strokeStyle = primary ? AMBER : 'rgba(255,180,84,0.65)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    text(label, x + w / 2, y + h / 2 + 7, 19, primary ? INK : PAPER, 800, 'center', 1);
  }

  // Top-centre compass tape: ticks every 15 degrees, cardinals named, the next
  // ring's bearing as an amber diamond so navigation is a glance, not a guess.
  function compassTape(headingDeg, targetBearingDeg) {
    const w = 520, x = W / 2 - w / 2, y = 18, h = 52;
    panel(x, y, w, h);
    ctx.save();
    roundRect(x, y, w, h, 14);
    ctx.clip();
    const pxPerDeg = 3.4;
    for (let d = -90; d <= 90; d += 5) {
      const bearing = Math.round((headingDeg + d) / 5) * 5;
      const offset = ((bearing - headingDeg + 540) % 360) - 180;
      const tx = W / 2 + offset * pxPerDeg;
      if (tx < x + 8 || tx > x + w - 8) continue;
      const norm = ((bearing % 360) + 360) % 360;
      const major = norm % 45 === 0;
      ctx.strokeStyle = major ? PAPER : 'rgba(159,182,195,0.6)';
      ctx.lineWidth = major ? 2.4 : 1.3;
      ctx.beginPath();
      ctx.moveTo(tx, y + h - 6);
      ctx.lineTo(tx, y + h - (major ? 22 : 13));
      ctx.stroke();
      if (major) text(compassWord(norm), tx, y + 24, 17, norm === 0 ? AMBER : PAPER, 800, 'center');
      else if (norm % 30 === 0) text(String(norm / 10).padStart(2, '0'), tx, y + 22, 13, MUTED, 700, 'center');
    }
    if (targetBearingDeg != null) {
      const offset = ((targetBearingDeg - headingDeg + 540) % 360) - 180;
      const tx = clamp(W / 2 + offset * pxPerDeg, x + 16, x + w - 16);
      ctx.fillStyle = AMBER;
      ctx.beginPath();
      ctx.moveTo(tx, y + 8); ctx.lineTo(tx + 8, y + 18); ctx.lineTo(tx, y + 28); ctx.lineTo(tx - 8, y + 18);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // Fixed lubber line and digital heading.
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 8, y + h); ctx.lineTo(W / 2 + 8, y + h); ctx.lineTo(W / 2, y + h - 11);
    ctx.closePath(); ctx.fill();
  }

  // Bottom-left broadcast bug: altitude, speed, heading as big tabular numerals
  // with small caps labels, readable shrunk to a thumbnail.
  function instrumentCluster(plane) {
    const ft = Math.max(0, Math.round((plane.y - 16) * 3.281));
    const kt = Math.round(plane.speed * 1.944);
    const hdg = Math.round(((plane.heading * 180) / Math.PI % 360 + 360) % 360);
    const x = 22, y = H - 148, w = 402, h = 126;
    panel(x, y, w, h);
    const cells = [
      { label: 'ALTITUDE', value: String(ft), unit: 'FT' },
      { label: 'AIRSPEED', value: String(kt), unit: 'KT' },
      { label: 'HEADING', value: String(hdg).padStart(3, '0'), unit: 'DEG ' + compassWord(hdg) },
    ];
    cells.forEach((cell, i) => {
      const cx = x + 24 + i * 132;
      if (i > 0) {
        ctx.strokeStyle = 'rgba(159,182,195,0.3)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(cx - 14, y + 18); ctx.lineTo(cx - 14, y + h - 18); ctx.stroke();
      }
      text(cell.label, cx, y + 34, 14, MUTED, 800, 'left', 1.6);
      ctx.fillStyle = PAPER;
      ctx.font = '800 47px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(cell.value, cx - 2, y + 90);
      text(cell.unit, cx, y + 114, 14, TEAL, 800, 'left', 1.6);
    });
    // Vertical speed arrow beside altitude.
    const vs = plane.verticalSpeed;
    if (Math.abs(vs) > 0.6) {
      text(vs > 0 ? '▲' : '▼', x + 104, y + 62, 20, vs > 0 ? TEAL : AMBER, 800);
    }
  }

  // Bottom-right: throttle bar, flap/gear state, trim, wind callout.
  function systemsCluster(plane, route) {
    const w = 252, x = W - w - 22, y = H - 148, h = 126;
    panel(x, y, w, h);
    text('THROTTLE', x + 20, y + 32, 14, MUTED, 800, 'left', 1.6);
    text(Math.round(plane.throttle * 100) + '%', x + w - 20, y + 32, 17, PAPER, 800, 'right');
    roundRect(x + 20, y + 42, w - 40, 13, 6);
    ctx.fillStyle = 'rgba(159,182,195,0.25)'; ctx.fill();
    roundRect(x + 20, y + 42, (w - 40) * plane.throttle, 13, 6);
    ctx.fillStyle = AMBER; ctx.fill();
    const flapLabel = ['FLAPS UP', 'FLAPS APP', 'FLAPS LAND'][plane.flaps];
    text(flapLabel, x + 20, y + 84, 16, plane.flaps ? TEAL : MUTED, 800);
    text(plane.gearDown ? 'GEAR DOWN ●' : 'GEAR UP ○', x + w - 20, y + 84, 16,
      plane.gearDown ? '#3ee08a' : AMBER, 800, 'right');
    text(route.wind.label, x + 20, y + 112, 14, MUTED, 700);
    if (Math.abs(plane.trim) > 0.03) {
      text('TRIM ' + (plane.trim > 0 ? '▲' : '▼'), x + w - 20, y + 112, 14, MUTED, 700, 'right');
    }
  }

  // Top-right mission strip: route, rings, timer, fuel and hull bars.
  function missionStrip(state) {
    const w = 300, x = W - w - 22, y = 18, h = 118;
    panel(x, y, w, h);
    text(state.route.name, x + 18, y + 30, 16, AMBER, 800, 'left', 0.6);
    text(`RINGS ${state.ringsFlown}/${state.ringsTotal}`, x + 18, y + 58, 21, PAPER, 800);
    text(formatTime(state.time), x + w - 18, y + 58, 21, PAPER, 800, 'right');
    bar(x + 18, y + 72, w - 36, 'FUEL', state.plane.fuel / 100, state.plane.fuel < 22 ? RED : TEAL);
    bar(x + 18, y + 98, w - 36, 'HULL', state.plane.hull / 100, state.plane.hull < 45 ? RED : AMBER);
  }
  function bar(x, y, w, label, frac, colour) {
    text(label, x, y + 4, 12, MUTED, 800, 'left', 1.4);
    roundRect(x + 52, y - 7, w - 52, 11, 5);
    ctx.fillStyle = 'rgba(159,182,195,0.25)'; ctx.fill();
    roundRect(x + 52, y - 7, (w - 52) * clamp(frac, 0, 1), 11, 5);
    ctx.fillStyle = colour; ctx.fill();
  }

  // Centre reticle with flight-path marker and the arrow to the next ring.
  function reticle(state) {
    const cx = W / 2, cy = H / 2 - 26;
    ctx.strokeStyle = 'rgba(244,234,216,0.85)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 22, cy);
    ctx.moveTo(cx + 22, cy); ctx.lineTo(cx + 34, cy);
    ctx.moveTo(cx, cy - 34); ctx.lineTo(cx, cy - 22);
    ctx.stroke();
    ctx.fillStyle = AMBER;
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();
    if (state.targetBearingDeg != null && !state.plane.onGround) {
      const headingDeg = ((state.plane.heading * 180) / Math.PI % 360 + 360) % 360;
      const rel = ((state.targetBearingDeg - headingDeg + 540) % 360) - 180;
      if (Math.abs(rel) > 7) {
        const a = (rel * Math.PI) / 180 - Math.PI / 2;
        const ax = cx + Math.cos(a) * 74, ay = cy + Math.sin(a) * 74;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(a + Math.PI / 2);
        ctx.fillStyle = AMBER;
        ctx.beginPath();
        ctx.moveTo(0, -15); ctx.lineTo(10, 9); ctx.lineTo(0, 3); ctx.lineTo(-10, 9);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      const labelW = state.targetLabel.length * 10.5 + 28;
      panel(cx - labelW / 2, cy + 44, labelW, 34);
      text(state.targetLabel, cx, cy + 67, 16, AMBER, 800, 'center', 1);
    }
  }

  function drawFlightHud(state) {
    buttons = [];
    const headingDeg = ((state.plane.heading * 180) / Math.PI % 360 + 360) % 360;
    compassTape(headingDeg, state.targetBearingDeg);
    missionStrip(state);
    // In cockpit view the lit panel is the instrument cluster; the broadcast
    // bug would only cover the gauges, so it steps aside.
    if (state.cameraMode !== 'cockpit') {
      instrumentCluster(state.plane);
      systemsCluster(state.plane, state.route);
    }
    reticle(state);
    // Route tag top-left.
    panel(22, 18, 252, 52);
    text('SENJA ARCHIPELAGO', 40, 42, 16, PAPER, 800, 'left', 1.2);
    text(state.route.goal + (state.cameraMode === 'cockpit' ? ' · COCKPIT' : ' · CHASE'), 40, 62, 13, TEAL, 700, 'left', 1);
    if (state.plane.stalled) {
      const flash = Math.sin(state.time * 10) > -0.25;
      if (flash) {
        roundRect(W / 2 - 150, 92, 300, 54, 14);
        ctx.fillStyle = 'rgba(150,26,18,0.88)'; ctx.fill();
        ctx.strokeStyle = RED; ctx.lineWidth = 2; ctx.stroke();
        text('⚠ STALL — NOSE DOWN', W / 2, 127, 23, '#fff', 800, 'center', 0.6);
      }
    }
    if (state.message) {
      const w = Math.max(340, state.message.length * 11.5);
      const y = state.cameraMode === 'cockpit' ? 148 : H - 208;
      panel(W / 2 - w / 2, y, w, 50);
      text(state.message, W / 2, y + 32, 20, PAPER, 700, 'center');
    }
    if (state.muted) text('MUTED · M', 22, H - 164, 14, MUTED, 700);
  }

  function dim(alpha = 0.42) {
    ctx.fillStyle = `rgba(5,16,24,${alpha})`;
    ctx.fillRect(0, 0, W, H);
  }

  function drawTitle(state) {
    buttons = [];
    dim(0.3);
    text('SENJA ARCHIPELAGO', W / 2, 118, 74, PAPER, 800, 'center', 3);
    text('R I N G   R U N N E R', W / 2, 162, 26, AMBER, 800, 'center', 6);
    text('Fly the Kala-9 through the ring course, mind fuel and hull, land her home on the strip.',
      W / 2, 198, 19, PAPER, 600, 'center');
    // Three route cards over the live dusk scene.
    state.routes.forEach((route, i) => {
      const w = 372, h = 252, x = 66 + i * (w + 22), y = 238;
      const selected = i === state.selectedRoute;
      panel(x, y, w, h, selected ? 0.96 : 0.82);
      if (selected) {
        roundRect(x, y, w, h, 14);
        ctx.strokeStyle = AMBER; ctx.lineWidth = 3; ctx.stroke();
      }
      buttons.push({ id: 'route' + i, x, y, w, h });
      text(route.name, x + 24, y + 42, 20, selected ? AMBER : PAPER, 800, 'left', 0.4);
      text(route.goal, x + 24, y + 72, 15, TEAL, 800, 'left', 2);
      wrap(route.brief, x + 24, y + 104, w - 48, 17, 24, PAPER);
      text(`${route.rings.length} RINGS · FUEL ${route.fuel}%`, x + 24, y + h - 62, 16, MUTED, 700);
      text(route.wind.label, x + 24, y + h - 34, 16, MUTED, 700);
      text(String(i + 1), x + w - 34, y + 46, 30, selected ? AMBER : MUTED, 800, 'center');
    });
    button('start', W / 2 - 190, 532, 380, 62, 'TAKE OFF  ·  ENTER', true);
    button('help', W / 2 - 190, 610, 380, 50, 'HOW TO FLY  ·  H');
    text('Mouse steers · W/S throttle · Arrows/A,D pitch & roll · F flaps · G gear · C camera',
      W / 2, 696, 16, MUTED, 600, 'center');
  }

  function wrap(str, x, y, maxWidth, size, lineHeight, colour) {
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    const words = str.split(' ');
    let line = '', ly = y;
    for (const word of words) {
      const trial = line ? line + ' ' + word : word;
      if (ctx.measureText(trial).width > maxWidth && line) {
        text(line, x, ly, size, colour, 600);
        line = word; ly += lineHeight;
      } else line = trial;
    }
    if (line) text(line, x, ly, size, colour, 600);
    return ly;
  }

  function drawHelp() {
    buttons = [];
    dim(0.55);
    const w = 760, h = 560, x = W / 2 - w / 2, y = 80;
    panel(x, y, w, h, 0.97);
    text('HOW TO FLY THE KALA-9', W / 2, y + 58, 32, PAPER, 800, 'center', 2);
    const rows = [
      ['Mouse (offset from centre)', 'Stick — steer pitch and roll'],
      ['Arrow keys / A, D', 'Pitch and roll'],
      ['W / S  or  Shift / Ctrl', 'Throttle up / down'],
      ['F', 'Flaps: up / approach / landing'],
      ['G', 'Landing gear'],
      ['B or Space', 'Wheel brakes'],
      [', and .', 'Pitch trim'],
      ['C', 'Chase camera / cockpit'],
      ['P or Esc', 'Pause'],
      ['M', 'Mute'],
      ['R', 'Restart sortie'],
      ['Enter', 'Take off / confirm'],
      ['1, 2, 3 · N', 'Choose route · next route'],
    ];
    rows.forEach(([key, action], i) => {
      const ry = y + 104 + i * 31;
      text(key, x + 56, ry, 18, AMBER, 700);
      text(action, x + 356, ry, 18, PAPER, 600);
    });
    text('Take off: full throttle, rotate at 55 kt. Rings in order — follow the amber diamond.',
      W / 2, y + h - 64, 17, TEAL, 700, 'center');
    text('Land: gear down, flaps out, 60 kt over the threshold, flare and settle. Stall = nose down, add power.',
      W / 2, y + h - 36, 17, TEAL, 700, 'center');
    button('close-help', W / 2 - 130, y + h + 18, 260, 50, 'CLOSE  ·  H', true);
  }

  function drawPause(state) {
    buttons = [];
    dim(0.5);
    const w = 460, h = 330, x = W / 2 - w / 2, y = 180;
    panel(x, y, w, h, 0.97);
    text('PAUSED', W / 2, y + 66, 40, PAPER, 800, 'center', 4);
    text(state.route.name, W / 2, y + 100, 17, TEAL, 700, 'center', 1);
    button('resume', W / 2 - 160, y + 132, 320, 54, 'RESUME  ·  P', true);
    button('restart', W / 2 - 160, y + 200, 320, 50, 'RESTART SORTIE  ·  R');
    button('quit-title', W / 2 - 160, y + 262, 320, 50, 'ROUTE SELECT');
  }

  function drawResult(state) {
    buttons = [];
    dim(0.18);
    const w = 620, h = 520, x = W / 2 - w / 2, y = 86;
    panel(x, y, w, h, 0.96);
    text('SORTIE COMPLETE', W / 2, y + 56, 34, PAPER, 800, 'center', 2);
    text(state.route.name + ' · ' + state.route.goal, W / 2, y + 88, 16, TEAL, 700, 'center', 1);
    // Landing grade medallion.
    ctx.beginPath(); ctx.arc(x + 108, y + 168, 52, 0, Math.PI * 2);
    ctx.fillStyle = AMBER; ctx.fill();
    text(state.grade.letter, x + 108, y + 190, 58, INK, 800, 'center');
    text('LANDING', x + 108, y + 244, 14, MUTED, 800, 'center', 2);
    wrap(state.grade.note, x + 190, y + 146, w - 230, 18, 25, PAPER);
    // Itemised score table.
    let ry = y + 282;
    for (const row of state.score.rows) {
      text(row.label, x + 48, ry, 17, PAPER, 600);
      text(row.points.toLocaleString('en-US'), x + w - 48, ry, 17, AMBER, 800, 'right');
      ctx.strokeStyle = 'rgba(159,182,195,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + 48, ry + 10); ctx.lineTo(x + w - 48, ry + 10); ctx.stroke();
      ry += 34;
    }
    text('TOTAL', x + 48, ry + 16, 22, PAPER, 800, 'left', 2);
    text(state.score.total.toLocaleString('en-US'), x + w - 48, ry + 16, 30, AMBER, 800, 'right');
    button('next-route', W / 2 - 330, y + h + 20, 320, 56, 'NEXT ROUTE  ·  N', true);
    button('fly-again', W / 2 + 10, y + h + 20, 320, 56, 'FLY AGAIN  ·  R');
  }

  function drawCrash(state) {
    buttons = [];
    dim(0.48);
    const w = 640, h = 360, x = W / 2 - w / 2, y = 150;
    panel(x, y, w, h, 0.97);
    roundRect(x, y, w, h, 14);
    ctx.strokeStyle = RED; ctx.lineWidth = 2.4; ctx.stroke();
    text('KALA-9 IS DOWN', W / 2, y + 64, 38, RED, 800, 'center', 2);
    text(`${state.ringsFlown}/${state.ringsTotal} RINGS · ${formatTime(state.time)} · HULL ${Math.round(state.plane.hull)}%`,
      W / 2, y + 102, 17, TEAL, 700, 'center', 1);
    wrap(state.cause, x + 56, y + 150, w - 112, 20, 29, PAPER);
    text('She is a forgiving seaplane. So is the archipelago — mostly.',
      W / 2, y + 248, 16, MUTED, 600, 'center');
    button('retry', W / 2 - 330, y + 278, 320, 56, 'TRY AGAIN  ·  R', true);
    button('quit-title', W / 2 + 10, y + 278, 320, 56, 'ROUTE SELECT');
  }

  return {
    drawFlightHud, drawTitle, drawHelp, drawPause, drawResult, drawCrash,
    get buttons() { return buttons; },
  };
}
