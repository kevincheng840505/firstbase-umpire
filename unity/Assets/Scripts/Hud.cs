using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

/// <summary>The interface of the web version (src/template.html + style.css), rebuilt in uGUI. Sizes are CSS pixels.
/// Portrait: header, 3D stage, call panel. Landscape: the 3D stage fills the screen and the same parts float on it.</summary>
public class Hud : MonoBehaviour
{
    public TMP_FontAsset regular, bold, black;
    [NonSerialized] public PressButton safe, outb, next, again, start, sound, help, helpClose, replayBtn, skip, share;
    [NonSerialized] public TMP_Text score, count, acc, prompt, timer, best, official, officialYou, replayDelta, nextText, smRank, smScore, smAcc, smRt, smBest;
    public bool Portrait { get; private set; }

    static Color C(int h, float a = 1) => new Color((h >> 16 & 255) / 255f, (h >> 8 & 255) / 255f, (h & 255) / 255f, a);
    static readonly Color Ink = C(0x0d1418), Ink2 = C(0x152027), Ink3 = C(0x1e2c34), Line = C(0x2a3b45), Txt = C(0xe9efe9), Dim = C(0x8ea3ad), Safe = C(0x2fd27a), SafeD = C(0x1c7a49), Out = C(0xff4b3e), OutD = C(0x8a2a24), Amber = C(0xffc94a), AmberD = C(0xb98a1e), Dark = C(0x111111), Pink = C(0xff8a80), Grey = C(0x56636a);

    CanvasScaler scaler; Sprite round, ring, soft, fade; float dpr = 1, baseBanner = 1, countTarget, bannerT, toastUntil; int lw, lh;
    TMP_Text keys; RectTransform top, stats, stage, below, panel, calls, after, timerBar, title, summary, modal, bannerPop, newRec; Image topBg, panelBg, offBar, pillImg, bnBorder, bnGlow, soundWaves; Image[] pips, grid; TMP_Text[] gridText;
    CanvasGroup bannerGroup, countGroup, toastGroup; TMP_Text count1, count2, pill, bnCall, bnDelta, bnMain, bnMain2, bnPts, toastText; GameObject replayTag, soundCross; bool showCalls, showAfter, bannerOn;
    readonly RectTransform[] inset = new RectTransform[2]; readonly TMP_Text[] insetLabel = new TMP_Text[2], insetHit = new TMP_Text[2];

    const TextAlignmentOptions L = TextAlignmentOptions.Left, M = TextAlignmentOptions.Center, Rt = TextAlignmentOptions.Right;

    /* ---------------- builders ---------------- */
    static RectTransform R(Transform p, string n, Vector2 min, Vector2 max, Vector2 pivot, Vector2 pos, Vector2 size)
    {
        var r = new GameObject(n, typeof(RectTransform)).GetComponent<RectTransform>(); r.SetParent(p, false);
        r.anchorMin = min; r.anchorMax = max; r.pivot = pivot; r.anchoredPosition = pos; r.sizeDelta = size; return r;
    }
    /// <summary>Box at distance (x, y) inwards from the anchored corner or edge (ax, ay).</summary>
    static RectTransform Box(Transform p, string n, float ax, float ay, float x, float y, float w, float h)
    {
        var a = new Vector2(ax, ay); return R(p, n, a, a, a, new Vector2(ax > 0.9f ? -x : x, ay > 0.9f ? -y : y), new Vector2(w, h));
    }
    /// <summary>Full-width strip, y below the top edge.</summary>
    static RectTransform Strip(Transform p, string n, float side, float y, float h) => R(p, n, new Vector2(0, 1), Vector2.one, new Vector2(0.5f, 1), new Vector2(0, -y), new Vector2(-2 * side, h));
    static RectTransform Fill(Transform p, string n, float grow = 0) => R(p, n, Vector2.zero, Vector2.one, Vector2.one * 0.5f, Vector2.zero, Vector2.one * 2 * grow);
    Image Img(RectTransform r, Color c, float radius = 0, Sprite s = null)
    {
        var i = r.gameObject.AddComponent<Image>(); i.color = c; i.raycastTarget = false;
        if (radius > 0) { i.sprite = s ? s : round; i.type = Image.Type.Sliced; i.pixelsPerUnitMultiplier = 32 / radius; }
        return i;
    }
    Image Icon(Transform p, float x, Color c, Func<float, float, float> f)
    {
        var i = Img(Box(p, "Icon", 0.5f, 0.5f, x, 0, 16, 16), c); i.sprite = Tex(64, 64, 0, (u, v) => W(f(u / 4, v / 4))); return i;
    }
    TMP_Text T(RectTransform r, string s, float size, TMP_FontAsset f, Color c, TextAlignmentOptions al = M, float spacing = 0, bool italic = false)
    {
        var t = r.gameObject.AddComponent<TextMeshProUGUI>(); t.font = f; t.fontSize = size; t.color = c; t.alignment = al; t.raycastTarget = false;
        t.characterSpacing = size > 0 ? spacing / size * 100 : 0; t.textWrappingMode = TextWrappingModes.NoWrap; if (italic) t.fontStyle = FontStyles.Italic; t.text = s; return t;
    }
    PressButton Btn(RectTransform r, Color face, Color edge, float radius, string label, float size, TMP_FontAsset f, Color txt, bool italic = false)
    {
        Image ei = edge.a > 0 ? Img(R(r, "Edge", Vector2.zero, Vector2.one, Vector2.one * 0.5f, new Vector2(0, -4), Vector2.zero), edge, radius) : null;
        var hit = r.gameObject.AddComponent<Image>(); hit.color = Color.clear;
        var fr = Fill(r, "Face"); var b = r.gameObject.AddComponent<PressButton>(); b.face = fr; b.travel = ei ? 3 : 1; b.faceImage = Img(fr, face, radius); b.faceColor = face; b.edgeImage = ei;
        if (label != null) b.label = T(Fill(fr, "Label"), label, size, f, txt, M, 0, italic);
        return b;
    }
    PressButton Ghost(RectTransform r, string label) { Img(Fill(r, "Line", 1), Line, 7); return Btn(r, Ink3, Color.clear, 6, label, 14, bold, Txt); }
    RectTransform Overlay(string n) { var r = Fill(stage, n); Img(r, Color.white).sprite = fade; return r; }

