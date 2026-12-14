using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using TMPro;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.TextCore.LowLevel;

/// <summary>Builds everything that is derived from the source models: textures, materials, players, scene and the Web player.
/// Menu "Umpire", or: Unity -batchmode -executeMethod ProjectBuilder.SetupAll / BuildWeb</summary>
public static class ProjectBuilder
{
    const string Gen = "Assets/Generated/", Models = "Assets/Models/", Tex = "Assets/Textures/", ScenePath = "Assets/Scenes/FirstBase.unity";

    [MenuItem("Umpire/1. Rebuild scene")]
    public static void SetupAll()
    {
        Directory.CreateDirectory(Gen); Directory.CreateDirectory("Assets/Scenes"); mats.Clear();
        ConfigureProject();
        MakeTextures(); KitTextures();
        var fonts = new[] { MakeFont("Regular", 4), MakeFont("Bold", 6), MakeFont("Black", 7) }; AssetDatabase.DeleteAsset(Gen + "GameFont.asset");
        var sc = MakeScenario();
        MakeScene(sc, fonts);
        AssetDatabase.SaveAssets();
        Debug.Log("UMP setup done");
    }

    /* ---------------- project, quality, URP ---------------- */
    static void Set(SerializedObject so, string p, object v)
    {
        var s = so.FindProperty(p); if (s == null) { Debug.LogWarning("UMP no property " + p); return; }
        switch (v) { case bool b: if (s.propertyType == SerializedPropertyType.Boolean) s.boolValue = b; else s.intValue = b ? 1 : 0; break; case int i: s.intValue = i; break; case float f: s.floatValue = f; break; }
    }
    static void ConfigureProject()
    {
        PlayerSettings.colorSpace = ColorSpace.Linear;
        PlayerSettings.productName = "一壘審挑戰"; PlayerSettings.companyName = "firstbase-umpire";
        PlayerSettings.runInBackground = false;
        var ps = new SerializedObject(AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset")[0]);
        Set(ps, "activeInputHandler", 1); ps.ApplyModifiedPropertiesWithoutUndo();

        var rp = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>("Assets/Settings/Mobile_RPAsset.asset");
        var so = new SerializedObject(rp);
        Set(so, "m_RenderScale", 1f); Set(so, "m_MSAA", 2); Set(so, "m_SupportsHDR", true); Set(so, "m_RequireDepthTexture", false); Set(so, "m_RequireOpaqueTexture", false);
        Set(so, "m_MainLightRenderingMode", 1); Set(so, "m_MainLightShadowsSupported", true); Set(so, "m_MainLightShadowmapResolution", 2048);
        Set(so, "m_AdditionalLightsRenderingMode", 0); Set(so, "m_AdditionalLightShadowsSupported", false);
        Set(so, "m_ShadowDistance", 45f); Set(so, "m_ShadowCascadeCount", 2); Set(so, "m_Cascade2Split", 0.3f); Set(so, "m_SoftShadowsSupported", true); Set(so, "m_SoftShadowQuality", 1);
        Set(so, "m_ShadowDepthBias", 0.6f); Set(so, "m_ShadowNormalBias", 0.4f);
        so.ApplyModifiedPropertiesWithoutUndo(); EditorUtility.SetDirty(rp);
        GraphicsSettings.defaultRenderPipeline = rp;
        QualitySettings.SetQualityLevel(0, true); QualitySettings.renderPipeline = rp; QualitySettings.skinWeights = SkinWeights.FourBones; QualitySettings.anisotropicFiltering = AnisotropicFiltering.ForceEnable;
    }

    /* ---------------- textures ---------------- */
    static float Sm(float a, float b, float x) { x = Mathf.Clamp01((x - a) / (b - a)); return x * x * (3 - 2 * x); }
    static float Fbm(float x, float y, int oct) { float s = 0, a = 0.5f; for (int i = 0; i < oct; i++) { s += a * (Mathf.PerlinNoise(x + 37.1f * i, y + 11.7f * i) - 0.5f) * 2; x *= 2.03f; y *= 2.03f; a *= 0.5f; } return s; }
    static Color Hex(int h) => new Color((h >> 16 & 255) / 255f, (h >> 8 & 255) / 255f, (h & 255) / 255f);
    static float Seg(Vector2 p, Vector2 a, Vector2 b) { var ab = b - a; float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / ab.sqrMagnitude); return (p - a - ab * t).magnitude; }
    static float BoxEdge(Vector2 p, float x0, float y0, float w, float h)
    {
        var d = new Vector2(Mathf.Abs(p.x - x0 - w / 2) - w / 2, Mathf.Abs(p.y - y0 - h / 2) - h / 2);
        return Mathf.Abs(new Vector2(Mathf.Max(d.x, 0), Mathf.Max(d.y, 0)).magnitude + Mathf.Min(Mathf.Max(d.x, d.y), 0));
    }

    /// <summary>Colour of the field at (x, z) metres; px = metres per texel, used to soften edges.</summary>
    static Color FieldColor(float x, float z, float px, System.Random rnd)
    {
        var p = new Vector2(x, z);
        float ragged = Fbm(x * 1.7f + 50, z * 1.7f + 50, 3) * 0.10f, soft = Mathf.Max(px, 0.03f);
        // turf with a mowing pattern
        float a = (x + z) * 0.7071f, b = (z - x) * 0.7071f;
        float sa = Mathf.PingPong(a / 6f + 100, 1), sb = Mathf.PingPong(b / 6f + 100, 1);
        var grass = Hex(0x4c7038) * (1 + 0.16f * (Sm(0.42f, 0.58f, sa) - 0.5f) + 0.10f * (Sm(0.42f, 0.58f, sb) - 0.5f));
        grass *= 1 + 0.16f * Fbm(x * 0.23f + 10, z * 0.23f + 10, 4) + 0.10f * Fbm(x * 3f + 5, z * 3f + 5, 3);
        // clay
        var dirt = Hex(0x966a4c) * (1 + 0.14f * Fbm(x * 0.6f + 80, z * 0.6f + 20, 4) + 0.14f * Fbm(x * 6f + 3, z * 6f + 9, 3));
        float wear = 0;
        Vector2[] bs = { new Vector2(0, 0), new Vector2(19.4f, 19.4f), new Vector2(0, 38.8f), new Vector2(-19.4f, 19.4f) };
        for (int i = 0; i < 4; i++) { wear += 0.14f * Mathf.Exp(-Mathf.Pow(Seg(p, bs[i], bs[(i + 1) % 4]) / 0.6f, 2)); wear += 0.16f * Mathf.Exp(-(p - bs[i]).sqrMagnitude / 2f); }
        dirt *= 1 - Mathf.Min(wear, 0.3f);

        float wedge = (z + 1.8f - Mathf.Abs(x)) * 0.7071f, arc = 29 - (p - new Vector2(0, 18.4f)).magnitude;
        float dirtAmt = Sm(-soft, soft, Mathf.Min(wedge, arc) + ragged);
        float inner = (19.4f * 0.925f - Mathf.Abs(x) - Mathf.Abs(z - 19.4f)) * 0.7071f;
        dirtAmt *= 1 - Sm(-soft, soft, inner + ragged);
        float cut = Mathf.Max(3.96f - p.magnitude, 2.74f - (p - new Vector2(0, 18.4f)).magnitude);
        for (int i = 1; i < 4; i++) cut = Mathf.Max(cut, 2.9f - (p - bs[i]).magnitude);
        dirtAmt = Mathf.Max(dirtAmt, Sm(-soft, soft, cut + ragged));
        var c = Color.Lerp(grass, dirt, dirtAmt);

        // chalk: foul lines, batter's boxes, running lane
        float chalk = 0, half = 0.05f, e = Mathf.Max(px * 0.7f, 0.008f);
        float Line(float d, float w) => 1 - Sm(w - e, w + e, d);
        if (z > 0) chalk = Mathf.Max(chalk, Line(Mathf.Abs(Mathf.Abs(x) - z) * 0.7071f, half));
        chalk = Mathf.Max(chalk, Line(BoxEdge(p, -1.97f, -0.6f, 1.22f, 1.83f), 0.038f)); chalk = Mathf.Max(chalk, Line(BoxEdge(p, 0.75f, -0.6f, 1.22f, 1.83f), 0.038f));
        var off = new Vector2(0.7071f, -0.7071f) * 0.91f;
        chalk = Mathf.Max(chalk, Line(Seg(p, bs[1] * 0.5f + off, bs[1] + off), half)); chalk = Mathf.Max(chalk, Line(Seg(p, bs[1] + off, bs[1]), half));
        chalk *= 0.82f + 0.25f * Mathf.Clamp01(Fbm(x * 9, z * 9, 3) + 0.5f);
        c = Color.Lerp(c, Hex(0xf0ede2), Mathf.Clamp01(chalk));
        c *= 1 + ((float)rnd.NextDouble() - 0.5f) * 0.09f; c.a = 1; return c;
    }

