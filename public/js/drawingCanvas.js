/**
 * Touch, Mobile & iPad Apple Pencil friendly Drawing Canvas
 * Uses Pointer Events with pressure sensitivity, quadratic smoothing, retina DPR, and undo history.
 */

export class CuteDrawingCanvas {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.onChange = options.onChange || (() => {});

    this.color = options.initialColor || '#6D4C41';
    this.brushSize = options.initialSize || 5;
    this.isEraser = false;

    this.isDrawing = false;
    this.activePointerId = null;
    this.points = [];
    this.strokes = []; // Array of stroke objects for crisp resize + undo!
    this.redoStack = [];
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    this.logicalWidth = 600;
    this.logicalHeight = 420;

    this._bindEvents();
    this.resize();
  }

  _bindEvents() {
    this.canvas.style.touchAction = 'none';

    this._onPointerDown = (e) => {
      // Ignore multi-touch secondary fingers (helps palm rejection on iPad!)
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;

      e.preventDefault();
      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {}

      const pt = this._getPoint(e);
      this.isDrawing = true;
      this.points = [pt];
      this.redoStack = [];

      this.currentStroke = {
        color: this.color,
        size: this.brushSize,
        eraser: this.isEraser,
        points: [pt],
      };

      this._drawDot(pt, this.currentStroke);
    };

    this._onPointerMove = (e) => {
      if (!this.isDrawing || e.pointerId !== this.activePointerId) return;
      e.preventDefault();

      // Use coalesced events when available for buttery smooth Apple Pencil curves
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      for (const ev of events) {
        const pt = this._getPoint(ev);
        const last = this.points[this.points.length - 1];
        const dx = pt.x - last.x;
        const dy = pt.y - last.y;
        if (dx * dx + dy * dy < 1.2) continue;

        this.points.push(pt);
        this.currentStroke.points.push(pt);
        this._drawSmoothSegment(this.currentStroke);
      }
    };

    this._onPointerUp = (e) => {
      if (!this.isDrawing || e.pointerId !== this.activePointerId) return;
      this.isDrawing = false;
      this.activePointerId = null;

      if (this.currentStroke && this.currentStroke.points.length > 0) {
        this.strokes.push(this.currentStroke);
        this.currentStroke = null;
        this.onChange(this.hasContent());
      }
    };

    // Prevent Safari iOS double-tap zoom / scroll bounce on canvas
    this._onTouchStart = (e) => {
      e.preventDefault();
    };

    this.canvas.addEventListener('pointerdown', this._onPointerDown, { passive: false });
    this.canvas.addEventListener('pointermove', this._onPointerMove, { passive: false });
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('touchstart', this._onTouchStart, { passive: false });

    this._resizeObserver = new ResizeObserver(() => this.resize());
    if (this.canvas.parentElement) {
      this._resizeObserver.observe(this.canvas.parentElement);
    }
  }

  _getPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * this.logicalWidth;
    const y = ((e.clientY - rect.top) / rect.height) * this.logicalHeight;
    // Apple Pencil sends real pressure 0..1; touch/mouse often send 0.5 or 0
    const rawPressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.55;
    const pressure = Math.max(0.25, Math.min(1.3, rawPressure * 1.4));
    return { x, y, p: pressure };
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.round(this.logicalWidth * this.dpr);
    this.canvas.height = Math.round(this.logicalHeight * this.dpr);
    this.redrawAll();
  }

  _applyStrokeStyle(stroke, pressure = 0.75) {
    const ctx = this.ctx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (stroke.eraser) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.fillStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = stroke.size * 2.4;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = Math.max(1.5, stroke.size * pressure);
    }
  }

  _drawDot(pt, stroke) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    this._applyStrokeStyle(stroke, pt.p);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawSmoothSegment(stroke) {
    const pts = stroke.points;
    const n = pts.length;
    if (n < 2) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const p2 = pts[n - 1];
    const p1 = pts[n - 2];
    this._applyStrokeStyle(stroke, (p1.p + p2.p) * 0.5);

    ctx.beginPath();
    if (n === 2) {
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
    } else {
      const p0 = pts[n - 3];
      const mid1x = (p0.x + p1.x) / 2;
      const mid1y = (p0.y + p1.y) / 2;
      const mid2x = (p1.x + p2.x) / 2;
      const mid2y = (p1.y + p2.y) / 2;
      ctx.moveTo(mid1x, mid1y);
      ctx.quadraticCurveTo(p1.x, p1.y, mid2x, mid2y);
    }
    ctx.stroke();
    ctx.restore();
  }

  redrawAll() {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.restore();

    for (const stroke of this.strokes) {
      if (stroke.points.length === 1) {
        this._drawDot(stroke.points[0], stroke);
      } else {
        const temp = { ...stroke, points: [] };
        for (let i = 0; i < stroke.points.length; i++) {
          temp.points.push(stroke.points[i]);
          if (i === 0) {
            this._drawDot(stroke.points[0], temp);
          } else {
            this._drawSmoothSegment(temp);
          }
        }
      }
    }
  }

  setColor(color) {
    this.color = color;
    this.isEraser = false;
  }

  setSize(size) {
    this.brushSize = Number(size) || 5;
  }

  setEraser(enabled) {
    this.isEraser = Boolean(enabled);
  }

  undo() {
    if (this.strokes.length === 0) return;
    const removed = this.strokes.pop();
    this.redoStack.push(removed);
    this.redrawAll();
    this.onChange(this.hasContent());
  }

  redo() {
    if (this.redoStack.length === 0) return;
    const restored = this.redoStack.pop();
    this.strokes.push(restored);
    this.redrawAll();
    this.onChange(this.hasContent());
  }

  clear() {
    if (this.strokes.length === 0) return;
    this.strokes = [];
    this.redoStack = [];
    this.redrawAll();
    this.onChange(false);
  }

  hasContent() {
    return this.strokes.some((s) => !s.eraser);
  }

  toDataURL() {
    if (!this.hasContent()) return null;
    // Render onto a crisp 2x export canvas
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = this.logicalWidth * 2;
    exportCanvas.height = this.logicalHeight * 2;
    const ectx = exportCanvas.getContext('2d');
    ectx.drawImage(this.canvas, 0, 0, exportCanvas.width, exportCanvas.height);
    return exportCanvas.toDataURL('image/png');
  }

  /**
   * Compact vector export for static URL sharing (#m=...) — typically ~1-3 KB!
   */
  toCompactStrokes() {
    if (!this.hasContent()) return null;
    return this.strokes.map((s) => {
      // Subsample dense points slightly while keeping smooth curves
      const pts = [];
      const src = s.points;
      for (let i = 0; i < src.length; i++) {
        if (i === 0 || i === src.length - 1 || i % 2 === 0) {
          pts.push([Math.round(src[i].x), Math.round(src[i].y)]);
        }
      }
      return {
        c: s.eraser ? '' : s.color,
        s: Math.round(s.size),
        e: s.eraser ? 1 : 0,
        p: pts,
      };
    });
  }

  static renderStrokesToDataURL(compactStrokes, logicalW = 600, logicalH = 420) {
    if (!Array.isArray(compactStrokes) || compactStrokes.length === 0) return null;
    const scale = 2;
    const c = document.createElement('canvas');
    c.width = logicalW * scale;
    c.height = logicalH * scale;
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const s of compactStrokes) {
      const pts = s.p || [];
      if (!pts.length) continue;
      if (s.e) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.lineWidth = (s.s || 5) * 2.4;
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = s.c || '#5D4037';
        ctx.fillStyle = s.c || '#5D4037';
        ctx.lineWidth = Math.max(1.5, (s.s || 5) * 0.85);
      }

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0], pts[0][1], ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i][0] + pts[i + 1][0]) / 2;
          const midY = (pts[i][1] + pts[i + 1][1]) / 2;
          ctx.quadraticCurveTo(pts[i][0], pts[i][1], midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last[0], last[1]);
        ctx.stroke();
      }
    }
    return c.toDataURL('image/png');
  }

  destroy() {
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerUp);
    this.canvas.removeEventListener('touchstart', this._onTouchStart);
    if (this._resizeObserver) this._resizeObserver.disconnect();
  }
}
