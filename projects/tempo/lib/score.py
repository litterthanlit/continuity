"""Generate Tempo T-01 master (11 s) and campaign (6 s, 15 s, 30 s) 48 kHz 24-bit WAV stems.

Direction B (approved): warm-ABS / steel-detent tactile mechanical layer paired with
one sparse, felt-damped tonal arc resolving home directly beneath "Tempo".

Master 11 s (`projects/tempo/assets/{dial,ticks,tonal}.wav`):
  set  0.00 -  2.50 s : pre-turn contact 0.16 s, turn 0.20..1.867 s, two-stage lock 1.867 s
  run  2.50 -  7.50 s : 25:00 open; first tick + open fifth 3.50 s; lift 5.50 s
  mark 7.50 - 11.00 s : home resolution under "Tempo" 8.20 s; calm space for tagline

Campaign cuts (`projects/tempo/assets/campaign/{dial,ticks,tonal}-{6,15,30}s.wav`):
  6 s  : run (0-3) + mark (3-6) — opens on countdown, first tick 1.00 s, resolves 3.45 s
  15 s : set (0-3) + run (3-8) + detail (8-11) + mark (11-15) — lock 1.867 s, first tick 4.00 s, resolves 11.70 s
  30 s : meet (0-4) + set (4-7) + run (7-12) + pause (12-16) + resume (16-20) + detail (20-25) + mark (25-30)
         — orange key press pauses pulse & damps harmony 12-16 s; resumes cleanly at 16 s; resolves 25.70 s
"""

from pathlib import Path
import wave
import numpy as np
from scipy.signal import butter, iirpeak, sosfilt, lfilter

OUT = Path(__file__).resolve().parents[1] / "assets"
CAMP_OUT = OUT / "campaign"
RATE = 48000
TAU = 2.0 * np.pi


def write_wav24(path: Path, stereo: np.ndarray, rate: int = RATE) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    clipped = np.clip(stereo, -0.99999, 0.99999)
    scaled = np.round(clipped * 8388607.0).astype(np.int32)
    b = np.empty((scaled.shape[0], scaled.shape[1], 3), dtype=np.uint8)
    b[:, :, 0] = scaled & 0xFF
    b[:, :, 1] = (scaled >> 8) & 0xFF
    b[:, :, 2] = (scaled >> 16) & 0xFF
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(3)
        wf.setframerate(rate)
        wf.writeframes(b.tobytes())


def bp(x: np.ndarray, lo: float, hi: float, order: int = 2) -> np.ndarray:
    sos = butter(order, [lo, hi], btype="bandpass", fs=RATE, output="sos")
    return sosfilt(sos, x)


