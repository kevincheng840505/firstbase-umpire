using System;
using UnityEngine;

/// <summary>Motion-capture clips baked onto the pose rig: one local rotation per rig joint and frame (see ProjectBuilder.BakeMotions).</summary>
public class MotionSet : ScriptableObject
{
    public const int Joints = 15;
    [Serializable] public class Clip
    {
        public string name; public float fps = 30, key; public int frames; public bool loop;   // key: seconds at the clip's event (release, contact, left foot down)
        public Quaternion[] rot; public float[] hip;                                             // hip height over standing hip height
        public float Length => (frames - 1) / fps;
    }
    public Clip[] clips;
    public Clip Get(string n) { foreach (var c in clips) if (c.name == n) return c; return null; }
}
