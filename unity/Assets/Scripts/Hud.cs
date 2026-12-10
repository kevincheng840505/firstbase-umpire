using System;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

public class Hud : MonoBehaviour
{
    public TMP_FontAsset font;
    public TMP_Text score, count, acc, prompt, timer, pill, bigCall, diff, main, pts, countdown, rank, sumScore, sumStats, best, replay, official;
    public PressButton safe, outb, next, again, start;
    GameObject title, summary, banner, calls, after; RectTransform timerBar; Image pillImg; Image[] pips, sumPips; CanvasScaler scaler; Sprite round;

    static readonly Color Dark = new Color(0.03f, 0.06f, 0.08f, 0.78f), Green = new Color(0.12f, 0.62f, 0.36f), Red = new Color(0.82f, 0.22f, 0.2f), Gold = new Color(1f, 0.78f, 0.3f), Grey = new Color(0.45f, 0.5f, 0.55f);
    static readonly Vector2 Mid = Vector2.one * 0.5f, TopC = new Vector2(0.5f, 1), BotC = new Vector2(0.5f, 0);

    public void Build(int plays)
    {
        round = RoundSprite();
        var cv = gameObject.AddComponent<Canvas>(); cv.renderMode = RenderMode.ScreenSpaceOverlay;
        scaler = gameObject.AddComponent<CanvasScaler>(); scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize; scaler.matchWidthOrHeight = 0.5f;
        gameObject.AddComponent<GraphicRaycaster>();
        var root = transform;

        // top stats
        var top = Panel(root, "Top", TopC, new Vector2(0, -12), new Vector2(560, 74), Dark);
        score = Stat(top, "分數", -180); count = Stat(top, "球數", 0); acc = Stat(top, "正確率", 180);
        pips = MakePips(Rect(root, "Pips", TopC, new Vector2(0, -96), new Vector2(plays * 26, 16)), plays);
        replay = Text(root, "", 26, TopC, new Vector2(0, -122), new Vector2(680, 40), Gold);

        // the call
        var cr = Rect(root, "Calls", BotC, new Vector2(0, 20), new Vector2(660, 190)); calls = cr.gameObject;
        var strip = Panel(cr, "Strip", TopC, Vector2.zero, new Vector2(660, 56), Dark);
        prompt = Text(strip, "", 28, new Vector2(0, 1), new Vector2(18, -3), new Vector2(420, 40), Color.white); prompt.alignment = TextAlignmentOptions.Left;
        timer = Text(strip, "", 28, new Vector2(1, 1), new Vector2(-18, -3), new Vector2(180, 40), Gold); timer.alignment = TextAlignmentOptions.Right;
        timerBar = Panel(strip, "Fill", new Vector2(0, 0), new Vector2(10, 5), new Vector2(640, 6), Gold);
        safe = Button(cr, "SAFE", "安全上壘", BotC, new Vector2(-167, 0), new Vector2(326, 124), Green);
        outb = Button(cr, "OUT", "出局", BotC, new Vector2(167, 0), new Vector2(326, 124), Red);

        // after a call
        var ar = Panel(root, "After", BotC, new Vector2(0, 20), new Vector2(660, 124), Dark); after = ar.gameObject;
        official = Text(ar, "", 30, new Vector2(0, 0.5f), new Vector2(28, 0), new Vector2(360, 100), Color.white); official.alignment = TextAlignmentOptions.Left;
        next = Button(ar, "下一球", null, new Vector2(1, 0.5f), new Vector2(-20, 0), new Vector2(230, 88), new Color(0.16f, 0.42f, 0.75f));

        // verdict banner
        var b = Panel(root, "Banner", Mid, new Vector2(0, 70), new Vector2(620, 210), Dark); banner = b.gameObject;
        var pb = Panel(b, "Pill", new Vector2(0, 1), new Vector2(24, -20), new Vector2(110, 44), Green); pillImg = pb.GetComponent<Image>();
        pill = Text(pb, "", 26, Mid, Vector2.zero, new Vector2(110, 44), Color.white);
        bigCall = Text(b, "", 44, new Vector2(0, 1), new Vector2(150, -14), new Vector2(160, 56), Color.white); bigCall.alignment = TextAlignmentOptions.Left;
        diff = Text(b, "", 26, Vector2.one, new Vector2(-24, -20), new Vector2(300, 44), Gold); diff.alignment = TextAlignmentOptions.Right;
        main = Text(b, "", 50, Mid, new Vector2(0, -8), new Vector2(600, 70), Color.white);
        pts = Text(b, "", 27, BotC, new Vector2(0, 18), new Vector2(600, 44), Gold);

        countdown = Text(root, "", 84, Mid, new Vector2(0, 60), new Vector2(600, 120), Color.white);

        var tr = Overlay(root, "Title"); title = tr.gameObject;
        Text(tr, "SAFE or OUT", 92, Mid, new Vector2(0, 170), new Vector2(700, 110), Color.white);
        Text(tr, "一壘審挑戰", 44, Mid, new Vector2(0, 95), new Vector2(700, 60), Gold);
        Text(tr, "球先進手套，還是腳先踩到壘包？\n聽聲音、看腳步，10 球定勝負。", 30, Mid, new Vector2(0, 10), new Vector2(680, 100), Color.white);
        start = Button(tr, "開始挑戰", null, Mid, new Vector2(0, -105), new Vector2(330, 96), Red);
        best = Text(tr, "", 26, Mid, new Vector2(0, -185), new Vector2(600, 40), Gold);
        Text(tr, "鍵盤：← / A = SAFE　→ / L = OUT　空白鍵 = 下一球", 22, BotC, new Vector2(0, 50), new Vector2(700, 40), new Color(1, 1, 1, 0.75f));
        Text(tr, "球員：Microsoft Rocketbox (MIT)　頭盔：\"Baseball Helmet\" by Microsoft, CC BY 4.0", 15, BotC, new Vector2(0, 20), new Vector2(700, 30), new Color(1, 1, 1, 0.6f));

        var sr = Overlay(root, "Summary"); summary = sr.gameObject;
        rank = Text(sr, "", 58, Mid, new Vector2(0, 200), new Vector2(700, 80), Gold);
        sumScore = Text(sr, "", 96, Mid, new Vector2(0, 105), new Vector2(700, 110), Color.white);
        sumPips = MakePips(Rect(sr, "Grid", Mid, new Vector2(0, 25), new Vector2(plays * 26, 16)), plays);
        sumStats = Text(sr, "", 30, Mid, new Vector2(0, -45), new Vector2(700, 90), Color.white);
        again = Button(sr, "再挑戰一次", null, Mid, new Vector2(0, -155), new Vector2(330, 96), Red);

        Show(title: true);
    }