def lp(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    sos = butter(order, cutoff, btype="lowpass", fs=RATE, output="sos")
    return sosfilt(sos, x)


def res_impulse(x: np.ndarray, freq: float, q: float) -> np.ndarray:
    b, a = iirpeak(freq, q, fs=RATE)
    return lfilter(b, a, x)


def place_stereo(track: np.ndarray, at: float, mono: np.ndarray, pan: float = 0.0, mono_low_hz: float = 240.0) -> None:
    first = round(at * RATE)
    if first < 0:
        mono = mono[-first:]
        first = 0
    n = min(len(track) - first, len(mono))
    if n <= 0:
        return
    seg = mono[:n]
    low = lp(seg, mono_low_hz, order=2)
    high = seg - low
    angle = (np.clip(pan, -1.0, 1.0) + 1.0) * (np.pi / 4.0)
    gl, gr = np.cos(angle), np.sin(angle)
    track[first:first + n, 0] += low * 0.7071 + high * gl
    track[first:first + n, 1] += low * 0.7071 + high * gr


def add_dry_desk_reflections(stereo: np.ndarray, wet: float = 0.08) -> np.ndarray:
    taps = [
        (0.0036, 0.45, 0.28),
        (0.0079, 0.24, 0.38),
        (0.0145, 0.18, 0.14),
    ]
    ref = np.zeros_like(stereo)
    mono = 0.5 * (stereo[:, 0] + stereo[:, 1])
    for d_s, gl, gr in taps:
        d = round(d_s * RATE)
        if d < len(mono):
            ref[d:, 0] += mono[:-d] * gl
            ref[d:, 1] += mono[:-d] * gr
    ref[:, 0] = lp(ref[:, 0], 2100, order=2)
    ref[:, 1] = lp(ref[:, 1], 2100, order=2)
    return stereo + wet * ref


def soft_limit(stereo: np.ndarray, drive: float = 1.6, ceiling: float = 0.78) -> np.ndarray:
    peak = np.max(np.abs(stereo)) + 1e-12
    if peak < 1e-9:
        return stereo
    norm = stereo / peak
    shaped = np.tanh(norm * drive) / np.tanh(drive)
    return shaped * ceiling


def make_detent(rng: np.random.Generator, major: bool = False, tilt: float = 1.0) -> np.ndarray:
    n = int(RATE * 0.055)
    out = np.zeros(n)

    pre_n = int(RATE * 0.006)
    tp = np.arange(pre_n) / RATE
    pre = 0.10 * bp(rng.normal(0, 1, pre_n), 2400, 6200, order=2) * np.exp(-tp / 0.0012)
    out[:pre_n] += pre

    off = int(RATE * 0.0038)
    m = n - off
    tm = np.arange(m) / RATE

    exc = np.zeros(m)
    exc[0] = 1.0
    exc[:32] += rng.normal(0, 0.35, 32) * np.exp(-np.arange(32) / 10.0)

    f_body = (230.0 if major else 275.0) * tilt
    body = (
        (0.85 if major else 0.58) * res_impulse(exc, f_body, q=2.1)
        + (0.55 if major else 0.42) * res_impulse(exc, 590.0 * tilt, q=2.6)
        + 0.34 * res_impulse(exc, 1340.0 * tilt, q=3.2)
    )
    body *= np.exp(-tm / (0.011 if major else 0.0085))

    snap = 0.58 * bp(rng.normal(0, 1, m), 1900 * tilt, min(8800, 7400 * tilt), order=2) * np.exp(-tm / 0.0012)
    mid_tap = 0.42 * bp(rng.normal(0, 1, m), 480 * tilt, 1650 * tilt, order=2) * np.exp(-tm / 0.0038)

    thud_f = 122.0 if major else 142.0
    thud_g = 0.48 if major else 0.28
    thud = thud_g * np.sin(TAU * thud_f * tm) * np.exp(-tm / 0.014) * (1.0 - np.exp(-tm / 0.0012))

    out[off:] += body + snap + mid_tap + thud
    return out


def make_lock_stop(rng: np.random.Generator) -> np.ndarray:
    n = int(RATE * 0.20)
    out = np.zeros(n)

    s1 = make_detent(rng, major=True, tilt=0.92) * 1.18
    out[:len(s1)] += s1

    off2 = int(RATE * 0.0135)
    m = n - off2
    t2 = np.arange(m) / RATE

    exc = np.zeros(m)
    exc[0] = 1.0
    exc[:48] += rng.normal(0, 0.30, 48) * np.exp(-np.arange(48) / 14.0)

    phase = TAU * (88.0 * t2 + (124.0 - 88.0) * 0.018 * (1.0 - np.exp(-t2 / 0.018)))
    chassis_low = 0.92 * np.sin(phase) * np.exp(-t2 / 0.036) * (1.0 - np.exp(-t2 / 0.0014))

    pawl_body = (
        0.90 * res_impulse(exc, 245.0, q=2.2)
        + 0.58 * res_impulse(exc, 540.0, q=2.5)
        + 0.35 * res_impulse(exc, 1180.0, q=3.0)
    ) * np.exp(-t2 / 0.018)

    latch_snap = 0.44 * bp(rng.normal(0, 1, m), 1300, 4800, order=2) * np.exp(-t2 / 0.0022)
    desk_thock = 0.42 * bp(rng.normal(0, 1, m), 220, 820, order=2) * np.exp(-t2 / 0.011)

    out[off2:] += chassis_low + pawl_body + latch_snap + desk_thock
    return out


def make_key_click(rng: np.random.Generator, press: bool = True) -> np.ndarray:
    """Damped tactile orange ABS pause/resume key switch (distinct from dial and ticks)."""
    n = int(RATE * 0.095)
    t = np.arange(n) / RATE
    exc = np.zeros(n)
    exc[0] = 1.0
    exc[:28] += rng.normal(0, 0.25, 28) * np.exp(-np.arange(28) / 9.0)

    tilt = 0.92 if press else 1.12
    # Crisp micro-switch actuation click
    act = (
        0.48 * res_impulse(exc, 1420.0 * tilt, q=3.0)
        + 0.32 * res_impulse(exc, 2850.0 * tilt, q=3.4)
    ) * np.exp(-t / 0.0042)
    snap = 0.42 * bp(rng.normal(0, 1, n), 1600 * tilt, 6200, order=2) * np.exp(-t / 0.0014)

    # Warm ABS keycap bottom-out (heavier on press, lighter spring return on resume)
    out = act + snap
    off = int(RATE * (0.014 if press else 0.011))
    m = n - off
    tb = np.arange(m) / RATE
    exc2 = np.zeros(m)
    exc2[0] = 1.0
    w = 0.72 if press else 0.44
    body = w * (
        0.75 * res_impulse(exc2, (205.0 if press else 270.0), q=2.0) * np.exp(-tb / 0.016)
        + 0.42 * res_impulse(exc2, 510.0 * tilt, q=2.4) * np.exp(-tb / 0.009)
        + 0.48 * np.sin(TAU * (112.0 if press else 148.0) * tb) * np.exp(-tb / 0.022)
    )
    out[off:] += body
    return out * (0.68 if press else 0.56)


def make_escapement_tick(rng: np.random.Generator, tock: bool = False, lpf_hz: float = 8200.0) -> np.ndarray:
    n = int(RATE * 0.048)
    t = np.arange(n) / RATE
    tilt = 0.95 if tock else 1.03

    exc = np.zeros(n)
    exc[0] = 1.0
    exc[:20] += rng.normal(0, 0.28, 20) * np.exp(-np.arange(20) / 7.0)

    armature = (
        0.34 * res_impulse(exc, 520.0 * tilt, q=2.3)
        + 0.44 * res_impulse(exc, 1280.0 * tilt, q=3.2)
        + 0.36 * res_impulse(exc, 2750.0 * tilt, q=3.8)
    ) * np.exp(-t / 0.0048)

    snap = 0.42 * bp(rng.normal(0, 1, n), 2100 * tilt, min(8200, 6000 * tilt), order=2) * np.exp(-t / 0.0011)
    sig = armature + snap

    off = int(RATE * 0.0072)
    tr = np.arange(n - off) / RATE
    exc2 = np.zeros(n - off)
    exc2[0] = 0.20
    reb = (
        0.18 * res_impulse(exc2, 740.0 * tilt, q=2.5) * np.exp(-tr / 0.0042)
        + 0.09 * bp(rng.normal(0, 1, n - off), 1800, 4400, order=2) * np.exp(-tr / 0.0012)
    )
    sig[off:] += reb

    if lpf_hz < 18000:
        sig = lp(sig, lpf_hz, order=2)
    return sig


def add_dial_gesture(rng: np.random.Generator, track: np.ndarray, scene_start: float) -> None:
    """Place the full 25-minute rotary turn + distinct two-stage lock at scene_start."""
    # Pre-turn finger contact (leads 0.20 s motion by 40 ms)
    c_len = int(RATE * 0.048)
    tc = np.arange(c_len) / RATE
    c_env = np.sin(np.pi * np.clip(tc / 0.036, 0, 1)) ** 1.5 * np.exp(-tc / 0.020)
    touch = (
        0.10 * bp(rng.normal(0, 1, c_len), 800, 2600, order=2) * c_env
        + 0.14 * np.sin(TAU * 130.0 * tc) * np.exp(-tc / 0.014) * (1.0 - np.exp(-tc / 0.002))
    )
    place_stereo(track, scene_start + 0.160, touch, pan=-0.05)

    # Silky bearing glide during linear rotation (0.200 s -> 1.867 s)
    g_start, g_end = scene_start + 0.200, scene_start + 1.867
    g_len = int(RATE * (g_end - g_start + 0.012))
    tg = np.arange(g_len) / RATE
    raw = rng.normal(0, 1, g_len)
    glide = 0.042 * bp(raw, 300, 880, order=2) + 0.022 * bp(raw, 1400, 3400, order=2)
    mod = 0.76 + 0.24 * np.sin(TAU * 15.0 * tg) ** 2
    env_in = np.clip(tg / 0.028, 0.0, 1.0)
    env_out = np.clip((g_end - g_start + 0.005 - tg) / 0.008, 0.0, 1.0)
    place_stereo(track, g_start, glide * mod * env_in * env_out, pan=0.04)

    # 24 tactile detents (minutes 1..24)
    for i in range(24):
        minute = i + 1
        t_mark = scene_start + 0.200 + minute / 15.0
        major = (minute % 5 == 0)
        jitter_t = rng.uniform(-0.0007, 0.0007)
        tilt = rng.uniform(0.97, 1.03)
        vel = 0.82 if i == 0 else (0.91 if i == 1 else rng.uniform(0.94, 1.06))
        if major:
            vel *= 1.14
        pan = -0.07 + 0.21 * (i / 24.0)
        det = make_detent(rng, major=major, tilt=tilt) * (0.72 * vel)
        place_stereo(track, t_mark - 0.0038 + jitter_t, det, pan=pan)

    # Distinct two-stage lock stop at minute 25 (scene_start + 1.8667 s)
    lock = make_lock_stop(rng) * 0.92
    place_stereo(track, scene_start + 1.8667 - 0.0038, lock, pan=0.14)


def build_ticks_track(rng: np.random.Generator, dur: float, tick_plan: list[tuple[float, float, float, float, float]],
                      ceiling: float = 0.38) -> np.ndarray:
    n = int(RATE * dur)
    ticks = np.zeros((n, 2), dtype=np.float64)
    for idx, (t_sec, db, pan, lpf_hz, wet) in enumerate(tick_plan):
        gain = (10.0 ** (db / 20.0)) * 0.56
        sig = make_escapement_tick(rng, tock=(idx % 2 == 1), lpf_hz=lpf_hz) * gain
        buf = np.zeros((n, 2), dtype=np.float64)
        place_stereo(buf, t_sec, sig, pan=pan)
        ticks += add_dry_desk_reflections(buf, wet=wet)
    ticks = soft_limit(ticks, drive=1.25, ceiling=ceiling)
    fade = np.linspace(1.0, 0.0, int(RATE * 0.12))[:, None]
    ticks[-len(fade):] *= fade
    return ticks


def felt_note(rng: np.random.Generator, freq: float, dur: float, amp: float,
              attack: float = 0.024, decay: float = 1.6, damp_at: float | None = None,
              damp_tau: float = 0.28) -> tuple[np.ndarray, np.ndarray]:
    n = int(RATE * dur)
    t = np.arange(n) / RATE
    env_atk = 1.0 - np.exp(-t / attack)
    env_main = env_atk * np.exp(-t / decay)
    if damp_at is not None:
        env_main *= np.where(t > damp_at, np.exp(-(t - damp_at) / damp_tau), 1.0)

    detune = 1.00028
    voices = []
    for mult in (1.0 / detune, detune):
        f = freq * mult
        v = (
            1.000 * np.sin(TAU * f * t) * env_main
            + 0.230 * np.sin(TAU * (2.0 * f) * t + 0.25) * env_atk * np.exp(-t / (decay * 0.52))
            + 0.072 * np.sin(TAU * (3.002 * f) * t + 0.70) * env_atk * np.exp(-t / (decay * 0.26))
            + 0.022 * np.sin(TAU * (4.006 * f) * t + 1.10) * env_atk * np.exp(-t / (decay * 0.14))
        )
        if damp_at is not None:
            v *= np.where(t > damp_at, np.exp(-(t - damp_at) / damp_tau), 1.0)
        puff = 0.022 * bp(rng.normal(0, 1, n), 240, 920, order=2) * np.exp(-t / 0.018) * (1.0 - np.exp(-t / 0.004))
        v = lp(v + puff, 2100.0, order=2)
        voices.append(v * amp)
    return voices[0], voices[1]


def add_warm_studio_space(stereo: np.ndarray, wet: float = 0.22) -> np.ndarray:
    taps = [
        (0.019, 0.30, 0.18),
        (0.037, 0.16, 0.28),
        (0.061, 0.22, 0.14),
        (0.094, 0.12, 0.20),
        (0.141, 0.15, 0.10),
        (0.198, 0.08, 0.12),
        (0.276, 0.09, 0.06),
        (0.371, 0.05, 0.07),
    ]
    rev = np.zeros_like(stereo)
    mono = 0.5 * (stereo[:, 0] + stereo[:, 1])
    for d_s, gl, gr in taps:
        d = round(d_s * RATE)
        if d < len(mono):
            rev[d:, 0] += mono[:-d] * gl
            rev[d:, 1] += mono[:-d] * gr
    rev[:, 0] = lp(rev[:, 0], 1450.0, order=2)
    rev[:, 1] = lp(rev[:, 1], 1450.0, order=2)
    return stereo + wet * rev


class TonalBuilder:
    def __init__(self, dur: float, seed: int):
        self.dur = dur
        self.n = int(RATE * dur)
        self.rng = np.random.default_rng(seed)
        self.buf = np.zeros((self.n, 2), dtype=np.float64)

    def voice(self, at: float, freq: float, dur: float, amp: float, pan: float = 0.0,
              attack: float = 0.026, decay: float = 1.6, damp_at: float | None = None,
              damp_tau: float = 0.28) -> None:
        vl, vr = felt_note(self.rng, freq, dur, amp, attack=attack, decay=decay, damp_at=damp_at, damp_tau=damp_tau)
        first = round(at * RATE)
        m = min(self.n - first, len(vl))
        if m <= 0:
            return
        angle = (np.clip(pan, -1.0, 1.0) + 1.0) * (np.pi / 4.0)
        gl, gr = np.cos(angle), np.sin(angle)
        low_m = 0.5 * (lp(vl[:m], 200.0, 2) + lp(vr[:m], 200.0, 2))
        self.buf[first:first + m, 0] += low_m * 0.7071 + (vl[:m] - lp(vl[:m], 200.0, 2)) * gl * 1.15
        self.buf[first:first + m, 1] += low_m * 0.7071 + (vr[:m] - lp(vr[:m], 200.0, 2)) * gr * 1.15

    def open_fifth(self, at: float, damp_at: float | None = None, scale: float = 1.0, damp_tau: float = 0.28) -> None:
        self.voice(at, 110.00, 3.2, 0.085 * scale, pan=0.00, attack=0.036, decay=1.80, damp_at=damp_at, damp_tau=damp_tau)
        self.voice(at, 220.00, 3.2, 0.165 * scale, pan=-0.10, attack=0.030, decay=1.70, damp_at=damp_at, damp_tau=damp_tau)
        self.voice(at + 0.012, 329.63, 3.2, 0.145 * scale, pan=0.12, attack=0.028, decay=1.55, damp_at=damp_at, damp_tau=damp_tau)

    def suspended_lift(self, at: float, damp_at: float | None = None, scale: float = 1.0, damp_tau: float = 0.28) -> None:
        self.voice(at, 196.00, 4.2, 0.165 * scale, pan=-0.12, attack=0.030, decay=2.10, damp_at=damp_at, damp_tau=damp_tau)
        self.voice(at + 0.014, 293.66, 4.2, 0.175 * scale, pan=0.04, attack=0.028, decay=2.00, damp_at=damp_at, damp_tau=damp_tau)
        self.voice(at + 0.028, 440.00, 4.2, 0.095 * scale, pan=0.16, attack=0.030, decay=1.75, damp_at=damp_at, damp_tau=damp_tau)

    def home_resolve(self, at: float, scale: float = 1.0) -> None:
        # Warm D major open triad with gentle 34 ms felt roll right beneath "Tempo"
        self.voice(at - 0.012, 146.83, 3.5, 0.200 * scale, pan=-0.04, attack=0.028, decay=1.45)
        self.voice(at,         220.00, 3.5, 0.185 * scale, pan=-0.14, attack=0.026, decay=1.35)
        self.voice(at + 0.010, 293.66, 3.5, 0.135 * scale, pan=0.04,  attack=0.026, decay=1.20)
        self.voice(at + 0.022, 369.99, 3.5, 0.155 * scale, pan=0.16,  attack=0.028, decay=1.10)

    def finish(self, fade_s: float = 0.55) -> np.ndarray:
        out = add_warm_studio_space(self.buf, wet=0.22)
        fade_len = int(RATE * fade_s)
        fade = (0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fade_len))))[:, None]
        out[-fade_len:] *= fade
        return out


