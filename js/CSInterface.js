/**************************************************************************************************
 *
 * ADOBE SYSTEMS INCORPORATED
 * Copyright 2020 Adobe Systems Incorporated
 * All Rights Reserved.
 *
 * CSInterface.js - Bridge between HTML panel and ExtendScript backend.
 * Minimal implementation for CEP 12.x
 *
 **************************************************************************************************/

var CSInterface = (function () {
  'use strict';

  function CSInterface() {
    this._id = window.__adobe_cep__
      ? window.__adobe_cep__.getExtensionId()
      : 'com.whisper.captions.panel';
  }

  CSInterface.prototype.evalScript = function (script, callback) {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.evalScript(script, function (result) {
        if (callback) {
          callback(result);
        }
      });
    } else {
      console.warn('[CSInterface] __adobe_cep__ not available. Running in browser mode.');
      if (callback) {
        callback(null);
      }
    }
  };

  CSInterface.prototype.getSystemPath = function (pathType) {
    var path = '';
    try {
      if (window.__adobe_cep__) {
        path = window.__adobe_cep__.getSystemPath(pathType);
      }
    } catch (e) {
      console.error('[CSInterface] getSystemPath error:', e);
    }
    return path;
  };

  CSInterface.prototype.getExtensionId = function () {
    return this._id;
  };

  CSInterface.prototype.addEventListener = function (type, listener, obj) {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.addEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.removeEventListener = function (type, listener, obj) {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.removeEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.dispatchEvent = function (type, data) {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.dispatchEvent(type, data);
    }
  };

  CSInterface.prototype.openURLInDefaultBrowser = function (url) {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.openURLInDefaultBrowser(url);
    }
  };

  CSInterface.prototype.requestOpenExtension = function (extensionId, params) {
    if (window.__adobe_cep__) {
      return window.__adobe_cep__.requestOpenExtension(extensionId, params);
    }
    return false;
  };

  CSInterface.prototype.getHostEnvironment = function () {
    var result = {};
    try {
      if (window.__adobe_cep__) {
        result = JSON.parse(window.__adobe_cep__.getHostEnvironment());
      }
    } catch (e) {
      console.error('[CSInterface] getHostEnvironment error:', e);
    }
    return result;
  };

  CSInterface.prototype.closeExtension = function () {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.closeExtension();
    }
  };

  CSInterface.SystemPath = {
    USER_DATA: 'userData',
    COMMON_FILES: 'commonFiles',
    MY_DOCUMENTS: 'myDocuments',
    APPLICATION: 'application',
    EXTENSION: 'extension'
  };

  return CSInterface;
})();
