using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

/// <summary>Close-ups of the fielders' gloves, to check the models and how they sit on the hand.
/// Writes Build/stills/glove_*.png. Run in the editor or batch mode without -nographics.</summary>
public static class GloveShots
{
    [MenuItem("Umpire/4. Glove stills")]
    public static void Run()
    {
        EditorSceneManager.OpenScene("Assets/Scenes/FirstBase.unity"); var g = Object.FindFirstObjectByType<GameFlow>(); var fig = g.players.ToDictionary(p => p.id);
        Directory.CreateDirectory("Build/stills"); var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB); g.cam.targetTexture = rt; GameFlow.Ambient();
        foreach (var sm in Object.FindObjectsByType<SkinnedMeshRenderer>(FindObjectsInactive.Include)) sm.forceMatrixRecalculationPerRender = true;
        void Shot(string n) { g.cam.Render(); RenderTexture.active = rt; var t = new Texture2D(1280, 720, TextureFormat.RGB24, false); t.ReadPixels(new Rect(0, 0, 1280, 720), 0, 0); t.Apply(); File.WriteAllBytes("Build/stills/glove_" + n + ".png", t.EncodeToPNG()); RenderTexture.active = null; }
        Random.InitState(1); var p = new PlayModel(g.scenario, fig, g.ball, g.trail, g.dust, 0, true);
        p.Tick(p.tStart);
        foreach (var id in new[] { "F1B", "SS", "CF", "C" })
        {
            var r = fig[id]; var pk = r.glove.position; var fw = r.transform.forward; var right = r.transform.right;
            PlayModel.Set(g.cam, pk + fw * 0.9f + Vector3.up * 0.25f + right * 0.25f, pk, 30); Shot(id + "_front");
            PlayModel.Set(g.cam, pk - right * 0.9f + Vector3.up * 0.2f + fw * 0.2f, pk, 30); Shot(id + "_side");
            PlayModel.Set(g.cam, r.transform.position + fw * 3.2f + Vector3.up * 1.3f, r.transform.position + Vector3.up * 1.0f, 40); Shot(id + "_body");
        }
        // the first baseman taking the throw, seen from the umpire's side
        p.Tick(p.tB - 0.05f); var f = fig["F1B"];
        PlayModel.Set(g.cam, f.glove.position + new Vector3(1.4f, 0.3f, -1.2f), f.glove.position, 32); Shot("F1B_catch");
        Debug.Log("UMP glove stills");
    }
}