    static void SavePng(Texture2D t, string name, Action<TextureImporter> cfg)
    {
        string path = Gen + name; File.WriteAllBytes(path, t.EncodeToPNG()); UnityEngine.Object.DestroyImmediate(t);
        AssetDatabase.ImportAsset(path); var imp = (TextureImporter)AssetImporter.GetAtPath(path);
        imp.mipmapEnabled = true; imp.anisoLevel = 8; cfg(imp); imp.SaveAndReimport();
    }
    static void Pixels(string name, int n, int m, Func<int, int, Color> f, Action<TextureImporter> cfg)
    {
        if (File.Exists(Gen + name)) return;   // delete the file to regenerate it
        var t = new Texture2D(n, m, TextureFormat.RGB24, false); var px = new Color[n * m];
        for (int y = 0; y < m; y++) for (int x = 0; x < n; x++) px[y * n + x] = f(x, y);
        t.SetPixels(px); t.Apply(); SavePng(t, name, cfg);
    }
    static readonly Vector2 NearC = new Vector2(19.4f, 19.4f); const float NearW = 24;
    static void MakeTextures()
    {
        var rnd = new System.Random(3);
        Pixels("field.png", 2048, 2048, (x, y) => FieldColor(-70 + (x + 0.5f) / 2048 * 140, -30 + (y + 0.5f) / 2048 * 140, 140f / 2048, rnd), i => { i.maxTextureSize = 2048; i.wrapMode = TextureWrapMode.Clamp; });
        Pixels("field_near.png", 2048, 2048, (x, y) => FieldColor(NearC.x + ((x + 0.5f) / 2048 - 0.5f) * NearW, NearC.y + ((y + 0.5f) / 2048 - 0.5f) * NearW, NearW / 2048, rnd), i => { i.maxTextureSize = 2048; i.wrapMode = TextureWrapMode.Clamp; });

        // tiling grain, as a detail map and a matching normal map
        const int N = 512; var h = new float[N, N];
        for (int k = 0; k < 24000; k++)
        {
            float x = (float)rnd.NextDouble() * N, y = (float)rnd.NextDouble() * N, v = (float)rnd.NextDouble() - 0.5f, an = ((float)rnd.NextDouble() - 0.5f) + Mathf.PI / 2; int len = 2 + rnd.Next(5);
            for (int s = 0; s < len; s++) { int xi = ((int)(x + Mathf.Cos(an) * s) + N) % N, yi = ((int)(y + Mathf.Sin(an) * s) + N) % N; h[xi, yi] = Mathf.Lerp(h[xi, yi], v, 0.6f); }
        }
        Pixels("grain.png", N, N, (x, y) => { float v = 0.5f + h[x, y] * 0.45f; return new Color(v, v, v); }, i => { i.sRGBTexture = false; i.maxTextureSize = 512; });
        Pixels("grain_n.png", N, N, (x, y) =>
        {
            float dx = h[(x + 1) % N, y] - h[(x + N - 1) % N, y], dy = h[x, (y + 1) % N] - h[x, (y + N - 1) % N];
            var n = new Vector3(-dx * 0.7f, -dy * 0.7f, 1).normalized; return new Color(n.x * 0.5f + 0.5f, n.y * 0.5f + 0.5f, n.z * 0.5f + 0.5f);
        }, i => { i.textureType = TextureImporterType.NormalMap; i.maxTextureSize = 512; });

        int[] pal = { 0xe8e4da, 0xc8483d, 0x2f5ea8, 0xf0c34a, 0x3b8a55, 0xdddddd, 0x1d1f24, 0xd88c5a, 0x8aa3c8 };
        var seat = new Color[104, 30]; for (int x = 0; x < 104; x++) for (int y = 0; y < 30; y++) seat[x, y] = rnd.NextDouble() < 0.78 ? Hex(pal[rnd.Next(pal.Length)]) : Color.clear;
        Pixels("crowd.png", 512, 256, (x, y) =>
        {
            int cx = x / 5, cy = y / 9, fx = x % 5, fy = y % 9; var s = seat[cx % 104, cy % 30];
            if (fy < 2) return Hex(0x566070); if (s.a > 0 && fx < 4) return fy > 6 && fx > 0 && fx < 3 ? Hex(0xc99a78) : fy <= 6 ? s : Hex(0x474f5c); return Hex(0x474f5c);
        }, i => { i.maxTextureSize = 512; });

        if (!AssetDatabase.LoadAssetAtPath<Cubemap>(Gen + "sky_reflection.asset"))
        {
            Color top = Hex(0x4f86c4).linear, hor = Hex(0xdfe8ee).linear, grd = Hex(0x5a6b3c).linear; var sunDir = new Vector3(-20, 45, -25).normalized;
            var cube = new Cubemap(64, TextureFormat.RGBAHalf, true);
            foreach (CubemapFace f in new[] { CubemapFace.PositiveX, CubemapFace.NegativeX, CubemapFace.PositiveY, CubemapFace.NegativeY, CubemapFace.PositiveZ, CubemapFace.NegativeZ })
                for (int mip = 0; mip < cube.mipmapCount; mip++)
                {
                    int n = Mathf.Max(1, 64 >> mip); var px = new Color[n * n]; float blur = mip / 6f;
                    for (int y = 0; y < n; y++) for (int x = 0; x < n; x++)
                        {
                            float u = (x + 0.5f) / n * 2 - 1, v = 1 - (y + 0.5f) / n * 2; Vector3 d;
                            switch (f) { case CubemapFace.PositiveX: d = new Vector3(1, v, -u); break; case CubemapFace.NegativeX: d = new Vector3(-1, v, u); break; case CubemapFace.PositiveY: d = new Vector3(u, 1, -v); break; case CubemapFace.NegativeY: d = new Vector3(u, -1, v); break; case CubemapFace.PositiveZ: d = new Vector3(u, v, 1); break; default: d = new Vector3(-u, v, -1); break; }
                            d.Normalize(); float up = d.y;
                            var sky = Color.Lerp(hor, top, Mathf.Pow(Mathf.Max(up, 0), 0.6f)); var c = Color.Lerp(grd, sky, Sm(-0.08f - blur * 0.8f, 0.04f + blur * 0.8f, up));
                            c += new Color(1, 0.94f, 0.83f) * (Mathf.Pow(Mathf.Max(0, Vector3.Dot(d, sunDir)), Mathf.Lerp(400, 4, Mathf.Sqrt(blur))) * Mathf.Lerp(6, 0.15f, blur)); c.a = 1; px[y * n + x] = c;
                        }
                    cube.SetPixels(px, f, mip);
                }
            cube.Apply(false); AssetDatabase.CreateAsset(cube, Gen + "sky_reflection.asset");
        }
        foreach (var n in Directory.GetFiles(Tex, "*.jpg"))
        {
            var imp = (TextureImporter)AssetImporter.GetAtPath(n.Replace('\\', '/')); bool normal = n.EndsWith("_n.jpg");
            if (imp.anisoLevel == 4) continue;
            imp.textureType = normal ? TextureImporterType.NormalMap : TextureImporterType.Default; imp.maxTextureSize = 1024; imp.anisoLevel = 4; imp.SaveAndReimport();
        }
    }

    /* ---------------- font: only the characters the game uses are baked ---------------- */
    static TMP_FontAsset MakeFont(string weight, int instance)   // instance: the named weight inside the variable font
    {
        string path = Gen + "Noto" + weight + ".asset"; const string src = "C:/Windows/Fonts/NotoSansTC-VF.ttf";
        var chars = new HashSet<char>(); for (char c = ' '; c <= '~'; c++) chars.Add(c);
        foreach (var c in "已複製成績！無法") chars.Add(c);
        foreach (var f in Directory.GetFiles("Assets/Scripts", "*.cs")) foreach (var c in File.ReadAllText(f)) if (c > 127) chars.Add(c);
        var old = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(path);
        if (old && (chars.All(c => old.HasCharacter(c)) || !File.Exists(src))) return old;
        AssetDatabase.DeleteAsset(path);
        var fa = TMP_FontAsset.CreateFontAsset(src, instance << 16, 46, 6, GlyphRenderMode.SDFAA, 2048, 1024);
        fa.name = "Noto" + weight; fa.italicStyle = 24; Debug.Log("UMP font face " + fa.faceInfo.familyName + " / " + fa.faceInfo.styleName); fa.TryAddCharacters(new string(chars.ToArray()), out string missing);
        if (!string.IsNullOrEmpty(missing)) Debug.Log("UMP font has no glyph for: " + string.Join(" ", missing.Select(c => ((int)c).ToString("x4"))));
        fa.atlasPopulationMode = AtlasPopulationMode.Static;
        AssetDatabase.CreateAsset(fa, path);
        fa.atlasTexture.name = weight + " Atlas"; fa.material.name = weight + " Material";
        fa.material.shader = Shader.Find("TextMeshPro/Mobile/Distance Field");
        AssetDatabase.AddObjectToAsset(fa.atlasTexture, fa); AssetDatabase.AddObjectToAsset(fa.material, fa);
        EditorUtility.SetDirty(fa); AssetDatabase.SaveAssets();
        Debug.Log($"UMP font {fa.characterTable.Count} characters"); return fa;
    }

    static Scenario MakeScenario()
    {
        const string path = "Assets/Scenarios/FirstBase.asset"; var s = AssetDatabase.LoadAssetAtPath<Scenario>(path); if (s) return s;
        Directory.CreateDirectory("Assets/Scenarios"); s = ScriptableObject.CreateInstance<Scenario>();
        s.throwers = new[] {
            new Scenario.Thrower { id = "SS", label = "游擊手", start = new Vector3(-9, 0, 32), field = new Vector3(-7.8f, 0, 30.2f), speed = new Vector2(33, 37), weight = 3 },
            new Scenario.Thrower { id = "3B", label = "三壘手", start = new Vector3(-18, 0, 24.5f), field = new Vector3(-16.2f, 0, 21.8f), speed = new Vector2(34, 38), weight = 2 },
            new Scenario.Thrower { id = "2B", label = "二壘手", start = new Vector3(10.5f, 0, 35), field = new Vector3(9.2f, 0, 31.8f), speed = new Vector2(23, 27), weight = 2 },
            new Scenario.Thrower { id = "P", label = "投手", start = new Vector3(0, 0, 18.4f), field = new Vector3(3.2f, 0, 7.8f), speed = new Vector2(22, 26), weight = 1, isPitcher = true } };
        AssetDatabase.CreateAsset(s, path); return s;
    }

