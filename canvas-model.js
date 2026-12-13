(() => {
  const A4_PAGE = Object.freeze({
    width: 794,
    height: 1123,
    aspectRatio: 794 / 1123
  });
  const ZOOM = Object.freeze({
    min: 0.5,
    max: 2,
    step: 0.1
  });

  window.CanvasModel = Object.freeze({
    A4_PAGE,
    ZOOM,
    getA4DisplaySize(zoom) {
      return {
        width: Math.round(A4_PAGE.width * zoom),
        height: Math.round(A4_PAGE.height * zoom)
      };
    },
    getLogicalPoint(clientX, clientY, rect) {
      return {
        x: (clientX - rect.left) * A4_PAGE.width / rect.width,
        y: (clientY - rect.top) * A4_PAGE.height / rect.height
      };
    }
  });
})();
