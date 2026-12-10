Shader "Umpire/SkyGradient"
{
    Properties { _Top ("Top", Color) = (0.2,0.42,0.75,1) _Horizon ("Horizon", Color) = (0.72,0.83,0.92,1) _Power ("Falloff", Float) = 0.55 }
    SubShader
    {
        Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" }
        Cull Off ZWrite Off
        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            half4 _Top, _Horizon; half _Power;
            struct v2f { float4 pos : SV_POSITION; float3 dir : TEXCOORD0; };
            v2f vert (float4 v : POSITION) { v2f o; o.pos = UnityObjectToClipPos(v); o.dir = v.xyz; return o; }
            half4 frag (v2f i) : SV_Target { return 1.25 * lerp(_Horizon, _Top, pow(saturate(normalize(i.dir).y), _Power)); }
            ENDHLSL
        }
    }
}