    /* ---------------- materials ---------------- */
    static readonly Dictionary<string, Material> mats = new Dictionary<string, Material>();
    static Texture2D T(string p) => AssetDatabase.LoadAssetAtPath<Texture2D>(p);
    static Material Mat(string n, Color c, float smooth = 0.15f, float metal = 0, string tex = null, string normal = null, bool twoSided = false)
    {
        if (mats.TryGetValue(n, out var m)) return m;
        string path = Gen + "m_" + n + ".mat"; m = AssetDatabase.LoadAssetAtPath<Material>(path); bool isNew = !m;
        if (isNew) m = new Material(Shader.Find("Universal Render Pipeline/Lit"));
        m.SetColor("_BaseColor", c); m.SetFloat("_Smoothness", smooth); m.SetFloat("_Metallic", metal);
        if (tex != null) { var t = T(tex); if (!t) Debug.LogWarning("UMP missing " + tex); m.SetTexture("_BaseMap", t); }
        if (normal != null) { m.SetTexture("_BumpMap", T(normal)); m.EnableKeyword("_NORMALMAP"); }
        if (twoSided) { m.SetFloat("_Cull", 0); m.doubleSidedGI = true; }
        if (isNew) AssetDatabase.CreateAsset(m, path); else EditorUtility.SetDirty(m);
        return mats[n] = m;
    }
    static Material Unlit(string n, Color c)
    {
        if (mats.TryGetValue(n, out var m)) return m; string path = Gen + "m_" + n + ".mat"; m = AssetDatabase.LoadAssetAtPath<Material>(path);
        if (!m) { m = new Material(Shader.Find("Universal Render Pipeline/Unlit")); AssetDatabase.CreateAsset(m, path); }
        m.SetColor("_BaseColor", c); return mats[n] = m;
    }
    static void Transparent(Material m)
    {
        m.SetFloat("_Surface", 1); m.SetFloat("_SrcBlend", 5); m.SetFloat("_DstBlend", 10); m.SetFloat("_SrcBlendAlpha", 1); m.SetFloat("_DstBlendAlpha", 10); m.SetFloat("_ZWrite", 0);
        m.EnableKeyword("_SURFACE_TYPE_TRANSPARENT"); m.SetOverrideTag("RenderType", "Transparent"); m.renderQueue = 3000; m.SetShaderPassEnabled("ShadowCaster", false);
    }
    static Material StadiumMat(string n)
    {
        Color L(float r, float g, float b) => new Color(r, g, b).gamma;
        switch (n)
        {
            case "base": return Mat("base", Hex(0xf2f0e8), 0.35f);
            case "dugout": return Mat("dugout", L(0.02f, 0.07f, 0.043f), 0.2f, 0, null, null, true);
            case "bench": return Mat("bench", L(0.147f, 0.07f, 0.027f), 0.3f);
            case "floor": return Mat("floor", L(0.045f, 0.05f, 0.058f), 0.1f);
            case "steel": return Mat("steel", L(0.32f, 0.37f, 0.41f), 0.6f, 0.8f);
            case "yellow": return Mat("yellow", L(0.89f, 0.55f, 0.05f), 0.45f);
            case "facade": return Mat("facade", L(0.035f, 0.06f, 0.13f), 0.3f, 0, null, null, true);
            case "roof": return Mat("roof", L(0.06f, 0.07f, 0.085f), 0.2f, 0, null, null, true);
            case "wall": return Mat("wall", L(0.02f, 0.10f, 0.055f), 0.15f, 0, null, null, true);
            case "dirt": return Mat("dirt", Hex(0x966a4c), 0.05f);
            case "track": return Mat("track", Hex(0x96593a), 0.05f);
            case "rubber": return Mat("rubber", Hex(0xf0ece2), 0.3f);
            case "board": return Mat("board", Hex(0x0e1114), 0.4f);
            case "lamp": { var m = Mat("lamp", Color.white); m.EnableKeyword("_EMISSION"); m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeDirectEmission; m.SetColor("_EmissionColor", new Color(1, 0.92f, 0.72f) * 1.6f); return m; }
            case "screen": { var m = Mat("screen", Hex(0x1f3a50), 0.6f); m.EnableKeyword("_EMISSION"); m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeDirectEmission; m.SetColor("_EmissionColor", new Color(0.12f, 0.4f, 0.75f) * 0.8f); return m; }
            case "crowd": { var m = Mat("crowd", new Color(0.7f, 0.7f, 0.7f), 0.05f, 0, Gen + "crowd.png", null, true); m.EnableKeyword("_EMISSION"); m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeDirectEmission; m.SetTexture("_EmissionMap", T(Gen + "crowd.png")); m.SetColor("_EmissionColor", Color.white * 0.5f); return m; }
            case "net": { var m = Mat("net", new Color(0.1f, 0.1f, 0.1f, 0.22f), 0.1f, 0, null, null, true); Transparent(m); return m; }
            default: Debug.LogWarning("UMP stadium material? " + n); return Mat("other", Color.grey);
        }
    }
    static Material GroundMat(string n, string tex, float tiles)
    {
        var m = Mat(n, Color.white, 0.04f, 0, Gen + tex);
        m.SetTexture("_DetailAlbedoMap", T(Gen + "grain.png")); m.SetTexture("_DetailNormalMap", T(Gen + "grain_n.png")); m.SetTextureScale("_DetailAlbedoMap", Vector2.one * tiles);
        m.SetFloat("_DetailAlbedoMapScale", 1); m.SetFloat("_DetailNormalMapScale", 0.8f); m.EnableKeyword("_DETAIL_MULX2"); m.SetFloat("_SpecularHighlights", 0); m.EnableKeyword("_SPECULARHIGHLIGHTS_OFF"); return m;
    }

    /* ---------------- player assembly ---------------- */
    static readonly (string rig, string body, string rigTo, string bodyTo)[] RbMap = {
        ("pelvis","Bip01 Pelvis",null,null), ("torso","Bip01 Spine",null,null), ("head","Bip01 Head",null,null),
        ("sh_L","Bip01 L UpperArm","el_L","Bip01 L Forearm"), ("el_L","Bip01 L Forearm","hand_L","Bip01 L Hand"), ("hand_L","Bip01 L Hand","el_L",null),
        ("sh_R","Bip01 R UpperArm","el_R","Bip01 R Forearm"), ("el_R","Bip01 R Forearm","hand_R","Bip01 R Hand"), ("hand_R","Bip01 R Hand","el_R",null),
        ("hip_L","Bip01 L Thigh","kn_L","Bip01 L Calf"), ("kn_L","Bip01 L Calf","toe_L","Bip01 L Toe0"), ("toe_L","Bip01 L Foot","kn_L",null),
        ("hip_R","Bip01 R Thigh","kn_R","Bip01 R Calf"), ("kn_R","Bip01 R Calf","toe_R","Bip01 R Toe0"), ("toe_R","Bip01 R Foot","kn_R",null) };
    static readonly (string n, string parent)[] Bones = { ("pelvis", null), ("torso", "pelvis"), ("head", "torso"), ("sh_L", "torso"), ("el_L", "sh_L"), ("hand_L", "el_L"), ("sh_R", "torso"), ("el_R", "sh_R"), ("hand_R", "el_R"), ("hip_L", "pelvis"), ("kn_L", "hip_L"), ("toe_L", "kn_L"), ("hip_R", "pelvis"), ("kn_R", "hip_R"), ("toe_R", "kn_R") };

    class Opt { public string id, kit = "home", v = "A"; public bool glove = true, cap = true, helmet, bat; public int capColor = 0xa8232a, accent = 0xa8232a; }

    static Bounds WorldBounds(Transform t)
    {
        var mf = t.GetComponent<MeshFilter>(); var v = mf.sharedMesh.vertices; var b = new Bounds(t.TransformPoint(v[0]), Vector3.zero); foreach (var p in v) b.Encapsulate(t.TransformPoint(p)); return b;
    }
    static Transform Anchor(Transform bone, Vector3 world, string n) { var a = new GameObject(n).transform; a.SetParent(bone, false); a.position = world; return a; }

