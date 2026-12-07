namespace RemotePlay.Models.PlayStation
{
    public class SessionConfig
    {
        public int ControlPort { get; set; } = 9295; // 注册/控制端口（沿用注册）
        public int VideoPort { get; set; } = 9296;
        public int InputPort { get; set; } = 9297;

        public int ConnectTimeoutMs { get; set; } = 5000;
        public int ReadTimeoutMs { get; set; } = 5000;

        // 兼容 PS4/PS5 的 RP 版本标记
        public string RpVersionPs4 { get; set; } = "10.0";
        public string RpVersionPs5 { get; set; } = "1.0";

        // 默认流参数（PS5/iPad Safari 默认使用 H.264 + 60fps 以获得最佳兼容性与低延迟）
        public string DefaultResolution { get; set; } = "720p";
        public string DefaultFps { get; set; } = "60";
        public string DefaultQuality { get; set; } = "default";
        public string DefaultStreamType { get; set; } = "1"; // 1 = H.264 / AVC
    }
}