    static Sprite Tex(int w, int h, float border, Func<float, float, Color> f)
    {
        var t = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp }; var px = new Color[w * h];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) px[y * w + x] = f(x + 0.5f, y + 0.5f);
        t.SetPixels(px); t.Apply(); return Sprite.Create(t, new Rect(0, 0, w, h), Vector2.one * 0.5f, 100, 0, SpriteMeshType.FullRect, Vector4.one * border);
    }
    static Color W(float a) => new Color(1, 1, 1, Mathf.Clamp01(a));
    /// <summary>Distance from the corner circle's centre (0 outside the corner squares).</summary>
    static float Corner(float x, float y, float n, float r) => new Vector2(Mathf.Max(0, Mathf.Max(r - x, x - n + r)), Mathf.Max(0, Mathf.Max(r - y, y - n + r))).magnitude;
    static Color Off(Color c) { float g = c.r * 0.3f + c.g * 0.59f + c.b * 0.11f; return new Color(Mathf.Lerp(g, c.r, 0.25f) * 0.45f, Mathf.Lerp(g, c.g, 0.25f) * 0.45f, Mathf.Lerp(g, c.b, 0.25f) * 0.45f); }

    public void Build(int plays)
    {
        round = Tex(68, 68, 32, (x, y) => W(32.5f - Corner(x, y, 68, 32)));
        ring = Tex(68, 68, 32, (x, y) => { float d = Corner(x, y, 68, 32); return W(Mathf.Min(32.5f - d, d - 21.5f)); });
        soft = Tex(132, 132, 64, (x, y) => { float k = Mathf.Clamp01(1 - Corner(x, y, 132, 64) / 64); return W(k * k * (3 - 2 * k)); });
        fade = Tex(4, 64, 0, (x, y) => C(0x050a0c, Mathf.Lerp(0.85f, 0.35f, y / 64)));

        gameObject.AddComponent<Canvas>().renderMode = RenderMode.ScreenSpaceOverlay;
        scaler = gameObject.AddComponent<CanvasScaler>(); scaler.uiScaleMode = CanvasScaler.ScaleMode.ConstantPixelSize; gameObject.AddComponent<GraphicRaycaster>();

        stage = Fill(transform, "Stage"); BuildStage(plays); BuildTop(); BuildPanel(plays); BuildHelp();

        var tr = Box(transform, "Toast", 0.5f, 0, 0, 120, 160, 34); toastGroup = tr.gameObject.AddComponent<CanvasGroup>(); toastGroup.alpha = 0; toastGroup.blocksRaycasts = false;
        Img(Fill(tr, "Bg"), new Color(0, 0, 0, 0.8f), 17); toastText = T(Fill(tr, "Text"), "", 13, regular, Txt);
        Show(title: true);
    }

    void BuildTop()
    {
        top = R(transform, "Top", new Vector2(0, 1), Vector2.one, new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 107)); topBg = Img(top, Ink);
        Img(R(top, "Line", Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 1)), Line);
        Img(Box(top, "Ball", 0, 1, 14, 15, 28, 28), Color.white).sprite = Tex(96, 96, 0, (x, y) =>
        {
            float u = x / 3, v = y / 3, d = new Vector2(u - 16, v - 16).magnitude, s = Mathf.Clamp01((v - 6) / 20), bow = 12 * s * (1 - s); var c = C(0xf4f1e8);
            if (v > 6 && v < 26 && Mathf.Min(Mathf.Abs(u - 8 - bow), Mathf.Abs(u - 24 + bow)) < 0.95f && Mathf.Repeat(v, 4.2f) < 2.1f) c = C(0xe0453a);
            c.a = Mathf.Clamp01((13 - d) * 3 + 0.5f); return c;
        });
        T(Box(top, "Logo", 0, 1, 50, 12, 180, 24), "SAFE <color=#ffc94a>or</color> OUT", 17, black, Txt, L, 0.5f, true);
        T(Box(top, "Logo2", 0, 1, 50, 34, 180, 14), "一壘審挑戰", 10, regular, Dim, L, 2);

        help = Btn(Box(top, "Help", 1, 1, 14, 13, 32, 32), Ink3, Color.clear, 16, "?", 14, bold, Txt);
        sound = Btn(Box(top, "Sound", 1, 1, 52, 13, 32, 32), Ink3, Color.clear, 16, null, 14, bold, Txt);
        Icon(sound.face, -1, Txt, (x, y) => x > 1 && x < 4.5f && Mathf.Abs(y - 8) < 2.4f || x >= 4.5f && x < 8.5f && Mathf.Abs(y - 8) < x - 2.1f ? 1 : 0);
        soundWaves = Icon(sound.face, -1, C(0x7fc4ff), (x, y) => { float dx = x - 8, dy = y - 8, d = Mathf.Sqrt(dx * dx + dy * dy); return dx > Mathf.Abs(dy) * 0.8f && (Mathf.Abs(d - 3) < 0.6f || Mathf.Abs(d - 5.5f) < 0.6f) ? 1 : 0; });
        soundCross = Icon(sound.face, -1, Out, (x, y) => { float dx = x - 12.5f, dy = y - 8; return Mathf.Abs(dx) < 3 && Mathf.Abs(Mathf.Abs(dx) - Mathf.Abs(dy)) < 0.9f ? 1 : 0; }).gameObject;

        stats = Strip(top, "Stats", 16, 57, 44);
        TMP_Text Stat(string label, float min, float max, TextAlignmentOptions al)
        {
            var col = R(stats, label, new Vector2(min, 0), new Vector2(max, 1), Vector2.one * 0.5f, Vector2.zero, Vector2.zero);
            T(R(col, "Label", new Vector2(0, 1), Vector2.one, new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 13)), label, 9, regular, Dim, al, 2);
            return T(R(col, "Value", Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 2), new Vector2(0, 28)), "0", 20, bold, Txt, al);
        }
        score = Stat("分數", 0, 0.394f, L); count = Stat("球數", 0.394f, 0.697f, M); acc = Stat("正確率", 0.697f, 1, Rt);
    }

    void BuildStage(int plays)
    {
        below = Fill(stage, "Below");   // the part of the stage under the header
        for (int i = 0; i < 2; i++)
        {
            var r = inset[i] = Box(below, i == 0 ? "InsetA" : "InsetB", 1, 1, 8, 8, 211, 152); Img(Fill(r, "Frame", 1), new Color(1, 1, 1, 0.85f), 6, ring).fillCenter = false;
            var l = Box(r, "Label", 0, 1, 6, 5, 60, 17); Img(Fill(l, "Bg"), new Color(0, 0, 0, 0.6f), 3); insetLabel[i] = T(Fill(l, "Text"), i == 0 ? "手套" : "跑者的腳", 10, bold, Color.white);
            var h = Box(r, "Hit", 0, 0, 6, 5, 64, 17); Img(Fill(h, "Bg"), Amber, 3); insetHit[i] = T(Fill(h, "Text"), "", 10, bold, Dark);
            r.gameObject.SetActive(false); h.gameObject.SetActive(false);
        }
        var tag = Box(below, "ReplayTag", 0, 1, 10, 10, 104, 46); replayTag = tag.gameObject; Img(tag, C(0x0a0f12, 0.78f), 3); Img(R(tag, "Bar", Vector2.zero, new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, new Vector2(3, 0)), Out);
        T(Box(tag, "A", 0, 1, 12, 6, 90, 14), "● 慢動作重播", 10, bold, Pink, L, 1); replayDelta = T(Box(tag, "B", 0, 1, 12, 23, 200, 18), "", 13, bold, Txt, L);
        skip = Btn(Box(below, "Skip", 1, 0, 10, 10, 56, 30), C(0x0a0f12, 0.8f), Color.clear, 4, "跳過 ›", 12, bold, Txt);

        var cr = Box(stage, "Countdown", 0.5f, 0.5f, 0, 0, 400, 80); countGroup = cr.gameObject.AddComponent<CanvasGroup>(); countGroup.alpha = 0; countGroup.blocksRaycasts = false;
        count2 = T(R(cr, "Shade", Vector2.zero, Vector2.one, Vector2.one * 0.5f, new Vector2(0, -3), Vector2.zero), "", 44, black, new Color(0, 0, 0, 0.55f), M, 0, true); count1 = T(Fill(cr, "Text"), "", 44, black, Color.white, M, 0, true);

        // the skewed verdict banner. A shear is a rotation, an uneven scale and a second rotation.
        bannerPop = R(stage, "Banner", new Vector2(0.5f, 0.56f), new Vector2(0.5f, 0.56f), Vector2.one * 0.5f, Vector2.zero, new Vector2(412, 112)); bannerGroup = bannerPop.gameObject.AddComponent<CanvasGroup>(); bannerGroup.alpha = 0; bannerGroup.blocksRaycasts = false;
        float k = Mathf.Tan(5 * Mathf.Deg2Rad) / 2, q = Mathf.Sqrt(1 + k * k), a2 = Mathf.Atan2(k, 1) * Mathf.Rad2Deg;
        var o = Box(bannerPop, "Shear", 0.5f, 0.5f, 0, 0, 0, 0); o.localEulerAngles = new Vector3(0, 0, (a2 + 90) / 2); o.localScale = new Vector3(q + k, q - k, 1);
        var b = Box(o, "Body", 0.5f, 0.5f, 0, 0, 412, 112); b.localEulerAngles = new Vector3(0, 0, (a2 - 90) / 2);
        Img(R(b, "Shadow", Vector2.zero, Vector2.one, Vector2.one * 0.5f, new Vector2(0, -10), Vector2.one * 70), new Color(0, 0, 0, 0.6f), 20, soft);
        bnGlow = Img(Fill(b, "Glow", 6), Amber, 12); bnBorder = Img(Fill(b, "Border"), Amber, 6);
        var bg = Fill(b, "Bg", -2).gameObject.AddComponent<RawImage>(); bg.raycastTarget = false; bg.texture = Tex(64, 4, 0, (x, y) => Color.Lerp(C(0x0f1c22), C(0x16323a), x / 64)).texture;
        var row = Box(b, "Row", 0.5f, 1, 0, 12, 380, 18); var pr = Box(row, "Pill", 0.5f, 0.5f, 0, 0, 38, 18); pillImg = Img(pr, Amber, 3); pill = T(Fill(pr, "T"), "", 11, bold, Dark);
        bnCall = T(Box(row, "Call", 0.5f, 0.5f, 0, 0, 46, 18), "", 13, black, Color.white, M, 0, true); bnDelta = T(Box(row, "Delta", 0, 0.5f, 0, 0, 200, 18), "", 11, regular, Dim, L);
        bnMain2 = T(Box(b, "MainShade", 0.5f, 0.5f, 0, -4, 400, 44), "", 30, black, new Color(0, 0, 0, 0.4f), M, 1); bnMain = T(Box(b, "Main", 0.5f, 0.5f, 0, -2, 400, 44), "", 30, black, Color.white, M, 1);
        bnPts = T(Box(b, "Pts", 0.5f, 0, 0, 8, 400, 30), "", 22, black, Amber);

        title = Overlay("Title"); var tc = Box(title, "Card", 0.5f, 0.5f, 0, 0, 440, 260);
        T(Box(tc, "Kicker", 0.5f, 1, 0, 6, 440, 14), "FIRST BASE UMPIRE CHALLENGE", 10, bold, Amber, M, 3);
        T(Box(tc, "H1Shade", 0.5f, 1, 0, 27, 440, 60), "SAFE <size=60%>or</size> OUT", 50, black, new Color(0, 0, 0, 0.4f), M, 0, true); T(Box(tc, "H1", 0.5f, 1, 0, 23, 440, 60), "SAFE <size=60%><color=#ffc94a>or</color></size> OUT", 50, black, Txt, M, 0, true);
        T(Box(tc, "Sub", 0.5f, 1, 0, 90, 440, 74), "你就是一壘審。\n球先進手套，還是腳先踩到壘包？\n聽聲音、看腳步，10 球定勝負。", 14, regular, C(0xcfdad5)).lineSpacing = 20;
        start = Btn(Box(tc, "Start", 0.5f, 1, 0, 182, 300, 54), Amber, AmberD, 8, "開始挑戰", 18, black, Dark);
        best = T(Box(tc, "Best", 0.5f, 1, 0, 252, 300, 18), "", 12, regular, Dim);

        summary = Overlay("Summary"); var sc = Box(summary, "Card", 0.5f, 0.5f, 0, 0, 440, 356);
        T(Box(sc, "Kicker", 0.5f, 1, 0, 0, 440, 14), "GAME SET", 10, bold, Amber, M, 3);
        smRank = T(Box(sc, "Rank", 0.5f, 1, 0, 18, 440, 36), "", 26, black, Txt); smScore = T(Box(sc, "Score", 0.5f, 1, 0, 54, 440, 58), "", 46, black, Amber);
        var g = Box(sc, "Grid", 0.5f, 1, 0, 122, plays * 27 - 5, 22); grid = new Image[plays]; gridText = new TMP_Text[plays];
        for (int i = 0; i < plays; i++) { var gr = Box(g, "g", 0, 1, i * 27, 0, 22, 22); grid[i] = Img(gr, Safe, 4); gridText[i] = T(Fill(gr, "t"), "", 11, bold, Txt); }
        TMP_Text Cell(string l, int i) { var c = Box(sc, l, 0.5f, 1, (i - 1) * 148, 154, 142, 52); Img(c, Ink2, 6); T(Box(c, "L", 0.5f, 1, 0, 8, 140, 14), l, 10, regular, Dim); return T(Box(c, "V", 0.5f, 0, 0, 7, 140, 22), "", 16, bold, Txt); }
        smAcc = Cell("正確率", 0); smRt = Cell("平均反應", 1); smBest = Cell("最佳紀錄", 2);
        newRec = Box(sc, "New", 0.5f, 1, 0, 214, 300, 22); T(Fill(newRec, "T"), "新紀錄！", 16, black, Amber); newRec.gameObject.AddComponent<CanvasGroup>();
        again = Btn(Box(sc, "Again", 0.5f, 1, 0, 246, 300, 54), Amber, AmberD, 8, "再挑戰一次", 18, black, Dark);
        share = Ghost(Box(sc, "Share", 0.5f, 1, 0, 314, 300, 42), "分享成績");
    }

    void BuildPanel(int plays)
    {
        panel = R(transform, "Panel", Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 157)); panelBg = Img(panel, Ink2, 10);
        prompt = T(Strip(panel, "Prompt", 14, 11, 18), "注意一壘", 13, bold, Txt, L); timer = T(Strip(panel, "Timer", 14, 11, 18), "", 13, bold, Dim, Rt);
        var tb = Strip(panel, "TimerBar", 14, 36, 4); Img(tb, Ink3, 2); timerBar = R(tb, "Fill", Vector2.zero, new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero); Img(timerBar, Amber, 2);

        calls = Strip(panel, "Calls", 14, 48, 64);
        PressButton Call(string l, string s, float min, float max, float x0, float x1, Color c, Color e, Color t)
        {
            var r = R(calls, l, new Vector2(min, 0), new Vector2(max, 1), Vector2.one * 0.5f, Vector2.zero, Vector2.zero); r.offsetMin = new Vector2(x0, 0); r.offsetMax = new Vector2(x1, 0);
            var b = Btn(r, c, e, 8, l, 26, black, t, true); b.label.rectTransform.anchoredPosition = new Vector2(0, 7); b.label.characterSpacing = 4;
            b.sub = T(Box(b.face, "Sub", 0.5f, 0, 0, 10, 150, 14), s, 10, black, t, M, 2);
            b.offColor = Off(c); b.edgeColor = e; b.edgeOff = Off(e); b.textColor = t; b.textOff = Off(t); return b;
        }
        safe = Call("SAFE", "安全上壘", 0, 0.5f, 0, -5, Safe, SafeD, C(0x06301a)); outb = Call("OUT", "出局", 0.5f, 1, 5, 0, Out, OutD, Color.white);

        after = Strip(panel, "After", 14, 48, 85); offBar = Img(Box(after, "Bar", 0, 1, 0, 0, 3, 34), Out);
        T(Box(after, "L", 0, 1, 11, 12, 60, 14), "正式判決", 10, regular, Dim, L); official = T(Box(after, "Call", 0, 1, 62, 1, 120, 32), "", 24, black, Out, L, 0, true);
        officialYou = T(Box(after, "You", 1, 1, 0, 10, 200, 18), "", 12, regular, Dim, Rt);
        replayBtn = Ghost(R(after, "Replay", Vector2.zero, new Vector2(0.325f, 0), Vector2.zero, Vector2.zero, new Vector2(0, 42)), "重播"); replayBtn.label.rectTransform.anchoredPosition = new Vector2(8, 0);
        Icon(replayBtn.face, -20, Txt, (x, y) => { float dx = x - 8, dy = y - 8, d = Mathf.Sqrt(dx * dx + dy * dy), a = Mathf.Atan2(dy, dx); bool arc = Mathf.Abs(d - 4.8f) < 0.8f && !(a > 0.1f && a < 1); bool tip = x > 9.6f && x < 14.4f && y > 7.4f && y < 11 && Mathf.Abs(x - 12.6f) < (y - 7.4f) * 0.75f; return arc || tip ? 1 : 0; });
        next = Btn(R(after, "Next", new Vector2(0.325f, 0), new Vector2(1, 0), new Vector2(1, 0), Vector2.zero, new Vector2(-10, 42)), Amber, Color.clear, 6, "下一球 →", 15, black, Dark); nextText = next.label;

        pips = new Image[plays]; var pr = Box(panel, "Pips", 0.5f, 0, 0, 31, plays * 20 - 4, 4);
        for (int i = 0; i < plays; i++) pips[i] = Img(Box(pr, "p", 0, 1, i * 20, 0, 16, 4), Ink3, 2);
        keys = T(R(panel, "Keys", Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 9), new Vector2(0, 14)), "鍵盤：← / A = SAFE　→ / L = OUT　空白鍵 = 下一球", 10, regular, C(0x5d727c));
    }

    void BuildHelp()
    {
        modal = Fill(transform, "Help"); Img(modal, new Color(0, 0, 0, 0.7f)).raycastTarget = true;
        var c = Box(modal, "Card", 0.5f, 0.5f, 0, 0, 380, 540); Img(Fill(c, "Line", 1), Line, 11); Img(Fill(c, "Bg"), Ink2, 10);
        T(Strip(c, "H", 20, 18, 30), "怎麼玩", 20, bold, Txt, L);
        string[] li = { "每局 10 球，每一球都是一壘上的「刺殺 vs. 上壘」。", "畫面停住後，你有 3 秒下判決：<color=#2fd27a>SAFE</color> 或 <color=#ff4b3e>OUT</color>。", "球比腳先到 → OUT；腳比球先到（或同時）→ SAFE。", "注意聽：「啪」是球進手套，「咚」是腳踩壘包。", "小心！一壘手的腳如果在接球前離開壘包，就算球先到也是 SAFE。", "你是站在場內的一壘審：擊球後會跑進內野站位。越後面的球，越看不到野手傳球，只能盯著壘包、聽聲音。", "漏接：球掉出手套 → SAFE。", "跳接：一壘手跳起來接，要等他的腳落回壘包才算數。", "觸殺：一壘手離壘接球，手套碰到跑者比跑者踩壘早 → OUT。", "差距越小、判得越快，分數越高；連續答對有連擊加分。" };
        string s = ""; for (int i = 0; i < li.Length; i++) s += (i > 0 ? "\n" : "") + $"{i + 1}.<indent=22>{li[i]}</indent>";
        var t = T(Strip(c, "List", 20, 54, 420), s, 14, regular, C(0xd5dfdb), TextAlignmentOptions.TopLeft); t.textWrappingMode = TextWrappingModes.Normal; t.lineSpacing = 8;
        var cr = T(R(c, "Credits", Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 82), new Vector2(-40, 34)), "球員模型：Microsoft Rocketbox（MIT）。打擊頭盔：\"Baseball Helmet\" by Microsoft，Sketchfab，CC BY 4.0。手套：\"Baseball Glove\" by Lead Black Tech，Sketchfab，CC BY 4.0（去除商標）。", 11, regular, new Color(Txt.r, Txt.g, Txt.b, 0.6f), TextAlignmentOptions.TopLeft); cr.textWrappingMode = TextWrappingModes.Normal;
        helpClose = Btn(Box(c, "Close", 0.5f, 0, 0, 20, 300, 52), Amber, AmberD, 8, "知道了", 18, black, Dark);
        modal.gameObject.SetActive(false);
    }

    /* ---------------- state ---------------- */
    public void Show(bool title = false, bool summary = false, bool calls = false, bool after = false, bool replay = false)
    {
        this.title.gameObject.SetActive(title); this.summary.gameObject.SetActive(summary);
        showCalls = calls; showAfter = after; this.calls.gameObject.SetActive(!after); this.after.gameObject.SetActive(after);
        replayTag.SetActive(replay); skip.gameObject.SetActive(replay); foreach (var i in inset) i.gameObject.SetActive(replay);
        if (title) Buttons(false);
        if (replay) ((RectTransform)replayTag.transform).sizeDelta = new Vector2(Mathf.Max(104, replayDelta.GetPreferredValues(replayDelta.text).x + 24), 46);
        Layout();
    }
    public void Buttons(bool on) { safe.Interactable = outb.Interactable = on; }
    public void Timer(float frac, string txt)
    {
        timerBar.anchorMax = new Vector2(Mathf.Clamp01(frac), 1); timerBar.gameObject.SetActive(frac > 0.005f); if (timer.text != txt) timer.text = txt;
    }
    public void Countdown(string s) { if (s != "") count1.text = count2.text = s; countTarget = s != "" ? 1 : 0; }
    public void Banner(bool ok, string pillTxt, string call, string delta, string main, string pts)
    {
        var c = ok ? Amber : Out; bnBorder.color = c; bnGlow.color = new Color(c.r, c.g, c.b, 0.14f); pillImg.color = c; pill.text = pillTxt; pill.color = ok ? Dark : Color.white;
        bnCall.text = call; bnDelta.text = delta; bnMain.text = bnMain2.text = main; bnPts.text = pts; bnPts.fontSize = ok ? 22 : 15; bnPts.color = ok ? Amber : Pink;
        float wc = bnCall.GetPreferredValues(call).x, wd = bnDelta.GetPreferredValues(delta).x, x = -(54 + wc + wd) / 2;   // centre the row
        pillImg.rectTransform.anchoredPosition = new Vector2(x + 19, 0); bnCall.rectTransform.anchoredPosition = new Vector2(x + 46 + wc / 2, 0); bnDelta.rectTransform.anchoredPosition = new Vector2(190 + x + 54 + wc, 0);
        bannerOn = true; bannerT = 0;
    }
    public void HideBanner() => bannerOn = false;
    public void Official(string call, string you) { official.text = call; officialYou.text = you; official.color = offBar.color = call == "SAFE" ? Safe : Out; }
    public void InsetLabel(string s) { insetLabel[0].text = s; ClearHits(); }
    public void ClearHits() { foreach (var h in insetHit) h.transform.parent.gameObject.SetActive(false); }
    public void Hit(int i, string s) { var p = (RectTransform)insetHit[i].transform.parent; insetHit[i].text = s; p.gameObject.SetActive(true); p.sizeDelta = new Vector2(insetHit[i].GetPreferredValues(s).x + 12, 17); }
    public void Chosen(PressButton b) { safe.Chosen(b == safe, ring); outb.Chosen(b == outb, ring); }
    public void SoundIcon(bool on) { soundWaves.gameObject.SetActive(on); soundCross.SetActive(!on); }
    public void Help(bool on) => modal.gameObject.SetActive(on);
    public void Toast(string s) { toastText.text = s; toastUntil = Time.unscaledTime + 1.6f; }
    public void NewRecord(bool on) => newRec.gameObject.SetActive(on);
    static Color Mark(int s, Color none) => s == 1 ? Safe : s == 2 ? Out : s == 3 ? Grey : s == 4 ? Color.white : none;
    /// <summary>1 = right, 2 = wrong, 3 = timed out, 4 = current, 0 = to come</summary>
    public void Pips(int[] st) { for (int i = 0; i < pips.Length; i++) pips[i].color = Mark(st[i], Ink3); }
    public void Grid(int i, int st, string letter) { grid[i].color = Mark(st, Grey); gridText[i].text = letter; }

    /* ---------------- layout ---------------- */