    /* ---------------- motion capture ----------------
       The Mixamo FBX files themselves stay out of git (Assets/Mixamo); the baked result, Generated/Motions.asset, is kept. */
    static readonly (string name, string file, bool loop)[] MotionFiles = { ("run", "Sprint", true), ("throw", "Throw", false), ("pitch", "Baseball Pitching", false), ("hit", "Baseball Hit (2)", false), ("batIdle", "Baseball Idle", true) };
    static readonly string[] MxBone = { "Hips", "Spine2", "Head", "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand", "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot" };
    static MotionSet motions;
    static void BakeMotions(GameObject props)
    {
        const string dir = "Assets/Mixamo/", path = Gen + "Motions.asset"; motions = AssetDatabase.LoadAssetAtPath<MotionSet>(path);
        if (!File.Exists(dir + "Baseball Idle.fbx")) return;
        Dictionary<string, Transform> Skel(GameObject g) { var d = new Dictionary<string, Transform>(); foreach (var t in g.GetComponentsInChildren<Transform>(true)) d[t.name.Replace("mixamorig:", "").Replace("mixamorig1:", "")] = t; return d; }
        // T-pose: from the bind pose of the one file that has a skin
        var rg = UnityEngine.Object.Instantiate(AssetDatabase.LoadAssetAtPath<GameObject>(dir + "Baseball Idle.fbx")); var tq = new Dictionary<string, Quaternion>(); var tp = new Dictionary<string, Vector3>();
        foreach (var smr in rg.GetComponentsInChildren<SkinnedMeshRenderer>())
            for (int i = 0; i < smr.bones.Length; i++) { var m = smr.transform.localToWorldMatrix * smr.sharedMesh.bindposes[i].inverse; string n = smr.bones[i].name.Replace("mixamorig:", ""); tq[n] = m.rotation; tp[n] = m.GetPosition(); }
        UnityEngine.Object.DestroyImmediate(rg);
        Debug.Log($"UMP mocap T-pose hips {tp["Hips"]} head {tp["Head"]} handL {tp["LeftHand"]}");
        var rest = Bones.ToDictionary(b => b.n, b => props.GetComponentsInChildren<Transform>(true).First(t => t.name == b.n).position);
        var inv = new Quaternion[Bones.Length];
        for (int j = 0; j < Bones.Length; j++)
        {   // turn the T-pose limb to where the rig's limb hangs at rest
            string c = j == 3 || j == 4 || j == 6 || j == 7 || j == 9 || j == 10 || j == 12 || j == 13 ? MxBone[j + 1] : null; int src = c != null ? j : j == 5 || j == 8 || j == 11 || j == 14 ? j - 1 : -1;
            var D = src < 0 ? Quaternion.identity : Quaternion.FromToRotation(tp[MxBone[src + 1]] - tp[MxBone[src]], src == 10 || src == 13 ? Vector3.down : rest[Bones[src + 1].n] - rest[Bones[src].n]);
            inv[j] = Quaternion.Inverse(D * tq[MxBone[j]]);
        }
        int[] par = Bones.Select(b => b.parent == null ? -1 : Array.FindIndex(Bones, x => x.n == b.parent)).ToArray(); float up = (tp["LeftUpLeg"].y + tp["RightUpLeg"].y) / 2;
        var set = ScriptableObject.CreateInstance<MotionSet>(); var list = new List<MotionSet.Clip>();
        foreach (var (name, file, loop) in MotionFiles)
        {
            var fbx = dir + file + ".fbx"; var clip = AssetDatabase.LoadAllAssetsAtPath(fbx).OfType<AnimationClip>().FirstOrDefault(c => !c.name.StartsWith("__")); if (!clip) { Debug.LogWarning("UMP no clip in " + fbx); continue; }
            var g = UnityEngine.Object.Instantiate(AssetDatabase.LoadAssetAtPath<GameObject>(fbx)); var sk = Skel(g); int n = Mathf.RoundToInt(clip.length * 30) + 1;
            var o = new MotionSet.Clip { name = name, loop = loop, frames = n, rot = new Quaternion[n * MotionSet.Joints], hip = new float[n] }; var hand = new Vector3[n]; var footL = new Vector3[n];
            for (int i = 0; i < n; i++)
            {
                clip.SampleAnimation(g, Mathf.Min(clip.length, i / 30f)); var w = new Quaternion[MotionSet.Joints];
                for (int j = 0; j < w.Length; j++) { w[j] = sk[MxBone[j]].rotation * inv[j]; o.rot[i * w.Length + j] = par[j] < 0 ? w[j] : Quaternion.Inverse(w[par[j]]) * w[j]; }
                o.hip[i] = (sk["LeftUpLeg"].position.y + sk["RightUpLeg"].position.y) / 2 / up; hand[i] = (sk["RightHand"].position - sk["Hips"].position) / up; footL[i] = (sk["LeftToeBase"].position - sk["Hips"].position) / up;
            }
            int best = 0; float bv = -1;
            for (int i = 1; i < n - 1; i++) { float sp = (hand[i + 1] - hand[i - 1]).magnitude; if (sp > bv) { bv = sp; best = i; } }
            if (name == "run") { best = 0; for (int i = 1; i < n; i++) if (footL[i].y - footL[i].z * 0.15f < footL[best].y - footL[best].z * 0.15f) best = i; }
            if (name == "hit" || name == "batIdle")     // the batter stands in the box on the first-base side: mirror him into a left-hander
            {
                var src = (Quaternion[])o.rot.Clone();
                for (int i = 0; i < n; i++) for (int j = 0; j < MotionSet.Joints; j++)
                    { int k = j < 3 ? j : j < 6 ? j + 3 : j < 9 ? j - 3 : j < 12 ? j + 3 : j - 3; var q = src[i * MotionSet.Joints + k]; o.rot[i * MotionSet.Joints + j] = new Quaternion(q.x, -q.y, -q.z, q.w); }
            }
            o.key = best / 30f + (name == "hit" ? 0.105f : 0); list.Add(o); UnityEngine.Object.DestroyImmediate(g);
            Debug.Log($"UMP mocap {name}: {n} frames, key {o.key:0.00}s, hip {o.hip.Min():0.00}..{o.hip.Max():0.00}, hips fwd {o.rot[0] * Vector3.forward} up {o.rot[0] * Vector3.up}");
        }
        set.clips = list.ToArray(); AssetDatabase.DeleteAsset(path); AssetDatabase.CreateAsset(set, path); motions = set;
    }
    /// <summary>A row of poses per clip, to look at the retargeting.</summary>
    public static void MotionStills()
    {
        EditorSceneManager.OpenScene(ScenePath); var g = UnityEngine.Object.FindFirstObjectByType<GameFlow>(); Directory.CreateDirectory("Build/stills"); GameFlow.Ambient();
        foreach (var sm in UnityEngine.Object.FindObjectsByType<SkinnedMeshRenderer>(FindObjectsInactive.Include)) sm.forceMatrixRecalculationPerRender = true;
        var rt = new RenderTexture(1600, 500, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB); g.cam.targetTexture = rt; g.cam.rect = new Rect(0, 0, 1, 1); g.cam.transform.SetPositionAndRotation(new Vector3(0, 1.6f, 34), Quaternion.Euler(5, 180, 0)); g.cam.fieldOfView = 36; PlayerRig.Bag = new Vector3(999, 0, 0);
        foreach (var c in g.players[0].motions.clips)
        {
            var ps = g.players.Take(8).ToArray(); if (c.name.StartsWith("hit") || c.name == "batIdle") { var r = g.players.First(x => x.id == "R"); ps = Enumerable.Range(0, 8).Select(i => i == 0 ? r : UnityEngine.Object.Instantiate(r.gameObject).GetComponent<PlayerRig>()).ToArray(); }
            foreach (var q in g.players) q.Place(new Vector3(0, 0, -40), 0);
            for (int i = 0; i < 8; i++) { float t = c.name == "run" ? c.key + c.Length * i / 8 : c.name == "batIdle" ? c.Length * i / 8 : c.key + (i - 4) * 0.15f; ps[i].Stand(); ps[i].Motion(c.name, t); ps[i].Place(new Vector3(6.1f - i * 1.75f, 0, 24), 0); ps[i].Grip(); }
            g.cam.Render(); RenderTexture.active = rt; var tx = new Texture2D(1600, 500, TextureFormat.RGB24, false); tx.ReadPixels(new Rect(0, 0, 1600, 500), 0, 0); tx.Apply(); File.WriteAllBytes("Build/stills/mocap_" + c.name + ".png", tx.EncodeToPNG()); RenderTexture.active = null;
            foreach (var q in ps) q.Place(new Vector3(0, 0, -40), 0);
        }
        Debug.Log("UMP mocap stills");
    }

