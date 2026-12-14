/**
 * 极光底：四团缓慢漂移的色块。
 *
 * 为什么不用一张静态渐变：LiquidGlass 的观感来自「玻璃后面的东西是活的」——
 * 背景若不动，clear glass 只会是一块灰面。四团色块各自以不同周期漂移/呼吸，
 * 面板的半透明与折射才有可读的变化。
 *
 * 只用 transform 动画（合成层友好），色块本身是 radial-gradient，不再叠 blur 滤镜。
 */
export function AmbientBackdrop() {
  return (
    <div className="app-aurora" aria-hidden="true">
      <span className="aurora-blob aurora-blob--1" />
      <span className="aurora-blob aurora-blob--2" />
      <span className="aurora-blob aurora-blob--3" />
      <span className="aurora-blob aurora-blob--4" />
    </div>
  )
}
