const { contextBridge, ipcRenderer } = require('electron');

// Debug log
console.log('viewPreload.js loaded');

// Expose protected APIs for BrowserViews
contextBridge.exposeInMainWorld('electronAPI', {
  // API for scroll notification
  notifyScroll: (position) => ipcRenderer.send('container-scrolled', position),
  
  // API for synchronized movements
  updateMovementState: (state) => ipcRenderer.send('update-movement-state', state),
  
  // Receiver for state updates
  onMovementStateUpdate: (callback) => {
    ipcRenderer.on('movement-state-update', (event, state) => callback(state));
  },
  
  // API to notify view state
  notifyViewState: (state) => ipcRenderer.send('view-state-update', state),
  
  // API to enable/disable audio
  toggleAudio: (enabled) => ipcRenderer.send('toggle-audio', enabled),
  
  // API to send keyboard events
  sendKeyboardEvent: (event) => ipcRenderer.send('keyboard-event', event),
  
  // API to update synchronization state
  updateSyncState: (state) => ipcRenderer.send('update-sync-state', state)
});

// Receive scroll position from main container
ipcRenderer.on('sync-scroll', (event, position) => {
  // Function that will be executed after page load
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      console.log('DOM loaded, preparing keyboard simulation functions');
      
      // Search for elements that could receive keyboard events
      let targetElement = document.querySelector('canvas, video, iframe');
      if (targetElement) {
        console.log('Canvas found for keyboard events');
      } else {
        // Look for elements that have focus
        targetElement = document.querySelector(':focus');
        if (targetElement) {
          console.log('Active element found for keyboard events');
        } else {
          // Look for interactive elements
          targetElement = document.querySelector('input, button, [tabindex]');
          if (targetElement) {
            console.log('Interactive element found for keyboard events');
          } else {
            // Default, use body
            targetElement = document.body;
            console.log('Using body for keyboard events');
          }
        }
      }
      
      // Create function to inject direct events
      window.injectDirectEvent = function(type, key) {
        // Target appropriate element
        const element = targetElement || document.body;
        
        // Create event with all necessary properties
        const event = new KeyboardEvent(type, {
          key: key,
          code: key === ' ' ? 'Space' : 'Key' + key.toUpperCase(),
          keyCode: key === ' ' ? 32 : key.toUpperCase().charCodeAt(0),
          which: key === ' ' ? 32 : key.toUpperCase().charCodeAt(0),
          bubbles: true,
          cancelable: true,
          composed: true
        });
        
        // Dispatch on multiple important elements
        element.dispatchEvent(event);
        document.dispatchEvent(event);
        window.dispatchEvent(event);
        
        console.log(`Key ${type === 'keydown' ? 'pressed' : 'released'}: ${key}`);
        
        return true;
      };
      
      // If the game uses direct listeners on document/window, create our own method
      if (!window._gameKeyHandlers) {
        window._gameKeyHandlers = {
          pressedKeys: new Set(),
          
          pressKey: function(key) {
            this.pressedKeys.add(key);
            return window.injectDirectEvent('keydown', key);
          },
          
          releaseKey: function(key) {
            this.pressedKeys.delete(key);
            return window.injectDirectEvent('keyup', key);
          },
          
          clearAllKeys: function() {
            this.pressedKeys.forEach(key => {
              this.releaseKey(key);
            });
            this.pressedKeys.clear();
          }
        };
      }
      
      // Add some utility functions to help with debugging
      window.showPressedKeys = function() {
        // Function to display currently pressed keys
        console.log('Currently pressed keys:', Array.from(window._gameKeyHandlers.pressedKeys));
      };
      
      // Test function to release a specific key
      window.testReleaseKey = function(key) {
        if (window._gameKeyHandlers.pressedKeys.has(key)) {
          window._gameKeyHandlers.releaseKey(key);
          console.log(`Test release of ${key} completed`);
        }
      };
    });
  } else {
    // If DOM is already loaded, execute immediately
    console.log('DOM already loaded, executing immediately');
  }
});

// Expose functions to simulate key press and release
contextBridge.exposeInMainWorld('pressKey', (key) => {
  // Try to use our special handler if it exists
  if (window._gameKeyHandlers && window._gameKeyHandlers.pressKey) {
    return window._gameKeyHandlers.pressKey(key);
  } else {
    // Otherwise, use standard method
    return window.injectDirectEvent('keydown', key);
  }
});

contextBridge.exposeInMainWorld('releaseKey', (key) => {
  // Try to use our special handler if it exists
  if (window._gameKeyHandlers && window._gameKeyHandlers.releaseKey) {
    return window._gameKeyHandlers.releaseKey(key);
  } else {
    // Otherwise, use standard method
    // Simulate key release
    return window.injectDirectEvent('keyup', key);
  }
});

// Also dispatch on active document or window
contextBridge.exposeInMainWorld('pressKeyDirect', (key) => {
  try {
    const element = document.activeElement || document.body;
    const event = new KeyboardEvent('keydown', {
      key: key,
      code: key === ' ' ? 'Space' : 'Key' + key.toUpperCase(),
      keyCode: key === ' ' ? 32 : key.toUpperCase().charCodeAt(0),
      bubbles: true,
      cancelable: true
    });
    
    element.dispatchEvent(event);
    document.dispatchEvent(event);
    window.dispatchEvent(event);
    
    console.log(`Key pressed: ${key}`);
    return true;
  } catch (e) {
    console.error('Error in pressKeyDirect:', e);
    return false;
  }
});

contextBridge.exposeInMainWorld('releaseKeyDirect', (key) => {
  try {
    const element = document.activeElement || document.body;
    const event = new KeyboardEvent('keyup', {
      key: key,
      code: key === ' ' ? 'Space' : 'Key' + key.toUpperCase(),
      keyCode: key === ' ' ? 32 : key.toUpperCase().charCodeAt(0),
      bubbles: true,
      cancelable: true
    });
    
    element.dispatchEvent(event);
    document.dispatchEvent(event);
    window.dispatchEvent(event);
    
    console.log(`Key released: ${key}`);
    return true;
  } catch (e) {
    console.error('Error in releaseKeyDirect:', e);
    return false;
  }
});

// Receive updated bitrate parameters
ipcRenderer.on('server-config', (event, settings) => {
  console.log('[viewPreload.js] Parameters received in view:', settings);
  
  // Store parameters in localStorage
  if (settings.region) {
    localStorage.setItem('server.region', settings.region);
    console.log(`[viewPreload.js] Region set: ${settings.region}`);
  }
  
  if (settings.bypassRestriction) {
    localStorage.setItem('server.bypassRestriction', settings.bypassRestriction);
    console.log(`[viewPreload.js] Bypass restriction set: ${settings.bypassRestriction}`);
  }
  
  if (settings.hostBitrate) {
    localStorage.setItem('host.bitrate', settings.hostBitrate);
    console.log(`[viewPreload.js] Host bitrate set: ${settings.hostBitrate}`);
  }
  
  if (settings.playerBitrate) {
    localStorage.setItem('player.bitrate', settings.playerBitrate);
    console.log(`[viewPreload.js] Player bitrate set: ${settings.playerBitrate}`);
  }
  
  console.log('[viewPreload.js] All parameters have been injected into localStorage');
});

// Add necessary functionality for the view
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    console.log("ViewPreload injection activated");
  });
} else {
  console.log("ViewPreload: Page loaded");
} 