    static GameObject glove;
    static PlayerRig MakePlayer(Opt o, GameObject props, GameObject body, Transform parent)
    {
        var rest = new Dictionary<string, Vector3>(); foreach (var (n, _) in Bones) rest[n] = props.GetComponentsInChildren<Transform>(true).First(t => t.name == n).position;
        Transform Prop(string n) => props.GetComponentsInChildren<Transform>(true).First(t => t.name == n);

        var root = new GameObject(o.id).transform; var rig = root.gameObject.AddComponent<PlayerRig>(); rig.id = o.id;
        var bone = new Dictionary<string, Transform>();
        foreach (var (n, par) in Bones) { var b = new GameObject(n).transform; b.SetParent(par == null ? root : bone[par], false); b.localPosition = rest[n] - (par == null ? Vector3.zero : rest[par]); bone[n] = b; }
        rig.pelvis = bone["pelvis"]; rig.torso = bone["torso"]; rig.head = bone["head"];
        for (int i = 0; i < 2; i++) { string s = i == 0 ? "_L" : "_R"; rig.sh[i] = bone["sh" + s]; rig.el[i] = bone["el" + s]; rig.hip[i] = bone["hip" + s]; rig.kn[i] = bone["kn" + s]; rig.toe[i] = bone["toe" + s]; }
        rig.thighLen = rest["hip_L"].y - rest["kn_L"].y; rig.shinLen = rest["kn_L"].y; rig.hipY = rest["hip_L"].y - rest["pelvis"].y; rig.restToeY = rest["toe_L"].y;
        rig.motions = motions; rig.joints = Bones.Select(b => bone[b.n]).ToArray(); rig.loose = new[] { "hand_L", "hand_R", "toe_L", "toe_R" }.Select(n => bone[n]).ToArray();

        // Rocketbox body
        var rb = UnityEngine.Object.Instantiate(body); rb.name = "body"; rb.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
        foreach (var t in rb.GetComponentsInChildren<Transform>(true).Where(t => t.name.StartsWith("tex_")).ToArray()) UnityEngine.Object.DestroyImmediate(t.gameObject);
        var bb = new Dictionary<string, Transform>(); foreach (var t in rb.GetComponentsInChildren<Transform>(true)) bb[t.name] = t;
        bool swap = bb["Bip01 L Thigh"].position.x * rest["hip_L"].x < 0;
        string Side(string n) => n == null || !swap ? n : n.Contains(" L ") ? n.Replace(" L ", " R ") : n.Replace(" R ", " L ");
        var mp = RbMap.Select(m => (m.rig, body: Side(m.body), m.rigTo, bodyTo: Side(m.bodyTo))).ToArray();
        var align = new Dictionary<string, Quaternion>(); var rq = new Dictionary<string, Quaternion>();
        foreach (var m in mp)
        {
            rq[m.body] = bb[m.body].rotation;
            align[m.body] = m.bodyTo != null ? Quaternion.FromToRotation(bb[m.bodyTo].position - bb[m.body].position, rest[m.rigTo] - rest[m.rig]) : Quaternion.identity;
        }
        foreach (var m in mp) if (m.rigTo != null && m.bodyTo == null) align[m.body] = align[mp.First(x => x.rig == m.rigTo).body];
        string FootName(string s) => mp.First(m => m.rig == "toe" + s).body;
        // shoe contact points, measured on the bind pose and kept in foot-bone space
        var lower = bb["rb_lower"].GetComponent<SkinnedMeshRenderer>(); var mesh = lower.sharedMesh; var vs = mesh.vertices; var bw = mesh.boneWeights; var bind = mesh.bindposes; var sb = lower.bones;
        Vector3 W(int bi, float w, Vector3 p) => w <= 0 ? Vector3.zero : sb[bi].TransformPoint(bind[bi].MultiplyPoint3x4(p)) * w;
        var skinned = vs.Select((p, i) => W(bw[i].boneIndex0, bw[i].weight0, p) + W(bw[i].boneIndex1, bw[i].weight1, p) + W(bw[i].boneIndex2, bw[i].weight2, p) + W(bw[i].boneIndex3, bw[i].weight3, p)).ToArray();
        var shoe = new Vector3[4]; var shoeBone = new Transform[4];
        for (int i = 0; i < 2; i++)
        {
            var foot = bb[FootName(i == 0 ? "_L" : "_R")]; var toe = bb[foot.name.Replace("Foot", "Toe0")]; float fx = foot.position.x;
            var pts = skinned.Where(q => Mathf.Sign(q.x) == Mathf.Sign(fx) && q.y < foot.position.y + 0.05f).ToArray(); float sole = pts.Min(q => q.y);
            var low = pts.Where(q => q.y < sole + 0.05f).OrderBy(q => q.z).ToArray(); Vector3 f = low[low.Length - 1], h = low[0];
            shoeBone[i] = toe; shoe[i] = toe.InverseTransformPoint(new Vector3(f.x, sole, f.z - 0.015f)); shoeBone[i + 2] = foot; shoe[i + 2] = foot.InverseTransformPoint(new Vector3(h.x, sole, h.z + 0.015f));
        }
        rb.transform.localScale = Vector3.one * (rest["hip_L"].y / bb["Bip01 L Thigh"].position.y); rb.transform.SetParent(root, false);
        rig.map = mp.Select(m => new PlayerRig.BoneMap { rig = bone[m.rig], body = bb[m.body], align = align[m.body], rest = rq[m.body] }).ToArray();
        rig.bodyPelvis = bb["Bip01 Pelvis"];

        // uniforms
        Material Kit(string n)
        {
            switch (n)
            {
                case "rb_lower": return Refine(Mat("lower_" + o.kit, Color.white, 0.12f, 0, Gen + "kit_lower_" + o.kit + ".png", Tex + "lower_n.jpg", true), null, null, true, 1.5f);
                case "rb_upperA": case "rb_upperB": return Refine(Mat(n + "_" + o.kit, Color.white, 0.12f, 0, Gen + "kit_" + n.Substring(3) + "_" + o.kit + ".png", Tex + n.Substring(3) + "_n.jpg", true), null, "kit_" + n.Substring(3) + "_" + o.kit, true, 1.4f);
                case "rb_headA": case "rb_headB": return Refine(Mat(n, Color.white, 0.35f, 0, Tex + n.Substring(3) + ".jpg", Tex + n.Substring(3) + "_n.jpg", true), null, "kit_" + n.Substring(3), false, 1.2f);
                case "rb_helmet": return Mat("helmet", Hex(0x13204a), 0.88f);
                default: Debug.LogWarning("UMP body material? " + n); return Mat("other", Color.grey);
            }
        }
        foreach (var n in new[] { "rb_upperA", "rb_upperB" }) if (n != "rb_upper" + o.v) UnityEngine.Object.DestroyImmediate(bb[n].gameObject);
        foreach (var r in rb.GetComponentsInChildren<Renderer>(true))
        {
            r.sharedMaterials = r.sharedMaterials.Select(m => Kit(m.name.Replace(" (Instance)", ""))).ToArray();
            if (r is SkinnedMeshRenderer s) { float k = s.rootBone ? s.rootBone.lossyScale.x : s.transform.lossyScale.x; s.localBounds = new Bounds(Vector3.zero, Vector3.one * (3f / k)); s.updateWhenOffscreen = false; }
        }

        PlayerRig.Bag = new Vector3(999, 0, 999);
        rig.ResetPose(); rig.Apply(); rig.Sync();
        // fingers: a loose fist, a tight one round the bat. The arms hang here, so the palms face the hips.
        foreach (var t in bb.Values) if (t && t.name.Contains(" Finger"))
        {
            bool left = t.name.Contains(" L "), thumb = t.name.Contains("Finger0"); var palm = t.position.x < 0 ? Vector3.right : Vector3.left;
            float a = thumb ? (o.bat ? 28 : 12) : (o.bat ? 72 : left && o.glove ? 12 : 30); t.rotation = Quaternion.AngleAxis(a, Vector3.Cross(Vector3.down, palm)) * t.rotation;
        }
        Transform H = bb["Bip01 Head"], HL = rig.map[5].body, HR = rig.map[8].body, SP = bb["Bip01 Spine2"], helm = bb["rb_helmet"];
        if (o.v == "B" && (o.cap || o.helmet)) TuckHair(bb["rb_upperB"].GetComponent<SkinnedMeshRenderer>(), WorldBounds(helm));
        Transform Part(Transform par, string n, Material m)
        {
            var s = Prop(n); var g = new GameObject(n, typeof(MeshFilter), typeof(MeshRenderer)); g.GetComponent<MeshFilter>().sharedMesh = s.GetComponent<MeshFilter>().sharedMesh; g.GetComponent<MeshRenderer>().sharedMaterial = m;
            g.transform.SetParent(par, false); g.transform.localPosition = s.localPosition; g.transform.localRotation = s.localRotation; g.transform.localScale = s.localScale; return g.transform;
        }
        if (o.cap && !o.helmet)
        {   // fit the cap to the Rocketbox head, using the fitted helmet as the reference
            var cm = Mat("cap_" + o.capColor.ToString("x6"), Hex(o.capColor), 0.18f, 0, null, null, true); var cap = new[] { "cap", "brim", "button" }.Select(n => Part(bone["head"], n, cm)).ToArray();
            Bounds hb = WorldBounds(helm), cb = WorldBounds(cap[0]); var g = new GameObject("cap").transform; g.SetParent(root, false); g.position = new Vector3(cb.center.x, cb.max.y, cb.center.z);
            foreach (var c in cap) c.SetParent(g, true);
            g.localScale = Vector3.one * (hb.size.x * 0.94f / cb.size.x); g.position = new Vector3(hb.center.x, hb.max.y - 0.002f, hb.center.z - 0.045f); g.SetParent(H, true);
        }
        if (!o.helmet) UnityEngine.Object.DestroyImmediate(helm.gameObject);
        // glove: photogrammetry scan of a real glove (tools/blender/build_scan_glove.py); its frame: fingers -Y, thumb +Z, wrist at the origin.
        // "Baseball Glove" by Lead Black Tech, CC BY 4.0 (credits in the README and the title screen)
        // It is fitted to the Rocketbox hand itself: fingers along wrist -> middle knuckle, thumb side along pinky -> index knuckle.
        // The scanned glove is a closed shell, so the gloved hand is shrunk to hide inside it (tools/blender check: hand 0.4, glove 2 cm to the back and the wrist).
        Transform G(string n) => glove.GetComponentsInChildren<Transform>(true).First(t => t.name == n);
        Vector3 Knuckle(string k) => bb[HL.name.Replace("Hand", "Finger" + k)].position;
        Vector3 fd = (Knuckle("2") - HL.position).normalized, td = Vector3.ProjectOnPlane(Knuckle("1") - Knuckle("4"), fd).normalized;
        var gRot = Quaternion.LookRotation(td, -fd); var gPos = HL.position + gRot * new Vector3(-0.02f, 0.02f, 0);
        if (o.glove) HL.localScale = Vector3.one * 0.4f; // before any anchor goes on the hand
        rig.glove = Anchor(HL, gPos + gRot * G("pocket_scan").position, "pocket");
        if (o.glove)
        {
            var g = new GameObject("glove", typeof(MeshFilter), typeof(MeshRenderer)); g.GetComponent<MeshFilter>().sharedMesh = G("glove_scan").GetComponent<MeshFilter>().sharedMesh;
            g.GetComponent<MeshRenderer>().sharedMaterial = Mat("glove_scan", Color.white, 0.38f, 0, Tex + "glove_scan.jpg", Tex + "glove_scan_n.png", true);
            g.transform.SetPositionAndRotation(gPos, gRot); g.transform.SetParent(HL, true);
        }
        if (o.bat)
        {
            var b = new GameObject("bat").transform; b.SetParent(bone["torso"], false); b.localPosition = new Vector3((rest["sh_R"].x - rest["torso"].x) * 0.55f, rest["sh_R"].y - rest["torso"].y + 0.12f, -0.12f);
            b.localRotation = PlayerRig.Q(new Vector3(-0.5f, 0, 0.5f)); Part(b, "bat", Mat("bat", Hex(0xd2ae74), 0.6f)); b.SetParent(SP, true); rig.bat = b;
        }
        rig.handR = Anchor(HR, bone["hand_R"].position, "ballHand");
        rig.soles = Enumerable.Range(0, 4).Select(i => { var a = new GameObject(i < 2 ? "toeTip" : "heel").transform; a.SetParent(shoeBone[i], false); a.localPosition = shoe[i]; return a; }).ToArray();
        rig.tip = new[] { rig.soles[0], rig.soles[1] };
        for (int i = 0; i < 2; i++) { string s = i == 0 ? "_L" : "_R"; rig.legs[i] = new PlayerRig.Leg { thigh = bb[mp.First(m => m.rig == "hip" + s).body], calf = bb[mp.First(m => m.rig == "kn" + s).body], foot = bb[FootName(s)], toe = rig.soles[i], heel = rig.soles[i + 2] }; }
        rig.Sync();
        Debug.Log($"UMP player {o.id} swap={swap} scale={rb.transform.localScale.x:0.000} head={H.position} handL={HL.position} toe={rig.tip[0].position}");
        root.SetParent(parent, false); return rig;
    }

    /* ---------------- scene ---------------- */
    static Mesh SaveMesh(Mesh m, string n)
    {
        string path = Gen + n + ".asset"; m.name = n; var old = AssetDatabase.LoadAssetAtPath<Mesh>(path);
        if (old) { old.Clear(); EditorUtility.CopySerialized(m, old); return old; }
        AssetDatabase.CreateAsset(m, path); return m;
    }
    static GameObject Quad(string n, Vector3 c, float size, Material m, Transform p)
    {
        var g = GameObject.CreatePrimitive(PrimitiveType.Quad); UnityEngine.Object.DestroyImmediate(g.GetComponent<Collider>()); g.name = n; g.transform.SetParent(p, false);
        g.transform.position = c; g.transform.rotation = Quaternion.Euler(90, 0, 0); g.transform.localScale = new Vector3(size, size, 1);
        var r = g.GetComponent<MeshRenderer>(); r.sharedMaterial = m; r.shadowCastingMode = ShadowCastingMode.Off; g.isStatic = true; return g;
    }

