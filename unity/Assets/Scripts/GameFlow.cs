using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;
using UnityEngine.InputSystem.UI;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

/// <summary>title → intro → live → decide → result → replay → … → summary</summary>
public class GameFlow : MonoBehaviour
{
    public Scenario scenario; public Camera cam; public PlayerRig[] players; public Transform ball; public TrailRenderer trail; public ParticleSystem dust; public Camera camA, camB; public TMPro.TMP_FontAsset fontRegular, fontBold, fontBlack;

    enum State { Title, Intro, Live, Decide, Result, Replay, Summary }
    struct Result { public bool correct, timeout; public float rt; public Call call; }

    State state = State.Title; PlayModel play; Hud hud; Sfx sfx;
    readonly Dictionary<string, PlayerRig> fig = new Dictionary<string, PlayerRig>(); readonly List<Result> results = new List<Result>();
    int score, streak, frames; bool pulledLeft = true, rPop, rThud; float simT, replayT, replayHold, titleAngle, fps = 60, slowFor;
    double stateAt, lastFrame, pressAt;

#if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")] static extern void UmpSpeak(string s);
    [DllImport("__Internal")] static extern void UmpStat(string s);
    [DllImport("__Internal")] static extern void UmpShare(string s);
#else
    static void UmpSpeak(string s) { }
    static void UmpStat(string s) { }
    static void UmpShare(string s) { }
#endif
    static double Now => Time.realtimeSinceStartupAsDouble;

    /// <summary>Sky/ground fill light. Set from code because the scene has no baked lighting data.</summary>
    public static void Ambient()
    {
        var sh = new SphericalHarmonicsL2(); sh.AddAmbientLight(new Color(0.36f, 0.39f, 0.42f));
        sh.AddDirectionalLight(Vector3.up, new Color(0.30f, 0.38f, 0.50f), 0.45f); sh.AddDirectionalLight(Vector3.down, new Color(0.34f, 0.27f, 0.17f), 0.3f);
        RenderSettings.ambientMode = AmbientMode.Custom; RenderSettings.ambientProbe = sh;
    }

    void Awake()
    {
        Ambient();
        Application.targetFrameRate = -1; QualitySettings.vSyncCount = 0;
        foreach (var p in players) fig[p.id] = p;
        sfx = gameObject.AddComponent<Sfx>();
        var es = new GameObject("EventSystem", typeof(EventSystem), typeof(InputSystemUIInputModule));
        es.GetComponent<InputSystemUIInputModule>().AssignDefaultActions();
        hud = new GameObject("HUD").AddComponent<Hud>(); hud.regular = fontRegular; hud.bold = fontBold; hud.black = fontBlack; hud.Build(scenario.plays);
        hud.start.onPress = StartGame; hud.again.onPress = StartGame; hud.next.onPress = hud.skip.onPress = NextPlay;
        hud.replayBtn.onPress = () => { if (state == State.Result || state == State.Replay) StartReplay(); };
        hud.help.onPress = () => hud.Help(true); hud.helpClose.onPress = () => hud.Help(false);
        hud.sound.onPress = () => Sound(!soundOn); hud.share.onPress = Share; Sound(PlayerPrefs.GetInt("fbu-sound", 1) == 1);
        hud.safe.onPress = () => Decide(Call.Safe); hud.outb.onPress = () => Decide(Call.Out);
        int b = PlayerPrefs.GetInt("fbu-best", 0); if (b > 0) hud.best.text = $"最佳紀錄 {b:N0} 分";
        InputSystem.onEvent += OnEvent;
        lastFrame = Now;
    }
    bool soundOn = true;
    void Sound(bool on) { soundOn = on; AudioListener.volume = on ? 1 : 0; hud.SoundIcon(on); PlayerPrefs.SetInt("fbu-sound", on ? 1 : 0); PlayerPrefs.Save(); }
    void Share() => UmpShare("\u26be SAFE or OUT 一壘審挑戰\n" + string.Concat(results.Select(r => r.correct ? "\U0001F7E9" : r.timeout ? "\u2b1c" : "\U0001F7E5")) + $"\n{hud.smRank.text}｜{score:N0} 分｜正確 {results.Count(r => r.correct)}/{scenario.plays}");
    public void Toast(string s) => hud.Toast(s);   // called from the page
    void OnDestroy() => InputSystem.onEvent -= OnEvent;
    // the moment the browser delivered the press, so reaction time does not include the frame it waited for
    void OnEvent(InputEventPtr e, InputDevice d) { if (d is Pointer || d is Keyboard) pressAt = e.time; }

