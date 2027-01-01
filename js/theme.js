// ธีม สว่าง / มืด / ตามระบบ (ค่าเริ่มต้น)
// โหลดใน <head> แบบไม่ defer ก่อน css/app.css: ตั้ง data-theme ให้เสร็จก่อนวาดครั้งแรก จอจะได้ไม่แวบขาว
const TH_KEY = 'folio_theme', TH_DARK = matchMedia('(prefers-color-scheme: dark)');
function thPref() { const v = localStorage.getItem(TH_KEY); return v === 'light' || v === 'dark' ? v : 'auto'; }
function thApply() {
  const pref = thPref(), dark = pref === 'dark' || (pref === 'auto' && TH_DARK.matches), root = document.documentElement, was = root.dataset.theme;
  root.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = dark ? '#261D21' : '#D95070';
  document.querySelectorAll('#thPick button').forEach(b => { const on = b.dataset.v === pref; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  // กราฟเป็น canvas ไม่ตาม CSS เอง → วาดใหม่ด้วยสีของธีมใหม่
  if (was && was !== root.dataset.theme && typeof billRender === 'function' && typeof nwPaint === 'function') {
    if (document.getElementById('page-bills').classList.contains('active')) billRender();
    nwPaint();
  }
}
function thSet(v) { if (v === 'auto') localStorage.removeItem(TH_KEY); else localStorage.setItem(TH_KEY, v); thApply(); }
TH_DARK.addEventListener('change', thApply);
window.addEventListener('storage', e => { if (e.key === TH_KEY) thApply(); });
document.addEventListener('DOMContentLoaded', thApply);
thApply();