def generate_master_11s() -> None:
    dur = 11.0
    rng = np.random.default_rng(41)
    dial = np.zeros((int(RATE * dur), 2), dtype=np.float64)
    add_dial_gesture(rng, dial, scene_start=0.0)
    dial = soft_limit(add_dry_desk_reflections(dial, wet=0.09), drive=2.3, ceiling=0.72)
    fade = np.linspace(1.0, 0.0, int(RATE * 0.12))[:, None]
    dial[-len(fade):] *= fade

    ticks = build_ticks_track(rng, dur, [
        (3.500,   0.0,  0.00, 8200.0, 0.04),
        (4.500,  -2.6,  0.00, 5800.0, 0.07),
        (5.500,  -4.8,  0.00, 4400.0, 0.10),
        (6.500,  -6.8,  0.00, 3600.0, 0.12),
        (7.500,  -8.8,  0.06, 3100.0, 0.13),
        (8.500, -11.5,  0.12, 2600.0, 0.14),
        (9.500, -14.5,  0.12, 2300.0, 0.14),
        (10.500, -18.0, 0.12, 2000.0, 0.14),
    ], ceiling=0.38)

    tb = TonalBuilder(dur, seed=73)
    tb.open_fifth(3.512, damp_at=1.95)
    tb.suspended_lift(5.500, damp_at=2.65)
    tb.home_resolve(8.200)
    tonal = tb.finish()

    write_wav24(OUT / "dial.wav", dial)
    write_wav24(OUT / "ticks.wav", ticks)
    write_wav24(OUT / "tonal.wav", tonal)