    void Start() { play = New(0); Refresh(); }
    PlayModel New(int i) => new PlayModel(scenario, fig, ball, trail, dust, i, pulledLeft);

    void StartGame()
    {
        if (state != State.Title && state != State.Summary) return;
        sfx.StartCrowd(); results.Clear(); score = streak = 0; pulledLeft = true; NextPlayNow();
    }
    void NextPlay() { if (state == State.Result || state == State.Replay) NextPlayNow(); }
    void NextPlayNow()
    {
        sfx.CancelAll();
        if (results.Count >= scenario.plays) { Summary(); return; }
        play = New(results.Count); if (play.pulled) pulledLeft = false;
        Intro();
    }
    void Intro()
    {
        state = State.Intro; stateAt = Now; simT = play.tStart;
        hud.Show(calls: true); hud.Buttons(false); hud.Timer(0, ""); hud.prompt.text = "注意一壘…"; hud.Countdown($"第 {results.Count + 1} 球"); hud.HideBanner(); hud.Chosen(null);
        Refresh();
    }
    void BeginLive()
    {
        state = State.Live; stateAt = Now; hud.Countdown("");
        simT = play.tStart; Schedule();
    }
    void Schedule()
    {
        var p = play; float lead = -simT; void At(string n, float d) { if (d > 0) sfx.Play(n, d); }
        sfx.CancelAll();
        At("crack", lead + p.tHit); At("pitch", lead + p.tField); At("pop", lead + p.tB); At("thud", lead + p.tR);
        if (p.kind == PlayKind.Tag) At("tag", lead + p.tK);
        if (p.kind == PlayKind.Jump) At("step", lead + p.tK);
        if (p.kind == PlayKind.Drop) At("bounce", lead + p.tB + 0.42f);
    }

    void Decide(Call c)
    {
        if (state != State.Decide) return;
        double now = Now, at = now - pressAt >= 0 && now - pressAt < 0.25 ? pressAt : now;
        float rt = Mathf.Max(0, (float)(at - stateAt));
        var p = play; bool timeout = c == Call.None, ok = !timeout && c == p.call; int pts = 0;
        streak = ok ? streak + 1 : 0;
        if (ok)
        {
            float close = 1 - Mathf.Clamp01(Mathf.Abs(p.delta) / 0.22f), speed = Mathf.Clamp01(1 - rt / scenario.decideSeconds);
            pts = 300 + Mathf.RoundToInt(close * 800) + Mathf.RoundToInt(speed * 300) + (p.kind != PlayKind.Normal ? 300 : 0) + Mathf.Min(streak - 1, 5) * 80;
        }
        score += pts; results.Add(new Result { correct = ok, timeout = timeout, rt = rt, call = p.call });
        if (!timeout && soundOn) UmpSpeak(c == Call.Safe ? "Safe!" : "He's out!");
        sfx.Play(ok ? "good" : "bad", 0.15f);
        state = State.Result; stateAt = now;
        string call = p.call == Call.Safe ? "SAFE" : "OUT"; float ms = Mathf.Abs(p.delta) * 1000;
        string main = timeout ? "猶豫就輸了！"
            : !ok ? (p.pulled ? "腳離壘了！" : p.kind == PlayKind.Drop ? "球掉了！" : ms < 30 ? "差一點點…" : "誤判！")
            : p.pulled ? "眼尖！腳離壘" : p.kind == PlayKind.Drop ? "看到漏接了！" : ms < 25 ? "千鈞一髮！" : ms < 60 ? "毫釐之間！" : ms < 110 ? "看得一清二楚！" : "正確判決！";
        string sub = ok ? $"+{pts:N0} 分" + (streak > 1 ? $"　{streak} 連擊" : "")
            : p.pulled ? "一壘手接球前腳已離開壘包" : p.kind == PlayKind.Drop ? "一壘手沒接穩，跑者安全上壘"
            : p.kind == PlayKind.Tag ? "觸殺：看手套碰到跑者和腳踩壘哪個先" : p.kind == PlayKind.Jump ? "跳接：要等一壘手的腳落回壘包" : "下一球扳回來！";
        hud.Banner(ok, ok ? "正確" : timeout ? "超時" : "誤判", call, p.DiffText(), main, sub);
        hud.Chosen(timeout ? null : c == Call.Safe ? hud.safe : hud.outb);
        hud.Official(call, timeout ? "你沒有判決" : $"你判 {(c == Call.Safe ? "SAFE" : "OUT")}{(ok ? " ✓" : " ×")}");
        hud.nextText.text = results.Count >= scenario.plays ? "看成績 →" : "下一球 →"; hud.prompt.text = timeout ? "時間到！" : "判決結果"; hud.Timer(0, "");
        hud.Show(after: true);
        Refresh();
    }

