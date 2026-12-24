// Ses: gerçek glockses.mp3 (Web Audio), yüklenemezse sentetik gürültü patlaması.
// Her atış ayrı bir AudioBufferSourceNode olarak çalar; böylece üst üste binen atışlar kesilmez.
const MAX_VOICES = 16;

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.buffer = null;
    this.noise = null;
    this.voices = 0;
  }

  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const len = Math.floor(this.ctx.sampleRate * 0.18);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  async loadShot(url) {
    try {
      this.init();
      if (!this.ctx) throw new Error('AudioContext yok');
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      this.buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
      console.log('glockses.mp3 yüklendi');
    } catch (e) {
      console.warn('glockses.mp3 yüklenemedi, sentetik ses kullanılıyor:', e.message);
    }
  }

  play(buffer, vol, rate = 1) {
    if (!this.ctx || this.voices >= MAX_VOICES) return;
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    g.gain.value = vol;
    src.connect(g).connect(this.ctx.destination);
    this.voices++;
    src.onended = () => { this.voices--; };
    src.start();
  }

  playShot(vol = 1) {
    if (this.buffer) this.play(this.buffer, vol);
    else this.play(this.noise, vol * 1.2);
  }

  dry() {
    if (this.noise) this.play(this.noise, 0.3, 3);
  }

  speak(text) {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'tr-TR';
    u.rate = 1.1;
    u.pitch = 0.9;
    speechSynthesis.speak(u);
  }
}
