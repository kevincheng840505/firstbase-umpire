using System.Collections.Generic;
using UnityEngine;

public enum Call { None, Safe, Out }
public enum PlayKind { Normal, Pulled, Tag, Jump, Drop }

/// <summary>One play: every position is a pure function of time t (t = 0 is the throw's release).</summary>
public class PlayModel
{
    const float BallR = 0.037f, G = 9.8f, TagMin = 0.04f, PhiC = 2 * Mathf.PI, JumpT = 0.3f, TagT = 0.24f, tRel = 0, ta = 0.9f;

    public readonly Scenario sc;
    readonly Dictionary<string, PlayerRig> fig;
    readonly Transform ball; readonly TrailRenderer trail; readonly ParticleSystem dust;

    public string TagInfo = "";
    public PlayKind kind; public Scenario.Thrower th; public Call call;
    public bool pulled, low; public float delta, v, throwV, view;
    public float tB, tK, tR, tP, tS, tHit, tPitch, tStart, tFreeze, tField = -0.52f;
    Vector3 keyPt, release, target, fieldPt, pitchPt, dropV, dirT;
    Vector3 anchor0, anchor1, f1Start, f1Ready, tagRoot, contact, rootTR, S;
    float hT, hReady, hTag, hCatch, D, rStop; bool ready; float lastT = -99;
    Vector3 u0, u1, uLookF, uLook; float uFov;   // umpire
    readonly Vector3 Bag, B1, uH, u2, FOUL, RUN, CONTACT;