    void StartReplay()
    {
        state = State.Replay; replayT = Mathf.Min(play.tK, play.tR, play.tB) - 0.85f; replayHold = 0; rPop = rThud = false;
        hud.HideBanner(); hud.replayDelta.text = play.DiffText() + (play.pulled ? "・腳離壘" : ""); hud.InsetLabel(play.kind == PlayKind.Jump ? "一壘手落地" : play.kind == PlayKind.Tag ? "觸殺" : "手套");
        hud.Show(after: true, replay: true);
    }

    void Summary()
    {
        state = State.Summary;
        int ok = results.Count(r => r.correct), best = PlayerPrefs.GetInt("fbu-best", 0); bool isNew = score > best;
        if (isNew) { PlayerPrefs.SetInt("fbu-best", score); PlayerPrefs.Save(); best = score; }
        var rts = results.Where(r => !r.timeout).Select(r => r.rt).ToList();
        hud.HideBanner(); hud.smRank.text = score >= 15000 ? "傳奇裁判" : score >= 12000 ? "職棒一軍裁判" : score >= 9000 ? "職棒二軍裁判" : score >= 6000 ? "業餘聯盟裁判" : score >= 3000 ? "社區球賽裁判" : "見習裁判";
        hud.smScore.text = score.ToString("N0"); hud.smAcc.text = ok * 100 / scenario.plays + "%"; hud.smRt.text = rts.Count > 0 ? rts.Average().ToString("0.00") + " 秒" : "—";
        hud.smBest.text = best.ToString("N0"); hud.NewRecord(isNew);
        for (int i = 0; i < results.Count; i++) hud.Grid(i, results[i].correct ? 1 : results[i].timeout ? 3 : 2, results[i].call == Call.Out ? "O" : "S");
        hud.Show(summary: true); Refresh();
    }

    void Refresh()
    {
        bool idle = state == State.Summary || state == State.Title, done = state == State.Result || state == State.Replay;
        hud.score.text = score.ToString("N0");
        hud.count.text = $"{Mathf.Min(results.Count + (state == State.Summary || done ? 0 : 1), scenario.plays):00}<size=11><color=#8ea3ad>/{scenario.plays}</color></size>";
        hud.acc.text = (results.Count > 0 ? results.Count(r => r.correct) * 100 / results.Count : 0) + "<size=11><color=#8ea3ad>%</color></size>";
        var st = new int[scenario.plays];
        for (int i = 0; i < st.Length; i++) st[i] = i < results.Count ? (results[i].correct ? 1 : results[i].timeout ? 3 : 2) : i == results.Count && !idle ? 4 : 0;
        hud.Pips(st);
    }