#if UNITY_WEBGL && !UNITY_EDITOR
    [System.Runtime.InteropServices.DllImport("__Internal")] static extern float UmpDpr();
#endif
    void Layout()
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        dpr = Mathf.Max(0.1f, UmpDpr());
#endif
        float w = Screen.width, h = Screen.height, ph = showAfter ? 178 : 157; Portrait = w < h;
        float k = scaler.scaleFactor = Portrait ? w / Mathf.Clamp(w / dpr, 320, 480) : Mathf.Max(Mathf.Min(h / 640, w / 900), 0.8f * dpr);
        topBg.color = Portrait ? Ink : C(0x0d1418, 0.8f); top.sizeDelta = new Vector2(0, Portrait ? 107 : 60);
        stats.anchorMin = new Vector2(Portrait ? 0 : 0.5f, 1); stats.anchorMax = new Vector2(Portrait ? 1 : 0.5f, 1); stats.anchoredPosition = new Vector2(0, Portrait ? -57 : -8); stats.sizeDelta = new Vector2(Portrait ? -32 : 380, 44);
        stage.offsetMin = new Vector2(0, Portrait ? ph : 0); stage.offsetMax = new Vector2(0, Portrait ? -107 : 0); below.offsetMax = new Vector2(0, Portrait ? 0 : -60);
        keys.enabled = !Portrait;
        panel.gameObject.SetActive(Portrait || showCalls || showAfter);
        panel.anchorMin = new Vector2(Portrait ? 0 : 0.5f, 0); panel.anchorMax = new Vector2(Portrait ? 1 : 0.5f, 0); panel.anchoredPosition = new Vector2(0, Portrait ? 0 : 14); panel.sizeDelta = new Vector2(Portrait ? 0 : 480, ph);
        panelBg.color = Portrait ? Ink2 : C(0x152027, 0.975f); panelBg.pixelsPerUnitMultiplier = Portrait ? 1000 : 3.2f;
        float sw = w / k, iw = Portrait ? Mathf.Min(sw * 0.44f, 220) : 230, ih = Mathf.Round(iw * 0.72f);
        for (int i = 0; i < 2; i++) { inset[i].sizeDelta = new Vector2(iw, ih); inset[i].anchoredPosition = new Vector2(-8, -8 - i * (ih + 8)); }
        float fit = Mathf.Min(1, sw / 460); title.GetChild(0).localScale = Vector3.one * (Portrait ? fit : 1.25f); summary.GetChild(0).localScale = Vector3.one * (Portrait ? fit : 1.2f);
        bannerPop.anchorMin = bannerPop.anchorMax = new Vector2(0.5f, Portrait ? 0.56f : 0.58f); baseBanner = Portrait ? Mathf.Min(1, sw * 0.86f / 412) : 1.15f;
        modal.GetChild(0).localScale = Vector3.one * Mathf.Min(1, Mathf.Min(sw / 400, h / k / 560));
    }
    static Rect Norm(RectTransform r)
    {
        var c = new Vector3[4]; r.GetWorldCorners(c); float w = Screen.width, h = Screen.height; return Rect.MinMaxRect(c[0].x / w, c[0].y / h, c[2].x / w, c[2].y / h);
    }
    public Rect StageRect => Portrait ? Norm(stage) : new Rect(0, 0, 1, 1);
    public Rect InsetRect(int i) => Norm(inset[i]);

    void Update()
    {
        if (Screen.width != lw || Screen.height != lh) { lw = Screen.width; lh = Screen.height; Layout(); }
        float dt = Time.unscaledDeltaTime;
        countGroup.alpha = Mathf.MoveTowards(countGroup.alpha, countTarget, dt * 5);
        bannerGroup.alpha = Mathf.MoveTowards(bannerGroup.alpha, bannerOn ? 1 : 0, dt * 5);
        bannerT = Mathf.Min(1, bannerT + dt / 0.28f); float u = bannerT - 1, pop = 1 + 2.7f * u * u * u + 1.7f * u * u;   // overshoots, then settles
        bannerPop.localScale = Vector3.one * (baseBanner * Mathf.LerpUnclamped(0.6f, 1, bannerOn ? pop : 1));
        toastGroup.alpha = Mathf.MoveTowards(toastGroup.alpha, Time.unscaledTime < toastUntil ? 1 : 0, dt * 4);
        if (newRec.gameObject.activeInHierarchy) newRec.GetComponent<CanvasGroup>().alpha = 0.7f + 0.3f * Mathf.Cos(Time.unscaledTime * 2 * Mathf.PI);
    }
}