    public PlayModel(Scenario sc, Dictionary<string, PlayerRig> fig, Transform ball, TrailRenderer trail, ParticleSystem dust, int i, bool pulledLeft)
    {
        this.sc = sc; this.fig = fig; this.ball = ball; this.trail = trail; this.dust = dust;
        B1 = sc.targetBase; uH = sc.ToRunner; u2 = sc.ToNext; FOUL = sc.Foul; RUN = sc.Run; Bag = sc.Bag; CONTACT = sc.Contact;
        PlayerRig.Mound = M.Flat(sc.mound); PlayerRig.MoundTop = sc.mound.y; PlayerRig.Bag = Bag; PlayerRig.AxisA = uH; PlayerRig.AxisB = u2; PlayerRig.BagHeight = sc.bagHeight; PlayerRig.BagHalf = sc.bagHalf + 0.01f;

        float diff = i / (float)Mathf.Max(1, sc.plays - 1);
        float maxD = Mathf.Lerp(sc.easyDelta, sc.hardDelta, diff), minD = Mathf.Max(0.006f, maxD * 0.18f);
        float mag = Random.Range(minD, maxD), sign = Random.value < 0.5f ? 1 : -1, r = Random.value;
        kind = PlayKind.Normal;
        if (i >= 4 && pulledLeft && r < 0.2f) kind = PlayKind.Pulled;
        else if (i >= 4 && r < 0.38f) kind = PlayKind.Tag;
        else if (i >= 3 && r < 0.53f) kind = PlayKind.Jump;
        else if (i >= 2 && r < 0.64f) kind = PlayKind.Drop;
        pulled = kind == PlayKind.Pulled;
        if (pulled) { sign = 1; mag = Random.Range(0.05f, 0.13f); }
        if (kind == PlayKind.Tag) mag = Mathf.Max(mag, TagMin);   // a tag and a foot landing together cannot be seen: keep them apart
        th = sc.PickThrower();
        low = kind == PlayKind.Normal && Random.value < 0.3f;
        delta = sign * mag;
        v = Random.Range(sc.runnerSpeed.x, sc.runnerSpeed.y);
        throwV = Random.Range(th.speed.x, th.speed.y) * (kind == PlayKind.Jump ? 0.92f : 1);
        view = Mathf.Clamp01((i - 1) / 6f);       // 0: the umpire sees the throw coming; 1: eyes on the bag
        call = pulled || kind == PlayKind.Drop ? Call.Safe : delta > 0 ? Call.Out : Call.Safe;

        dirT = M.Flat(th.field - Bag).normalized;
        // the first baseman stretches into fair territory, never down the runner's lane
        for (int g = 0; g < 60 && Vector3.Dot(dirT, u2) < 0.68f; g++) dirT = (dirT + u2 * 0.05f).normalized;
        hT = M.Heading(dirT);
        anchor0 = Bag + dirT * 0.08f + u2 * 0.15f;
        anchor1 = Bag + dirT * 0.62f + M.Perp(dirT) * 0.1f;
        f1Start = B1 + u2 * sc.receiverStart.x + uH * sc.receiverStart.y;

        // where must the runner's root be so that his left toe lands on CONTACT at tR?
        var R = fig["R"]; R.Run(PhiC); R.Place(Vector3.zero, M.Heading(RUN)); Lean(R, 1);
        rootTR = CONTACT - M.Flat(R.tip[0].position);
        D = Vector3.Dot(rootTR - sc.runnerOrigin, RUN);
        S = rootTR - RUN * D;
        rStop = v / 5.5f;

        var F = fig["F1B"];
        if (kind == PlayKind.Tag)
        {
            float dd = Mathf.Min(-delta, rStop);
            float sTag = delta > 0 ? D - v * delta : D + dd * (v - 2.75f * dd);
            contact = S + RUN * sTag + u2 * 0.22f;
            // he comes off the bag to tag: both feet stay well clear of it, and he stands on the fair side of the runner
            float h0 = M.Heading(FOUL + uH * 0.3f); hTag = h0; bool found = false;
            float Off(Vector3 root) { float m = 9; foreach (var tp in F.tip) { var d = M.Flat(tp.position + root - Bag); float a = Mathf.Max(0, Mathf.Abs(Vector3.Dot(d, uH)) - sc.bagHalf), b = Mathf.Max(0, Mathf.Abs(Vector3.Dot(d, u2)) - sc.bagHalf); m = Mathf.Min(m, Mathf.Sqrt(a * a + b * b)); } return m; }
            bool Clear(Vector3 root) => Off(root) > 0.25f;
            for (int a = 0; a <= 30 && !found; a++) for (int sg = -1; sg <= 1 && !found; sg += 2)
            {
                float h = h0 + sg * a * 5 * Mathf.Deg2Rad; F.Tag(1); F.Place(Vector3.zero, h); var root = contact - M.Flat(F.glove.position);
                if (Vector3.Dot(root - contact, FOUL) > -0.15f || !Clear(root)) continue;
                float hc = M.Heading(M.Flat(th.field - root)); F.Stretch(0.6f, false); F.Place(Vector3.zero, hc); if (!Clear(root)) continue;
                hTag = h; tagRoot = root; hCatch = hc; found = true; TagInfo = $"off the bag by {Off(root):0.00} m, turned {a * 5 * sg} deg";
            }
            if (!found) { float bo = 0, bd = 0; for (int a = -36; a < 36; a++) { F.Tag(1); F.Place(Vector3.zero, h0 + a * 0.0873f); var rr = contact - M.Flat(F.glove.position); if (Vector3.Dot(rr - contact, FOUL) < -0.1f && Off(rr) > bo) { bo = Off(rr); bd = Vector3.Dot(rr - contact, FOUL); hTag = h0 + a * 0.0873f; tagRoot = rr; } } TagInfo = $"best fair-side spot, off the bag by {bo:0.00} m"; if (bo == 0) { F.Tag(1); F.Place(Vector3.zero, h0); hTag = h0; tagRoot = contact - M.Flat(F.glove.position); TagInfo = "no fair-side spot"; } hCatch = M.Heading(M.Flat(th.field - tagRoot)); }
            f1Ready = tagRoot; hReady = hCatch;
        }
        else
        {
            F.Stretch(0, low); F.Place(Vector3.zero, hT);
            f1Ready = anchor0 - M.Flat(F.tip[1].position); hReady = hT;
        }
        F.Stretch(1, low); F.Place(Vector3.zero, hT);
        var rough = F.glove.position;
        tB = Vector3.Distance(M.Y(th.field, 1.7f), M.Y(Bag + rough, rough.y)) / throwV;
        Retime();

        Decorations();
        Pose(tPitch); pitchPt = fig["P"].handR.position;
        Pose(tField); fieldPt = fig[th.id].glove.position;
        Pose(tRel); release = fig[th.id].handR.position;
        for (int k = 0; k < 2; k++)               // the catch pose depends on tB and tB on the catch point: settle it
        {
            Pose(tB); target = F.glove.position;
            tB = Vector3.Distance(release, target) / throwV;
            Retime();
        }
        Pose(tB); target = F.glove.position;
        dropV = M.Flat(target - release).normalized * 2f + FOUL * Random.Range(-0.8f, 0.8f);
        Pose(tK); keyPt = kind == PlayKind.Jump ? F.tip[1].position : kind == PlayKind.Tag ? F.glove.position : target;
        UmpireSpots();
        dust.Clear(); trail.Clear();
        ready = true;
    }

