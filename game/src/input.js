// input.js — keyboard and mouse stick for SENJA ARCHIPELAGO.
// Final mapping (also on the help card): mouse offset from screen centre is the
// stick, arrow keys / A,D pitch and roll, W/S or Shift/Ctrl work the throttle,
// F flaps, G gear, B brakes, comma/period trim, C camera, P/Esc pause, H help,
// M mute, R restart, Enter confirm, 1/2/3 route, N next route.

export function makeInput(canvas) {
  const keys = new Set();
  const pressed = new Set(); // edge-triggered, drained by main each frame
  const mouse = { x: 0, y: 0, seen: false, down: false };

  const GAME_KEYS = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyP', 'KeyH', 'KeyM', 'KeyR',
    'KeyF', 'KeyG', 'KeyB', 'KeyN', 'Enter', 'Escape', 'Comma', 'Period',
    'Digit1', 'Digit2', 'Digit3', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
  ]);

  window.addEventListener('keydown', (event) => {
    if (GAME_KEYS.has(event.code)) event.preventDefault();
    if (!event.repeat) pressed.add(event.code);
    keys.add(event.code);
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => { keys.clear(); mouse.down = false; });

  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    mouse.seen = true;
  });
  canvas.addEventListener('pointerdown', (event) => {
    mouse.down = true;
    const rect = canvas.getBoundingClientRect();
    mouse.clickX = ((event.clientX - rect.left) / rect.width) * canvas.width;
    mouse.clickY = ((event.clientY - rect.top) / rect.height) * canvas.height;
    pressed.add('PointerClick');
  });
  window.addEventListener('pointerup', () => { mouse.down = false; });

  const held = (...codes) => codes.some((code) => keys.has(code));
  const dead = (v, zone = 0.09) => (Math.abs(v) < zone ? 0 : Math.sign(v) * Math.min(1, (Math.abs(v) - zone) / (1 - zone)));

  return {
    mouse,
    // Continuous flight controls for this frame. Keyboard demand wins over the
    // mouse when both speak, so a resting mouse never fights the arrows.
    flightControls() {
      let pitch = 0, roll = 0;
      if (held('ArrowUp')) pitch += 1;
      if (held('ArrowDown')) pitch -= 1;
      if (held('ArrowRight', 'KeyD')) roll += 1;
      if (held('ArrowLeft', 'KeyA')) roll -= 1;
      if (pitch === 0 && mouse.seen) pitch = dead(-mouse.y); // mouse up = climb
      if (roll === 0 && mouse.seen) roll = dead(mouse.x);
      let throttleDelta = 0;
      if (held('KeyW', 'ShiftLeft', 'ShiftRight')) throttleDelta += 0.85;
      if (held('KeyS', 'ControlLeft', 'ControlRight')) throttleDelta -= 0.85;
      return { pitch, roll, throttleDelta, brake: held('KeyB', 'Space') };
    },
    // One-shot key presses since the last frame (camera, pause, flaps…).
    takePressed() {
      const out = new Set(pressed);
      pressed.clear();
      return out;
    },
  };
}