def generate_campaign_6s() -> None:
    """6 s cut: run (0-3 s, first tick 1.00 s) + mark (3-6 s, 'Tempo' @ 3.45 s)."""
    dur = 6.0
    rng = np.random.default_rng(106)
    ticks = build_ticks_track(rng, dur, [
        (1.000,   0.0,  0.00, 8200.0, 0.04),  # 25:00 -> 24:59
        (2.000,  -2.8,  0.00, 5600.0, 0.08),  # 24:58 (pullback)
        (3.000,  -6.0,  0.05, 3800.0, 0.12),  # 24:57 (mark starts)
        (4.000, -10.5,  0.10, 2700.0, 0.14),  # 24:56 (under settled name)
        (5.000, -14.5,  0.10, 2200.0, 0.14),  # 24:55 (gentle tail)
    ], ceiling=0.42)

    tb = TonalBuilder(dur, seed=206)
    tb.open_fifth(1.012, damp_at=2.38, scale=1.0)
    tb.home_resolve(3.450, scale=1.08)
    tonal = tb.finish(fade_s=0.45)

    write_wav24(CAMP_OUT / "ticks-6s.wav", ticks)
    write_wav24(CAMP_OUT / "tonal-6s.wav", tonal)


def generate_campaign_15s() -> None:
    """15 s cut: set (0-3) + run (3-8) + detail (8-11) + mark (11-15, 'Tempo' @ 11.70 s)."""
    dur = 15.0
    rng = np.random.default_rng(115)
    dial = np.zeros((int(RATE * dur), 2), dtype=np.float64)
    add_dial_gesture(rng, dial, scene_start=0.0)
    dial = soft_limit(add_dry_desk_reflections(dial, wet=0.09), drive=2.3, ceiling=0.72)
    fade = np.linspace(1.0, 0.0, int(RATE * 0.12))[:, None]
    dial[-len(fade):] *= fade

    ticks = build_ticks_track(rng, dur, [
        (4.000,   0.0,  0.00, 8200.0, 0.04),  # run: 25:00 -> 24:59
        (5.000,  -2.4,  0.00, 5800.0, 0.07),  # 24:58
        (6.000,  -4.6,  0.00, 4400.0, 0.10),  # 24:57
        (7.000,  -6.5,  0.00, 3600.0, 0.12),  # 24:56
        (8.000,  -3.5,  0.00, 5200.0, 0.08),  # detail: closer lens cut (24:55)
        (9.000,  -5.5,  0.00, 4000.0, 0.11),  # 24:54 (pulling back)
        (10.000, -7.2,  0.00, 3400.0, 0.13),  # 24:53 (wide)
        (11.000, -8.8,  0.06, 3000.0, 0.14),  # mark starts (24:52)
        (12.000, -11.8, 0.10, 2600.0, 0.14),  # 24:51 ("Tempo" landed)
        (13.000, -14.8, 0.10, 2300.0, 0.14),  # 24:50
        (14.000, -18.2, 0.10, 2000.0, 0.14),  # 24:49
    ], ceiling=0.38)

    tb = TonalBuilder(dur, seed=215)
    tb.open_fifth(4.012, damp_at=1.95)
    tb.suspended_lift(6.000, damp_at=2.95)
    tb.open_fifth(9.000, damp_at=2.65, scale=0.88)
    tb.home_resolve(11.700)
    tonal = tb.finish(fade_s=0.55)

    write_wav24(CAMP_OUT / "dial-15s.wav", dial)
    write_wav24(CAMP_OUT / "ticks-15s.wav", ticks)
    write_wav24(CAMP_OUT / "tonal-15s.wav", tonal)