    static void MakeScene(Scenario sc, TMP_FontAsset[] fonts)
    {
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        GameObject Load(string n) => AssetDatabase.LoadAssetAtPath<GameObject>(Models + n + ".glb");

        // stadium: one combined mesh per material keeps draw calls low
        var field = new GameObject("Stadium").transform; var st = Load("stadium");
        var near = new HashSet<string> { "base", "dirt", "rubber", "track", "dugout", "yellow", "steel", "bench" };
        foreach (var grp in st.GetComponentsInChildren<MeshRenderer>(true).GroupBy(r => r.sharedMaterial.name))
        {
            var ci = grp.Select(r => new CombineInstance { mesh = r.GetComponent<MeshFilter>().sharedMesh, transform = r.transform.localToWorldMatrix }).ToArray();
            var cm = new Mesh { indexFormat = IndexFormat.UInt32 }; cm.CombineMeshes(ci, true, true); cm.Optimize();
            var go = new GameObject(grp.Key, typeof(MeshFilter), typeof(MeshRenderer)) { isStatic = true }; go.transform.SetParent(field, false);
            go.GetComponent<MeshFilter>().sharedMesh = SaveMesh(cm, "stadium_" + grp.Key); var mr = go.GetComponent<MeshRenderer>(); mr.sharedMaterial = StadiumMat(grp.Key);
            mr.shadowCastingMode = near.Contains(grp.Key) && grp.Key != "track" && grp.Key != "dirt" ? ShadowCastingMode.On : ShadowCastingMode.Off;
        }
        Quad("Outfield", new Vector3(0, -0.04f, 35), 340, Mat("outer", Hex(0x486b36), 0.03f), field);
        Quad("Field", new Vector3(0, 0, 40), 140, GroundMat("field", "field.png", 100), field);
        Quad("FieldNear", new Vector3(NearC.x, 0.006f, NearC.y), NearW, GroundMat("field_near", "field_near.png", 100f * NearW / 140), field);

        // light, sky, post-processing
        var sun = new GameObject("Sun").AddComponent<Light>(); sun.type = LightType.Directional; sun.color = new Color(1, 0.94f, 0.84f); sun.intensity = 1.75f; sun.shadows = LightShadows.Soft; sun.shadowStrength = 0.9f;
        sun.transform.rotation = Quaternion.LookRotation(-new Vector3(-20, 45, -25));
        RenderSettings.sun = sun; RenderSettings.ambientMode = AmbientMode.Trilight; RenderSettings.ambientSkyColor = new Color(0.50f, 0.60f, 0.74f); RenderSettings.ambientEquatorColor = new Color(0.45f, 0.47f, 0.44f); RenderSettings.ambientGroundColor = new Color(0.38f, 0.33f, 0.24f);
        RenderSettings.defaultReflectionMode = DefaultReflectionMode.Custom; RenderSettings.customReflectionTexture = AssetDatabase.LoadAssetAtPath<Cubemap>(Gen + "sky_reflection.asset"); RenderSettings.reflectionIntensity = 0.6f;
        RenderSettings.fog = true; RenderSettings.fogMode = FogMode.Linear; RenderSettings.fogColor = Hex(0xc3d6e4); RenderSettings.fogStartDistance = 90; RenderSettings.fogEndDistance = 330;
        string skyPath = Gen + "m_sky.mat"; var sky = AssetDatabase.LoadAssetAtPath<Material>(skyPath); if (!sky) { sky = new Material(Shader.Find("Umpire/SkyGradient")); AssetDatabase.CreateAsset(sky, skyPath); }
        sky.shader = Shader.Find("Umpire/SkyGradient"); sky.SetColor("_Top", Hex(0x3f93ea)); sky.SetColor("_Horizon", Hex(0xc8e4fa)); RenderSettings.skybox = sky;

        string vpPath = Gen + "post.asset"; var vp = AssetDatabase.LoadAssetAtPath<VolumeProfile>(vpPath);
        if (vp) { AssetDatabase.DeleteAsset(vpPath); vp = null; }
        {
            vp = ScriptableObject.CreateInstance<VolumeProfile>(); AssetDatabase.CreateAsset(vp, vpPath);
            V2<Tonemapping>(vp, t => t.mode.Override(TonemappingMode.ACES));
            V2<Bloom>(vp, b => { b.threshold.Override(1.05f); b.intensity.Override(0.25f); b.scatter.Override(0.6f); b.maxIterations.Override(4); });
            V2<ColorAdjustments>(vp, c => { c.postExposure.Override(0.35f); c.contrast.Override(4); c.saturation.Override(-6); });
            V2<WhiteBalance>(vp, w => w.temperature.Override(6));
            V2<Vignette>(vp, v => { v.intensity.Override(0.2f); v.smoothness.Override(0.5f); });
        }
        var vol = new GameObject("Post").AddComponent<Volume>(); vol.isGlobal = true; vol.sharedProfile = vp;

        var camGo = new GameObject("Main Camera", typeof(Camera), typeof(AudioListener)); camGo.tag = "MainCamera"; var cam = camGo.GetComponent<Camera>(); cam.nearClipPlane = 0.1f; cam.farClipPlane = 400; cam.clearFlags = CameraClearFlags.Skybox;
        var cd = cam.GetUniversalAdditionalCameraData(); cd.renderPostProcessing = true; cd.dithering = true;

        Camera Inset(string n)
        {
            var c = new GameObject(n).AddComponent<Camera>(); c.nearClipPlane = 0.05f; c.farClipPlane = 250; c.fieldOfView = 30; c.depth = n == "CamA" ? 1 : 2; c.enabled = false;
            var d = c.GetUniversalAdditionalCameraData(); d.renderPostProcessing = true; d.renderShadows = false; return c;
        }

        // players
        var group = new GameObject("Players").transform; var props = UnityEngine.Object.Instantiate(Load("players")); var body = Load("players_rb");
        glove = UnityEngine.Object.Instantiate(Load("glove_scan")); glove.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
        props.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
        BakeMotions(props);
        {   // how high is the mound?
            sc = AssetDatabase.LoadAssetAtPath<Scenario>(AssetDatabase.GUIDToAssetPath(AssetDatabase.FindAssets("t:Scenario")[0]));
            float top = 0; var hb = new float[8]; foreach (var mf in UnityEngine.Object.FindObjectsByType<MeshFilter>(FindObjectsInactive.Exclude)) foreach (var v in mf.sharedMesh.vertices) { var w = mf.transform.TransformPoint(v); float r = M.Flat(w - sc.mound).magnitude; if (r < 4 && w.y < 1) { int b = (int)(r * 2); hb[b] = Mathf.Max(hb[b], w.y); top = Mathf.Max(top, w.y); } }
            sc.mound.y = top; EditorUtility.SetDirty(sc); Debug.Log("UMP mound heights by half metre: " + string.Join(" ", hb.Select(x => x.ToString("0.00"))));
        }
        var rigs = new[] {
            new Opt { id = "F1B" }, new Opt { id = "SS", v = "B" }, new Opt { id = "3B" }, new Opt { id = "2B", v = "B" }, new Opt { id = "P", v = "B" }, new Opt { id = "C", capColor = 0x1b1d22 },
            new Opt { id = "U", kit = "ump", capColor = 0x111317, glove = false }, new Opt { id = "R", kit = "away", v = "B", helmet = true, bat = true, glove = false, cap = false },
            new Opt { id = "LF", v = "B" }, new Opt { id = "CF" }, new Opt { id = "RF", v = "B" } }.Select(o => MakePlayer(o, props, body, group)).ToArray();

        // ball
        var ball = new GameObject("Ball").transform;
        foreach (var (n, m) in new[] { ("ball", Mat("ball", Hex(0xf6f4ee), 0.4f)), ("seam", Mat("seam", Hex(0xc4232b), 0.3f)) })
        { var g = new GameObject(n, typeof(MeshFilter), typeof(MeshRenderer)); g.transform.SetParent(ball, false); g.GetComponent<MeshFilter>().sharedMesh = props.GetComponentsInChildren<Transform>(true).First(t => t.name == n).GetComponent<MeshFilter>().sharedMesh; g.GetComponent<MeshRenderer>().sharedMaterial = m; }
        UnityEngine.Object.DestroyImmediate(props); UnityEngine.Object.DestroyImmediate(glove);
        mats["ball"].EnableKeyword("_EMISSION"); mats["ball"].SetColor("_EmissionColor", Color.white * 0.12f);
        var trail = ball.gameObject.AddComponent<TrailRenderer>(); trail.time = 0.1f; trail.startWidth = 0.07f; trail.endWidth = 0; trail.emitting = false; trail.minVertexDistance = 0.05f; trail.shadowCastingMode = ShadowCastingMode.Off;
        var tm = Unlit("trail", new Color(1, 1, 1, 0.35f)); Transparent(tm); trail.sharedMaterial = tm;

        // dust puff
        Pixels2Dust(); var dg = new GameObject("Dust"); var ps = dg.AddComponent<ParticleSystem>(); var main = ps.main; main.playOnAwake = false; main.loop = false; main.duration = 0.5f; main.startLifetime = 0.7f; main.startSpeed = 0.8f; main.startSize = new ParticleSystem.MinMaxCurve(0.15f, 0.35f); main.startColor = new Color(0.72f, 0.52f, 0.38f, 0.5f); main.maxParticles = 20; main.gravityModifier = 0.05f;
        var em = ps.emission; em.rateOverTime = 0; em.SetBursts(new[] { new ParticleSystem.Burst(0, 10) }); var sh = ps.shape; sh.shapeType = ParticleSystemShapeType.Hemisphere; sh.radius = 0.1f; dg.transform.rotation = Quaternion.Euler(-90, 0, 0);
        var col = ps.colorOverLifetime; col.enabled = true; var gr = new Gradient(); gr.SetKeys(new[] { new GradientColorKey(Color.white, 0), new GradientColorKey(Color.white, 1) }, new[] { new GradientAlphaKey(1, 0), new GradientAlphaKey(0, 1) }); col.color = gr; var size = ps.sizeOverLifetime; size.enabled = true; size.size = new ParticleSystem.MinMaxCurve(1, AnimationCurve.Linear(0, 0.5f, 1, 1.8f));
        var dm = Unlit("dust", Color.white); dm.shader = Shader.Find("Universal Render Pipeline/Particles/Unlit"); dm.SetTexture("_BaseMap", T(Gen + "dust.png")); Transparent(dm); var pr = dg.GetComponent<ParticleSystemRenderer>(); pr.sharedMaterial = dm; pr.shadowCastingMode = ShadowCastingMode.Off;

        var gf = new GameObject("Game").AddComponent<GameFlow>(); gf.scenario = sc; gf.cam = cam; gf.players = rigs; gf.ball = ball; gf.trail = trail; gf.dust = ps; gf.fontRegular = fonts[0]; gf.fontBold = fonts[1]; gf.fontBlack = fonts[2]; gf.camA = Inset("CamA"); gf.camB = Inset("CamB");
        EditorSceneManager.MarkSceneDirty(scene); EditorSceneManager.SaveScene(scene, ScenePath);
        EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
    }
    static void V2<C>(VolumeProfile p, Action<C> f) where C : VolumeComponent { var c = p.Add<C>(true); c.SetAllOverridesTo(false); f(c); c.hideFlags = HideFlags.HideInInspector | HideFlags.HideInHierarchy; AssetDatabase.AddObjectToAsset(c, p); EditorUtility.SetDirty(p); }
    /* ---------------- cloth and skin: derived from the Rocketbox kit textures ---------------- */
    static Texture2D Jpg(string n) { var t = new Texture2D(2, 2); t.LoadImage(File.ReadAllBytes(Tex + n + ".jpg")); return t; }
    static bool IsSkin(Color c) { Color.RGBToHSV(c, out float h, out float s, out float v); return (h < 0.11f || h > 0.97f) && s > 0.22f && s < 0.85f && v > 0.22f; }
    static void Rgba(string name, int n, Func<int, int, Color> f, bool srgb)
    {
        if (File.Exists(Gen + name)) return; var t = new Texture2D(n, n, TextureFormat.RGBA32, false); var px = new Color[n * n];
        for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) px[y * n + x] = f(x, y);
        t.SetPixels(px); t.Apply(); SavePng(t, name, i => { i.sRGBTexture = srgb; i.maxTextureSize = n; i.alphaIsTransparency = false; });
    }
    static void KitTextures()
    {
        // a knit: rows of small v-shaped stitches
        float Knit(int x, int y) { float u = Mathf.Repeat(x / 16f, 1) - 0.5f, v = Mathf.Repeat(y / 16f + Mathf.Abs(u) * 0.8f, 1); return Mathf.Sin(v * Mathf.PI) * (0.6f + 0.4f * Mathf.Cos(u * 2 * Mathf.PI)); }
        Pixels("knit_n.png", 128, 128, (x, y) => { float dx = Knit(x + 1, y) - Knit(x - 1, y), dy = Knit(x, y + 1) - Knit(x, y - 1); var n = new Vector3(-dx * 0.9f, -dy * 0.9f, 1).normalized; return new Color(n.x * 0.5f + 0.5f, n.y * 0.5f + 0.5f, n.z * 0.5f + 0.5f); }, i => { i.textureType = TextureImporterType.NormalMap; i.maxTextureSize = 128; });
        foreach (var k in new[] { "home", "away", "ump" })
        {
            // the trousers were painted with clipped tones; flatten those and let the folds come from the normal map
            var lo = Jpg("lower_" + k); var all = lo.GetPixels(); Color.RGBToHSV(lo.GetPixel(512, 512), out _, out _, out float mid);
            var cloth = all.Where(c => { Color.RGBToHSV(c, out _, out float s, out float v); return s < 0.35f && Mathf.Abs(v - mid) < 0.35f && v > 0.14f; }).ToArray();
            float r = cloth.Average(c => c.r), g = cloth.Average(c => c.g), b = cloth.Average(c => c.b), lum = (r + g + b) / 3;
            Debug.Log($"UMP trousers {k}: {r:0.00} {g:0.00} {b:0.00} from {cloth.Length}"); if (k == "home") { r = 0.90f; g = 0.885f; b = 0.85f; lum = 0.88f; }
            Rgba("kit_lower_" + k + ".png", 1024, (x, y) => { var c = all[y * 1024 + x]; float l = (c.r + c.g + c.b) / 3; Color.RGBToHSV(c, out _, out float s, out float v); float w = s < 0.35f ? Mathf.Clamp01((v - 0.12f) / 0.08f) : 0; float q = 1 + Mathf.Clamp((l - lum) / lum, -0.5f, 0.5f) * 0.28f; return Color.Lerp(c, new Color(r * q, g * q, b * q), w); }, true);
            foreach (var m in new[] { "A", "B" })
            {
                var up = Jpg("upper" + m + "_" + k); var p = up.GetPixels(); int N = up.width;
                bool Arm(int x, int y) => y < N * 0.42f && (x < N * 0.30f || x > N * 0.70f);
                var arm = p.Where((c, i) => Arm(i % N, i / N) && IsSkin(c)).ToArray(); var skin = new Color(arm.Average(c => c.r), arm.Average(c => c.g), arm.Average(c => c.b));
                bool Forearm(int x, int y) => y > N * 0.2f && y < N * 0.42f && (x < N * 0.22f || x > N * 0.78f);
                for (int i = 0; i < p.Length; i++) { Color.RGBToHSV(p[i], out _, out float s, out float v); if (Forearm(i % N, i / N) && s < 0.22f && v > 0.5f) p[i] = skin; }
                Rgba("kit_upper" + m + "_" + k + ".png", N, (x, y) => { var c = p[y * N + x]; c.a = 1; return c; }, true);
                // smoothness in alpha, cloth mask in alpha of a second map, skin glow
                Rgba("kit_upper" + m + "_" + k + "_s.png", 512, (x, y) => new Color(0, 0, 0, IsSkin(p[y * N / 512 * N + x * N / 512]) ? 0.42f : 0.1f), false);
                Rgba("kit_upper" + m + "_" + k + "_m.png", 512, (x, y) => new Color(0, 0, 0, IsSkin(p[y * N / 512 * N + x * N / 512]) ? 0 : 1), false);
                Rgba("kit_upper" + m + "_" + k + "_e.png", 512, (x, y) => { var c = p[y * N / 512 * N + x * N / 512]; return IsSkin(c) ? new Color(c.r, c.g * 0.62f, c.b * 0.48f) : Color.black; }, true);
            }
        }
        foreach (var h in new[] { "headA", "headB" })
        {
            var t = Jpg(h); var p = t.GetPixels(); int N = t.width;
            Rgba("kit_" + h + "_s.png", 512, (x, y) => new Color(0, 0, 0, IsSkin(p[y * N / 512 * N + x * N / 512]) ? 0.44f : 0.18f), false);
            Rgba("kit_" + h + "_e.png", 512, (x, y) => { var c = p[y * N / 512 * N + x * N / 512]; return IsSkin(c) ? new Color(c.r, c.g * 0.62f, c.b * 0.48f) : Color.black; }, true);
        }
    }
    static Material Refine(Material m, string bas, string maps, bool knit, float bump)
    {
        if (bas != null) m.SetTexture("_BaseMap", T(Gen + bas + ".png")); m.SetFloat("_BumpScale", bump);
        if (maps != null)
        {
            m.SetTexture("_MetallicGlossMap", T(Gen + maps + "_s.png")); m.EnableKeyword("_METALLICSPECGLOSSMAP"); m.SetFloat("_Smoothness", 1);
            m.EnableKeyword("_EMISSION"); m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeDirectEmission; m.SetTexture("_EmissionMap", T(Gen + maps + "_e.png")); m.SetColor("_EmissionColor", Color.white * 0.09f);
            if (knit) m.SetTexture("_DetailMask", T(Gen + maps + "_m.png"));
        }
        if (knit) { m.SetTexture("_DetailNormalMap", T(Gen + "knit_n.png")); m.SetTextureScale("_DetailAlbedoMap", Vector2.one * 64); m.SetFloat("_DetailNormalMapScale", 0.4f); m.EnableKeyword("_DETAIL_MULX2"); }
        EditorUtility.SetDirty(m); return m;
    }
    // the long hair of body B stands out under a cap: draw it in to the skull
    static Mesh tucked;
    static void TuckHair(SkinnedMeshRenderer r, Bounds helm)
    {
        if (!tucked)
        {
            var src = r.sharedMesh; var m = UnityEngine.Object.Instantiate(src); m.name = "upperB_tucked"; var vs = m.vertices; var uv = m.uv; var bw = m.boneWeights; var bp = m.bindposes; var bones = r.bones; var tex = Jpg("headB"); int sub = -1;
            for (int i = 0; i < r.sharedMaterials.Length; i++) if (r.sharedMaterials[i].name.Contains("head")) sub = i;
            float rx = helm.extents.x * 0.79f; var c = new Vector3(helm.center.x, helm.max.y - rx * 1.2f, helm.min.z + rx * 1.25f); int moved = 0; float far = 0;
            var head = new HashSet<int>(m.GetTriangles(sub)); Matrix4x4 B(int i) => bones[i].localToWorldMatrix * bp[i];
            foreach (int i in head)
            {
                var mx = new Matrix4x4(); Matrix4x4[] ms = { B(bw[i].boneIndex0), B(bw[i].boneIndex1), B(bw[i].boneIndex2), B(bw[i].boneIndex3) }; float[] ws = { bw[i].weight0, bw[i].weight1, bw[i].weight2, bw[i].weight3 };
                for (int e = 0; e < 16; e++) mx[e] = ms[0][e] * ws[0] + ms[1][e] * ws[1] + ms[2][e] * ws[2] + ms[3][e] * ws[3];
                var w = mx.MultiplyPoint3x4(vs[i]); var px = tex.GetPixelBilinear(uv[i].x, uv[i].y); if (px.grayscale > 0.25f || (w.z > c.z + rx * 0.75f && w.y < c.y + rx * 0.1f)) continue;
                var d = w - c; var n = new Vector3(d.x / rx, d.y / (rx * 1.1f), d.z / (rx * 1.12f)); if (d.y < 0) n *= 1.12f; far = Mathf.Max(far, n.magnitude); if (n.magnitude <= 1) continue;
                vs[i] = mx.inverse.MultiplyPoint3x4(c + d / n.magnitude); moved++;
            }
            m.vertices = vs; m.RecalculateNormals(); var keep = src.normals; var nn = m.normals; for (int i = 0; i < nn.Length; i++) if (!head.Contains(i)) nn[i] = keep[i]; m.normals = nn;
            Debug.Log($"UMP hair tucked: {moved} of {head.Count}, farthest {far:0.00}"); string path = Gen + "upperB_tucked.asset"; AssetDatabase.DeleteAsset(path); AssetDatabase.CreateAsset(m, path); tucked = m;
        }
        r.sharedMesh = tucked;
    }

    static void Pixels2Dust()
    {
        if (File.Exists(Gen + "dust.png")) return; var t = new Texture2D(64, 64, TextureFormat.RGBA32, false);
        for (int y = 0; y < 64; y++) for (int x = 0; x < 64; x++) t.SetPixel(x, y, new Color(1, 1, 1, Sm(1, 0, new Vector2(x - 31.5f, y - 31.5f).magnitude / 31.5f)));
        SavePng(t, "dust.png", i => { i.alphaIsTransparency = true; i.wrapMode = TextureWrapMode.Clamp; });
    }

    /* ---------------- stills, to judge the look without a Web build (run without -nographics) ---------------- */
    [MenuItem("Umpire/3. Stills")]
    public static void Stills()
    {
        EditorSceneManager.OpenScene(ScenePath); var g = UnityEngine.Object.FindFirstObjectByType<GameFlow>(); var fig = g.players.ToDictionary(p => p.id);
        Directory.CreateDirectory("Build/stills"); var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB); g.cam.targetTexture = rt; GameFlow.Ambient(); foreach (var sm in UnityEngine.Object.FindObjectsByType<SkinnedMeshRenderer>(FindObjectsInactive.Include)) sm.forceMatrixRecalculationPerRender = true;
        void Shot(string n) { g.cam.Render(); RenderTexture.active = rt; var t = new Texture2D(1280, 720, TextureFormat.RGB24, false); t.ReadPixels(new Rect(0, 0, 1280, 720), 0, 0); t.Apply(); File.WriteAllBytes("Build/stills/" + n + ".png", t.EncodeToPNG()); RenderTexture.active = null; }
        PlayModel.Set(g.cam, new Vector3(-12, 11, -14), new Vector3(4, 1, 18), 50);
        var done = new HashSet<PlayKind>();
        for (int seed = 1; seed < 80; seed++)
        {
            UnityEngine.Random.InitState(seed); int idx = done.Count == 0 ? 0 : 9; var p = new PlayModel(g.scenario, fig, g.ball, g.trail, g.dust, idx, true); if (!done.Add(p.kind)) continue;
            void At(string n, float t, bool replay) { p.Tick(t); if (replay) p.ReplayCam(g.cam); else p.LiveCam(g.cam, t); Shot(p.kind + "_" + n); }
            if (done.Count == 1) { p.Tick(p.tStart); Shot("title"); At("1start", p.tStart, false); At("2field", p.tField, false); }
            if (done.Count == 1) { foreach (var (n, t, pos, look) in new[] { ("a_pitch", p.tPitch, new Vector3(3, 1.6f, 13), g.scenario.mound + Vector3.up), ("b_stance", p.tPitch, new Vector3(-2.5f, 1.5f, 3.2f), new Vector3(1, 1, 0)), ("c_hit", p.tHit, new Vector3(-2.5f, 1.5f, 3.2f), new Vector3(1, 1, 0)), ("k_1b", p.tR, g.scenario.Bag + new Vector3(1.6f, 1.5f, -1.8f), g.scenario.Bag + Vector3.up * 1.25f), ("k_pitcher", 0f, g.scenario.mound + new Vector3(0.8f, 1.6f, -1.7f), g.scenario.mound + Vector3.up * 1.35f), ("k_bat", p.tPitch, new Vector3(-0.2f, 1.6f, 1.6f), new Vector3(0.9f, 1.35f, 0)), ("d_run0", p.tS + 0.35f, new Vector3(-1, 1.5f, 5), new Vector3(1.5f, 1, 1)), ("e_throw", 0f, p.th.field + new Vector3(3, 1.6f, -3), p.th.field + Vector3.up) }) { p.Tick(t); PlayModel.Set(g.cam, pos, look, 45); Shot("m_" + n); } for (int q = 0; q < 6; q++) At("r" + q, p.tR + (q - 3) * 0.12f, true); }
            At("3catch", p.tB - 0.05f, false); At("4freeze", p.tFreeze, false); At("5replay", Mathf.Min(p.tK, p.tR), true);
        }
        // do the runner and the first baseman touch?
        string[] jn = Bones.Select(b => b.n).ToArray(); var rad = jn.Select(n => n == "torso" ? 0.17f : n == "pelvis" ? 0.15f : n == "head" ? 0.12f : n.StartsWith("sh") || n.StartsWith("hip") ? 0.1f : 0.06f).ToArray();
        for (int seed = 1; seed < 40; seed++)
        {
            UnityEngine.Random.InitState(seed); var p = new PlayModel(g.scenario, fig, g.ball, g.trail, g.dust, 9, true); float worst = 9; string what = "";
            for (float t = p.tR - 0.5f; t < p.tFreeze; t += 0.03f)
            {
                p.Tick(t); var a = fig["R"].map; var b = fig["F1B"].map;
                for (int i = 0; i < a.Length; i++) for (int j = 0; j < b.Length; j++) { float d = Vector3.Distance(a[i].body.position, b[j].body.position) - rad[i] - rad[j]; if (d < worst) { worst = d; what = $"{jn[i]}/{jn[j]} at {t - p.tR:0.00}"; } }
            }
            Debug.Log($"UMP gap {seed} {p.kind} delta {p.delta:0.000}: {worst:0.00} m {what}");
        }
        Debug.Log("UMP stills " + string.Join(",", done));
    }

    // the ball's path and the tag play, frame by frame (run with graphics)
    public static void BallStills()
    {
        EditorSceneManager.OpenScene(ScenePath); var g = UnityEngine.Object.FindFirstObjectByType<GameFlow>(); var fig = g.players.ToDictionary(p => p.id); var sc = g.scenario;
        Directory.CreateDirectory("Build/stills"); var rt = new RenderTexture(960, 540, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB); g.cam.targetTexture = rt; GameFlow.Ambient(); foreach (var sm in UnityEngine.Object.FindObjectsByType<SkinnedMeshRenderer>(FindObjectsInactive.Include)) sm.forceMatrixRecalculationPerRender = true;
        void Shot(string n) { g.cam.Render(); RenderTexture.active = rt; var t = new Texture2D(960, 540, TextureFormat.RGB24, false); t.ReadPixels(new Rect(0, 0, 960, 540), 0, 0); t.Apply(); File.WriteAllBytes("Build/stills/" + n + ".png", t.EncodeToPNG()); RenderTexture.active = null; }
        var done = new HashSet<string>();
        for (int seed = 1; seed < 200; seed++)
        {
            UnityEngine.Random.InitState(seed); var p = new PlayModel(sc, fig, g.ball, g.trail, g.dust, 9, true);
            string key = p.kind == PlayKind.Tag ? (done.Contains("tag") ? "tag" + seed : "tag") : p.th.isPitcher ? "bunt" : p.kind == PlayKind.Normal ? "ground" : null; if (key == null || !done.Add(key)) continue;
            if (key == "tag")
            {
                var F = fig["F1B"]; float near = 9;
                for (float t = p.tB - 0.3f; t < p.tFreeze; t += 0.02f) { p.Tick(t); foreach (var tp in F.tip) near = Mathf.Min(near, Vector2.Distance(new Vector2(tp.position.x, tp.position.z), new Vector2(sc.Bag.x, sc.Bag.z))); }
                Debug.Log($"UMP tag seed {seed} delta {p.delta:0.000}: 1B toes come within {near:0.00} m of the bag centre (bag half {sc.bagHalf:0.00}); {p.TagInfo}");
                int i = 0; foreach (var t in new[] { p.tB - 0.1f, p.tB + 0.08f, p.tK, Mathf.Max(p.tK, p.tR) + 0.12f }) { p.Tick(t); p.ReplayCam(g.cam); Shot(key + "_" + i++); }
                continue;
            }
            float lo = 9, gap = 0; for (float t = p.tHit; t < p.tField; t += 0.01f) { p.Tick(t); lo = Mathf.Min(lo, g.ball.position.y); }
            for (float t = p.tField; t < p.tB + 0.5f; t += 0.01f) { p.Tick(t); var hold = t < 0 ? fig[p.th.id].glove.position : fig["F1B"].glove.position; if (t > p.tField && (t < -0.35f || t > p.tB)) gap = Mathf.Max(gap, Vector3.Distance(g.ball.position, t < -0.35f ? hold : fig["F1B"].glove.position)); }
            Debug.Log($"UMP ball {key} seed {seed}: grounder lowest {lo:0.00} m, held ball off its glove by up to {gap:0.00} m, flight {p.tB:0.00} s");
            int k = 0; foreach (var t in new[] { p.tPitch + 0.2f, p.tHit + 0.12f, (p.tHit + p.tField) / 2, p.tField - 0.08f, p.tB * 0.5f, p.tB - 0.03f })
            {
                p.Tick(t); var b = g.ball.position; var side = Vector3.Cross(Vector3.up, (t < p.tField ? new Vector3(0, 0, 1) : (sc.Bag - b)).normalized);
                PlayModel.Set(g.cam, b + side * 4.5f + Vector3.up * 0.5f - (t < p.tField ? Vector3.zero : (sc.Bag - b).normalized * 1.5f), b, 40); Shot("ball_" + key + "_" + k++);
            }
        }
    }

    /* ---------------- Web player ---------------- */
    [MenuItem("Umpire/2. Build Web (release)")] public static void BuildWeb() => Web(true);
    public static void BuildWebFast() => Web(false);
    static void Web(bool release)
    {
        EditorUserBuildSettings.SwitchActiveBuildTarget(NamedBuildTarget.WebGL, BuildTarget.WebGL);
        var t = NamedBuildTarget.WebGL;
        PlayerSettings.SetScriptingBackend(t, ScriptingImplementation.IL2CPP);
        PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Brotli; PlayerSettings.WebGL.decompressionFallback = true;   // GitHub Pages cannot send Content-Encoding
        PlayerSettings.WebGL.dataCaching = true; PlayerSettings.WebGL.exceptionSupport = release ? WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly : WebGLExceptionSupport.FullWithoutStacktrace;
        PlayerSettings.WebGL.debugSymbolMode = WebGLDebugSymbolMode.Off; PlayerSettings.WebGL.memoryGrowthMode = WebGLMemoryGrowthMode.Geometric; PlayerSettings.WebGL.initialMemorySize = 96; PlayerSettings.WebGL.maximumMemorySize = 1024;
        PlayerSettings.WebGL.template = "PROJECT:Umpire"; PlayerSettings.stripEngineCode = true; PlayerSettings.SetManagedStrippingLevel(t, ManagedStrippingLevel.Medium); PlayerSettings.SetIl2CppCodeGeneration(t, Il2CppCodeGeneration.OptimizeSize);
        PlayerSettings.stripUnusedMeshComponents = true; PlayerSettings.SplashScreen.show = false;
        UnityEditor.WebGL.UserBuildSettings.codeOptimization = release ? UnityEditor.WebGL.WasmCodeOptimization.RuntimeSpeed : UnityEditor.WebGL.WasmCodeOptimization.BuildTimes;
        AssetDatabase.SaveAssets();
        var rep = BuildPipeline.BuildPlayer(new BuildPlayerOptions { scenes = new[] { ScenePath }, locationPathName = "Build/Web", target = BuildTarget.WebGL, targetGroup = BuildTargetGroup.WebGL, options = BuildOptions.None });
        Debug.Log($"UMP build {rep.summary.result} {rep.summary.totalSize / 1048576f:0.0} MB in {rep.summary.totalTime}");
        foreach (var f in rep.packedAssets.SelectMany(p => p.contents).GroupBy(c => c.sourceAssetPath).Select(g => (g.Key, s: g.Sum(c => (long)c.packedSize))).OrderByDescending(x => x.s).Take(25)) Debug.Log($"UMP asset {f.s / 1024} KB {f.Key}");
        if (Application.isBatchMode && rep.summary.result != UnityEditor.Build.Reporting.BuildResult.Succeeded) EditorApplication.Exit(3);
    }
}