    void Retime()
    {
        tK = tB + (kind == PlayKind.Tag ? TagT : kind == PlayKind.Jump ? JumpT : 0);
        tR = tK + delta; tP = tB - 0.17f;
        tFreeze = Mathf.Max(tK, tR, kind == PlayKind.Drop ? tB + 0.45f : -9f) + 0.32f;
        tS = tR - (D / v + ta / 2);
        tHit = tS - 0.25f; tPitch = tHit - 0.42f; tStart = tPitch - 1.2f;
    }

    // easy plays: angled so the throw comes toward the umpire. Hard plays: square to the throw, eyes on the bag.
    void UmpireSpots()
    {
        var d = M.Flat(Bag - th.field).normalized;
        var outw = M.Perp(d);
        if (Vector3.Dot(outw, B1 + RUN * 10 + u2 * 4 - Bag) < 0) outw = -outw;
        var ballPt = Vector3.LerpUnclamped(release, target, 1 - 0.2f / tB);
        float hs = float.MaxValue, es = float.MaxValue; Vector3 hardPos = Bag + outw * 6.5f, easyPos = hardPos;
        for (float r = sc.umpireRadius.x; r <= sc.umpireRadius.y; r += 0.5f)
            for (int a = 0; a < 360; a += 4)
            {
                var w = new Vector3(Mathf.Cos(a * Mathf.Deg2Rad), 0, Mathf.Sin(a * Mathf.Deg2Rad));
                var c = Bag + w * r;
                if (Vector3.Dot(c - B1, u2) < sc.umpireMinFair || Vector3.Dot(c - Bag, outw) < sc.umpireMinOutside) continue;
                float h = Mathf.Abs(Vector3.Dot(w, d)) + Mathf.Abs(r - sc.umpireIdealRadius) * 0.02f;
                if (h < hs) { hs = h; hardPos = c; }
                float sp = Vector3.Angle(M.Flat(Bag - c), M.Flat(ballPt - c));
                if (sp < es) { es = sp; easyPos = c; }
            }
        u0 = B1 + RUN * sc.umpireStart.x + FOUL * sc.umpireStart.y;
        u1 = Vector3.Lerp(easyPos, hardPos, view);
        uLookF = M.Y(th.field, 0.5f);
        var hard = M.Y(Bag + u2 * 0.25f, kind == PlayKind.Jump ? 0.95f : 0.55f);
        var eye = M.Y(u1, 1.4f);
        var e = ((M.Y(Bag, 0.3f) - eye).normalized + (ballPt - eye).normalized).normalized;
        uLook = Vector3.Lerp(eye + e * 5.5f, hard, view);
        uFov = Mathf.Lerp(70, 42, view);
    }

    float RunnerDist(float t)
    {
        float tau = t - tS;
        if (tau <= 0) return 0;
        if (tau < ta) return v / (2 * ta) * tau * tau;
        if (t <= tR) return v * (tau - ta / 2);
        float r = Mathf.Min(t - tR, rStop);
        return D + v * r - 0.5f * 5.5f * r * r;
    }

    // players that never move during a play: posed once
    void Decorations()
    {
        fig["C"].Crouch(); fig["C"].Place(new Vector3(0, 0, -1), 0);
        fig["U"].Ready(0.7f); fig["U"].Place(new Vector3(-0.3f, 0, -1.9f), 0);
        foreach (var (k, x, z) in new[] { ("LF", -27f, 68f), ("CF", 0f, 80f), ("RF", 27f, 68f) }) { fig[k].Ready(0.6f); fig[k].Place(new Vector3(x, 0, z), Mathf.PI); }
        foreach (var o in sc.throwers)
            if (o != th && !o.isPitcher) { fig[o.id].Ready(0.8f); fig[o.id].Place(o.start, M.Heading(sc.home - o.start)); }
    }

