using System;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

/// <summary>Fires on press, not on release. The face sinks while it is held.</summary>
public class PressButton : MonoBehaviour, IPointerDownHandler, IPointerUpHandler
{
    public Action onPress; public RectTransform face; public float travel = 1;
    public Image faceImage, edgeImage; public Color faceColor, offColor, edgeColor, edgeOff, textColor, textOff; public TMP_Text label, sub;
    bool on = true; GameObject outline;

    public bool Interactable
    {
        get => on;
        set
        {
            on = value; faceImage.color = on ? faceColor : offColor;
            if (edgeImage) edgeImage.color = on ? edgeColor : edgeOff;
            if (sub) { label.color = sub.color = on ? textColor : textOff; }
        }
    }
    public void Chosen(bool v, Sprite ring)
    {
        if (v && !outline)
        {
            outline = new GameObject("Outline", typeof(RectTransform)); var r = (RectTransform)outline.transform; r.SetParent(face, false);
            r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one; r.sizeDelta = Vector2.one * 10;
            var i = outline.AddComponent<Image>(); i.sprite = ring; i.type = Image.Type.Sliced; i.fillCenter = false; i.pixelsPerUnitMultiplier = 3.2f; i.raycastTarget = false;
        }
        if (outline) outline.SetActive(v);
    }
    public void OnPointerDown(PointerEventData e) { if (!on) return; face.anchoredPosition = new Vector2(0, -travel); onPress?.Invoke(); }
    public void OnPointerUp(PointerEventData e) => face.anchoredPosition = Vector2.zero;
    void OnDisable() { if (face) face.anchoredPosition = Vector2.zero; }
}
