// Dokunmatik joystick, buton, klavye/fare girdisi, HUD ve kasa tuş takımı.
export class UI {
  constructor() {
    this.input = { fire: false, ads: false, crouch: false };
    this.joy = { x: 0, y: 0 };
    this.look = { x: 0, y: 0 };
    this.keys = new Set();
    this.pulses = new Set();
    this.keypadOpen = false;

    this.el = {
      fps: document.getElementById('fps'),
      hp: document.getElementById('hp'),
      ammo: document.getElementById('ammo'),
      msg: document.getElementById('msg'),
      hit: document.getElementById('hitmark'),
      hurt: document.getElementById('hurt'),
      cross: document.getElementById('crosshair'),
      knob: document.getElementById('joyKnob'),
      joy: document.getElementById('joyZone'),
      keypad: document.getElementById('keypad'),
      kpDisp: document.getElementById('kpDisplay'),
      kpGrid: document.getElementById('kpGrid'),
    };
    this.fAcc = 0; this.fCnt = 0;
    this.msgT = 0; this.hitT = 0; this.hurtT = 0;
    this.kpBuf = ''; this.kpCode = ''; this.kpOk = null;

    this.bindJoystick();
    this.bindCanvas();
    this.bindButtons();
    this.bindKeys();
    this.buildKeypad();
  }

  pulse(name) { this.pulses.add(name); }
  takePulse(name) { return this.pulses.delete(name); }

  takeLook() {
    const l = { x: this.look.x, y: this.look.y };
    this.look.x = 0; this.look.y = 0;
    return l;
  }

  moveVector() {
    const k = this.keys;
    const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    return { x: this.joy.x + x, y: this.joy.y + y };
  }

  bindJoystick() {
    const { joy, knob } = this.el;
    const R = 50;
    let id = null, cx = 0, cy = 0;
    const set = e => {
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
      dx *= k; dy *= k;
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.joy.x = dx / R;
      this.joy.y = -dy / R;
    };
    joy.addEventListener('pointerdown', e => {
      e.stopPropagation(); e.preventDefault();
      id = e.pointerId;
      joy.setPointerCapture(id);
      const r = joy.getBoundingClientRect();
      cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      set(e);
    });
    joy.addEventListener('pointermove', e => { if (e.pointerId === id) set(e); });
    const end = e => {
      if (e.pointerId !== id) return;
      id = null; this.joy.x = 0; this.joy.y = 0;
      knob.style.transform = 'translate(-50%,-50%)';
    };
    joy.addEventListener('pointerup', end);
    joy.addEventListener('pointercancel', end);
  }

