using System;
using System.Collections.Generic;
using UnityEngine;

/// <summary>All sounds are synthesised once at start-up, so nothing is downloaded.</summary>
public class Sfx : MonoBehaviour
{
    const int SR = 44100;
    readonly Dictionary<string, AudioClip> clips = new Dictionary<string, AudioClip>();
    readonly List<AudioSource> pool = new List<AudioSource>(); AudioSource crowd; int nextSource;
    readonly System.Random rnd = new System.Random(7);

    void Awake()
    {
        Make("crack", 0.1f, b => { Noise(b, 0.06f, 'h', 1800, 0.7f, 0.9f); Tone(b, 0, 1900, 900, 0.07f, 0.25f); });
        Make("pitch", 0.08f, b => Noise(b, 0.04f, 'b', 900, 1.2f, 0.5f));
        Make("pop", 0.1f, b => { Noise(b, 0.035f, 'b', 1300, 1.4f, 1.4f); Tone(b, 0, 220, 90, 0.06f, 0.6f); });
        Make("thud", 0.15f, b => { Tone(b, 0, 95, 45, 0.11f, 1f); Noise(b, 0.07f, 'l', 500, 0.5f, 0.5f); });
        Make("tag", 0.08f, b => Noise(b, 0.05f, 'l', 700, 0.8f, 0.9f));
        Make("step", 0.12f, b => { Tone(b, 0, 120, 60, 0.08f, 0.55f); Noise(b, 0.05f, 'l', 400, 0.5f, 0.35f); });
        Make("bounce", 0.06f, b => Noise(b, 0.03f, 'b', 600, 1, 0.3f));
        Make("good", 1.5f, b => { Tone(b, 0, 880, 880, 0.1f, 0.25f); Tone(b, 0.1f, 1320, 1320, 0.18f, 0.25f); Noise(b, 1.4f, 'b', 900, 0.4f, 0.25f); });
        Make("bad", 0.35f, b => Tone(b, 0, 180, 120, 0.3f, 0.3f));
        Make("crowd", 4f, b =>
        {
            Noise(b, 99, 'b', 700, 0.6f, 0.06f);
            int n = SR / 4;   // cross-fade the ends so the loop has no click
            for (int i = 0; i < n; i++) { float k = i / (float)n; b[b.Length - n + i] = b[b.Length - n + i] * (1 - k) + b[i] * k; }
            for (int i = 0; i < b.Length - n; i++) b[i] = b[i + n];
        }, SR / 4);
        for (int i = 0; i < 10; i++) { var s = gameObject.AddComponent<AudioSource>(); s.playOnAwake = false; s.spatialBlend = 0; pool.Add(s); }
    }
    public void StartCrowd()
    {
        if (crowd) return;
        crowd = gameObject.AddComponent<AudioSource>(); crowd.clip = clips["crowd"]; crowd.loop = true; crowd.volume = 0.6f; crowd.Play();
    }
    public void Play(string n, float delay = 0)
    {
        var s = pool[nextSource++ % pool.Count];
        s.Stop(); s.clip = clips[n]; if (delay <= 0) s.Play(); else s.PlayDelayed(delay);
    }
    public void CancelAll() { foreach (var s in pool) s.Stop(); }

    void Make(string n, float dur, Action<float[]> fill, int trimEnd = 0)
    {
        var b = new float[(int)(dur * SR)]; fill(b);
        for (int i = 0; i < b.Length; i++) b[i] = Mathf.Clamp(b[i], -1, 1);
        if (trimEnd > 0) Array.Resize(ref b, b.Length - trimEnd);
        var c = AudioClip.Create(n, b.Length, 1, SR, false); c.SetData(b, 0); clips[n] = c;
    }
    void Tone(float[] b, float at, float f0, float f1, float dur, float gain)
    {
        double ph = 0; int s = (int)(at * SR), n = (int)(dur * SR);
        for (int i = 0; i < n && s + i < b.Length; i++)
        {
            float u = i / (float)n; ph += 2 * Math.PI * f0 * Math.Pow(f1 / f0, u) / SR;
            b[s + i] += (float)Math.Sin(ph) * gain * Mathf.Pow(0.001f / gain, u);
        }
    }
    void Noise(float[] b, float dur, char type, float f, float q, float gain)
    {
        double w = 2 * Math.PI * f / SR, al = Math.Sin(w) / (2 * q), c = Math.Cos(w), a0 = 1 + al, b0, b1, b2;
        if (type == 'l') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
        else if (type == 'h') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
        else { b0 = al; b1 = 0; b2 = -al; }
        double x1 = 0, x2 = 0, y1 = 0, y2 = 0; int n = (int)(dur * SR); bool flat = dur > 10;
        for (int i = 0; i < n && i < b.Length; i++)
        {
            double x = rnd.NextDouble() * 2 - 1, y = (b0 * x + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - al) * y2) / a0;
            x2 = x1; x1 = x; y2 = y1; y1 = y;
            b[i] += (float)y * gain * (flat ? 1 : Mathf.Pow(0.001f / gain, i / (float)n));
        }
    }
}
