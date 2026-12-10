using System;
using UnityEngine;

/// <summary>One base-umpire situation. 1B is the first; 2B/3B/home can be added as further assets.
/// Field axes: home plate at the origin, centre field +Z, first base on the +X side.</summary>
[CreateAssetMenu(menuName = "Umpire/Scenario")]
public class Scenario : ScriptableObject
{
    [Serializable]
    public class Thrower
    {
        public string id = "SS";
        public string label = "游擊手";
        public Vector3 start, field;
        public Vector2 speed = new Vector2(33, 37);
        [Min(0)] public float weight = 1;
        public bool isPitcher;
    }

    public string title = "一壘審";
    [Header("Bases")]
    public Vector3 home = Vector3.zero;
    public Vector3 targetBase = new Vector3(19.4f, 0, 19.4f);
    public Vector3 fromBase = Vector3.zero;
    public Vector3 nextBase = new Vector3(0, 0, 38.8f);
    public Vector3 mound = new Vector3(0, 0, 18.4f);
    public float bagHeight = 0.06f, bagHalf = 0.19f;
    [Header("Runner")]
    public Vector3 runnerOrigin = new Vector3(0.95f, 0, 0.15f);
    public float runnerStartHeading = -90f;
    public Vector2 runnerSpeed = new Vector2(7.6f, 8.4f);
    [Header("Receiver start: x = toward next base, y = toward where the runner comes from")]
    public Vector2 receiverStart = new Vector2(4f, -1.5f);
    [Header("Throwers")]
    public Thrower[] throwers;
    [Header("Umpire")]
    public Vector2 umpireStart = new Vector2(6f, 1.4f);      // past the base along the run, on the foul side
    public Vector2 umpireRadius = new Vector2(5.5f, 7.5f);
    public float umpireIdealRadius = 6.5f, umpireMinFair = 1.8f, umpireMinOutside = 2f;
    [Header("Round")]
    public int plays = 10;
    public float decideSeconds = 3f;
    public float easyDelta = 0.2f, hardDelta = 0.04f;

    public Vector3 ToRunner => (fromBase - targetBase).normalized;
    public Vector3 ToNext => (nextBase - targetBase).normalized;
    public Vector3 Run => -ToRunner;
    public Vector3 Foul => -ToNext;
    public Vector3 Bag => targetBase + ToRunner * bagHalf + ToNext * bagHalf;
    public Vector3 Contact => Bag + ToRunner * 0.1f + Foul * 0.15f;

    public Thrower PickThrower()
    {
        float sum = 0; foreach (var t in throwers) sum += t.weight;
        float r = UnityEngine.Random.value * sum;
        foreach (var t in throwers) if ((r -= t.weight) <= 0) return t;
        return throwers[throwers.Length - 1];
    }
}
