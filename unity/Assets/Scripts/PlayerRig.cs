using System;
using UnityEngine;

/// <summary>Simple pose rig (pelvis/torso/head/limbs) whose rotations are copied onto the Rocketbox skeleton.
/// Pose angles keep the web version's right-handed convention and are mirrored when applied.</summary>
public class PlayerRig : MonoBehaviour
{
    [Serializable] public struct BoneMap { public Transform rig, body; public Quaternion align, rest; }
    [Serializable] public struct Leg { public Transform thigh, calf, foot, toe, heel; }

    public string id;
    public Transform pelvis, torso, head;
    public Transform[] sh = new Transform[2], el = new Transform[2], hip = new Transform[2], kn = new Transform[2], toe = new Transform[2];
    public BoneMap[] map;
    public Transform bodyPelvis, glove, handR, bat;
    public Transform[] tip = new Transform[2];
    public Transform[] soles = new Transform[0];
    public Leg[] legs = new Leg[2];
    public Transform[] loose = new Transform[0]; public MotionSet motions; public Transform[] joints;   // joints: the rig bones in MotionSet order
    public float thighLen, shinLen, hipY, restToeY;

    [NonSerialized] public Vector3 eTorso, eHead, ePelvis;
    [NonSerialized] public Vector3[] eSh = new Vector3[2], eEl = new Vector3[2], eHip = new Vector3[2], eKn = new Vector3[2];

    // the bag is a solid block: a shoe rests on top of it instead of sinking in
    public static Vector3 Bag, AxisA = Vector3.right, AxisB = Vector3.forward;
    public static float BagHeight = 0.06f, BagHalf = 0.2f;

    public static Vector3 Mound; public static float MoundTop;
    static float Deg(float x) => x * Mathf.Rad2Deg;
    public static Quaternion Q(Vector3 e) => Quaternion.AngleAxis(Deg(e.x), Vector3.right) * Quaternion.AngleAxis(-Deg(e.y), Vector3.up) * Quaternion.AngleAxis(-Deg(e.z), Vector3.forward);

    public void ResetPose()
    {
        eTorso = eHead = ePelvis = Vector3.zero;
        for (int i = 0; i < 2; i++)
        {
            eSh[i] = new Vector3(0, 0, i == 0 ? 0.1f : -0.1f);
            eEl[i] = eHip[i] = eKn[i] = Vector3.zero;
        }
    }

    /// <summary>Applies the pose angles and drops the hips so the lower foot reaches the ground.</summary>
    public void Apply()
    {
        pelvis.localRotation = Q(ePelvis); torso.localRotation = Q(eTorso); head.localRotation = Q(eHead);
        float y = float.MinValue;
        for (int i = 0; i < 2; i++)
        {
            sh[i].localRotation = Q(eSh[i]); el[i].localRotation = Q(eEl[i]);
            hip[i].localRotation = Q(eHip[i]); kn[i].localRotation = Q(eKn[i]);
            y = Mathf.Max(y, -hipY + thighLen * Mathf.Cos(eHip[i].x) + shinLen * Mathf.Cos(eHip[i].x + eKn[i].x));
        }
        foreach (var j in loose) if (j) j.localRotation = Quaternion.identity;
        var p = pelvis.localPosition; p.y = y; pelvis.localPosition = p;
    }

    /// <summary>Blends a baked clip over the pose that was applied last.</summary>
    public void Motion(string clip, float time, float w = 1)
    {
        var c = motions ? motions.Get(clip) : null; if (c == null || w <= 0) return;
        float x = time * c.fps; int n = c.frames - 1;
        x = c.loop ? Mathf.Repeat(x, n) : Mathf.Clamp(x, 0, n);
        int a = Mathf.Min((int)x, n - 1); float k = x - a;
        for (int j = 0; j < joints.Length; j++)
            joints[j].localRotation = Quaternion.Slerp(joints[j].localRotation, Quaternion.Slerp(c.rot[a * MotionSet.Joints + j], c.rot[(a + 1) * MotionSet.Joints + j], k), w);
        var p = pelvis.localPosition; p.y = Mathf.Lerp(p.y, Mathf.Lerp(c.hip[a], c.hip[a + 1], k) * (thighLen + shinLen) - hipY, w); pelvis.localPosition = p;
    }
    public MotionSet.Clip Clip(string n) => motions ? motions.Get(n) : null;

