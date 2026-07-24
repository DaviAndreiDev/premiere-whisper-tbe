/**
 * Undo / Redo Stack Manager Module (R2)
 * Compatible with Node.js and CEP browser environment.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.UndoRedoManager = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function deepClone(obj) {
    if (obj === undefined) return undefined;
    if (obj === null) return null;
    return JSON.parse(JSON.stringify(obj));
  }

  function UndoRedoManager(options) {
    var opts = options || {};
    this.maxStackSize = Number.isFinite(opts.maxStackSize) && opts.maxStackSize > 0 ? opts.maxStackSize : 50;
    this.undoStack = [];
    this.redoStack = [];
  }

  UndoRedoManager.prototype.pushState = function (state) {
    if (state === undefined || state === null) return;
    var snapshot = deepClone(state);
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxStackSize) {
      this.undoStack.shift(); // Remove oldest state when exceeding size limit
    }
    this.redoStack = []; // Clear redo stack on new edit/action
  };

  UndoRedoManager.prototype.undo = function (currentState) {
    if (!this.undoStack.length) return null;
    if (currentState !== undefined && currentState !== null) {
      this.redoStack.push(deepClone(currentState));
    }
    var previousState = this.undoStack.pop();
    return deepClone(previousState);
  };

  UndoRedoManager.prototype.redo = function (currentState) {
    if (!this.redoStack.length) return null;
    if (currentState !== undefined && currentState !== null) {
      this.undoStack.push(deepClone(currentState));
    }
    var nextState = this.redoStack.pop();
    return deepClone(nextState);
  };

  UndoRedoManager.prototype.canUndo = function () {
    return this.undoStack.length > 0;
  };

  UndoRedoManager.prototype.canRedo = function () {
    return this.redoStack.length > 0;
  };

  UndoRedoManager.prototype.clear = function () {
    this.undoStack = [];
    this.redoStack = [];
  };

  UndoRedoManager.prototype.getStackSizes = function () {
    return {
      undo: this.undoStack.length,
      redo: this.redoStack.length,
      max: this.maxStackSize
    };
  };

  UndoRedoManager.prototype.handleShortcut = function (keyCombo, currentState) {
    if (!keyCombo) return null;
    var norm = String(keyCombo).toLowerCase().replace(/\s+/g, '');

    if (norm === 'ctrl+z' || norm === 'cmd+z') {
      return this.undo(currentState);
    }
    if (norm === 'ctrl+y' || norm === 'cmd+y' || norm === 'ctrl+shift+z' || norm === 'cmd+shift+z') {
      return this.redo(currentState);
    }
    return null;
  };

  return UndoRedoManager;
}));
