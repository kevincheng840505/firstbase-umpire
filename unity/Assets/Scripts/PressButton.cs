using System;
using UnityEngine;
using UnityEngine.EventSystems;

/// <summary>Fires on press, not on release.</summary>
public class PressButton : MonoBehaviour, IPointerDownHandler
{
    public Action onPress; public CanvasGroup group; bool on = true;
    public bool Interactable { get => on; set { on = value; group.alpha = value ? 1 : 0.45f; } }
    public void OnPointerDown(PointerEventData e) { if (on) onPress?.Invoke(); }
}