    void Update()
    {
        double now = Now; float gap = (float)(now - lastFrame), dt = Mathf.Min(0.1f, gap); lastFrame = now;
        // a hitch or a hidden tab pauses the play instead of skipping the moment the player has to see
        if (gap > 0.25f && (state == State.Live || state == State.Decide)) { stateAt += gap; if (state == State.Live) Schedule(); }
        Keys();
        switch (state)
        {
            case State.Title:
            case State.Summary:
                titleAngle += dt * 0.07f; float ang = titleAngle - 1.9f; var c = new Vector3(4, 0, 18);
                play.Tick(play.tStart);
                PlayModel.Set(cam, c + new Vector3(Mathf.Cos(ang) * 32, 11, Mathf.Sin(ang) * 32), c + Vector3.up, 50);
                break;
            case State.Intro:
                play.Tick(simT); play.LiveCam(cam, simT); if (now - stateAt > 0.9) BeginLive(); break;
            case State.Live:
                simT = play.tStart + (float)(now - stateAt);
                if (simT >= play.tFreeze) { simT = play.tFreeze; state = State.Decide; stateAt = now; hud.Buttons(true); hud.prompt.text = "你的判決是？"; }
                play.Tick(simT); play.LiveCam(cam, simT); break;
            case State.Decide:
                float left = scenario.decideSeconds - (float)(now - stateAt);
                hud.Timer(left / scenario.decideSeconds, Mathf.Max(0, left).ToString("0.0") + " 秒");
                if (left <= 0) Decide(Call.None); break;
            case State.Result:
                if (now - stateAt > 1.7) StartReplay(); break;
            case State.Replay:
                float a = Mathf.Min(play.tK, play.tR, play.tB), b = Mathf.Max(play.tK, play.tR);
                if (replayT < b + 0.55f)
                {
                    replayT += dt * (replayT > a - 0.12f && replayT < b + 0.12f ? 0.07f : 0.3f);
                    if (!rPop && replayT >= play.tK) { rPop = true; sfx.Play(play.kind == PlayKind.Tag ? "tag" : play.kind == PlayKind.Jump ? "step" : "pop"); hud.Hit(0, play.kind == PlayKind.Drop ? "漏接！" : Mark(play.tK <= play.tR)); }
                    if (!rThud && replayT >= play.tR) { rThud = true; sfx.Play("thud"); hud.Hit(1, Mark(play.tR < play.tK)); }
                }
                else if ((replayHold += dt) > 1.6f) { replayT = a - 0.85f; replayHold = 0; rPop = rThud = false; hud.ClearHits(); }
                play.Tick(replayT); play.ReplayCam(cam); play.InsetCams(camA, camB); break;
        }
        cam.rect = hud.StageRect; bool close = state == State.Replay;
        if (camA.enabled != close) camA.enabled = camB.enabled = close;
        if (close) { camA.rect = hud.InsetRect(0); camB.rect = hud.InsetRect(1); }
        Adapt(gap);
    }
    string Mark(bool first) => first ? "先到！" : $"晚 {Mathf.RoundToInt(Mathf.Abs(play.delta) * 1000)} ms";

    void Keys()
    {
        var k = Keyboard.current; if (k == null) return;
        if (state == State.Decide)
        {
            if (k.leftArrowKey.wasPressedThisFrame || k.aKey.wasPressedThisFrame) Decide(Call.Safe);
            else if (k.rightArrowKey.wasPressedThisFrame || k.lKey.wasPressedThisFrame) Decide(Call.Out);
        }
        else if (k.spaceKey.wasPressedThisFrame || k.enterKey.wasPressedThisFrame)
        {
            if (state == State.Title || state == State.Summary) StartGame(); else NextPlay();
        }
    }

    // lower the 3D resolution in steps when the GPU cannot hold the frame rate (the UI stays sharp)
    void Adapt(float dt)
    {
        if (dt < 0.5f) fps = Mathf.Lerp(fps, 1f / Mathf.Max(dt, 0.001f), 0.05f);
        var rp = GraphicsSettings.currentRenderPipeline as UniversalRenderPipelineAsset;
        slowFor = fps < 52 ? slowFor + dt : 0;
        if (rp && slowFor > 2 && rp.renderScale > 0.65f) { rp.renderScale = Mathf.Max(0.6f, rp.renderScale - 0.1f); slowFor = 0; fps = 60; }
        if (++frames % 30 == 1) UmpStat($"{state} fps={fps:0.0} scale={(rp ? rp.renderScale : 0):0.00}");
    }
}