    void Pose(float t)
    {
        var P = fig["P"];
        bool pitching = t < tHit + 0.1f;
        if (pitching)
        {
            float u = (t - (tPitch - 0.48f)) / 0.6f;
            if (u < 0) P.Stand(); else P.Throw(Mathf.Clamp01(u));
            var pc = P.Clip("pitch"); if (pc != null) P.Motion("pitch", pc.key + t - tPitch);
            P.Place(sc.mound, Mathf.PI);
        }
        else if (!th.isPitcher) { P.Ready(0.8f); P.Place(sc.mound, M.Heading(sc.home - sc.mound)); }

        if (!(th.isPitcher && pitching))
        {
            var f = fig[th.id]; Vector3 a = th.isPitcher ? sc.mound : th.start, b = th.field;
            float t0 = tHit + 0.15f, t1 = tField - 0.05f, toBag = M.Heading(M.Flat(Bag - b)), hA = M.Heading(sc.home - a);
            if (t < t0) { f.Ready(); f.Place(a, hA); }
            else if (t < t1)
            {
                float u = (t - t0) / (t1 - t0), d = Vector3.Distance(a, b), q = M.Ease(u);
                var pos = Vector3.Lerp(a, b, q);
                if (d > 1) { f.Run(d * q / 1.6f * Mathf.PI, Mathf.Clamp(d / 3, 0.4f, 1)); f.Place(pos, M.Heading(b - a)); }
                else { f.Ready(); f.Place(pos, hA); }
            }
            else if (t < tRel - 0.48f)
            {
                f.Field(); float hh = M.Heading(sc.home - b);
                f.Place(b, hh + M.AngDiff(hh, toBag) * M.Ease((t - (tField + 0.05f)) / 0.25f));
            }
            else
            {
                f.Throw(Mathf.Clamp01((t - (tRel - 0.48f)) / 0.6f));
                var tc = f.Clip("throw"); if (tc != null) f.Motion("throw", tc.key + (t - tRel) * 1.15f, M.Ease((t - (tRel - 0.48f)) / 0.2f));
                f.Place(b, toBag);
            }
        }
        PoseReceiver(t);
        PoseRunner(t);
    }

    // crossing the bag the runner leans into foul territory, clear of the first baseman
    void Lean(PlayerRig r, float k) { r.transform.rotation = Quaternion.AngleAxis((kind == PlayKind.Jump ? 11 : 4) * k, Vector3.Cross(Vector3.up, FOUL)) * r.transform.rotation; r.Sync(); }

    void PoseRunner(float t)
    {
        var R = fig["R"];
        if (R.bat && R.bat.gameObject.activeSelf != t < tS) R.bat.gameObject.SetActive(t < tS);
        float h0 = R.Clip("hit") != null ? M.Heading(sc.mound - sc.home) : sc.runnerStartHeading * Mathf.Deg2Rad;
        if (t < tS) { R.Swing(t - tHit); R.Batter(t - tHit); R.Place(S, h0); R.Grip(); return; }
        float s = RunnerDist(t), phi = PhiC + (s - D) / 2.1f * Mathf.PI;
        float amt = t > tR + rStop ? 0.15f : t > tR ? Mathf.Lerp(1, 0.35f, (t - tR) / rStop) : Mathf.Clamp01((t - tS) / 0.3f + 0.4f);
        R.Run(phi, amt);
        if (t > tR + 0.4f) R.head.localRotation *= PlayerRig.Q(new Vector3(0, -0.6f * M.Ease((t - tR - 0.4f) / 0.4f), 0));
        R.Place(S + RUN * s, h0 + M.AngDiff(h0, M.Heading(RUN)) * M.Ease((t - tS) / 0.25f));
        float lean = M.Ease((t - tR + 0.35f) / 0.3f) * (1 - M.Ease((t - tR - 0.15f) / 0.5f)); if (lean > 0) Lean(R, lean);
    }

