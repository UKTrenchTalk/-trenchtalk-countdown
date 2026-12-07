// out21: drag a bottom sheet down to close it (phones). Spread the returned handlers on the sheet element.
import { useRef } from "react";
export function useSheetDrag(onClose) {
  const st = useRef(null);
  return {
    onTouchStart(e) {
      const sheet = e.currentTarget;
      // Only start from the grip/header, or when the sheet is scrolled to the top.
      const fromHandle = e.target.closest?.(".tt-cm-sheet-grip, .tt-cm-sheet-head");
      if (!fromHandle && sheet.scrollTop > 0) { st.current = null; return; }
      st.current = { y: e.touches[0].clientY, dy: 0, sheet, handle: Boolean(fromHandle) };
    },
    onTouchMove(e) {
      const s = st.current; if (!s) return;
      s.dy = Math.max(0, e.touches[0].clientY - s.y);
      if (s.dy > 6 || s.handle) { s.sheet.style.transition = "none"; s.sheet.style.transform = `translate3d(0, ${s.dy}px, 0)`; }
    },
    onTouchEnd() {
      const s = st.current; st.current = null; if (!s) return;
      s.sheet.style.transition = "transform .22s cubic-bezier(.2, .9, .25, 1)";
      if (s.dy > 110) { s.sheet.style.transform = "translate3d(0, 100%, 0)"; setTimeout(onClose, 180); }
      else s.sheet.style.transform = "";
    },
  };
}