    void Update()
    {
        if (scaler) scaler.referenceResolution = Screen.width >= Screen.height ? new Vector2(1280, 720) : new Vector2(720, 1280);
    }

    public void Show(bool title = false, bool summary = false, bool calls = false, bool after = false, bool banner = false, bool replay = false)
    {
        this.title.SetActive(title); this.summary.SetActive(summary); this.calls.SetActive(calls);
        this.after.SetActive(after); this.banner.SetActive(banner); this.replay.gameObject.SetActive(replay);
    }
    public void Buttons(bool on) { safe.Interactable = outb.Interactable = on; }
    public void Timer(float frac, string txt)
    {
        timerBar.gameObject.SetActive(frac > 0.02f);
        timerBar.sizeDelta = new Vector2(640 * Mathf.Clamp01(frac), 6);
        if (timer.text != txt) timer.text = txt;
    }
    public void Banner(bool ok, string pillTxt, string call, string diffTxt, string mainTxt, string ptsTxt)
    {
        pillImg.color = ok ? Green : Red; pill.text = pillTxt; bigCall.text = call; bigCall.color = call == "OUT" ? Red : Green;
        diff.text = diffTxt; main.text = mainTxt; pts.text = ptsTxt;
    }
    /// <summary>1 = right, 2 = wrong, 3 = timed out, 4 = current, 0 = to come</summary>
    public void Pips(int[] st)
    {
        for (int i = 0; i < pips.Length; i++)
        {
            int s = i < st.Length ? st[i] : 0;
            pips[i].color = sumPips[i].color = s == 1 ? Green : s == 2 ? Red : s == 3 ? Grey : s == 4 ? Gold : new Color(1, 1, 1, 0.3f);
        }
    }