    void PoseReceiver(float t)
    {
        var F = fig["F1B"]; float tg = tHit + 0.2f, tg1 = tHit + 1.4f;
        if (t < tg) { F.Ready(0.8f); F.Place(f1Start, M.Heading(sc.home - f1Start)); }
        else if (t < tg1)
        {
            float u = (t - tg) / (tg1 - tg), q = M.Ease(u), hh = M.Heading(f1Ready - f1Start);
            F.Run(Vector3.Distance(f1Start, f1Ready) * q / 1.4f * Mathf.PI, 0.8f);
            F.Place(Vector3.Lerp(f1Start, f1Ready, q), hh + M.AngDiff(hh, hReady) * M.Ease((u - 0.6f) / 0.4f));
        }
        else if (kind == PlayKind.Tag)
        {
            if (t < tB) { F.Stretch(0.6f * M.Ease((t - (tB - 0.45f)) / 0.45f), false); F.Place(tagRoot, hCatch); }
            else
            {
                float q = M.Ease((t - tB) / TagT);
                F.Tag(q - 0.4f * M.Ease((t - tK - 0.35f) / 0.5f));
                F.Place(tagRoot, hCatch + M.AngDiff(hCatch, hTag) * q);
            }
        }
        else if (kind == PlayKind.Jump)
        {
            float t0 = tB - JumpT, y = 0;
            if (t < t0 - 0.28f) F.Stretch(0, false);
            else if (t < t0) F.Jump(-M.Ease((t - (t0 - 0.28f)) / 0.28f));
            else if (t < tK) { float u = (t - tB) / JumpT; y = 0.5f * (1 - u * u); F.Jump(1 - 0.3f * Mathf.Abs(u)); }
            else F.Jump(-0.6f * (1 - M.Ease((t - tK) / 0.45f)));
            F.Place(Vector3.zero, hT);
            F.MoveTo(M.Y(anchor0 + u2 * 0.13f - M.Flat(F.tip[1].position), y));
        }
        else
        {
            float s = t < tB - 0.45f ? 0 : t < tB ? M.Ease((t - (tB - 0.45f)) / 0.45f) : 1 - 0.35f * M.Ease((t - tB - 0.6f) / 0.6f);
            F.Stretch(s, low);
            if (kind == PlayKind.Drop && t > tB)     // the ball is loose: he looks down for it
            {
                float k = M.Ease((t - tB - 0.08f) / 0.3f);
                F.eHead.x += 0.6f * k; F.eTorso.x += 0.3f * k; F.eSh[0].x += 0.5f * k; F.Apply();
            }
            var anchor = pulled ? Vector3.Lerp(anchor0, anchor1, M.Ease((t - tP) / 0.1f)) : anchor0;
            F.Place(Vector3.zero, hT);
            var root = anchor - M.Flat(F.tip[1].position);
            if (pulled && t > tP && t < tP + 0.12f) root.y = Mathf.Sin((t - tP) / 0.12f * Mathf.PI) * 0.06f;
            F.MoveTo(root);
        }
    }

    public void Tick(float t)
    {
        if (!ready) return;
        Pose(t);
        bool flying = false; Vector3 bp; var T = fig[th.id];
        if (t < tPitch) bp = fig["P"].handR.position;
        else if (t < tHit) { bp = Vector3.Lerp(pitchPt, HitPt, (t - tPitch) / (tHit - tPitch)); bp.y += G / 2 * (t - tPitch) * (tHit - t); }   // a pitch falls as it goes
        else if (t < tField) bp = Grounder(t);
        else if (t < tRel - 0.35f) bp = T.glove.position;
        else if (t < tRel) bp = T.handR.position;
        else if (t < tB) { bp = Flight(t); flying = true; }
        else if (kind == PlayKind.Drop) bp = Dropped(t);
        else bp = fig["F1B"].glove.position;
        ball.position = bp;
        bool em = flying && view < 0.5f;
        if (em && !trail.emitting) trail.Clear();
        trail.emitting = em;
        if (lastT < tR && t >= tR && t - lastT < 0.5f) { dust.transform.position = CONTACT + Vector3.up * 0.05f; dust.Play(); }
        lastT = t;
    }

    static readonly Vector3 HitPt = new Vector3(0.1f, 0.85f, 0.35f);
    // off the bat down into the turf, hops that lose height at every bounce, a roll, then up into the glove
    Vector3 Grounder(float t)
    {
        float T = tField - tHit, tau = t - tHit, u = Mathf.Clamp01(tau / T); bool bunt = th.isPitcher;
        var p = Vector3.Lerp(HitPt, fieldPt, 1 - Mathf.Pow(1 - u, 1.25f));                      // it slows down on the grass
        float v = bunt ? 3 : 2, e = bunt ? 0.35f : 0.5f, y0 = HitPt.y;
        float t1 = (-v + Mathf.Sqrt(v * v + 2 * G * (y0 - BallR))) / G, y = BallR;
        if (tau < t1) y = y0 - v * tau - G / 2 * tau * tau;
        else
        {
            float vi = v + G * t1, s = tau - t1;
            for (int k = 0; k < 8; k++) { vi *= e; float d = 2 * vi / G; if (s < d) { y = BallR + vi * s - G / 2 * s * s; break; } s -= d; }
        }
        p.y = Mathf.Lerp(y, fieldPt.y, M.Ease((tau - (T - 0.16f)) / 0.16f));
        return p;
    }
    Vector3 Dropped(float t)
    {
        float tau = t - tB, vy = 1.4f, y0 = target.y, g = 9.8f, R0 = 0.037f;
        var p = target + dropV * ((1 - Mathf.Exp(-2.2f * tau)) / 2.2f);
        float t1 = (vy + Mathf.Sqrt(vy * vy + 2 * g * (y0 - R0))) / g;   // first bounce
        if (tau < t1) p.y = y0 + vy * tau - g / 2 * tau * tau;
        else { float b = tau - t1; p.y = R0 + Mathf.Max(0, 1.6f * b - g / 2 * b * b); }
        return p;
    }
    Vector3 Flight(float t)
    {
        float u = Mathf.Clamp01((t - tRel) / (tB - tRel));
        float tau = Mathf.Clamp(t - tRel, 0, tB - tRel);
        var p = Vector3.Lerp(release, target, u); p.y += G / 2 * tau * (tB - tRel - tau);      // the arc gravity gives a throw of this flight time
        return p;
    }