    public void Place(Vector3 pos, float heading)
    {
        pos.y = MoundTop * M.Ease((2.6f - M.Flat(pos - Mound).magnitude) / 1.8f);
        transform.SetPositionAndRotation(pos, Quaternion.Euler(0, Deg(heading), 0));
        Sync();
    }
    public void MoveTo(Vector3 pos) { transform.position = pos; Sync(); }

    public void Sync()
    {
        for (int i = 0; i < map.Length; i++)
        {
            var m = map[i];
            m.body.rotation = m.rig.rotation * m.align * m.rest;
            if (m.body == bodyPelvis) m.body.position = (hip[0].position + hip[1].position) * 0.5f;
        }
        if (soles == null || soles.Length < 4) return;
        float low = float.MaxValue;
        foreach (var s in soles) low = Mathf.Min(low, transform.InverseTransformPoint(s.position).y);
        float rigLow = Mathf.Min(transform.InverseTransformPoint(toe[0].position).y, transform.InverseTransformPoint(toe[1].position).y) - restToeY;
        bodyPelvis.position += Vector3.up * (rigLow - low);
        FootOnFloor(legs[0]); FootOnFloor(legs[1]);
    }

    static float Floor(Vector3 v)
    {
        var d = v - Bag;
        float inside = BagHalf - Mathf.Max(Mathf.Abs(Vector3.Dot(d, AxisA)), Mathf.Abs(Vector3.Dot(d, AxisB)));
        return (BagHeight + 0.004f) * Mathf.Clamp01(inside / 0.03f);
    }
    static void Turn(Transform b, Vector3 from, Vector3 to) => b.rotation = Quaternion.FromToRotation(from, to) * b.rotation;