def generate_campaign_30s() -> None:
    """30 s cut: meet (0-4) + set (4-7) + run (7-12) + pause (12-16) + resume (16-20) + detail (20-25) + mark (25-30)."""
    dur = 30.0
    rng = np.random.default_rng(130)
    dial = np.zeros((int(RATE * dur), 2), dtype=np.float64)
    # Rotary dial turn in `set` (4.00..7.00 s: turn 4.20 s, lock 5.867 s)
    add_dial_gesture(rng, dial, scene_start=4.0)
    # Tactile orange pause button press at 12.00 s and resume release at 16.00 s
    place_stereo(dial, 12.000, make_key_click(rng, press=True), pan=-0.04)
    place_stereo(dial, 16.000, make_key_click(rng, press=False), pan=-0.04)
    dial = soft_limit(add_dry_desk_reflections(dial, wet=0.09), drive=2.3, ceiling=0.72)
    fade = np.linspace(1.0, 0.0, int(RATE * 0.12))[:, None]
    dial[-len(fade):] *= fade

    # Pulse runs during `run` (8..11 s), STOPS completely during `pause` (12..16 s),
    # and resumes cleanly on `resume` decrements (17..19 s) through `detail` & `mark`.
    ticks = build_ticks_track(rng, dur, [
        (8.000,   0.0,  0.00, 8200.0, 0.04),  # run: 25:00 -> 24:59
        (9.000,  -2.4,  0.00, 5800.0, 0.07),  # 24:58
        (10.000, -4.6,  0.00, 4400.0, 0.10),  # 24:57
        (11.000, -6.4,  0.00, 3600.0, 0.12),  # 24:56 (last tick before 12 s pause!)
        # 12.000..16.000 s PAUSE: pulse stopped completely
        (17.000, -3.2,  0.00, 5600.0, 0.08),  # resume: 24:55 -> 24:54
        (18.000, -4.8,  0.00, 4600.0, 0.10),  # 24:53
        (19.000, -6.2,  0.00, 3800.0, 0.12),  # 24:52
        (20.000, -3.4,  0.00, 5400.0, 0.08),  # detail: closer lens cut (24:51)
        (21.000, -4.8,  0.00, 4500.0, 0.10),  # 24:50
        (22.000, -6.0,  0.00, 3900.0, 0.11),  # 24:49
        (23.000, -7.2,  0.00, 3400.0, 0.12),  # 24:48
        (24.000, -8.2,  0.00, 3100.0, 0.13),  # 24:47
        (25.000, -9.2,  0.06, 2900.0, 0.14),  # mark starts (24:46)
        (26.000, -12.0, 0.10, 2600.0, 0.14),  # 24:45 ("Tempo" landed)
        (27.000, -14.8, 0.10, 2300.0, 0.14),  # 24:44
        (28.000, -17.5, 0.10, 2100.0, 0.14),  # 24:43
        (29.000, -20.5, 0.10, 1900.0, 0.14),  # 24:42
    ], ceiling=0.38)

    tb = TonalBuilder(dur, seed=230)
    # Meet (0-4 s): one whisper-warm open interval under "One turn.", clearing before set @ 4 s
    tb.voice(0.250, 146.83, 3.3, 0.105, pan=-0.06, attack=0.045, decay=1.45, damp_at=2.65)
    tb.voice(0.268, 220.00, 3.3, 0.095, pan=0.08,  attack=0.045, decay=1.35, damp_at=2.65)
    # Set (4-7 s): 100% mechanical silence on tonal stem so dial & lock stand completely clear
    # Run (7-12 s): first decrement @ 8.00 s -> suspended lift @ 10.00 s -> damps cleanly on 12.00 s pause!
    tb.open_fifth(8.012, damp_at=1.95)
    tb.suspended_lift(10.000, damp_at=1.98, damp_tau=0.14)
    # Pause (12-16 s): complete stillness while "Take a break." holds
    # Resume (16-20 s): gentle pickup on resume key @ 16.02 s
    tb.open_fifth(16.020, damp_at=4.90, scale=0.92)
    # Detail (20-25 s): warm suspended breath @ 21.00 s leading gracefully to end card
    tb.suspended_lift(21.000, damp_at=4.60, scale=0.96)
    # Mark (25-30 s): grounded home resolution right under "Tempo" @ 25.70 s
    tb.home_resolve(25.700)
    tonal = tb.finish(fade_s=0.65)

    write_wav24(CAMP_OUT / "dial-30s.wav", dial)
    write_wav24(CAMP_OUT / "ticks-30s.wav", ticks)
    write_wav24(CAMP_OUT / "tonal-30s.wav", tonal)


if __name__ == "__main__":
    generate_master_11s()
    generate_campaign_6s()
    generate_campaign_15s()
    generate_campaign_30s()
    print("Wrote master stems:", [p.name for p in sorted(OUT.glob("*.wav"))])
    print("Wrote campaign stems:", [p.name for p in sorted(CAMP_OUT.glob("*.wav"))])