    public void LiveCam(Camera cam, float t)
    {
        float r0 = tHit + 0.15f, r1 = tHit + 1.55f, u = M.Ease((t - r0) / (r1 - r0));
        var pos = Vector3.Lerp(u0, u1, u); bool running = t > r0 && t < r1; float stride = (t - r0) * 2.6f * Mathf.PI;
        pos.y = Mathf.Lerp(1.38f, 1.5f, u) + (running ? 0.035f * Mathf.Abs(Mathf.Sin(stride)) : 0);
        if (running) pos += M.Perp(u1 - u0).normalized * (0.025f * Mathf.Sin(stride / 2));
        var home = M.Y(sc.home, 0.9f);
        Vector3 look = t < tHit ? home : t < tField ? Vector3.Lerp(home, uLookF, M.Ease((t - tHit) / (tField - tHit)))
            : Vector3.Lerp(uLookF, uLook, M.Ease((t - tField) / Mathf.Max(0.2f, tRel - 0.3f - tField)));
        if (cam.aspect < 1) look = Vector3.Lerp(look, Bag, 0.55f * M.Ease((t - tField) / 0.6f));   // a phone is narrow: keep bag and runner in the middle
        Set(cam, pos, look, Mathf.Lerp(52, uFov, M.Ease((t - tField) / 0.6f)));
    }
    public void ReplayCam(Camera cam) => Set(cam, M.Y(Bag + FOUL * 4.6f + uH * 1.6f, 1.5f), M.Y(Bag + u2 * 0.4f, cam.aspect > 1 ? 0.42f : 0.7f), cam.aspect > 1 ? 44 : 42);   // landscape: the bag clears the panel
    /// <summary>Replay close-ups: the glove (or the landing foot), and the runner's foot on the bag.</summary>
    public void InsetCams(Camera a, Camera b)
    {
        var side = M.Perp(dirT); if (Vector3.Dot(side, FOUL) > 0) side = -side;
        a.transform.position = keyPt + side * 1.5f + dirT * 0.5f + Vector3.up * 0.55f; a.transform.LookAt(keyPt);
        b.transform.position = M.Y(CONTACT + FOUL * 1.1f + uH * 0.25f, 0.3f); b.transform.LookAt(M.Y(Bag, 0.06f));
    }

    public static void Set(Camera cam, Vector3 pos, Vector3 look, float fov)
    {
        cam.transform.position = pos; cam.transform.LookAt(look);
        // portrait phones: widen the view so the bag and the fielder both stay in frame
        cam.fieldOfView = cam.aspect >= 1 ? fov : Mathf.Min(95, 2 * Mathf.Rad2Deg * Mathf.Atan(Mathf.Tan(fov * 0.5f * Mathf.Deg2Rad) / Mathf.Max(cam.aspect, 0.6f)));
    }

    public string DiffText()
    {
        int ms = Mathf.RoundToInt(Mathf.Abs(delta) * 1000);
        switch (kind)
        {
            case PlayKind.Drop: return "一壘手漏接";
            case PlayKind.Tag: return delta > 0 ? $"觸殺早 {ms} 毫秒" : $"腳早 {ms} 毫秒";
            case PlayKind.Jump: return delta > 0 ? $"落地踩壘早 {ms} 毫秒" : $"跑者早 {ms} 毫秒";
            default: return delta > 0 ? $"球早 {ms} 毫秒" : $"腳早 {ms} 毫秒";
        }
    }
}
