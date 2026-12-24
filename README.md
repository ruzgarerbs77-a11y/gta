# İstanbul Gölgesi — GitHub Pages prototipi

## Yayınlama
1. Bu klasörün içeriğini bir GitHub reposunun köküne koy (`index.html` kökte olmalı).
2. Repo → Settings → Pages → Source: `main` / root.
3. Three.js CDN'den (jsDelivr) yüklenir; ayrıca kurulum gerekmez.

## Beklenen dosyalar (kendin eklemelisin)
- `assets/models/glock.glb` — yoksa yedek model kullanılır
- `assets/models/city-scene.glb` — yoksa prosedürel şehir kullanılır
- `assets/audio/glockses.mp3` — yoksa sentetik ses kullanılır

Dosya yoksa konsolda uyarı çıkar ve oyun çalışmaya devam eder.

## Kontroller
- Mobil: sol joystick hareket, ekrana sürükleme bakış, ATEŞ / NİŞAN / ÇEK / ŞARJÖR / ETKİLEŞİM / EĞİL / ZIPLA
- Masaüstü: WASD, fare bakış (tıkla = kilitle), sol tık ateş, sağ tık / F nişan, Q çek, R şarjör, E etkileşim, C eğil, Space zıpla
- Kasa şifresi: `1903` (meydanda, ETKİLEŞİM ile açılır; Glock'u verir)

## Bilinen sınırlar
- `city-scene.glb` için çarpışma yok (mermi yüzeyi var, oyuncu içinden geçer).
- Silah soketleri bounding box'tan tahmin edilir; el kemiğine bağlama yok (kamera uzayında hizalı).
- Ev/mutfak/ayna/dolap sahneleri ve Soldier.glb karakterleri henüz yok.
- NPC animasyonu basit (parça bazlı poz); tam iskelet animasyonu yok.