  // Ekrandaki boş alan: dokunmatikte bakış, farede bakış + ateş/nişan
  bindCanvas() {
    const cv = document.getElementById('gl');
    let touchId = null, lx = 0, ly = 0;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') {
        if (touchId === null) { touchId = e.pointerId; lx = e.clientX; ly = e.clientY; }
        return;
      }
      if (e.button === 0) { this.input.fire = true; cv.requestPointerLock?.(); }
      if (e.button === 2) this.input.ads = true;
    });
    cv.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') {
        if (e.pointerId !== touchId) return;
        this.look.x += e.clientX - lx; this.look.y += e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
      } else if (document.pointerLockElement === cv || (e.buttons & 1)) {
        this.look.x += e.movementX; this.look.y += e.movementY;
      }
    });
    const up = e => {
      if (e.pointerType === 'touch') { if (e.pointerId === touchId) touchId = null; return; }
      if (e.button === 0) this.input.fire = false;
      if (e.button === 2) this.input.ads = false;
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  bindButtons() {
    document.querySelectorAll('#btns .btn').forEach(b => {
      const act = b.dataset.act;
      const down = e => {
        e.preventDefault(); e.stopPropagation();
        b.classList.add('on');
        if (act === 'fire') this.input.fire = true;
        else if (act === 'ads') this.input.ads = true;
        else if (act === 'crouch') this.input.crouch = !this.input.crouch;
        else this.pulse(act); // draw, reload, use, jump
      };
      const up = () => {
        b.classList.remove('on');
        if (act === 'fire') this.input.fire = false;
        if (act === 'ads') this.input.ads = false;
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', up);
    });
  }

  bindKeys() {
    const map = { KeyR: 'reload', KeyQ: 'draw', KeyE: 'use', Space: 'jump' };
    window.addEventListener('keydown', e => {
      if (this.keypadOpen && /^Digit\d$/.test(e.code)) { this.keyPress(e.code[5]); return; }
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyC') this.input.crouch = !this.input.crouch;
      if (e.code === 'KeyF') this.input.ads = true;
      if (e.code === 'Space') e.preventDefault();
      if (map[e.code]) this.pulse(map[e.code]);
    });
    window.addEventListener('keyup', e => {
      this.keys.delete(e.code);
      if (e.code === 'KeyF') this.input.ads = false;
    });
  }

  // ---------- HUD ----------
  setHp(v) { this.el.hp.textContent = `HP ${v}`; }
  setAmmo(a, r) { this.el.ammo.textContent = a == null ? 'SİLAH YOK' : `${a} / ${r}`; }

  setFps(dt) {
    this.fAcc += dt; this.fCnt++;
    if (this.fAcc >= 0.5) {
      this.el.fps.textContent = `FPS ${Math.round(this.fCnt / this.fAcc)}`;
      this.fAcc = 0; this.fCnt = 0;
    }
  }

  msg(text, ms = 2200) {
    const m = this.el.msg;
    m.textContent = text;
    m.style.opacity = 1;
    clearTimeout(this.msgT);
    this.msgT = setTimeout(() => { m.style.opacity = 0; }, ms);
  }

  hit() {
    const h = this.el.hit;
    h.classList.add('on');
    clearTimeout(this.hitT);
    this.hitT = setTimeout(() => h.classList.remove('on'), 120);
  }

  hurt() {
    const h = this.el.hurt;
    h.classList.add('on');
    clearTimeout(this.hurtT);
    this.hurtT = setTimeout(() => h.classList.remove('on'), 300);
  }

  // ---------- Kasa tuş takımı ----------
  buildKeypad() {
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].forEach(k => {
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = k;
      b.addEventListener('click', () => this.keyPress(k));
      this.el.kpGrid.appendChild(b);
    });
    document.getElementById('kpClose').addEventListener('click', () => this.closeKeypad());
  }

  openKeypad(code, onOk) {
    this.kpCode = code; this.kpOk = onOk; this.kpBuf = '';
    this.kpShow();
    this.el.keypad.classList.remove('hidden');
    this.keypadOpen = true;
    this.input.fire = false; this.input.ads = false;
  }

  closeKeypad() {
    this.el.keypad.classList.add('hidden');
    this.keypadOpen = false;
    this.kpBuf = '';
  }

  kpShow() {
    this.el.kpDisp.textContent = Array.from({ length: 4 }, (_, i) => (i < this.kpBuf.length ? '•' : '·')).join(' ');
  }

  keyPress(k) {
    if (k === 'C') this.kpBuf = '';
    else if (k === '⌫') this.kpBuf = this.kpBuf.slice(0, -1);
    else if (this.kpBuf.length < 4) this.kpBuf += k;
    this.kpShow();
    if (this.kpBuf.length === 4) {
      if (this.kpBuf === this.kpCode) {
        const cb = this.kpOk;
        this.closeKeypad();
        cb && cb();
      } else {
        const d = this.el.kpDisp;
        d.classList.add('bad');
        this.msg('Kod yanlış', 1200);
        setTimeout(() => { this.kpBuf = ''; this.kpShow(); d.classList.remove('bad'); }, 450);
      }
    }
  }
}