    /* ---- small builders ---- */
    static RectTransform Rect(Transform p, string n, Vector2 anchor, Vector2 pos, Vector2 size)
    {
        var r = new GameObject(n, typeof(RectTransform)).GetComponent<RectTransform>(); r.SetParent(p, false);
        r.anchorMin = r.anchorMax = r.pivot = anchor; r.anchoredPosition = pos; r.sizeDelta = size; return r;
    }
    RectTransform Panel(Transform p, string n, Vector2 anchor, Vector2 pos, Vector2 size, Color c)
    {
        var r = Rect(p, n, anchor, pos, size); var i = r.gameObject.AddComponent<Image>();
        i.sprite = round; i.type = Image.Type.Sliced; i.color = c; i.raycastTarget = false; i.pixelsPerUnitMultiplier = size.y < 20 ? 4 : 1;
        return r;
    }
    TMP_Text Text(Transform p, string s, float size, Vector2 anchor, Vector2 pos, Vector2 box, Color c)
    {
        var t = Rect(p, "Text", anchor, pos, box).gameObject.AddComponent<TextMeshProUGUI>();
        t.font = font; t.text = s; t.fontSize = size; t.color = c; t.alignment = TextAlignmentOptions.Center; t.raycastTarget = false; return t;
    }
    TMP_Text Stat(Transform p, string label, float x)
    {
        Text(p, label, 18, TopC, new Vector2(x, -6), new Vector2(170, 24), new Color(1, 1, 1, 0.7f));
        return Text(p, "0", 34, BotC, new Vector2(x, 4), new Vector2(170, 42), Color.white);
    }
    PressButton Button(Transform p, string label, string sub, Vector2 anchor, Vector2 pos, Vector2 size, Color c)
    {
        var r = Panel(p, label, anchor, pos, size, c); r.GetComponent<Image>().raycastTarget = true;
        var b = r.gameObject.AddComponent<PressButton>(); b.group = r.gameObject.AddComponent<CanvasGroup>();
        Text(r, label, sub != null ? 52 : 36, Mid, new Vector2(0, sub != null ? 14 : 0), size, Color.white);
        if (sub != null) Text(r, sub, 22, BotC, new Vector2(0, 10), new Vector2(size.x, 30), new Color(1, 1, 1, 0.9f));
        return b;
    }
    RectTransform Overlay(Transform p, string n)
    {
        var r = Rect(p, n, Mid, Vector2.zero, Vector2.zero); r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one;
        var i = r.gameObject.AddComponent<Image>(); i.color = new Color(0.02f, 0.04f, 0.06f, 0.5f); i.raycastTarget = false; return r;
    }
    Image[] MakePips(RectTransform r, int n)
    {
        var a = new Image[n];
        for (int i = 0; i < n; i++) a[i] = Panel(r, "p", new Vector2(0, 0.5f), new Vector2(i * 26 + 5, 0), new Vector2(16, 16), Color.white).GetComponent<Image>();
        return a;
    }
    static Sprite RoundSprite()
    {
        const int n = 64; const float rad = 18; var t = new Texture2D(n, n, TextureFormat.RGBA32, false); var px = new Color32[n * n];
        for (int y = 0; y < n; y++)
            for (int x = 0; x < n; x++)
            {
                float dx = Mathf.Max(0, Mathf.Max(rad - x - 0.5f, x + 0.5f - (n - rad))), dy = Mathf.Max(0, Mathf.Max(rad - y - 0.5f, y + 0.5f - (n - rad)));
                px[y * n + x] = new Color32(255, 255, 255, (byte)(255 * Mathf.Clamp01(rad - Mathf.Sqrt(dx * dx + dy * dy) + 0.5f)));
            }
        t.SetPixels32(px); t.Apply();
        return Sprite.Create(t, new UnityEngine.Rect(0, 0, n, n), Vector2.one * 0.5f, 100, 0, SpriteMeshType.FullRect, Vector4.one * 20);
    }
}
