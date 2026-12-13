window.CanvasHistory = class CanvasHistory {
  constructor(snapshotter, restorer, onChange, limit = 100) {
    this.snapshotter = snapshotter;
    this.restorer = restorer;
    this.onChange = onChange;
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
    this.transaction = null;
  };

  snapshot() {
    return this.snapshotter();
  }

  equal(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }

  push(snapshot = this.snapshot(), force = false) {
    if (!snapshot || (!force && this.equal(snapshot, this.snapshot()))) return false;
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
    this.onChange();
    return true;
  }

  begin() {
    if (!this.transaction) this.transaction = this.snapshot();
  }

  commit() {
    if (!this.transaction) return false;
    const snapshot = this.transaction;
    this.transaction = null;
    return this.push(snapshot);
  }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.snapshot());
    this.restorer(this.undoStack.pop());
    this.onChange();
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.snapshot());
    this.restorer(this.redoStack.pop());
    this.onChange();
    return true;
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }
}