    static void FootOnFloor(Leg g)
    {
        Vector3 T = g.toe.position, H = g.heel.position, v = T - H;
        float rise = Floor(T) - Mathf.Max(H.y, Floor(H)), len = v.magnitude;
        if (T.y < Floor(T) && v.y < rise)
        {
            float y1 = Mathf.Clamp(rise, -len * 0.99f, len * 0.99f);
            float h = new Vector2(v.x, v.z).magnitude, k = Mathf.Sqrt(len * len - y1 * y1) / Mathf.Max(h, 1e-6f);
            Turn(g.foot, v, new Vector3(v.x * k, y1, v.z * k));
            T = g.toe.position; H = g.heel.position;
        }
        float dy = Mathf.Max(Floor(T) - T.y, Floor(H) - H.y);
        if (dy <= 0) return;
        // two-bone IK: raise the ankle by dy, the knee stays in the leg's own bending plane
        var footQ = g.foot.rotation;
        Vector3 hp = g.thigh.position, knee = g.calf.position, ank = g.foot.position, ank1 = ank + Vector3.up * dy;
        float a = Vector3.Distance(knee, hp), b = Vector3.Distance(ank, knee);
        var toA = ank1 - hp; float c = Mathf.Min(toA.magnitude, a + b - 1e-4f);
        var d = toA.normalized; var e = knee - hp; e -= d * Vector3.Dot(e, d);
        if (e.sqrMagnitude < 1e-8f) { e = g.thigh.forward; e -= d * Vector3.Dot(e, d); }
        e.Normalize();
        float ct = Mathf.Clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1);
        var knee1 = hp + d * (a * ct) + e * (a * Mathf.Sqrt(1 - ct * ct));
        Turn(g.thigh, knee - hp, knee1 - hp);
        Turn(g.calf, g.foot.position - g.calf.position, ank1 - g.calf.position);
        g.foot.rotation = footQ;
    }

    /* ---- poses (L = 0, R = 1) ---- */
    const int L = 0, R = 1;
    static float Ease(float t) => M.Ease(t);
    static float Lerp(float a, float b, float t) => Mathf.LerpUnclamped(a, b, t);

    public void Ready(float depth = 1)
    {
        ResetPose();
        for (int k = 0; k < 2; k++) { eHip[k].x = -0.4f * depth; eKn[k].x = 0.8f * depth; eSh[k].x = -0.5f; eEl[k].x = -0.7f; }
        eHip[L].z = 0.15f; eHip[R].z = -0.15f; eTorso.x = 0.5f * depth; eHead.x = -0.4f * depth;
        Apply();
    }
    public void Crouch()
    {
        ResetPose();
        for (int k = 0; k < 2; k++) { eHip[k].x = -1.4f; eKn[k].x = 2.4f; }
        eHip[L].z = 0.35f; eHip[R].z = -0.35f; eTorso.x = 0.25f; eSh[L].x = -1.2f; eEl[L].x = -0.6f; eSh[R].x = -0.3f;
        Apply();
    }
    public void Field()
    {
        ResetPose();
        for (int k = 0; k < 2; k++) { eHip[k].x = -0.8f; eKn[k].x = 1.4f; }
        eHip[L].z = 0.3f; eHip[R].z = -0.3f; eTorso.x = 1f; eHead.x = -0.7f;
        eSh[L].x = -0.9f; eEl[L].x = -0.2f; eSh[R].x = -0.8f; eEl[R].x = -0.4f;
        Apply();
    }
    public void Run(float phi, float amt = 1)
    {
        var mc = Clip("run");
        if (mc != null) { Stand(); Motion("run", mc.key + phi / (2 * Mathf.PI) * mc.Length, amt); return; }
        ResetPose();
        float s = Mathf.Sin(phi), c = Mathf.Cos(phi);
        eHip[R].x = -(0.5f * s + 0.3f) * amt; eHip[L].x = (0.5f * s - 0.3f) * amt;
        eKn[R].x = (0.3f + 1.25f * Mathf.Max(0, c) + 0.7f * Mathf.Max(0, -s)) * amt;
        eKn[L].x = (0.3f + 1.25f * Mathf.Max(0, -c) + 0.7f * Mathf.Max(0, s)) * amt;
        eSh[R].x = (0.75f * s + 0.1f) * amt; eSh[L].x = (-0.75f * s + 0.1f) * amt;
        eSh[R].z = 0.08f * amt; eSh[L].z = -0.08f * amt;
        eEl[R].x = -(1.45f - 0.25f * s) * amt; eEl[L].x = -(1.45f + 0.25f * s) * amt;
        eTorso.x = 0.22f * amt; eTorso.y = -0.12f * s * amt; eHead.x = -0.15f * amt;
        Apply();
    }
    public void Stand() { ResetPose(); eSh[L].x = eSh[R].x = -0.1f; Apply(); }
    public void Throw(float u)
    {
        ResetPose();
        float a = u < 0.6f ? Lerp(0.3f, 2.3f, Ease(u / 0.6f)) : u < 0.8f ? Lerp(2.3f, 4.1f, (u - 0.6f) / 0.2f) : Lerp(4.1f, 5.5f, Ease((u - 0.8f) / 0.2f));
        eSh[R].x = a; eSh[R].z = -0.35f;
        eEl[R].x = u < 0.75f ? -1.3f : Lerp(-1.3f, -0.15f, Ease((u - 0.75f) / 0.1f));
        eSh[L].x = u < 0.75f ? -1.5f : Lerp(-1.5f, -0.2f, Ease((u - 0.75f) / 0.25f));
        eEl[L].x = -0.6f;
        eTorso.y = Lerp(0.7f, -0.6f, Ease((u - 0.45f) / 0.45f)); eTorso.x = Lerp(0.1f, 0.6f, Ease((u - 0.6f) / 0.4f));
        float st = Ease(u / 0.65f);
        eHip[L].x = -0.75f * st; eKn[L].x = 0.2f + 0.5f * st; eHip[R].x = 0.45f * st; eKn[R].x = 0.3f;
        Apply();
    }
    public void Stretch(float s, bool low)
    {
        ResetPose();
        eHip[R].x = 0.55f * s; eKn[R].x = 0.1f; eHip[L].x = -0.2f - 0.65f * s; eKn[L].x = 0.2f + 0.65f * s;
        eTorso.x = 0.15f + (low ? 0.85f : 0.4f) * s; eHead.x = -0.3f * s;
        eSh[L].x = low ? -(0.8f + 0.1f * s) : -(1.2f + 0.35f * s); eEl[L].x = -0.2f;
        eSh[R].x = 0.35f * s; eEl[R].x = -0.6f;
        Apply();
    }
    public void Jump(float k)
    {
        ResetPose();
        if (k < 0)
        {
            float a = -k;
            for (int s = 0; s < 2; s++) { eHip[s].x = -0.55f * a; eKn[s].x = a; }
            eTorso.x = 0.35f * a; eHead.x = -0.2f * a; eSh[L].x = -0.9f - 0.4f * a; eEl[L].x = -0.3f; eSh[R].x = 0.3f * a; eEl[R].x = -0.4f;
        }
        else
        {
            eHip[L].x = -0.35f * k; eKn[L].x = 0.75f * k; eHip[R].x = 0.05f; eKn[R].x = 0.35f * k;
            eTorso.x = -0.1f * k; eHead.x = -0.4f * k;
            eSh[L].x = -1.3f - 1.55f * k; eSh[L].z = 0.1f + 0.12f * k; eEl[L].x = -0.15f;
            eSh[R].x = -0.8f - 1.1f * k; eEl[R].x = -0.6f;
        }
        Apply();
    }
    public void Tag(float u)
    {
        ResetPose();
        for (int s = 0; s < 2; s++) { eHip[s].x = -0.3f - 0.4f * u; eKn[s].x = 0.4f + 0.55f * u; }
        eHip[L].z = 0.22f; eHip[R].z = -0.22f; eTorso.x = 0.3f + 0.5f * u; eHead.x = -0.2f - 0.35f * u;
        eSh[L].x = -(1.35f - 0.3f * u); eEl[L].x = -0.25f; eSh[R].x = -(1.1f - 0.25f * u); eEl[R].x = -0.9f;
        Apply();
    }
    /// <summary>Batting stance, then the swing; u = seconds after contact.</summary>
    public void Batter(float u)
    {
        var c = Clip("hit"); if (c == null) return;
        Motion("batIdle", u, 1); Motion("hit", c.key + u, M.Ease((u + c.key) / 0.3f));
    }
    /// <summary>Puts the bat in the batter's hands.</summary>
    public void Grip()
    {
        if (!bat || Clip("hit") == null) return;
        // both thumbs point up the handle; a thumb is the +Z of a hand joint
        Vector3 l = map[5].body.position, r = map[8].body.position, d = (joints[5].forward + joints[8].forward).normalized;
        bat.SetPositionAndRotation((l + r) / 2 - d * 0.1f - (joints[5].up + joints[8].up) * 0.04f, Quaternion.FromToRotation(Vector3.up, d));
    }
    public void Swing(float u)
    {
        ResetPose();
        for (int k = 0; k < 2; k++) { eHip[k].x = -0.2f; eKn[k].x = 0.4f; eSh[k].x = -1f; eEl[k].x = -1.2f; }
        eTorso.x = 0.25f; eTorso.y = u < 0 ? 0.5f : Lerp(0.5f, -1.6f, Ease(u / 0.25f));
        eSh[L].z = -0.4f; eSh[R].z = 0.4f;
        Apply();
        if (bat) bat.localRotation = Q(new Vector3(u < 0 ? -0.5f : Lerp(-0.5f, -1.7f, Ease(u / 0.2f)), 0, u < 0 ? 0.5f : Lerp(0.5f, -0.3f, Ease(u / 0.2f))));
    }
}

public static class M
{
    public static float Ease(float t) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    public static float Heading(Vector3 d) => Mathf.Atan2(d.x, d.z);
    public static Vector3 Flat(Vector3 v) { v.y = 0; return v; }
    public static Vector3 Y(Vector3 v, float y) { v.y = y; return v; }
    public static Vector3 Perp(Vector3 d) => new Vector3(d.z, 0, -d.x);
    public static float AngDiff(float a, float b) => Mathf.Repeat(b - a + Mathf.PI, 2 * Mathf.PI) - Mathf.PI;
}
